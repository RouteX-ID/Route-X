package admin

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/seed"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

func (h *Handlers) automationRoutes(r chi.Router) {
	// Webhooks
	r.Route("/webhooks", func(wr chi.Router) {
		wr.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/", h.listWebhooks)
		wr.With(auth.RequirePermission(seed.PermWebhooksWrite)).Post("/", h.createWebhook)
		wr.With(auth.RequirePermission(seed.PermWebhooksWrite)).Post("/test-draft", h.testWebhookDraft)
		wr.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/{id}", h.getWebhook)
		wr.With(auth.RequirePermission(seed.PermWebhooksWrite)).Put("/{id}", h.updateWebhook)
		wr.With(auth.RequirePermission(seed.PermWebhooksWrite)).Delete("/{id}", h.deleteWebhook)
		wr.With(auth.RequirePermission(seed.PermWebhooksWrite)).Post("/{id}/toggle", h.toggleWebhook)
		wr.With(auth.RequirePermission(seed.PermWebhooksWrite)).Post("/{id}/test", h.testWebhookPing)

		// Riwayat pengiriman webhook
		wr.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/{id}/deliveries", h.listWebhookDeliveries)
	})

	r.With(auth.RequirePermission(seed.PermSettingsRead)).Get("/deliveries/{delivery_id}", h.getDelivery)
}

func (h *Handlers) listWebhooks(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	items, err := h.webhooksRepo.List(ctx)
	if err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	whs := make([]WebhookDTO, 0, len(items))
	for _, wh := range items {
		whs = append(whs, toWebhookDTO(wh))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[WebhookDTO]{
		Items: whs,
	})
}

func (h *Handlers) getWebhook(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	wh, err := h.webhooksRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toWebhookDTO(wh))
}

type createWebhookReq struct {
	Name       string          `json:"name"`
	Kind       string          `json:"kind"`
	Config     json.RawMessage `json:"config"`
	BotToken   string          `json:"bot_token"`
	URL        string          `json:"url"`
	Events     []string        `json:"events"`
	Secret     string          `json:"secret"`
	Enabled    *bool           `json:"enabled"`
	MaxRetries *int            `json:"max_retries"`
	TimeoutMS  *int            `json:"timeout_ms"`
}

// validasiTujuanWebhook memeriksa field tujuan (kind/config/url/token)
// untuk buat & uji-draf dan mengembalikan (kode, pesan) 400 per field —
// pola validasiEventsWebhook. Repo tetap penjaga terakhir; di sini
// operator menerima pesan yang menyebut field-nya (V-WH-03). Untuk
// telegram, URL tidak diperiksa: ia disusun backend dari token.
func validasiTujuanWebhook(kind string, config json.RawMessage, rawURL, botToken string) (string, string, bool) {
	if kind == "" {
		kind = webhooks.KindGeneric
	}
	if !webhooks.ValidKind(kind) {
		return "invalid_kind", "kind tidak dikenal; pilihan yang sah: generic, discord, telegram, slack", false
	}
	if _, err := webhooks.ValidasiConfigTujuan(kind, config); err != nil {
		return "invalid_config", err.Error(), false
	}
	switch kind {
	case webhooks.KindTelegram:
		if !webhooks.TokenBotTelegramSah(botToken) {
			return "invalid_bot_token", "bot_token telegram tidak sah; bentuknya <id numerik>:<rahasia> dari @BotFather", false
		}
	case webhooks.KindDiscord, webhooks.KindSlack:
		if err := webhooks.ValidasiURLTujuan(kind, rawURL); err != nil {
			return "invalid_url", err.Error(), false
		}
		if botToken != "" {
			return "invalid_bot_token", "bot_token hanya berlaku untuk tujuan telegram", false
		}
	case webhooks.KindGeneric:
		if botToken != "" {
			return "invalid_bot_token", "bot_token hanya berlaku untuk tujuan telegram", false
		}
	}
	return "", "", true
}

// validasiFieldWebhook memeriksa satu field masukan webhook dan mengembalikan
// (kode, pesan) siap pakai untuk 400. Validasi tinggal di handler — bukan
// hanya di CHECK constraint DB — supaya pesan menyebut field dan rentang yang
// sah (audit3 V-WH-03: sebelumnya operator hanya menerima constraint_violation
// generik, dan events kosong justru 500).
func validasiEventsWebhook(events []string) (string, string, bool) {
	if len(events) == 0 {
		return "invalid_events", "events wajib berisi minimal satu event yang dilanggani", false
	}
	for _, ev := range events {
		if !webhooks.ValidEvent(ev) {
			return "invalid_events", fmt.Sprintf("event %q tidak dikenal; pilihan yang sah: %s", ev, strings.Join(webhooks.KnownEvents, ", ")), false
		}
	}
	return "", "", true
}

func (h *Handlers) createWebhook(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createWebhookReq
	if err := decodeJSON(r, &req); err != nil {
		httpx.BadRequest(w, r, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(req.Name) == "" {
		httpx.BadRequest(w, r, "invalid_name", "nama webhook wajib diisi")
		return
	}
	kind := req.Kind
	if kind == "" {
		kind = webhooks.KindGeneric
	}
	// URL kosong diperiksa SEBELUM validasiTujuanWebhook: untuk
	// discord/slack validasi itu memanggil ValidasiURLTujuan yang
	// menolak URL kosong dengan invalid_url, sehingga pemeriksaan
	// missing_url di bawahnya menjadi kode mati (temuan Neon PR #27
	// ronde 6 butir 3). Untuk telegram pemeriksaan ini dilewati
	// (URL disusun dari token).
	if kind != webhooks.KindTelegram && strings.TrimSpace(req.URL) == "" {
		httpx.BadRequest(w, r, "missing_url", "url wajib diisi")
		return
	}
	if code, msg, ok := validasiTujuanWebhook(kind, req.Config, req.URL, req.BotToken); !ok {
		httpx.BadRequest(w, r, code, msg)
		return
	}
	if code, msg, ok := validasiEventsWebhook(req.Events); !ok {
		httpx.BadRequest(w, r, code, msg)
		return
	}
	if kind == webhooks.KindGeneric && strings.TrimSpace(req.Secret) == "" {
		// Secret kosong berarti tanda tangan HMAC berkunci kosong yang bisa
		// dipalsukan siapa pun yang tahu URL penerima (audit3 V-WH-04).
		// Untuk tujuan preset secret dibangkitkan server (lihat repo).
		httpx.BadRequest(w, r, "missing_secret", "secret wajib diisi: payload webhook selalu ditandatangani dengan secret ini")
		return
	}
	if req.MaxRetries != nil && (*req.MaxRetries < 0 || *req.MaxRetries > 20) {
		httpx.BadRequest(w, r, "invalid_max_retries", "max_retries harus antara 0 dan 20")
		return
	}
	if req.TimeoutMS != nil && (*req.TimeoutMS < 1000 || *req.TimeoutMS > 120000) {
		httpx.BadRequest(w, r, "invalid_timeout_ms", "timeout_ms harus antara 1000 dan 120000")
		return
	}

	var actorID string
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		actorID = p.User.ID
	}

	// Nilai eksplisit dihormati apa adanya — termasuk max_retries 0 ("sekali
	// kirim saja") yang versi lama telan menjadi bawaan 3, dan enabled false
	// yang versi lama abaikan sehingga webhook lahir aktif (audit3 V-WH-02).
	maxRetries := 3
	if req.MaxRetries != nil {
		maxRetries = *req.MaxRetries
	}
	timeoutMS := 10000
	if req.TimeoutMS != nil {
		timeoutMS = *req.TimeoutMS
	}
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}

	wh, err := h.webhooksRepo.Create(ctx, webhooks.CreateWebhookParams{
		Name:       strings.TrimSpace(req.Name),
		Kind:       kind,
		Config:     req.Config,
		BotToken:   req.BotToken,
		URL:        req.URL,
		Events:     req.Events,
		RawSecret:  req.Secret,
		Cipher:     h.cipher,
		Enabled:    enabled,
		MaxRetries: maxRetries,
		TimeoutMS:  timeoutMS,
		CreatedBy:  actorID,
		SSRFPolicy: h.ssrfPolicy(),
	})
	if err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	h.writeAudit(ctx, r, "create", "webhook", wh.ID, map[string]any{"name": wh.Name, "kind": wh.Kind, "url": sanitizeAuditURL(wh.URL)})
	_ = h.respond(w, r, http.StatusCreated, toWebhookDTO(wh))
}

func sanitizeAuditURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "[URL TIDAK SAH]"
	}
	u.User = nil
	u.RawQuery = ""
	u.Fragment = ""
	// B-1343: path juga bisa memuat rahasia — token bot Telegram hidup di
	// path (/bot<id>:<token>/...) dan token webhook Discord juga
	// (/api/webhooks/<id>/<token>). Dispatcher menyamarkannya secara
	// eksplisit untuk kolom error dan log (V-WH-10); metadata audit
	// bertahan selama retensi audit, jadi penyamaran yang sama berlaku
	// di sini lewat fungsi yang dipakai bersama.
	u.Path = webhooks.SamarkanPathToken(u.Path)
	u.RawPath = ""
	// B-1699: u.String() menyandikan kurung siku yang disisipkan
	// SamarkanPathToken menjadi %5B/%5D, sehingga penanda tersamar
	// tampil sebagai %5BTERSEMBUNYI%5D di kartu webhook dan metadata
	// audit. Kembalikan HANYA penanda itu ke bentuk literal — kurung
	// siku lain yang memang tersandi di URL asal tetap tersandi
	// (bukan penggantian %5B/%5D menyeluruh).
	return strings.ReplaceAll(u.String(), "%5BTERSEMBUNYI%5D", "[TERSEMBUNYI]")
}

func (h *Handlers) ssrfPolicy() security.SSRFPolicy {
	if h.factory != nil {
		return h.factory.SSRFPolicy()
	}
	return security.DefaultSSRFPolicy()
}

func (h *Handlers) updateWebhook(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	var req struct {
		Name       *string          `json:"name"`
		URL        *string          `json:"url"`
		Events     []string         `json:"events"`
		Enabled    *bool            `json:"enabled"`
		MaxRetries *int             `json:"max_retries"`
		TimeoutMS  *int             `json:"timeout_ms"`
		Secret     *string          `json:"secret"`
		Config     *json.RawMessage `json:"config"`
		BotToken   *string          `json:"bot_token"`
	}
	if err := decodeJSON(r, &req); err != nil {
		httpx.BadRequest(w, r, "invalid_json", err.Error())
		return
	}

	// Config/token bot/URL (migrasi 0032) divalidasi terhadap kind yang
	// TERSIMPAN — kind tidak bisa diubah lewat update. Baris dibaca
	// SEKALI di sini dan dipakai ulang oleh penjaga B-469 di bawah
	// (temuan Neon PR #27 ronde 5: pembacaan ganda menambah query dan
	// membuka celah snapshot berbeda pada pembaruan serentak). URL
	// ikut divalidasi di sini supaya penolakan khas tujuan (URL mentah
	// telegram, host discord/slack yang salah) menjadi 400 per field
	// di lapisan ini, bukan 500 dari error polos repo.
	var tersimpan *webhooks.Webhook
	configBerubah := false
	if req.Config != nil || req.BotToken != nil || req.URL != nil {
		var err error
		tersimpan, err = h.webhooksRepo.Get(ctx, id)
		if err != nil {
			mapRepoError(w, r, err, "webhook")
			return
		}
		if req.URL != nil {
			switch tersimpan.Kind {
			case webhooks.KindTelegram:
				httpx.BadRequest(w, r, "invalid_url", "url telegram disusun server dari token bot; ubah bot_token, bukan url")
				return
			case webhooks.KindDiscord, webhooks.KindSlack:
				if err := webhooks.ValidasiURLTujuan(tersimpan.Kind, *req.URL); err != nil {
					httpx.BadRequest(w, r, "invalid_url", err.Error())
					return
				}
			}
		}
		if req.Config != nil {
			kanonik, err := webhooks.ValidasiConfigTujuan(tersimpan.Kind, *req.Config)
			if err != nil {
				httpx.BadRequest(w, r, "invalid_config", err.Error())
				return
			}
			// Bendera audit config_changed hanya untuk perubahan
			// nyata: bandingkan bentuk kanonik terhadap tersimpan,
			// bukan sekadar kehadiran field (temuan Neon PR #27 r2).
			kanonikAda, errAda := webhooks.ValidasiConfigTujuan(tersimpan.Kind, tersimpan.Config)
			configBerubah = errAda != nil || string(kanonik) != string(kanonikAda)
		}
		if req.BotToken != nil {
			if tersimpan.Kind != webhooks.KindTelegram {
				httpx.BadRequest(w, r, "invalid_bot_token", "bot_token hanya berlaku untuk tujuan telegram")
				return
			}
			if !webhooks.TokenBotTelegramSah(*req.BotToken) {
				httpx.BadRequest(w, r, "invalid_bot_token", "bot_token telegram tidak sah; bentuknya <id numerik>:<rahasia> dari @BotFather")
				return
			}
		}
	}

	// Field yang dikirim divalidasi di sini juga (pola createWebhook):
	// pesan 400 menyebut field dan rentang yang sah, bukan CHECK DB yang buram.
	if req.Name != nil && strings.TrimSpace(*req.Name) == "" {
		httpx.BadRequest(w, r, "invalid_name", "nama webhook tidak boleh kosong")
		return
	}
	if req.Events != nil {
		if code, msg, ok := validasiEventsWebhook(req.Events); !ok {
			httpx.BadRequest(w, r, code, msg)
			return
		}
	}
	if req.MaxRetries != nil && (*req.MaxRetries < 0 || *req.MaxRetries > 20) {
		httpx.BadRequest(w, r, "invalid_max_retries", "max_retries harus antara 0 dan 20")
		return
	}
	if req.TimeoutMS != nil && (*req.TimeoutMS < 1000 || *req.TimeoutMS > 120000) {
		httpx.BadRequest(w, r, "invalid_timeout_ms", "timeout_ms harus antara 1000 dan 120000")
		return
	}

	// Rotasi secret (B-199): field secret opsional pada update. Tidak
	// disebut berarti secret TIDAK diubah — secret tidak pernah bisa
	// dikosongkan, konsisten dengan kewajiban secret non-kosong saat
	// buat (V-WH-04). Sebelumnya field ini tidak ada pada struct update
	// dan decodeJSON menolaknya sebagai field tak dikenal, sehingga
	// satu-satunya jalan merotasi secret bocor adalah hapus + buat
	// ulang (ID berubah, riwayat delivery terlepas).
	//
	// B-273: secret yang DISEBUT tetapi kosong/spasi-saja kini DITOLAK
	// 400 missing_secret, sama seperti createWebhook menolaknya.
	// Perilaku lama menelannya sebagai "tidak diubah" dan menjawab 200:
	// operator yang bermaksud merotasi (atau mengosongkan) secret tidak
	// pernah tahu niatnya tidak terjadi.
	secretBaru := ""
	rotasiSecret := false
	if req.Secret != nil {
		if strings.TrimSpace(*req.Secret) == "" {
			httpx.BadRequest(w, r, "missing_secret", "secret tidak boleh kosong; hilangkan field secret bila tidak ingin merotasinya")
			return
		}
		secretBaru = *req.Secret
		rotasiSecret = true
	}

	// B-469: field yang disebut dengan nilai yang PERSIS sama
	// dengan yang tersimpan bukan perubahan — tolak no_changes
	// sejajar params kosong. Rotasi secret selalu perubahan nyata
	// (nilainya tidak bisa dibandingkan tanpa membuka ciphertext,
	// dan menyebut field-nya adalah niat yang jelas), jadi
	// penjaga ini hanya berjalan bila secret tidak disebut.
	// Events dibandingkan sebagai himpunan. Token bot diperlakukan
	// seperti rotasi secret (niat jelas, tidak dibandingkan); config
	// dibandingkan dalam bentuk kanoniknya.
	botTokenDisebut := req.BotToken != nil
	if !rotasiSecret && !botTokenDisebut && (req.Name != nil || req.URL != nil || req.Events != nil ||
		req.Enabled != nil || req.MaxRetries != nil || req.TimeoutMS != nil || req.Config != nil) {
		// Pakai ulang baris yang sudah dibaca untuk validasi per
		// field bila ada; baca hanya bila blok itu tidak berjalan
		// (config/token/url tidak disebut sama sekali).
		ada := tersimpan
		if ada == nil {
			var err error
			ada, err = h.webhooksRepo.Get(ctx, id)
			if err != nil {
				mapRepoError(w, r, err, "webhook")
				return
			}
		}
		sama := samaBilaDisebut(req.Name, &ada.Name) &&
			samaBilaDisebut(req.URL, &ada.URL) &&
			samaBilaDisebut(req.Enabled, &ada.Enabled) &&
			samaBilaDisebut(req.MaxRetries, &ada.MaxRetries) &&
			samaBilaDisebut(req.TimeoutMS, &ada.TimeoutMS)
		if sama && req.Events != nil {
			himpunanDiminta := make(map[string]bool, len(req.Events))
			for _, e := range req.Events {
				himpunanDiminta[e] = true
			}
			sama = himpunanTeksSama(ada.Events, himpunanDiminta)
		}
		if sama && req.Config != nil {
			// configBerubah sudah dihitung kanonik di blok validasi
			// atas dari baris yang sama — jangan validasi ulang.
			sama = !configBerubah
		}
		if sama {
			mapRepoError(w, r, webhooks.ErrNoChanges, "webhook")
			return
		}
	}

	botToken := ""
	if req.BotToken != nil {
		botToken = *req.BotToken
	}
	wh, err := h.webhooksRepo.Update(ctx, id, webhooks.UpdateWebhookParams{
		Name:       req.Name,
		URL:        req.URL,
		Events:     req.Events,
		Enabled:    req.Enabled,
		MaxRetries: req.MaxRetries,
		TimeoutMS:  req.TimeoutMS,
		RawSecret:  secretBaru,
		Config:     req.Config,
		BotToken:   botToken,
		Cipher:     h.cipher,
		SSRFPolicy: h.ssrfPolicy(),
	})
	if err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	// Audit mencatat fakta rotasinya saja — nilai secret tidak pernah
	// masuk audit (pola yang sama dengan create: hanya name/url).
	detailAudit := map[string]any{"name": wh.Name, "kind": wh.Kind}
	if rotasiSecret {
		detailAudit["secret_rotated"] = true
	}
	if configBerubah {
		detailAudit["config_changed"] = true
	}
	if botTokenDisebut {
		detailAudit["bot_token_rotated"] = true
	}
	h.writeAudit(ctx, r, "update", "webhook", id, detailAudit)
	_ = h.respond(w, r, http.StatusOK, toWebhookDTO(wh))
}

func (h *Handlers) deleteWebhook(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	if err := h.webhooksRepo.Delete(ctx, id); err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	h.writeAudit(ctx, r, "delete", "webhook", id, nil)
	_ = h.respond(w, r, http.StatusOK, StatusResponse{Status: "deleted"})
}

func (h *Handlers) toggleWebhook(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	enabled, err := decodeToggleEnabled(r)
	if err != nil {
		tolakToggle(w, r, err)
		return
	}

	// B-469: toggle nilai-sama adalah no-op (lihat toggleRoutingRule).
	if ada, err := h.webhooksRepo.Get(ctx, id); err == nil && ada != nil && ada.Enabled == enabled {
		_ = h.respond(w, r, http.StatusOK, toWebhookDTO(ada))
		return
	}

	wh, err := h.webhooksRepo.SetEnabled(ctx, id, enabled)
	if err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	h.writeAudit(ctx, r, "toggle", "webhook", id, map[string]any{"enabled": enabled})
	_ = h.respond(w, r, http.StatusOK, toWebhookDTO(wh))
}

func (h *Handlers) testWebhookPing(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	wh, err := h.webhooksRepo.Get(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "webhook")
		return
	}

	// Webhook nonaktif tidak boleh menerima trafik apa pun dari gateway,
	// termasuk ping uji (B-109): jalur event otomatis sudah menghormati
	// enabled:false, jadi jalur uji manual tidak boleh menjadi celahnya.
	// Ditolak 409 (konflik keadaan, B-1547) sebelum dispatcher disentuh — tidak ada yang terkirim.
	if !wh.Enabled {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest, "webhook_disabled", "webhook nonaktif; aktifkan dulu untuk mengirim ping uji")
		return
	}

	if h.dispatcher == nil {
		tidakTersedia(w, r, "dispatcher_unavailable", "dispatcher webhook tidak aktif")
		return
	}

	// Kirim langsung melalui dispatcher tanpa menyentuh antrean database.
	// Ini mencegah tes ping menyebar ke pelanggan event wildcard (*) dan mematuhi format event berdomain.
	statusCode, duration, pingErr := h.dispatcher.Ping(ctx, wh)
	h.writeAudit(ctx, r, "test_ping", "webhook", id, map[string]any{
		"status_code": statusCode,
		"duration_ms": duration.Milliseconds(),
		"success":     pingErr == nil && statusCode >= 200 && statusCode < 300,
	})

	if pingErr != nil {
		_ = h.respond(w, r, http.StatusOK, WebhookPingResponse{
			Status:     "failed",
			StatusCode: statusCode,
			DurationMS: duration.Milliseconds(),
			Error:      pingErr.Error(),
		})
		return
	}

	statusStr := "ok"
	if statusCode < 200 || statusCode >= 300 {
		// Sejajar audit di atas dan Dispatch: non-2xx (termasuk 3xx
		// yang tidak diikuti) bukan sukses, jangan dilaporkan "ok".
		statusStr = fmt.Sprintf("HTTP %d", statusCode)
	}
	_ = h.respond(w, r, http.StatusOK, WebhookPingResponse{
		Status:     statusStr,
		StatusCode: statusCode,
		DurationMS: duration.Milliseconds(),
	})
}

// testWebhookDraft mengirim ping uji dari konfigurasi formulir yang
// BELUM tersimpan (fitur preset tujuan, keputusan v1): operator bisa
// membuktikan token/chat_id/URL benar sebelum webhook dibuat. Tidak ada
// baris basis data yang ditulis — sebuah Webhook draf disusun di memori
// (secret dienkripsi dengan AAD terikat ID draf acak) dan dilewatkan ke
// Dispatcher.Ping yang sama dengan uji webhook tersimpan. Audit hanya
// mencatat kind + hasil; URL dan token tidak pernah dicatat.
func (h *Handlers) testWebhookDraft(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var req createWebhookReq
	if err := decodeJSON(r, &req); err != nil {
		httpx.BadRequest(w, r, "invalid_json", err.Error())
		return
	}
	kind := req.Kind
	if kind == "" {
		kind = webhooks.KindGeneric
	}
	// Sejajar createWebhook (temuan Neon PR #27 ronde 6 butir 3):
	// URL kosong harus menghasilkan missing_url, bukan invalid_url
	// dari ValidasiURLTujuan di dalam validasiTujuanWebhook.
	if kind != webhooks.KindTelegram && strings.TrimSpace(req.URL) == "" {
		httpx.BadRequest(w, r, "missing_url", "url wajib diisi")
		return
	}
	if code, msg, ok := validasiTujuanWebhook(kind, req.Config, req.URL, req.BotToken); !ok {
		httpx.BadRequest(w, r, code, msg)
		return
	}
	if kind == webhooks.KindGeneric && strings.TrimSpace(req.Secret) == "" {
		// Berbeda dengan preset (secret draf acak aman — platform chat
		// mengabaikan header tanda tangan), penerima generic MEMAKAI
		// secret untuk memverifikasi X-RouteX-Signature: secret acak
		// membuat uji selalu gagal di penerima. Sejajar createWebhook.
		httpx.BadRequest(w, r, "missing_secret", "secret wajib diisi untuk uji draf tujuan umum")
		return
	}
	if req.TimeoutMS != nil && (*req.TimeoutMS < 1000 || *req.TimeoutMS > 120000) {
		httpx.BadRequest(w, r, "invalid_timeout_ms", "timeout_ms harus antara 1000 dan 120000")
		return
	}
	if h.dispatcher == nil {
		tidakTersedia(w, r, "dispatcher_unavailable", "dispatcher webhook tidak aktif")
		return
	}
	if h.cipher == nil {
		tidakTersedia(w, r, "cipher_unavailable", "cipher enkripsi tidak aktif")
		return
	}

	configKanonik, err := webhooks.ValidasiConfigTujuan(kind, req.Config)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_config", err.Error())
		return
	}
	urlDraf := req.URL
	if kind == webhooks.KindTelegram {
		urlDraf = webhooks.SusunURLTelegram(strings.TrimSpace(req.BotToken))
	}
	secretDraf := req.Secret
	if strings.TrimSpace(secretDraf) == "" {
		// Draf preset tidak membawa secret dari formulir; secret draf
		// hanya menandatangani header yang diabaikan platform chat.
		var b [32]byte
		if _, err := rand.Read(b[:]); err != nil {
			tidakTersedia(w, r, "draft_secret_failed", "gagal menyiapkan secret draf")
			return
		}
		secretDraf = fmt.Sprintf("%x", b)
	}
	var idb [16]byte
	if _, err := rand.Read(idb[:]); err != nil {
		tidakTersedia(w, r, "draft_id_failed", "gagal menyiapkan pengenal draf")
		return
	}
	idb[6] = (idb[6] & 0x0f) | 0x40
	idb[8] = (idb[8] & 0x3f) | 0x80
	draftID := fmt.Sprintf("%x-%x-%x-%x-%x", idb[0:4], idb[4:6], idb[6:8], idb[8:10], idb[10:16])
	ciphertext, err := h.cipher.Encrypt([]byte(secretDraf), security.WebhookAAD(draftID))
	if err != nil {
		tidakTersedia(w, r, "draft_encrypt_failed", "gagal mengenkripsi secret draf")
		return
	}
	timeoutMS := 10000
	if req.TimeoutMS != nil {
		timeoutMS = *req.TimeoutMS
	}
	draf := &webhooks.Webhook{
		ID:               draftID,
		Name:             "draf-uji",
		Kind:             kind,
		Config:           configKanonik,
		URL:              urlDraf,
		SecretCiphertext: ciphertext,
		Enabled:          true,
		TimeoutMS:        timeoutMS,
	}

	statusCode, duration, pingErr := h.dispatcher.Ping(ctx, draf)
	h.writeAudit(ctx, r, "test_draft", "webhook", draftID, map[string]any{
		"kind":        kind,
		"status_code": statusCode,
		"duration_ms": duration.Milliseconds(),
		"success":     pingErr == nil && statusCode >= 200 && statusCode < 300,
	})

	if pingErr != nil {
		_ = h.respond(w, r, http.StatusOK, WebhookPingResponse{
			Status:     "failed",
			StatusCode: statusCode,
			DurationMS: duration.Milliseconds(),
			Error:      pingErr.Error(),
		})
		return
	}
	statusStr := "ok"
	if statusCode < 200 || statusCode >= 300 {
		// Sejajar audit di atas dan Dispatch: non-2xx (termasuk 3xx
		// yang tidak diikuti) bukan sukses, jangan dilaporkan "ok".
		statusStr = fmt.Sprintf("HTTP %d", statusCode)
	}
	_ = h.respond(w, r, http.StatusOK, WebhookPingResponse{
		Status:     statusStr,
		StatusCode: statusCode,
		DurationMS: duration.Milliseconds(),
	})
}

func (h *Handlers) listWebhookDeliveries(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := chi.URLParam(r, "id")

	// B-1375: keberadaan webhook induk diperiksa dulu — tanpa ini
	// webhook hantu menerima 200 daftar kosong, sementara getWebhook
	// pada ID yang sama menjawab 404. Satu pengecualian terkunci:
	// riwayat delivery webhook yang sudah DIHAPUS wajib tetap terbaca
	// per ID webhook (B-115 — delivery bertahan sebagai riwayat
	// berkunci pengenal snapshot), jadi 404 hanya jatuh bila webhook
	// tidak ada DAN tidak ada satu pun delivery atas ID itu.
	if _, err := h.webhooksRepo.Get(ctx, id); err != nil {
		if !errors.Is(err, repo.ErrNotFound) {
			mapRepoError(w, r, err, "webhook")
			return
		}
		riwayat, _, perr := h.webhooksRepo.ListDeliveries(ctx, id, repo.Page{Limit: 1})
		if perr != nil || len(riwayat) == 0 {
			mapRepoError(w, r, err, "webhook")
			return
		}
	}

	limit := repo.DefaultPageLimit
	if s := r.URL.Query().Get("limit"); s != "" {
		if n, err := strconv.Atoi(s); err == nil && n > 0 {
			limit = n
		}
	}

	page := repo.Page{
		Limit:  limit,
		Cursor: r.URL.Query().Get("cursor"),
	}

	items, next, err := h.webhooksRepo.ListDeliveries(ctx, id, page)
	if err != nil {
		mapRepoError(w, r, err, "delivery webhook")
		return
	}

	deliveries := make([]DeliveryDTO, 0, len(items))
	for _, d := range items {
		deliveries = append(deliveries, toDeliveryDTO(d))
	}

	_ = h.respond(w, r, http.StatusOK, ListEnvelope[DeliveryDTO]{
		Items:      deliveries,
		NextCursor: next,
	})
}

func (h *Handlers) getDelivery(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	idStr := chi.URLParam(r, "delivery_id")

	id, err := strconv.ParseInt(idStr, 10, 64)
	if err != nil {
		httpx.BadRequest(w, r, "invalid_id", "delivery_id harus bilangan bulat")
		return
	}

	d, err := h.webhooksRepo.GetDelivery(ctx, id)
	if err != nil {
		mapRepoError(w, r, err, "delivery webhook")
		return
	}

	_ = h.respond(w, r, http.StatusOK, toDeliveryDTO(d))
}
