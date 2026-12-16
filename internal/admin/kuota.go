package admin

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	oauthpkg "github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/worker"
)

// Status hasil pengambilan kuota sesi OAuth. Kegagalan upstream TIDAK
// disamarkan: handler selalu menjawab HTTP 200 dengan DTO berstatus
// ini supaya UI bisa membedakan "kuota memang kosong" dari "kuota
// tidak bisa diambil", kecuali kegagalan internal Route-X sendiri
// (mis. kredensial tidak bisa didekripsi) yang tetap 500 generik.
const (
	StatusKuotaOK                  = "ok"
	StatusKuotaTidakAdaData        = "tidak_ada_data"
	StatusKuotaTokenKedaluwarsa    = "token_kedaluwarsa"
	StatusKuotaAksesDitolak        = "akses_ditolak"
	StatusKuotaEgressTidakTersedia = "egress_tidak_tersedia"
	StatusKuotaGagal               = "gagal"
)

// Pesan pendamping status kuota, Bahasa Indonesia, persis makna yang
// dijanjikan ke UI: menyebut sebabnya sejauh yang JUJUR diketahui,
// tanpa mengarang keadaan akun.
const (
	pesanKuotaAksesDitolak        = "Upstream menolak akses API kuota untuk akun ini (403). Chat mungkin tetap berjalan; kuota tidak dapat ditampilkan."
	pesanKuotaTokenKedaluwarsa    = "Access token akun ini ditolak upstream dan refresh tidak berhasil; refresh atau hubungkan ulang akun dari panel OAuth."
	pesanKuotaEgressTidakTersedia = "Egress pool sesi ini tidak dapat dimuat; kuota tidak diambil agar token tidak keluar langsung dari IP server."
	pesanKuotaGagal               = "Gagal mengambil kuota dari upstream; coba lagi sebentar."
	pesanKuotaTidakAdaData        = "Upstream tidak mengembalikan data kuota untuk akun ini."
)

// kuotaCacheTTL adalah masa segar entri cache kuota per sesi. Nilai
// yang sama dengan cache mingguan 9router (180 detik): cukup untuk
// menahan panggilan berulang panel tanpa menyajikan angka basi lama.
const kuotaCacheTTL = 180 * time.Second

// entriKuota adalah satu slot cache/dedup per sesi: selama selesai
// belum tertutup, pengambilan sedang berjalan dan pemanggil lain
// menunggu di chan yang sama (pola promise); sesudah tertutup, dto
// memuat hasilnya.
type entriKuota struct {
	selesai chan struct{}
	dto     KuotaSesiResponseDTO
	// gagalInternal menandai hasil yang dijawab handler pemilik
	// dengan gagalInternal (HTTP 500 generik), bukan DTO: penunggu
	// menjawab dengan cara yang sama, bukan DTO kosong.
	gagalInternal bool
}

// kuotaCacheState adalah peta entri kuota per ID sesi beserta
// mutex-nya. Hanya hasil berstatus ok/tidak_ada_data yang BERTAHAN di
// peta sesudah pengambilan selesai; hasil gagal membuang entrinya
// agar panggilan berikut mencoba lagi dari upstream.
type kuotaCacheState struct {
	mu    sync.Mutex
	entri map[string]*entriKuota
}

// newKuotaCacheState membuat state cache kuota kosong.
func newKuotaCacheState() *kuotaCacheState {
	return &kuotaCacheState{entri: make(map[string]*entriKuota)}
}

// kosongkan membuang seluruh entri kuota tersimpan. Dipakai Reset
// Data (B-1676): sesi OAuth pemilik entri baru saja terhapus, jadi
// tidak ada entri yang masih menunjuk keadaan yang hidup.
func (s *kuotaCacheState) kosongkan() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entri = make(map[string]*entriKuota)
}

// kuotaCacheInitMu mengawal inisialisasi malas cache kuota. Ia
// tinggal di paket, bukan di Handlers: Handlers punya method String()
// bereceiver nilai dan go vet (copylocks) menolak field lock apa pun
// pada struct itu. Mutex ini hanya dipegang sesaat untuk memeriksa/
// membuat pointer state — bukan selama pengambilan kuota.
var kuotaCacheInitMu sync.Mutex

// cacheKuota mengembalikan state cache kuota handler, menginisialisasi
// secara malas ber-mutex bila belum ada (Handlers yang dibangun manual
// di test tidak melewati NewHandlers).
func (h *Handlers) cacheKuota() *kuotaCacheState {
	kuotaCacheInitMu.Lock()
	defer kuotaCacheInitMu.Unlock()
	if h.kuotaCache == nil {
		h.kuotaCache = newKuotaCacheState()
	}
	return h.kuotaCache
}

// ambilSegar mengembalikan salinan DTO cache yang masih segar untuk
// sesi ini. DariCache diisi pemanggil; DiambilPada tetap waktu ambil
// asli dari upstream.
func (s *kuotaCacheState) ambilSegar(sessionID string, sekarang time.Time) (KuotaSesiResponseDTO, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.entri[sessionID]
	if !ok {
		return KuotaSesiResponseDTO{}, false
	}
	select {
	case <-e.selesai:
	default:
		// Pengambilan masih berjalan: bukan entri segar, pemanggil
		// masuk jalur dedup.
		return KuotaSesiResponseDTO{}, false
	}
	if e.gagalInternal {
		return KuotaSesiResponseDTO{}, false
	}
	if sekarang.Sub(e.dto.DiambilPada) > kuotaCacheTTL {
		return KuotaSesiResponseDTO{}, false
	}
	return e.dto, true
}

// klaim mengambil alih pengambilan untuk sesi ini (pemilik=true)
// atau mengembalikan entri in-flight milik pemanggil lain yang harus
// ditunggu (pemilik=false).
func (s *kuotaCacheState) klaim(sessionID string) (*entriKuota, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e, ok := s.entri[sessionID]; ok {
		select {
		case <-e.selesai:
			// Entri selesai: pengambilan baru menggantikannya
			// (jalur refresh=true atau entri basi).
		default:
			return e, false
		}
	}
	e := &entriKuota{selesai: make(chan struct{})}
	s.entri[sessionID] = e
	return e, true
}

// selesaikan menutup entri in-flight dengan hasil pengambilan.
// simpan=false membuang entri dari peta (hasil gagal tidak di-cache);
// penunggu yang sudah memegang entri tetap membaca hasilnya dari
// entri itu sendiri.
func (s *kuotaCacheState) selesaikan(sessionID string, e *entriKuota, dto KuotaSesiResponseDTO, gagalInternal, simpan bool) {
	s.mu.Lock()
	e.dto = dto
	e.gagalInternal = gagalInternal
	if !simpan {
		if cur, ok := s.entri[sessionID]; ok && cur == e {
			delete(s.entri, sessionID)
		}
	}
	close(e.selesai)
	s.mu.Unlock()
}

// getOAuthSessionQuota mengambil kuota satu sesi OAuth dari
// retrieveUserQuotaSummary upstream dan meneruskannya apa adanya.
// Pengambilan di-cache 180 detik per sesi dan didedup in-flight;
// ?refresh=true memaksa pengambilan baru (tetap tunduk dedup).
func (h *Handlers) getOAuthSessionQuota(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	providerID := chi.URLParam(r, "id")
	sessionID := chi.URLParam(r, "session_id")

	if h.oauthClient == nil || h.oauthRepo == nil {
		tidakTersedia(w, r, "oauth_unavailable", "Klien OAuth tidak tersedia pada instalasi ini")
		return
	}

	if _, err := h.authorizeProviderAccess(ctx, providerID); err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	meta, ok := h.pastikanSesiMilikProvider(w, r, providerID, sessionID)
	if !ok {
		return
	}

	segar, _, ok := boolQueryAtau400(w, r, "refresh")
	if !ok {
		return
	}
	cache := h.cacheKuota()

	if !segar {
		if dto, ada := cache.ambilSegar(sessionID, time.Now()); ada {
			dto.DariCache = true
			_ = h.respond(w, r, http.StatusOK, dto)
			return
		}
	}

	entri, pemilik := cache.klaim(sessionID)
	if !pemilik {
		// Dedup in-flight: tunggu pengambilan yang sedang berjalan
		// untuk sesi yang sama dan sajikan hasil yang sama.
		select {
		case <-entri.selesai:
		case <-ctx.Done():
			return
		}
		if entri.gagalInternal {
			h.gagalInternal(w, r, "gagal membuka kredensial sesi oauth untuk kuota", errors.New("pengambilan kuota bersama gagal membuka kredensial sesi"))
			return
		}
		_ = h.respond(w, r, http.StatusOK, entri.dto)
		return
	}

	dto, gagalInternal := h.fetchKuotaSesi(ctx, w, r, meta)
	simpan := !gagalInternal && (dto.Status == StatusKuotaOK || dto.Status == StatusKuotaTidakAdaData)
	cache.selesaikan(sessionID, entri, dto, gagalInternal, simpan)
	if gagalInternal {
		// fetchKuotaSesi sudah menulis jawaban 500-nya.
		return
	}
	_ = h.respond(w, r, http.StatusOK, dto)
}

// fetchKuotaSesi menjalankan satu pengambilan kuota nyata untuk sesi
// ini. gagalInternal=true berarti jawaban HTTP 500 generik SUDAH
// ditulis fungsi ini (kegagalan internal Route-X, mis. Reveal
// kredensial) dan pemanggil tidak boleh menjawab lagi.
func (h *Handlers) fetchKuotaSesi(ctx context.Context, w http.ResponseWriter, r *http.Request, meta *upstream.OAuthSessionMeta) (KuotaSesiResponseDTO, bool) {
	dto := KuotaSesiResponseDTO{
		SessionID:    meta.ID,
		AccountEmail: meta.AccountEmail,
		Status:       StatusKuotaGagal,
		Pesan:        pesanKuotaGagal,
		DiambilPada:  time.Now(),
		Groups:       make([]KuotaGrupDTO, 0),
	}

	// Egress sesi adalah kebijakan, bukan saran (pola V-EO-21): pool
	// yang dipatok tetapi tidak bisa dimuat berarti kuota TIDAK
	// diambil — memanggil langsung akan mengeluarkan access token
	// dari IP server melewati kebijakan egress operator.
	var proxyURL security.Secret
	if meta.EgressPoolID != nil && *meta.EgressPoolID != "" {
		if h.egressRepo == nil {
			dto.Status = StatusKuotaEgressTidakTersedia
			dto.Pesan = pesanKuotaEgressTidakTersedia
			return dto, false
		}
		pURL, err := h.egressRepo.ProxyURL(ctx, *meta.EgressPoolID)
		if err != nil {
			h.logger.WarnContext(ctx, "gagal memuat egress sesi untuk kuota; pengambilan dibatalkan",
				"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
			dto.Status = StatusKuotaEgressTidakTersedia
			dto.Pesan = pesanKuotaEgressTidakTersedia
			return dto, false
		}
		proxyURL = pURL
	}

	if h.credentialRepo == nil {
		h.gagalInternal(w, r, "repo kredensial tidak tersedia untuk kuota sesi oauth", errors.New("credentialRepo nil"))
		return dto, true
	}
	secret, err := h.credentialRepo.Reveal(ctx, meta.CredentialID)
	if err != nil {
		h.gagalInternal(w, r, "gagal membuka kredensial sesi oauth untuk kuota", err)
		return dto, true
	}
	accessToken := secret.Reveal()

	project := h.selesaikanProjectKuota(ctx, meta, accessToken, proxyURL)

	summary, err := h.oauthClient.AmbilKuotaSummary(ctx, accessToken, project, proxyURL)
	if err != nil {
		var httpErr *oauthpkg.KuotaHTTPError
		if errors.As(err, &httpErr) && httpErr.Status == http.StatusUnauthorized {
			// 401: SATU percobaan refresh (bila sesi aktif) lalu
			// SATU panggilan ulang — hasilnya dinilai ulang penuh
			// oleh cabang di bawah lewat summary/err yang baru.
			var gagalInternal bool
			summary, err, gagalInternal = h.cobaRefreshDanAmbilLagi(ctx, w, r, meta, project, proxyURL, &dto)
			if gagalInternal {
				// Jawaban 500 sudah ditulis fungsi itu.
				return dto, true
			}
			if dto.Status == StatusKuotaTokenKedaluwarsa {
				return dto, false
			}
		}
	}

	if err != nil {
		h.petakanErrorKuota(ctx, meta, err, &dto)
		return dto, false
	}
	h.isiHasilKuota(summary, &dto)
	return dto, false
}

// selesaikanProjectKuota menyelesaikan project Code Assist untuk
// panggilan kuota, meniru resolusi malas projectCodeAssistSync
// (discovery.go): project tersimpan dipakai apa adanya; kosong
// diselesaikan SEKALI lewat loadCodeAssist memakai token + egress
// yang sama, disimpan pada sesi, dan cache respons dikosongkan
// (B-438). Kegagalan resolusi menghasilkan "" — panggilan kuota
// berlanjut tanpa project dan project TIDAK pernah dikarang.
func (h *Handlers) selesaikanProjectKuota(ctx context.Context, meta *upstream.OAuthSessionMeta, accessToken string, proxyURL security.Secret) string {
	if meta.CodeAssistProject != nil && *meta.CodeAssistProject != "" {
		return *meta.CodeAssistProject
	}
	project, err := h.oauthClient.LoadCodeAssistProject(ctx, accessToken, proxyURL)
	if err != nil {
		h.logger.WarnContext(ctx, "loadCodeAssist gagal saat mengambil kuota; kuota berlanjut tanpa project",
			"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
		return ""
	}
	if project == "" {
		return ""
	}
	if err := h.oauthRepo.UpdateCodeAssistProject(ctx, meta.ID, project); err != nil {
		h.logger.WarnContext(ctx, "gagal menyimpan project code assist hasil resolusi kuota",
			"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
	} else {
		// B-438: backfill project mengubah konteks layan sesi dan
		// project tidak masuk kunci response cache.
		h.kosongkanCacheRespons(ctx)
	}
	return project
}

// cobaRefreshDanAmbilLagi menangani 401 pertama: sesi nonaktif
// langsung token_kedaluwarsa TANPA percobaan refresh (pola
// refreshOAuthSession menolak me-refresh sesi nonaktif); sesi aktif
// di-refresh SEKALI di bawah kunci advisory yang sama dengan refresh
// manual/worker, lalu kuota diambil SEKALI lagi dengan token hasil
// Reveal ulang. Setiap kegagalan di rantai ini bermuara
// token_kedaluwarsa pada dto, kecuali Reveal ulang yang gagal —
// kegagalan internal itu ditulis sebagai 500 oleh fungsi ini dan
// dilaporkan lewat nilai kembalian ketiga (gagalInternal).
func (h *Handlers) cobaRefreshDanAmbilLagi(ctx context.Context, w http.ResponseWriter, r *http.Request, meta *upstream.OAuthSessionMeta, project string, proxyURL security.Secret, dto *KuotaSesiResponseDTO) (*oauthpkg.KuotaSummary, error, bool) {
	tandaiKedaluwarsa := func() (*oauthpkg.KuotaSummary, error, bool) {
		dto.Status = StatusKuotaTokenKedaluwarsa
		dto.Pesan = pesanKuotaTokenKedaluwarsa
		return nil, nil, false
	}

	if !meta.Enabled {
		return tandaiKedaluwarsa()
	}

	unlock, terkunci, err := worker.TryAdvisoryLock(ctx, h.pool, worker.LockOAuthRefresh)
	if err != nil {
		h.logger.WarnContext(ctx, "gagal mengambil kunci refresh oauth saat kuota 401",
			"session_id", meta.ID, "error", err)
		return tandaiKedaluwarsa()
	}
	if !terkunci {
		// Refresh lain sedang berjalan: lewati refresh, jangan
		// menunggu dan jangan balapan (pola refreshOAuthSession).
		return tandaiKedaluwarsa()
	}

	activeSess, err := h.oauthRepo.GetActiveSession(ctx, meta.ID)
	if err != nil {
		unlock()
		h.logger.WarnContext(ctx, "gagal memuat sesi aktif untuk refresh saat kuota 401",
			"session_id", meta.ID, "error", err)
		return tandaiKedaluwarsa()
	}

	deps := worker.OAuthRefreshDeps{
		OAuth:  h.oauthRepo,
		Egress: h.egressRepo,
		Client: h.oauthClient,
		Logger: h.logger,
		SesudahNonaktif: func(c context.Context) {
			h.kosongkanCacheRespons(c)
		},
	}
	refreshErr := worker.RefreshSesiOAuth(ctx, deps, activeSess)
	unlock()
	if refreshErr != nil {
		h.logger.WarnContext(ctx, "refresh sesi oauth gagal sesudah kuota 401",
			"session_id", meta.ID, "error", refreshErr)
		return tandaiKedaluwarsa()
	}

	secretBaru, err := h.credentialRepo.Reveal(ctx, meta.CredentialID)
	if err != nil {
		h.gagalInternal(w, r, "gagal membuka kredensial sesi oauth sesudah refresh untuk kuota", err)
		return nil, nil, true
	}
	summary, err := h.oauthClient.AmbilKuotaSummary(ctx, secretBaru.Reveal(), project, proxyURL)
	return summary, err, false
}

// petakanErrorKuota memetakan error pengambilan (selain 401 yang sudah
// ditangani) ke status DTO. Detail asli HANYA ke log: pesan untuk
// klien generik, karena teks upstream/jaringan bisa memuat rincian
// internal dan tidak pernah menjadi janji keadaan akun.
func (h *Handlers) petakanErrorKuota(ctx context.Context, meta *upstream.OAuthSessionMeta, err error, dto *KuotaSesiResponseDTO) {
	var httpErr *oauthpkg.KuotaHTTPError
	if errors.As(err, &httpErr) {
		switch httpErr.Status {
		case http.StatusUnauthorized:
			dto.Status = StatusKuotaTokenKedaluwarsa
			dto.Pesan = pesanKuotaTokenKedaluwarsa
		case http.StatusForbidden:
			dto.Status = StatusKuotaAksesDitolak
			dto.Pesan = pesanKuotaAksesDitolak
		default:
			h.logger.WarnContext(ctx, "upstream kuota menolak pengambilan",
				"session_id", meta.ID, "provider_id", meta.ProviderID, "status", httpErr.Status, "error", err)
			dto.Status = StatusKuotaGagal
			dto.Pesan = pesanKuotaGagal
		}
		return
	}
	h.logger.WarnContext(ctx, "pengambilan kuota sesi oauth gagal",
		"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
	dto.Status = StatusKuotaGagal
	dto.Pesan = pesanKuotaGagal
}

// isiHasilKuota mengisi DTO dari ringkasan upstream yang berhasil:
// grup kosong berarti upstream memang tidak mengembalikan data
// (tidak_ada_data), bukan kuota nol.
func (h *Handlers) isiHasilKuota(summary *oauthpkg.KuotaSummary, dto *KuotaSesiResponseDTO) {
	dto.DiambilPada = time.Now()
	if summary == nil || len(summary.Grup) == 0 {
		dto.Status = StatusKuotaTidakAdaData
		dto.Pesan = pesanKuotaTidakAdaData
		dto.Groups = make([]KuotaGrupDTO, 0)
		return
	}
	groups := make([]KuotaGrupDTO, 0, len(summary.Grup))
	for _, g := range summary.Grup {
		grup := KuotaGrupDTO{
			DisplayName: g.Nama,
			Buckets:     make([]KuotaBucketDTO, 0, len(g.Bucket)),
		}
		for _, b := range g.Bucket {
			grup.Buckets = append(grup.Buckets, KuotaBucketDTO{
				BucketID:          b.BucketID,
				DisplayName:       b.DisplayName,
				Window:            b.Window,
				RemainingFraction: b.RemainingFraction,
				ResetTime:         b.ResetTime,
				Disabled:          b.Disabled,
			})
		}
		groups = append(groups, grup)
	}
	dto.Status = StatusKuotaOK
	dto.Pesan = ""
	dto.Groups = groups
}
