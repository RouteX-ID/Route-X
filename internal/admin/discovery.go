package admin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// modelLifecycle adalah metadata siklus hidup model SEBAGAIMANA disediakan
// respons discovery upstream (B-089). Hanya field yang benar-benar dikirim
// upstream yang diisi — gateway tidak menebak status untuk vendor yang
// tidak menyediakannya.
type modelLifecycle struct {
	Status           string
	ShutdownDate     string
	ReplacementModel string
}

// ada melaporkan apakah upstream menyediakan metadata lifecycle apa pun.
func (l *modelLifecycle) ada() bool {
	return l != nil && (l.Status != "" || l.ShutdownDate != "" || l.ReplacementModel != "")
}

// usang melaporkan apakah metadata ini menandai model sebagai usang /
// terjadwal mati: status yang dikenal sebagai penanda akhir masa, atau
// adanya tanggal shutdown. Model usang TIDAK dinonaktifkan otomatis —
// deprecated_at dan metadata adalah peringatan untuk operator, dan
// gateway tetap melayaninya (keputusan eksplisit B-089; menonaktifkan
// adalah keputusan operator, bukan tebakan gateway).
func (l *modelLifecycle) usang() bool {
	if l == nil {
		return false
	}
	if l.ShutdownDate != "" {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(l.Status)) {
	case "deprecated", "shutdown", "sunset", "retired", "decommissioned", "end_of_life", "eol":
		return true
	}
	return false
}

// aktif melaporkan apakah metadata ini secara eksplisit menyatakan model
// MASIH hidup: metadata benar-benar disediakan upstream dan tidak
// menandai usang. Dipakai memulihkan deprecated_at yang terlanjur
// terpasang (B-207) — hanya bukti positif dari upstream yang boleh
// membersihkannya. Ketiadaan lifecycle BUKAN bukti apa pun: vendor yang
// tidak mengirim lifecycle tidak menyimpulkan modelnya hidup atau mati.
func (l *modelLifecycle) aktif() bool {
	return l.ada() && !l.usang()
}

// modelDiscovery adalah satu model hasil discovery beserta bukti upstream
// yang menyertainya: lifecycle (bila disediakan) dan kapabilitas yang
// DITURUNKAN DARI BUKTI respons (bukan tebakan nama — B-116 butir 9).
// Capabilities nil berarti upstream tidak menyediakan bukti kapabilitas.
type modelDiscovery struct {
	ID           string
	DisplayName  string
	Lifecycle    *modelLifecycle
	Capabilities []string
}

// metadataSyncModel menggabungkan metadata lifecycle + asal kapabilitas ke
// metadata model yang sudah ada, TANPA menghapus kunci lain milik operator.
// existing yang rusak/tidak terurai diperlakukan sebagai objek kosong —
// data lifecycle dari upstream tidak boleh hilang gara-gara metadata lama.
func metadataSyncModel(existing []byte, lc *modelLifecycle, capsSource string) []byte {
	obj := map[string]any{}
	if len(existing) > 0 {
		_ = json.Unmarshal(existing, &obj)
		if obj == nil {
			obj = map[string]any{}
		}
	}
	if lc != nil && lc.ada() {
		obj["lifecycle_source"] = "upstream_discovery"
		if lc.Status != "" {
			obj["lifecycle_status"] = lc.Status
		}
		if lc.ShutdownDate != "" {
			obj["lifecycle_shutdown_date"] = lc.ShutdownDate
		}
		if lc.ReplacementModel != "" {
			obj["lifecycle_replacement_model"] = lc.ReplacementModel
		}
	}
	if capsSource != "" {
		obj["capabilities_source"] = capsSource
	}
	out, err := json.Marshal(obj)
	if err != nil {
		return existing
	}
	return out
}

type openAIModelDiscoveryItem struct {
	ID string `json:"id"`
	// Field lifecycle gaya Intern-AI / OpenAI-compatible (B-089): tidak
	// semua vendor mengirimnya; yang tidak mengirim membiarkannya kosong
	// dan gateway tidak mengarangnya.
	Status           string `json:"status"`
	ShutdownDate     string `json:"shutdown_date"`
	ReplacementModel string `json:"replacement_model"`
}

type openAIModelDiscoveryResponse struct {
	Data []openAIModelDiscoveryItem `json:"data"`
	// Paginasi kursor gaya Anthropic (B-206): has_more/last_id hanya
	// dikirim dialek yang memang berkursor; vendor OpenAI-compatible
	// polos membiarkannya kosong dan gateway tidak mengarangnya.
	HasMore bool   `json:"has_more"`
	LastID  string `json:"last_id"`
}

type ollamaModelDiscoveryItem struct {
	Name  string `json:"name"`
	Model string `json:"model"`
}

type ollamaModelDiscoveryResponse struct {
	Models []ollamaModelDiscoveryItem `json:"models"`
}

type googleModelItem struct {
	Name string `json:"name"`
	// DisplayName dibaca kedua cabang Google sejak B-1386 (sebelumnya
	// terurai tetapi tak pernah dipakai — model Google selalu lahir
	// display_name = model_id, dan jalur pemulihan nama B-157 tak
	// pernah bisa pulih di jalur ini).
	DisplayName string `json:"displayName"`
	// SupportedGenerationMethods adalah bukti kapabilitas dari API Google
	// sendiri (B-116 butir 9): "generateContent" → text, "embedContent" →
	// embeddings. Kosong berarti upstream tidak menyatakannya.
	SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
}

// kapabilitasGoogle menurunkan kapabilitas kanonik dari metode generasi
// yang dinyatakan API Google untuk model ini. Metode lain (countTokens,
// predict, dst.) tidak punya padanan kapabilitas di skema Route-X dan
// sengaja tidak dipetakan.
func kapabilitasGoogle(methods []string) []string {
	var caps []string
	for _, m := range methods {
		switch m {
		case "generateContent":
			if !slices.Contains(caps, upstream.CapText) {
				caps = append(caps, upstream.CapText)
			}
		case "embedContent", "batchEmbedContents":
			if !slices.Contains(caps, upstream.CapEmbeddings) {
				caps = append(caps, upstream.CapEmbeddings)
			}
		}
	}
	return caps
}

type googleModelDiscoveryResponse struct {
	Models []googleModelItem `json:"models"`
	// NextPageToken adalah kursor paginasi Gemini (B-206); kosong
	// berarti halaman terakhir.
	NextPageToken string `json:"nextPageToken"`
}

// maksPesanGalatDiscovery membatasi panjang error.message upstream
// yang dicatat agar satu penolakan tidak membanjiri log.
const maksPesanGalatDiscovery = 512

// pesanGalatDiscovery mengekstrak field error.message dari body
// galat upstream dan menyaring kredensial yang dikirim sebelum
// hasilnya dicatat (B-1246) — pola yang sama dengan KuotaHTTPError
// di internal/oauth/kuota.go (B-268): hanya field message yang
// diambil, body mentah tidak diteruskan, dan setiap kemunculan
// kredensial diganti penanda saring. Hasil kosong berarti tidak
// ada pesan yang bisa dipertanggungjawabkan untuk dicatat.
func pesanGalatDiscovery(body []byte, kredensial string) string {
	var errBody struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(body, &errBody) != nil {
		return ""
	}
	pesan := strings.TrimSpace(errBody.Error.Message)
	if pesan == "" {
		return ""
	}
	if kredensial != "" {
		pesan = strings.ReplaceAll(pesan, "Bearer "+kredensial, "Bearer [REDACTED]")
		pesan = strings.ReplaceAll(pesan, kredensial, "[REDACTED]")
	}
	if r := []rune(pesan); len(r) > maksPesanGalatDiscovery {
		pesan = string(r[:maksPesanGalatDiscovery])
	}
	return pesan
}

// egressSync menyelesaikan URL egress untuk jalur sinkronisasi model
// (B-205) dengan urutan yang sama seperti pabrik adapter gateway:
// pool milik provider, ditimpa pool khusus kredensial aktif bila ada.
//
// Provider tanpa pool menghasilkan Secret kosong — koneksi langsung
// memang konfigurasinya. Sebaliknya pool yang DINYATAKAN tetapi tidak
// bisa dimuat (tidak ada, nonaktif, atau gagal dekripsi) adalah error:
// meneruskan discovery tanpa proxy akan mengeluarkan kredensial dari
// IP server melewati kebijakan egress operator — pola yang ditolak
// keras jalur refresh OAuth dengan gagal-keras (V-EO-21), dan di sini
// pemanggil mengubahnya menjadi kegagalan sync yang eksplisit.
func (h *Handlers) egressSync(ctx context.Context, p *upstream.Provider, activeCred *upstream.ActiveCredential) (security.Secret, error) {
	poolID := ""
	if p.EgressPoolID != nil {
		poolID = *p.EgressPoolID
	}
	if activeCred != nil && activeCred.EgressPoolID != nil && *activeCred.EgressPoolID != "" {
		poolID = *activeCred.EgressPoolID
	}
	if poolID == "" {
		return "", nil
	}
	if h.egressRepo == nil {
		return "", errors.New("provider memakai egress pool tetapi repo egress tidak tersedia")
	}
	return h.egressRepo.ProxyURL(ctx, poolID)
}

// projectCodeAssistSync menyelesaikan project Code Assist untuk jalur
// sinkronisasi model admin (B-157).
//
// Nilai tersimpan pada sesi OAuth kredensial aktif dikembalikan apa adanya;
// sesi yang project-nya kosong diselesaikan SEKALI lewat loadCodeAssist
// memakai access token yang sama dengan yang dipakai discovery, lalu
// disimpan pada sesi (backfill malas — sesi yang login sebelum fitur ini
// ada sembuh tanpa login ulang). Setiap kegagalan menghasilkan "" dan sync
// berlanjut generik dengan body kosong seperti perilaku lama; kegagalannya
// tercatat, project tidak pernah dikarang.
func (h *Handlers) projectCodeAssistSync(ctx context.Context, p *upstream.Provider, activeCred *upstream.ActiveCredential, apiKey string) string {
	if h.oauthRepo == nil || activeCred == nil {
		return ""
	}
	meta, err := h.oauthRepo.GetSessionByCredentialID(ctx, activeCred.ID)
	if err != nil {
		if !errors.Is(err, repo.ErrNotFound) {
			h.logger.WarnContext(ctx, "gagal memuat sesi oauth untuk resolusi project code assist",
				"provider_id", p.ID, "error", err)
		}
		return ""
	}
	if !meta.Enabled {
		return ""
	}
	if meta.CodeAssistProject != nil && *meta.CodeAssistProject != "" {
		return *meta.CodeAssistProject
	}
	if h.oauthClient == nil || apiKey == "" {
		return ""
	}
	// Egress sesi dihormati persis seperti jalur factory (B-205): sesi
	// yang mematok egress pool memanggil loadCodeAssist LEWAT pool itu.
	// Pool yang tidak bisa dimuat berarti panggilan DILEWATI — memanggil
	// tanpa proxy mengeluarkan access token dari IP server melewati
	// kebijakan egress sesi; sync berlanjut tanpa project seperti
	// kegagalan resolusi lain di fungsi ini.
	var proxyURL security.Secret
	if meta.EgressPoolID != nil && *meta.EgressPoolID != "" {
		if h.egressRepo == nil {
			h.logger.WarnContext(ctx, "sesi memakai egress pool tetapi repo egress tidak tersedia; resolusi project saat sync dilewati",
				"provider_id", p.ID)
			return ""
		}
		px, perr := h.egressRepo.ProxyURL(ctx, *meta.EgressPoolID)
		if perr != nil {
			h.logger.WarnContext(ctx, "gagal memuat egress sesi untuk loadCodeAssist saat sync; resolusi project dilewati",
				"provider_id", p.ID, "error", perr)
			return ""
		}
		proxyURL = px
	}
	project, err := h.oauthClient.LoadCodeAssistProject(ctx, apiKey, proxyURL)
	if err != nil {
		h.logger.WarnContext(ctx, "loadCodeAssist gagal saat sinkronisasi model; sync berlanjut tanpa project",
			"provider_id", p.ID, "error", err)
		return ""
	}
	if project == "" {
		return ""
	}
	if err := h.oauthRepo.UpdateCodeAssistProject(ctx, meta.ID, project); err != nil {
		h.logger.WarnContext(ctx, "gagal menyimpan project code assist hasil resolusi sync",
			"provider_id", p.ID, "error", err)
	} else {
		// B-438: backfill project mengubah konteks layan sesi,
		// tetapi project tidak masuk kunci response cache — siram
		// cache respons seperti jalur exchange (yang menyiram
		// lewat handler-nya) dan jalur factory (callback worker).
		h.kosongkanCacheRespons(ctx)
	}
	return project
}

// syncProviderModels menarik katalog model langsung dari discovery endpoint upstream
// (/v1/models, /api/tags untuk Ollama, atau v1beta/models untuk Google Gemini) dan mendaftarkannya ke database secara idempoten.
func (h *Handlers) syncProviderModels(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// 1. Otorisasi akses provider (termasuk proteksi multi-tenant BYOK)
	p, err := h.authorizeProviderAccess(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "provider")
		return
	}

	// 2. Validasi base_url tersimpan SEBELUM kredensial apa pun disiapkan:
	// sync mengirim kunci provider ke URL ini, dan versi lama tidak pernah
	// memvalidasinya — kunci melintas via HTTP polos ke URL yang tidak
	// pernah diperiksa bentuknya (audit3 V-EO-09). Kebijakannya sama dengan
	// jalur inferensi: BYOK paling ketat, operator mengikuti factory.
	ssrfPolicy := security.DefaultSSRFPolicy()
	if !p.IsBYOK && h.factory != nil {
		ssrfPolicy = h.factory.SSRFPolicy()
	}
	if err := security.ValidateBaseURL(p.BaseURL, ssrfPolicy); err != nil {
		httpx.BadRequest(w, r, "invalid_base_url", "base_url provider ditolak: "+err.Error())
		return
	}

	// 3. Ambil kredensial aktif jika ada dan dekripsi API key.
	//
	// Kegagalan mengambil kredensial TIDAK lagi ditelan (B-118): versi lama
	// meneruskan discovery TANPA API key pada setiap kegagalan Active —
	// termasuk keadaan "provider punya kredensial tetapi tidak satu pun
	// aktif", pola senyap yang sama dengan akar B-103 di jalur request.
	// Operator lalu melihat sync berjalan (atau hasil katalog publik) tanpa
	// tahu kredensialnya tidak dipakai. Kini keadaannya dibedakan persis
	// seperti pabrik adapter gateway (factory B-103):
	//   - punya kredensial, tak satu pun aktif → sync GAGAL eksplisit 409;
	//   - tidak pernah punya kredensial sama sekali → mode lokal tanpa
	//     key memang sah (Ollama/vLLM/LM Studio tanpa autentikasi);
	//   - kegagalan baca lain (dekripsi, database) → gagal eksplisit 500,
	//     bukan discovery tanpa key yang menyamar sebagai sukses.
	var apiKey string
	activeCred, credErr := h.credentialRepo.Active(ctx, p.ID)
	switch {
	case credErr == nil && activeCred != nil:
		apiKey = activeCred.Secret.Reveal()
	case credErr != nil && errors.Is(credErr, repo.ErrNotFound):
		ada, herr := h.credentialRepo.HasCredentials(ctx, p.ID)
		if herr != nil {
			h.gagalInternal(w, r, "keberadaan kredensial provider tidak bisa diperiksa untuk sinkronisasi model", herr)
			return
		}
		if ada {
			httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "provider_credentials_inactive",
				fmt.Sprintf("provider %q punya kredensial tetapi tidak satu pun aktif "+
					"(semua dinonaktifkan atau kedaluwarsa); sinkronisasi model tidak diteruskan tanpa kredensial", p.Name))
			return
		}
		// Tidak pernah punya kredensial: mode lokal tanpa API key.
	case credErr != nil:
		h.gagalInternal(w, r, "kredensial provider tidak bisa diambil untuk sinkronisasi model", credErr)
		return
	}

	// 4. Selesaikan egress provider SEBELUM klien discovery dibuat
	// (B-205): pool provider yang dipatok WAJIB dipakai jalur sync —
	// mengabaikannya mengeluarkan kredensial dari IP server melewati
	// kebijakan egress operator, dan provider yang hanya terjangkau
	// lewat pool sync-nya pasti gagal. Kegagalan memuat pool adalah
	// kegagalan eksplisit, bukan alasan jatuh ke koneksi langsung.
	proxyURL, err := h.egressSync(ctx, p, activeCred)
	if err != nil {
		h.gagalInternal(w, r, "egress provider tidak bisa diselesaikan untuk sinkronisasi model", err)
		return
	}

	// 5. Siapkan HTTP client dengan kebijakan SSRF wajib

	httpClient, err := providers.NewHTTPClient(providers.ClientConfig{
		Timeout:             15 * time.Second,
		SSRFPolicy:          ssrfPolicy,
		ProxyURL:            proxyURL,
		MaxIdleConnsPerHost: 2,
	}, false)
	if err != nil {
		h.gagalInternal(w, r, "gagal membuat klien HTTP discovery model", err)
		return
	}

	// 6. Susun discovery URL berdasarkan dialek provider
	var discoveryURL string
	var isiBody string
	method := http.MethodGet
	lowerKind := strings.ToLower(p.Kind)
	lowerName := strings.ToLower(p.Name)
	trimmedBase := strings.TrimRight(p.BaseURL, "/")
	isAntigravity := strings.Contains(trimmedBase, "cloudcode-pa.googleapis.com") || strings.Contains(lowerName, "antigravity")
	isGoogle := lowerKind == "google" || strings.Contains(trimmedBase, "generativelanguage.googleapis.com")

	if isAntigravity {
		method = http.MethodPost
		discoveryURL = trimmedBase + "/v1internal:fetchAvailableModels"
		if !strings.HasPrefix(discoveryURL, "http") {
			discoveryURL = "https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels"
		}
		// Project Code Assist (B-157): daftar model upstream bersifat
		// project-scoped — tanpa project, jawabannya hanya himpunan
		// generik dan model tergating-project tidak pernah terlihat.
		// Project diselesaikan dari sesi OAuth kredensial aktif (tersimpan
		// atau backfill sekali lewat loadCodeAssist); kegagalan resolusi
		// membiarkan body kosong seperti perilaku lama.
		isiBody = "{}"
		if project := h.projectCodeAssistSync(ctx, p, activeCred, apiKey); project != "" {
			if b, merr := json.Marshal(map[string]string{"project": project}); merr == nil {
				isiBody = string(b)
			}
		}
	} else if isGoogle {
		// URL discovery Google diturunkan dari base URL provider
		// (B-206): versi lama mengeraskan host
		// generativelanguage.googleapis.com sehingga provider Google
		// ber-base-URL kustom malah mengirim kuncinya ke host resmi.
		// Bentuk jalurnya sama dengan adapter google ("/v1beta/models"
		// di atas base URL terkonfigurasi).
		discoveryURL = trimmedBase + "/v1beta/models"
	} else if lowerKind == "ollama" || strings.Contains(lowerName, "ollama") {
		discoveryURL = trimmedBase + "/api/tags"
	} else if strings.HasSuffix(trimmedBase, "/v1") {
		discoveryURL = trimmedBase + "/models"
	} else {
		discoveryURL = trimmedBase + "/v1/models"
	}

	// buatReq menyusun permintaan discovery untuk satu URL halaman;
	// header dan autentikasi identik di setiap halaman.
	buatReq := func(urlHalaman string) (*http.Request, error) {
		var body io.Reader
		if isiBody != "" {
			body = strings.NewReader(isiBody)
		}
		rq, err := http.NewRequestWithContext(ctx, method, urlHalaman, body)
		if err != nil {
			return nil, err
		}
		rq.Header.Set("Accept", "application/json")
		if isAntigravity {
			// User-Agent hub adalah penentu katalog fetchAvailableModels
			// (B-157 tahap 4): nilai lain menerima himpunan generik.
			rq.Header.Set("User-Agent", providers.AntigravityHubUserAgent)
			rq.Header.Set("Content-Type", "application/json")
		} else {
			rq.Header.Set("User-Agent", "Route-X-Discovery/1.0")
		}
		if apiKey != "" {
			if isAntigravity || strings.HasPrefix(apiKey, "ya29.") || strings.HasPrefix(apiKey, "Bearer ") {
				rq.Header.Set("Authorization", "Bearer "+strings.TrimPrefix(apiKey, "Bearer "))
			} else if lowerKind == "anthropic" {
				rq.Header.Set("x-api-key", apiKey)
				rq.Header.Set("anthropic-version", "2023-06-01")
			} else if lowerKind == "google" || strings.Contains(trimmedBase, "googleapis.com") {
				rq.Header.Set("x-goog-api-key", apiKey)
			} else {
				rq.Header.Set("Authorization", "Bearer "+apiKey)
			}
		}
		return rq, nil
	}

	// ditemukan HANYA boleh memuat model beserta bukti upstreamnya
	// (lifecycle dan kapabilitas terbukti) dari respons yang benar-benar
	// diterima. Kegagalan discovery adalah kegagalan sync dan dilaporkan
	// apa adanya: menutupinya dengan katalog terkurasi membuat upstream
	// 401/5xx/tak terjangkau tampak seperti discovery berhasil dan
	// memasang model karangan sebagai model aktif provider (B-204).
	var ditemukan []modelDiscovery

	// Paginasi discovery (B-206): tanpa parameter ukuran halaman,
	// katalog Anthropic berhenti di ±20 model bawaan dan Google di
	// ±50 — terpotong senyap di tengah pesan sukses. Ukuran maksimum
	// dialek diminta sejak halaman pertama (persis adapter:
	// limit=1000 / pageSize=1000) dan kursor/token diikuti sampai
	// upstream menyatakan habis. Batas jumlah halaman menjaga sync
	// dari upstream yang tokennya tidak pernah habis; melewatinya
	// adalah kegagalan eksplisit, bukan pemotongan senyap berikutnya.
	// Pengecualian Antigravity (B-1245): provider ini beridentitas
	// ganda (kind google + host cloudcode-pa), tetapi method
	// v1internal fetchAvailableModels TIDAK menerima parameter
	// query apa pun — frontend Google menolak pageSize dengan 400.
	// Katalognya kembali utuh dalam satu respons dan tidak
	// berhalaman, jadi cabang Google di bawah mengecualikannya,
	// persis cabang penguraian respons.
	const maksHalamanDiscovery = 100
	kursor := ""
	for halaman := 1; ; halaman++ {
		urlHalaman := discoveryURL
		q := url.Values{}
		switch {
		case isGoogle && !isAntigravity:
			q.Set("pageSize", "1000")
			if kursor != "" {
				q.Set("pageToken", kursor)
			}
		case lowerKind == "anthropic":
			q.Set("limit", "1000")
			if kursor != "" {
				q.Set("after_id", kursor)
			}
		case kursor != "":
			q.Set("after_id", kursor)
		}
		if len(q) > 0 {
			urlHalaman += "?" + q.Encode()
		}

		req, err := buatReq(urlHalaman)
		if err != nil {
			// err adalah *url.Error yang memuat URL tersimpan apa adanya;
			// yang diterima klien hanya pernyataan bahwa URL-nya tidak sah.
			h.logger.WarnContext(ctx, "URL discovery provider tidak sah", "provider_id", p.ID, "error", err)
			httpx.BadRequest(w, r, "invalid_url", "base_url provider tidak membentuk URL discovery yang sah")
			return
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			h.logger.WarnContext(ctx, "panggilan discovery model gagal", "error", webhooks.SanitizeErrorMessage(err.Error()))
			httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, "upstream_unreachable", "Gagal menghubungi endpoint discovery provider")
			return
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			mentah, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
			resp.Body.Close()
			// Diagnosabilitas (B-1246): error.message upstream
			// dicatat SESUDAH disaring dari kredensial yang
			// dikirim — pola KuotaHTTPError di
			// internal/oauth/kuota.go. Body mentah tidak pernah
			// dicatat, dan pesan ke klien tidak berubah.
			attrs := []any{"status", resp.StatusCode}
			if pesan := pesanGalatDiscovery(mentah, apiKey); pesan != "" {
				attrs = append(attrs, "pesan_upstream", pesan)
			}
			h.logger.WarnContext(ctx, "upstream mengembalikan status non-2xx saat discovery model", attrs...)
			httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, "upstream_error", fmt.Sprintf("Upstream mengembalikan status %d", resp.StatusCode))
			return
		}
		bodyBytes, readErr := io.ReadAll(io.LimitReader(resp.Body, 5<<20)) // 5MB limit
		resp.Body.Close()
		if readErr != nil {
			h.logger.ErrorContext(ctx, "gagal membaca respons discovery", "error", readErr)
			httpx.InternalError(w, r)
			return
		}

		// 7. Ekstraksi model IDs
		var oaiResp openAIModelDiscoveryResponse
		var ollamaResp ollamaModelDiscoveryResponse
		var googleResp googleModelDiscoveryResponse

		// Provider yang memang berdialek Google diurai dengan struct
		// Google-nya sendiri SEBELUM rantai tebak-bentuk di bawah:
		// bentuk {"models":[{"name":...}]} juga cocok dengan bentuk
		// Ollama, dan urutan lama menyerap respons Gemini sebagai
		// Ollama — awalan "models/" tidak dilepas dan nextPageToken
		// tidak pernah terbaca (paginasi Google mati sebelum mulai).
		googleTerurai := false
		if isGoogle && !isAntigravity && json.Unmarshal(bodyBytes, &googleResp) == nil && len(googleResp.Models) > 0 {
			googleTerurai = true
			for _, item := range googleResp.Models {
				name := strings.TrimSpace(item.Name)
				name = strings.TrimPrefix(name, "models/")
				if name != "" {
					ditemukan = append(ditemukan, modelDiscovery{
						ID:           name,
						DisplayName:  strings.TrimSpace(item.DisplayName),
						Capabilities: kapabilitasGoogle(item.SupportedGenerationMethods),
					})
				}
			}
		}

		var antigravityResp struct {
			Models          map[string]json.RawMessage `json:"models"`
			AgentModelSorts []struct {
				Groups []struct {
					ModelIDs []string `json:"modelIds"`
				} `json:"groups"`
			} `json:"agentModelSorts"`
			CommandModelIds []string            `json:"commandModelIds"`
			TieredModelIds  map[string][]string `json:"tieredModelIds"`
		}

		if isAntigravity && json.Unmarshal(bodyBytes, &antigravityResp) == nil && (len(antigravityResp.Models) > 0 || len(antigravityResp.AgentModelSorts) > 0) {
			// Bentuk respons Antigravity yang teramati tidak menyediakan
			// metadata lifecycle/kapabilitas per model yang bisa
			// dipertanggungjawabkan — yang diambil ID-nya (B-089),
			// ditambah displayName sebagai bukti nama tampilan sejak
			// B-157. Nilai per model diurai longgar (RawMessage):
			// satu nilai berbentuk tak dikenal tidak boleh menggagalkan
			// pengambilan ID seluruh katalog.
			for id, mentah := range antigravityResp.Models {
				d := modelDiscovery{ID: id}
				var info struct {
					DisplayName string `json:"displayName"`
				}
				if json.Unmarshal(mentah, &info) == nil {
					d.DisplayName = strings.TrimSpace(info.DisplayName)
				}
				ditemukan = append(ditemukan, d)
			}
			for _, sort := range antigravityResp.AgentModelSorts {
				for _, g := range sort.Groups {
					for _, id := range g.ModelIDs {
						ditemukan = append(ditemukan, modelDiscovery{ID: id})
					}
				}
			}
			for _, id := range antigravityResp.CommandModelIds {
				ditemukan = append(ditemukan, modelDiscovery{ID: id})
			}
			for _, list := range antigravityResp.TieredModelIds {
				for _, id := range list {
					ditemukan = append(ditemukan, modelDiscovery{ID: id})
				}
			}
		} else if !googleTerurai && json.Unmarshal(bodyBytes, &oaiResp) == nil && len(oaiResp.Data) > 0 {
			for _, item := range oaiResp.Data {
				if trimmed := strings.TrimSpace(item.ID); trimmed != "" {
					d := modelDiscovery{ID: trimmed}
					// Metadata lifecycle hanya ada bila vendor memang
					// mengirimnya (Intern-AI: status/shutdown_date/
					// replacement_model). Vendor OpenAI-compatible lain
					// yang tidak mengirim field ini membiarkan Lifecycle
					// nil — tidak dikarang (B-089).
					lc := &modelLifecycle{
						Status:           strings.TrimSpace(item.Status),
						ShutdownDate:     strings.TrimSpace(item.ShutdownDate),
						ReplacementModel: strings.TrimSpace(item.ReplacementModel),
					}
					if lc.ada() {
						d.Lifecycle = lc
					}
					ditemukan = append(ditemukan, d)
				}
			}
		} else if !googleTerurai && json.Unmarshal(bodyBytes, &ollamaResp) == nil && len(ollamaResp.Models) > 0 {
			// /api/tags Ollama tidak menyediakan lifecycle maupun
			// kapabilitas yang bisa dipertanggungjawabkan — ID saja.
			for _, item := range ollamaResp.Models {
				name := strings.TrimSpace(item.Name)
				if name == "" {
					name = strings.TrimSpace(item.Model)
				}
				if name != "" {
					ditemukan = append(ditemukan, modelDiscovery{ID: name})
				}
			}
		} else if !googleTerurai && json.Unmarshal(bodyBytes, &googleResp) == nil && len(googleResp.Models) > 0 {
			for _, item := range googleResp.Models {
				name := strings.TrimSpace(item.Name)
				name = strings.TrimPrefix(name, "models/")
				if name != "" {
					ditemukan = append(ditemukan, modelDiscovery{
						ID:           name,
						DisplayName:  strings.TrimSpace(item.DisplayName),
						Capabilities: kapabilitasGoogle(item.SupportedGenerationMethods),
					})
				}
			}
		}

		// Kursor halaman berikutnya dari respons yang baru diurai;
		// hanya dialek berkursor yang mengisinya.
		kursorBerikut := ""
		if oaiResp.HasMore && oaiResp.LastID != "" {
			kursorBerikut = oaiResp.LastID
		}
		if googleResp.NextPageToken != "" {
			kursorBerikut = googleResp.NextPageToken
		}
		if kursorBerikut == "" {
			break
		}
		if halaman >= maksHalamanDiscovery {
			h.logger.WarnContext(ctx, "paginasi discovery upstream tidak berhenti", "provider_id", p.ID, "halaman", halaman)
			httpx.WriteError(w, r, http.StatusBadGateway, httpx.ErrTypeAPI, "upstream_error", "Paginasi discovery upstream tidak berhenti; sinkronisasi dibatalkan agar katalog tidak terpasang sebagian")
			return
		}
		kursor = kursorBerikut
	}

	if len(ditemukan) == 0 {
		httpx.BadRequest(w, r, "no_models_found", "Tidak ada model yang ditemukan dalam respons upstream.")
		return
	}

	// Urutkan + dedup menurut ID; duplikat menggabungkan bukti pertama yang
	// tersedia (lifecycle/kapabilitas tidak saling menimpa dengan kekosongan).
	slices.SortFunc(ditemukan, func(a, b modelDiscovery) int { return strings.Compare(a.ID, b.ID) })
	unik := ditemukan[:0]
	for _, d := range ditemukan {
		if len(unik) > 0 && unik[len(unik)-1].ID == d.ID {
			if unik[len(unik)-1].Lifecycle == nil {
				unik[len(unik)-1].Lifecycle = d.Lifecycle
			}
			if len(unik[len(unik)-1].Capabilities) == 0 {
				unik[len(unik)-1].Capabilities = d.Capabilities
			}
			if unik[len(unik)-1].DisplayName == "" {
				unik[len(unik)-1].DisplayName = d.DisplayName
			}
			continue
		}
		unik = append(unik, d)
	}
	ditemukan = unik

	// 8. Simpan model dan pemetaan ke database secara idempoten.
	// Kegagalan per-model DIKUMPULKAN dan dicatat (audit F5): versi lama
	// menelan semuanya lalu menjawab "Berhasil menyinkronkan 0 model"
	// dengan status 200 walau yang gagal adalah penyimpanan lokal.
	var syncedModels []string
	var gagal []string
	for _, d := range ditemukan {
		mid := d.ID
		// Pastikan model kanonik ada
		m, err := h.modelRepo.GetByModelID(ctx, mid)
		if err != nil && !errors.Is(err, repo.ErrNotFound) {
			h.logger.WarnContext(ctx, "sinkronisasi model: gagal membaca model", "model_id", mid, "error", err)
			gagal = append(gagal, mid)
			continue
		}
		if errors.Is(err, repo.ErrNotFound) {
			// Kapabilitas model BARU diturunkan dari bukti upstream bila
			// ada (B-116 butir 9); tanpa bukti, bawaan {text} dipertahankan
			// TETAPI ditandai di metadata sebagai belum terverifikasi,
			// supaya operator tahu angka itu bukan pernyataan upstream —
			// model embeddings tanpa bukti tidak lagi tertolak diam-diam
			// tanpa penanda apa pun.
			caps := d.Capabilities
			capsSource := "upstream_discovery"
			if len(caps) == 0 {
				caps = []string{upstream.CapText}
				capsSource = "default_unverified"
			}
			// Nama tampilan dari bukti upstream bila ada (B-157); tanpa
			// bukti, nama = ID seperti sebelumnya — tidak dikarang.
			displayName := d.DisplayName
			if displayName == "" {
				displayName = mid
			}
			params := upstream.CreateModelParams{
				ModelID:      mid,
				DisplayName:  displayName,
				Capabilities: caps,
				Metadata:     metadataSyncModel(nil, d.Lifecycle, capsSource),
			}
			if d.Lifecycle.usang() {
				now := time.Now().UTC()
				params.DeprecatedAt = &now
			}
			m, err = h.modelRepo.Create(ctx, params)
			if err != nil {
				// Bila balapan konkurensi, coba baca ulang
				m, _ = h.modelRepo.GetByModelID(ctx, mid)
			}
		} else if err == nil && (d.Lifecycle.ada() || (d.DisplayName != "" && m.DisplayName == m.ModelID)) {
			// Model yang sudah ada: lifecycle upstream DIPERTAHANKAN ke
			// metadata (dan deprecated_at bila menandai usang) tanpa
			// menyentuh kapabilitas/nama yang mungkin sudah diatur
			// operator (B-089). Satu pengecualian nama sejak B-157: nama
			// yang MASIH berupa ID mentah (belum pernah disentuh operator)
			// diisi displayName upstream bila upstream kini
			// menyediakannya — nama yang sudah diatur operator tidak
			// pernah ditimpa. Kegagalan pembaruan ini dicatat sebagai
			// gagal per-model, bukan ditelan.
			params := upstream.UpdateModelParams{
				Metadata: metadataSyncModel(m.Metadata, d.Lifecycle, ""),
			}
			if d.Lifecycle.usang() && m.DeprecatedAt == nil {
				params.DeprecatedAt = upstream.Set(time.Now().UTC())
			}
			if d.Lifecycle.aktif() && m.DeprecatedAt != nil {
				// B-207: upstream kini menyatakan model ini hidup lagi —
				// deprecated_at dari sync sebelumnya dibersihkan.
				// Sebelumnya branch ini hanya bisa memasang, tidak
				// pernah membersihkan, sehingga model yang pulih
				// tercatat usang selamanya (asimetri tulis-vs-pakai).
				params.DeprecatedAt = upstream.Clear[time.Time]()
			}
			if d.DisplayName != "" && m.DisplayName == m.ModelID {
				params.DisplayName = &d.DisplayName
			}
			if updated, uerr := h.modelRepo.Update(ctx, m.ID, params); uerr == nil {
				m = updated
			} else {
				h.logger.WarnContext(ctx, "sinkronisasi model: gagal menyimpan metadata lifecycle", "model_id", mid, "error", uerr)
				gagal = append(gagal, mid)
				continue
			}
		}
		if m == nil {
			h.logger.WarnContext(ctx, "sinkronisasi model: model tidak tersimpan", "model_id", mid)
			gagal = append(gagal, mid)
			continue
		}

		// Pasang pemetaan provider_models
		_, attachErr := h.modelRepo.AttachProvider(ctx, upstream.AttachProviderParams{
			ModelID:           m.ID,
			ProviderID:        p.ID,
			UpstreamModelName: mid,
		})
		if attachErr == nil || errors.Is(attachErr, repo.ErrConflict) {
			syncedModels = append(syncedModels, mid)
		} else {
			h.logger.WarnContext(ctx, "sinkronisasi model: gagal memasang pemetaan provider", "model_id", mid, "error", attachErr)
			gagal = append(gagal, mid)
		}
	}

	if len(syncedModels) == 0 && len(gagal) > 0 {
		h.logger.ErrorContext(ctx, "sinkronisasi model gagal total", "provider_id", id, "gagal", len(gagal))
		httpx.InternalError(w, r)
		return
	}

	// B-207: model yang terpasang ke provider ini tetapi TIDAK lagi
	// ditemukan di upstream kini DILAPORKAN ke operator — sebelumnya
	// sync hanya menambah/memutakhirkan dan kepergian model dari katalog
	// upstream tidak terlihat di mana pun (model yatim terpasang
	// selamanya). Pelaporan saja, TIDAK dilepas/dinonaktifkan:
	// deprecated ≠ auto-disable adalah keputusan B-089, dan katalog
	// upstream yang sedang tidak lengkap tidak boleh memutus rute yang
	// masih bekerja. Himpunan pembanding adalah model yang DITEMUKAN
	// (bukan yang berhasil disimpan — kegagalan simpan lokal sudah
	// dilaporkan lewat daftar gagal, bukan sebagai model basi).
	// Kegagalan membaca pemetaan hanya meniadakan laporan ini; sync
	// yang sudah berhasil tidak digagalkan karenanya.
	staleModels := []string{}
	staleTerbaca := false
	terpasang, lerr := h.modelRepo.ListProviderModels(ctx, upstream.ProviderModelFilter{ProviderID: id})
	if lerr != nil {
		h.logger.WarnContext(ctx, "sinkronisasi model: gagal membaca pemetaan untuk laporan model basi", "provider_id", id, "error", lerr)
	} else {
		staleTerbaca = true
		ditemukanSet := make(map[string]bool, len(ditemukan))
		for _, d := range ditemukan {
			ditemukanSet[d.ID] = true
		}
		for _, pm := range terpasang {
			if !ditemukanSet[pm.UpstreamModelName] {
				staleModels = append(staleModels, pm.UpstreamModelName)
			}
		}
		slices.Sort(staleModels)
	}

	detailSync := map[string]any{
		"provider_name": p.Name,
		"models_count":  len(syncedModels),
		"failed_count":  len(gagal),
	}
	if staleTerbaca {
		detailSync["stale_models"] = staleModels
		detailSync["stale_count"] = len(staleModels)
	}
	h.writeAudit(ctx, r, "sync_models", "provider", id, detailSync)

	pesan := fmt.Sprintf("Berhasil menyinkronkan %d model dari provider %s", len(syncedModels), p.DisplayName)
	if len(gagal) > 0 {
		pesan += fmt.Sprintf("; %d model gagal disimpan (lihat log server)", len(gagal))
	}
	if staleTerbaca && len(staleModels) > 0 {
		pesan += fmt.Sprintf("; %d model terpasang tidak lagi ada di upstream: %s — tidak diubah, menunggu keputusan operator",
			len(staleModels), strings.Join(staleModels, ", "))
	}
	_ = h.respond(w, r, http.StatusOK, SyncModelsResponseDTO{
		Count:       len(syncedModels),
		Models:      syncedModels,
		StaleModels: staleModels,
		FailedCount: len(gagal),
		Message:     pesan,
	})
}
