package admin

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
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
