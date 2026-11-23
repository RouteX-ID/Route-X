// Pre-filter kuota Antigravity (Fase 45 P1-b): sebelum sebuah kandidat
// Antigravity dihubungi untuk inferensi, gerbang ini menanyakan apakah
// SETIAP akun OAuth aktif pada provider itu TERBUKTI habis kuotanya.
// Hanya bukti segar yang boleh menyisihkan; selebihnya kandidat dipakai
// seperti biasa (FAIL-OPEN mutlak — lihat ProviderHabis).
//
// # Kenapa jahitan ini yang dipilih (hasil pemetaan)
//
// RouteCandidate TIDAK membawa kredensial maupun sesi: ia hanya membawa
// identitas provider/model (ProviderID, Kind, BaseURL, egress pool
// provider). Kredensial konkret dipilih jauh di dalam Factory lewat
// CredentialRepo.Active — SATU pemenang per provider, tanpa API untuk
// meminta "kredensial berikutnya". Jadi "melewati satu akun" di tengah
// provider tidak bisa dilakukan dengan jujur di jahitan mana pun yang
// ada: yang bisa dibuktikan dan disisihkan adalah PROVIDER-nya, dan itu
// pun hanya bila SELURUH akun aktifnya terbukti habis — bila satu akun
// saja belum terbukti habis, provider tetap dipakai (Factory boleh jadi
// memilih akun yang sehat itu; memilihnya paksa di luar Active akan
// mengarang semantik pemilihan kredensial baru). Gerbang ini karena itu
// dikonsultasikan Executor per kandidat, persis pola penyisihan egress
// (WithEgressHealth): lewatan tercatat sebagai Attempt ber-SkipReason,
// tidak menyentuh pemutus arus, dan tidak memakan anggaran percobaan.
//
// # Aturan lewati yang konservatif
//
// Akun terbukti habis HANYA bila ringkasan SEGAR-nya memenuhi SEMUA ini:
// setiap bucket NON-disabled punya RemainingFraction non-nil <= 0 DAN
// ResetTime yang terurai sebagai waktu di masa depan, dan sekurang-
// kurangnya ada satu bucket non-disabled. Satu bucket berfraksi > 0,
// berfraksi nil (tidak diketahui), ber-reset lampau/tidak terurai, atau
// ringkasan kosong berarti akun DIPAKAI. DILARANG memetakan model ke
// bucket: pemetaan famili regex ala 9router ditolak studi Fase 45
// karena mengarang hubungan model↔bucket yang tidak dinyatakan
// upstream; aturan "semua bucket habis" adalah satu-satunya yang tidak
// mengarang hubungan itu — harganya konservatif (akun yang habis untuk
// model yang diminta tetapi masih punya sisa di bucket lain tetap
// dipakai), dan harga itu diterima dengan sadar.
//
// # Fail-open mutlak
//
// Setiap kegagalan pengambilan — daftar sesi gagal, egress sesi tidak
// bisa dimuat (panggilan TIDAK pernah jatuh ke koneksi langsung, sama
// seperti admin), Reveal gagal, jaringan/timeout/HTTP/JSON pada
// panggilan kuota — dijawab "dipakai". Error gerbang tidak pernah
// mencapai klien, tidak pernah dicatat sebagai kegagalan provider, dan
// tidak pernah menggerakkan pemutus arus. Hasil GAGAL tidak pernah
// di-cache sebagai data; hanya ringkasan yang berhasil diambil yang
// bertahan selama TTL.
package gateway

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	oauthpkg "github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

// alasanLewatiKuotaAntigravity adalah SkipReason percobaan lewatan
// pre-filter kuota. Ia WAJIB menyebut kuota: akun yang dilewati gerbang
// tidak boleh hilang senyap dari jejak percobaan/diagnosis.
const alasanLewatiKuotaAntigravity = "kuota Antigravity terbukti habis: semua bucket akun provider ini tersisa ≤ 0 dan resetnya masih di masa depan (pre-filter kuota)"

// kuotaGerbangTTL adalah masa segar cache ringkasan kuota per sesi di
// gerbang ini — sejalan cache kuota admin (180 detik, internal/admin):
// cukup untuk membuat jalur panas nyaris selalu membaca dari cache,
// tanpa menyajikan angka basi lama.
const kuotaGerbangTTL = 180 * time.Second

// kuotaGerbangTimeout membatasi SATU pengambilan kuota gerbang,
// sejalan timeout panggilan kuota di internal/oauth (10 detik).
// Konsultasi gerbang tidak boleh menggantung jalur permintaan lebih
// lama dari itu; lewat batasnya adalah kegagalan, dan kegagalan selalu
// berarti fail-open.
const kuotaGerbangTimeout = 10 * time.Second

// DaftarSesiKuota mendaftar sesi OAuth satu provider.
// Dipenuhi *upstream.OAuthRepo.
type DaftarSesiKuota interface {
	ListSessionsByProviderID(ctx context.Context, providerID string) ([]*upstream.OAuthSessionMeta, error)
}

// PembukaKredensialKuota membuka (dekripsi) satu kredensial konkret —
// dari ID kredensial itulah sesi OAuth dan access token-nya diperoleh.
// Dipenuhi *upstream.CredentialRepo.
type PembukaKredensialKuota interface {
	Reveal(ctx context.Context, id string) (security.Secret, error)
}

// SumberEgressKuota memasok URL proxy satu egress pool.
// Dipenuhi *upstream.EgressRepo.
type SumberEgressKuota interface {
	ProxyURL(ctx context.Context, id string) (security.Secret, error)
}

// PengambilKuota adalah permukaan klien OAuth yang dipakai gerbang:
// ringkasan kuota apa adanya dan resolusi malas project Code Assist.
// Dipenuhi *oauth.GoogleOAuthClient.
type PengambilKuota interface {
	AmbilKuotaSummary(ctx context.Context, accessToken string, project string, proxyURL security.Secret) (*oauthpkg.KuotaSummary, error)
	LoadCodeAssistProject(ctx context.Context, accessToken string, proxyURL security.Secret) (string, error)
}

// PenyimpanProjectKuota menyimpan project Code Assist hasil resolusi
// malas pada sesi, supaya resolusi itu terjadi sekali saja.
// Dipenuhi *upstream.OAuthRepo. Boleh tidak terpasang: project hasil
// resolusi tetap dipakai untuk panggilan ini, hanya tidak disimpan.
type PenyimpanProjectKuota interface {
	UpdateCodeAssistProject(ctx context.Context, sessionID string, project string) error
}

// GerbangKuotaDeps mengumpulkan dependensi GerbangKuota.
type GerbangKuotaDeps struct {
	Sesi       DaftarSesiKuota
	Kredensial PembukaKredensialKuota
	// Egress boleh nil hanya bila tidak ada sesi yang mematok egress
	// pool; sesi ber-egress dengan sumber egress tak terpasang berarti
	// pengambilannya gagal — dan kegagalan selalu fail-open, tidak
	// pernah jatuh ke koneksi langsung.
	Egress           SumberEgressKuota
	Klien            PengambilKuota
	PenyimpanProject PenyimpanProjectKuota
	Logger           *slog.Logger
}

// entriKuotaGerbang adalah satu slot cache/dedup per sesi, pola yang
// sama dengan cache kuota admin: selama selesai belum tertutup,
// pengambilan sedang berjalan dan pemanggil lain menunggu di chan yang
// sama; sesudah tertutup, summary/err memuat hasilnya. Entri BERHASIL
// bertahan di peta sampai TTL-nya lewat; entri GAGAL dibuang saat
// selesai, jadi panggilan berikut mencoba lagi dari upstream.
type entriKuotaGerbang struct {
	selesai chan struct{}
	summary *oauthpkg.KuotaSummary
	err     error
	pada    time.Time
}

// GerbangKuota adalah pre-filter kuota Antigravity untuk Executor.
//
// Aman dipakai bersamaan oleh banyak goroutine. Lihat catatan paket
// berkas ini untuk aturan lewati dan janji fail-open-nya.
type GerbangKuota struct {
	sesi       DaftarSesiKuota
	kredensial PembukaKredensialKuota
	egress     SumberEgressKuota
	klien      PengambilKuota
	penyimpan  PenyimpanProjectKuota
	logger     *slog.Logger

	// sekarang dipisah supaya test bisa mengatur waktu cache dan
	// penilaian reset tanpa menunggu sungguhan.
	sekarang func() time.Time

	mu    sync.Mutex
	cache map[string]*entriKuotaGerbang
}

// NewGerbangKuota membuat gerbang kuota. Dependensi wajib yang kosong
// TIDAK menggagalkan pembuatan: gerbang tanpa mereka selalu menjawab
// "dipakai" (fail-open), sama seperti ketiadaan gerbang itu sendiri.
func NewGerbangKuota(d GerbangKuotaDeps) *GerbangKuota {
	logger := d.Logger
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	return &GerbangKuota{
		sesi:       d.Sesi,
		kredensial: d.Kredensial,
		egress:     d.Egress,
		klien:      d.Klien,
		penyimpan:  d.PenyimpanProject,
		logger:     logger,
		sekarang:   time.Now,
		cache:      make(map[string]*entriKuotaGerbang),
	}
}

// adalahKandidatAntigravity melaporkan apakah kandidat ini target
// Antigravity, dengan predikat yang sama dengan yang dipakai Factory
// (selesaikanProjectCodeAssist) dan adapter Google (isAntigravity):
// kind Google DAN (host cloudcode-pa pada base URL ATAU nama memuat
// "antigravity"). Kandidat lain TIDAK PERNAH dikonsultasikan ke
// gerbang — bukan sekadar dijawab "dipakai" sesudah bertanya.
func adalahKandidatAntigravity(c *upstream.RouteCandidate) bool {
	if c == nil || c.Kind != providers.KindGoogle {
		return false
	}
	return strings.Contains(c.BaseURL, "cloudcode-pa.googleapis.com") ||
		strings.Contains(strings.ToLower(c.ProviderName), "antigravity")
}

// ProviderHabis melaporkan apakah provider kandidat ini boleh dilewati
// karena SELURUH akun OAuth aktifnya terbukti habis kuotanya.
//
// Inilah kontrak fail-open-nya, dan ia mutlak: nilai true HANYA keluar
// dari bukti segar yang lengkap (lihat aturan di kepala berkas).
// Setiap keadaan lain — bukan Antigravity, tanpa sesi OAuth (provider
// Google berkunci API biasa), tanpa sesi aktif, satu akun saja belum
// terbukti habis, atau satu pengambilan saja gagal — dijawab false.
func (g *GerbangKuota) ProviderHabis(ctx context.Context, c *upstream.RouteCandidate) bool {
	if g == nil || !adalahKandidatAntigravity(c) {
		return false
	}
	if g.sesi == nil || g.kredensial == nil || g.klien == nil {
		return false
	}
	metas, err := g.sesi.ListSessionsByProviderID(ctx, c.ProviderID)
	if err != nil {
		g.logger.WarnContext(ctx, "pre-filter kuota: daftar sesi provider gagal dibaca; kandidat dipakai (fail-open)",
			"provider_id", c.ProviderID, "provider_name", c.ProviderName, "error", err)
		return false
	}
	adaAktif := false
	for _, meta := range metas {
		if meta == nil || !meta.Enabled {
			continue
		}
		adaAktif = true
		if !g.sesiTerbuktiHabis(ctx, meta) {
			return false
		}
	}
	if adaAktif {
		g.logger.InfoContext(ctx, "pre-filter kuota: semua akun provider terbukti habis; kandidat akan dilewati",
			"provider_id", c.ProviderID, "provider_name", c.ProviderName)
	}
	return adaAktif
}

// sesiTerbuktiHabis menjalankan satu penilaian akun: resolusi
// egress → token → project → ringkasan, meniru resolusi admin
// (internal/admin/kuota.go) langkah demi langkah, lalu menilai
// ringkasannya dengan aturan konservatif berkas ini. Setiap kegagalan
// di rantai ini dijawab false (akun dipakai).
func (g *GerbangKuota) sesiTerbuktiHabis(ctx context.Context, meta *upstream.OAuthSessionMeta) bool {
	// Cache didahulukan (B-1326, pola cache-first admin di
	// internal/admin/kuota.go): ringkasan segar yang sudah diambil
	// menjawab tanpa menyentuh egress, kredensial, resolusi project,
	// maupun upstream sama sekali. Sebelumnya resolusi project —
	// panggilan jaringan loadCodeAssist — berjalan lebih dulu pada
	// SETIAP konsultasi, jadi sesi yang project-nya permanen kosong
	// membayar satu panggilan upstream (timeout 10 dtk) per permintaan
	// walau ringkasannya tersimpan segar.
	if summary, ok := g.ringkasanSegarDariCache(meta); ok {
		return ringkasanTerbuktiHabis(summary, g.sekarang())
	}

	// Egress sesi adalah kebijakan, bukan saran (pola admin): pool
	// yang dipatok tetapi tidak bisa dimuat berarti kuota TIDAK
	// diambil — memanggil langsung akan mengeluarkan access token
	// dari IP server melewati kebijakan egress operator.
	var proxyURL security.Secret
	if meta.EgressPoolID != nil && *meta.EgressPoolID != "" {
		if g.egress == nil {
			g.logger.WarnContext(ctx, "pre-filter kuota: sesi memakai egress pool tetapi sumber egress tidak terpasang; akun dipakai (fail-open)",
				"session_id", meta.ID, "provider_id", meta.ProviderID)
			return false
		}
		pURL, err := g.egress.ProxyURL(ctx, *meta.EgressPoolID)
		if err != nil {
			g.logger.WarnContext(ctx, "pre-filter kuota: egress sesi gagal dimuat; pengambilan dibatalkan, akun dipakai (fail-open)",
				"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
			return false
		}
		proxyURL = pURL
	}

	secret, err := g.kredensial.Reveal(ctx, meta.CredentialID)
	if err != nil {
		g.logger.WarnContext(ctx, "pre-filter kuota: kredensial sesi gagal dibuka; akun dipakai (fail-open)",
			"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
		return false
	}
	accessToken := secret.Reveal()

	project := g.selesaikanProject(ctx, meta, accessToken, proxyURL)

	summary, err := g.ringkasanSesi(ctx, meta, accessToken, project, proxyURL)
	if err != nil {
		g.logger.WarnContext(ctx, "pre-filter kuota: pengambilan kuota sesi gagal; akun dipakai (fail-open)",
			"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
		return false
	}
	return ringkasanTerbuktiHabis(summary, g.sekarang())
}

// selesaikanProject menyelesaikan project Code Assist untuk panggilan
// kuota, meniru resolusi malas admin: project tersimpan dipakai apa
// adanya; kosong diselesaikan SEKALI lewat loadCodeAssist memakai
// token + egress yang sama, lalu disimpan pada sesi bila penyimpan
// terpasang. Kegagalan resolusi menghasilkan "" — panggilan kuota
// berlanjut tanpa project dan project TIDAK pernah dikarang.
func (g *GerbangKuota) selesaikanProject(ctx context.Context, meta *upstream.OAuthSessionMeta, accessToken string, proxyURL security.Secret) string {
	if meta.CodeAssistProject != nil && *meta.CodeAssistProject != "" {
		return *meta.CodeAssistProject
	}
	kctx, batal := context.WithTimeout(ctx, kuotaGerbangTimeout)
	defer batal()
	project, err := g.klien.LoadCodeAssistProject(kctx, accessToken, proxyURL)
	if err != nil {
		g.logger.WarnContext(ctx, "pre-filter kuota: loadCodeAssist gagal; kuota berlanjut tanpa project",
			"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
		return ""
	}
	if project == "" {
		return ""
	}
	if g.penyimpan != nil {
		if err := g.penyimpan.UpdateCodeAssistProject(ctx, meta.ID, project); err != nil {
			g.logger.WarnContext(ctx, "pre-filter kuota: gagal menyimpan project code assist hasil resolusi",
				"session_id", meta.ID, "provider_id", meta.ProviderID, "error", err)
		}
	}
	return project
}

// ringkasanSegarDariCache mengintip cache ringkasan gerbang tanpa
// memicu pengambilan apa pun: ia hanya menjawab bila ada entri yang
// sudah selesai, berhasil, dan masih dalam TTL — keadaan yang sama
// yang akan dijawab ringkasanSesi dari cache. Entri yang masih
// diambil, gagal, atau basi BUKAN jawaban; rantai pengambilan penuh
// yang memutuskan.
func (g *GerbangKuota) ringkasanSegarDariCache(meta *upstream.OAuthSessionMeta) (*oauthpkg.KuotaSummary, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	e, ada := g.cache[meta.ID]
	if !ada {
		return nil, false
	}
	select {
	case <-e.selesai:
	default:
		return nil, false
	}
	if e.err != nil || g.sekarang().Sub(e.pada) > kuotaGerbangTTL {
		return nil, false
	}
	return e.summary, true
}

// ringkasanSesi mengambil ringkasan kuota satu sesi lewat cache/dedup
// gerbang: hasil segar dari cache tidak memanggil upstream, hasil
// gagal tidak pernah bertahan sebagai data.
func (g *GerbangKuota) ringkasanSesi(ctx context.Context, meta *upstream.OAuthSessionMeta, accessToken, project string, proxyURL security.Secret) (*oauthpkg.KuotaSummary, error) {
	for {
		g.mu.Lock()
		if g.cache == nil {
			g.cache = make(map[string]*entriKuotaGerbang)
		}
		e, ada := g.cache[meta.ID]
		if ada {
			select {
			case <-e.selesai:
				if e.err == nil && g.sekarang().Sub(e.pada) <= kuotaGerbangTTL {
					summary := e.summary
					g.mu.Unlock()
					return summary, nil
				}
				// Entri selesai tetapi basi: jatuh ke klaim di bawah
				// dan digantikan pengambilan baru.
			default:
				// Dedup in-flight: tunggu pengambilan yang sedang
				// berjalan untuk sesi yang sama.
				g.mu.Unlock()
				select {
				case <-e.selesai:
					if e.err != nil {
						return nil, e.err
					}
					continue
				case <-ctx.Done():
					return nil, ctx.Err()
				}
			}
		}
		e = &entriKuotaGerbang{selesai: make(chan struct{})}
		g.cache[meta.ID] = e
		g.mu.Unlock()

		kctx, batal := context.WithTimeout(ctx, kuotaGerbangTimeout)
		summary, err := g.klien.AmbilKuotaSummary(kctx, accessToken, project, proxyURL)
		batal()

		g.mu.Lock()
		e.summary = summary
		e.err = err
		e.pada = g.sekarang()
		if err != nil {
			// Hasil gagal TIDAK di-cache sebagai data: entri dibuang
			// supaya panggilan berikut mencoba lagi. Penunggu yang
			// sudah memegang entri tetap membaca error-nya dari
			// entri itu sendiri.
			if cur, ok := g.cache[meta.ID]; ok && cur == e {
				delete(g.cache, meta.ID)
			}
		}
		close(e.selesai)
		g.mu.Unlock()
		return summary, err
	}
}

// ringkasanTerbuktiHabis menilai satu ringkasan dengan aturan lewati
// konservatif berkas ini. Ia fungsi murni supaya seluruh matriks
// keputusannya teruji tanpa jaringan maupun database.
func ringkasanTerbuktiHabis(s *oauthpkg.KuotaSummary, sekarang time.Time) bool {
	if s == nil {
		return false
	}
	adaBucket := false
	for _, grup := range s.Grup {
		for _, b := range grup.Bucket {
			if b.Disabled {
				continue
			}
			adaBucket = true
			// Fraksi tidak diketahui (nil) atau masih bersisa:
			// akun tidak terbukti habis.
			if b.RemainingFraction == nil || *b.RemainingFraction > 0 {
				return false
			}
			reset, err := uraiWaktuResetKuota(b.ResetTime)
			if err != nil || !reset.After(sekarang) {
				return false
			}
		}
	}
	// Ringkasan kosong — atau hanya memuat bucket disabled — tidak
	// membuktikan apa pun: tidak ada satu pun bucket aktif yang bisa
	// dinilai habis.
	return adaBucket
}

// uraiWaktuResetKuota mengurai ResetTime upstream. Bentuk yang dikenal
// adalah RFC 3339 (dengan/tanpa pecahan detik); bentuk lain apa pun
// adalah "tidak terurai" dan menggugurkan bukti habis.
func uraiWaktuResetKuota(s string) (time.Time, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, errors.New("reset time kosong")
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if t, err := time.Parse(layout, s); err == nil {
			return t, nil
		}
	}
	return time.Time{}, fmt.Errorf("reset time %q tidak terurai sebagai RFC 3339", s)
}
