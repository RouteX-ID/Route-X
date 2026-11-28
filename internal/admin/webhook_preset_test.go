package admin

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/NexGen-X/Route-X/internal/security"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

const tokenBotUjiAdmin = "123456789:AAE_abcdefghijklmnopqrstuvwxyz0123456789"

// TestAdminPresetCreateDTO membuktikan permukaan HTTP fitur preset:
// buat telegram tanpa secret (dibangkitkan server), DTO memuat kind,
// config, dan url_display tersamar yang TIDAK membocorkan token bot.
func TestAdminPresetCreateDTO(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	const jalur = "/api/admin/automation/webhooks"

	res, respBody := c.do(http.MethodPost, jalur, map[string]any{
		"name":      "preset-telegram-http",
		"kind":      "telegram",
		"bot_token": tokenBotUjiAdmin,
		"config":    map[string]any{"chat_id": "-1001234567890"},
		"events":    []string{"provider.unhealthy"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook telegram: status %d, body %s", res.StatusCode, respBody)
	}
	var dto WebhookDTO
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO: %v", err)
	}
	if dto.Kind != "telegram" {
		t.Errorf("DTO kind = %q, mau telegram", dto.Kind)
	}
	// Token bot telegram bersifat write-only (temuan Neon PR #27
	// ronde 1 butir 5): DTO url untuk telegram adalah bentuk
	// tersamar dari URL tersusun backend, bukan URL mentahnya.
	if dto.URL != sanitizeAuditURL(webhooks.SusunURLTelegram(tokenBotUjiAdmin)) || strings.Contains(dto.URL, "AAE_") {
		t.Errorf("DTO url telegram harus tersamar, dapat %q", dto.URL)
	}
	// B-1699: penanda tersamar harus tampil literal [TERSEMBUNYI],
	// bukan tersandi %5BTERSEMBUNYI%5D (u.String menyandikan kurung siku).
	if strings.Contains(dto.URLDisplay, "AAE_") || dto.URLDisplay != "https://api.telegram.org/bot[TERSEMBUNYI]/sendMessage" {
		t.Errorf("url_display telegram harus https://api.telegram.org/bot[TERSEMBUNYI]/sendMessage, dapat %q", dto.URLDisplay)
	}
	var cfg map[string]any
	if err := json.Unmarshal(dto.Config, &cfg); err != nil || cfg["chat_id"] != "-1001234567890" {
		t.Errorf("DTO config salah: %s", dto.Config)
	}
	if dto.MaskedHint == "" {
		t.Errorf("masked_hint harus ada — secret preset dibangkitkan server")
	}

	// Discord tanpa secret juga diterima.
	res, respBody = c.do(http.MethodPost, jalur, map[string]any{
		"name":   "preset-discord-http",
		"kind":   "discord",
		"url":    "https://discord.com/api/webhooks/123456789012345678/token-rahasia",
		"events": []string{"budget.exceeded"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook discord: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil || dto.Kind != "discord" {
		t.Errorf("DTO discord salah: %s", respBody)
	}
	if strings.Contains(dto.URLDisplay, "token-rahasia") {
		t.Errorf("url_display membocorkan token discord: %q", dto.URLDisplay)
	}
	// B-1699: bentuk tersamar harus literal [TERSEMBUNYI], bukan
	// tersandi %5BTERSEMBUNYI%5D.
	if dto.URLDisplay != "https://discord.com/api/webhooks/123456789012345678/[TERSEMBUNYI]" {
		t.Errorf("url_display discord harus https://discord.com/api/webhooks/123456789012345678/[TERSEMBUNYI], dapat %q", dto.URLDisplay)
	}
	// URL webhook Discord bersifat write-only seperti token Telegram
	// (temuan Neon PR #27 ronde 6 butir 2): DTO url adalah bentuk
	// tersamar, bukan URL mentah beserta tokennya.
	if dto.URL != sanitizeAuditURL("https://discord.com/api/webhooks/123456789012345678/token-rahasia") || strings.Contains(dto.URL, "token-rahasia") {
		t.Errorf("DTO url discord harus tersamar, dapat %q", dto.URL)
	}

	// Slack: token segmen ketiga /services/ WAJIB tersamar oleh aturan
	// posisi SamarkanPathToken — kasus uji sengaja memakai token
	// pendek murni huruf yang lolos dari heuristik panjang/campuran
	// (temuan Neon PR #27 ronde 1 butir 4).
	res, respBody = c.do(http.MethodPost, jalur, map[string]any{
		"name":   "preset-slack-http",
		"kind":   "slack",
		"url":    "https://hooks.slack.com/services/T012AB34CD/B056EF78GH/abcdefghijklmnop",
		"events": []string{"budget.exceeded"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook slack: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil || dto.Kind != "slack" {
		t.Errorf("DTO slack salah: %s", respBody)
	}
	// B-1699: penanda tersamar harus tampil literal [TERSEMBUNYI],
	// bukan tersandi %5BTERSEMBUNYI%5D.
	if strings.Contains(dto.URLDisplay, "abcdefghijklmnop") || dto.URLDisplay != "https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI]" {
		t.Errorf("url_display slack harus https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI], dapat %q", dto.URLDisplay)
	}
	// Sama seperti Discord (temuan Neon PR #27 ronde 6 butir 2).
	if dto.URL != sanitizeAuditURL("https://hooks.slack.com/services/T012AB34CD/B056EF78GH/abcdefghijklmnop") || strings.Contains(dto.URL, "abcdefghijklmnop") {
		t.Errorf("DTO url slack harus tersamar, dapat %q", dto.URL)
	}
	// B-1699: DTO url slack juga harus memuat penanda literal.
	if dto.URL != "https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI]" {
		t.Errorf("DTO url slack harus https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI], dapat %q", dto.URL)
	}
}

// TestSanitizeAuditURLMenampilkanTersamarLiteral mengunci B-1699:
// penanda tersamar hasil sanitizeAuditURL harus tampil literal
// [TERSEMBUNYI] pada URL hasil — termasuk kasus path Discord/Slack —
// bukan tersandi %5BTERSEMBUNYI%5D seperti sebelum perbaikan.
func TestSanitizeAuditURLMenampilkanTersamarLiteral(t *testing.T) {
	kasus := []struct {
		nama  string
		masuk string
		mau   string
	}{
		{"discord", "https://discord.com/api/webhooks/123456789012345678/token-rahasia", "https://discord.com/api/webhooks/123456789012345678/[TERSEMBUNYI]"},
		{"slack", "https://hooks.slack.com/services/T012AB34CD/B056EF78GH/abcdefghijklmnop", "https://hooks.slack.com/services/T012AB34CD/B056EF78GH/[TERSEMBUNYI]"},
		{"telegram", "https://api.telegram.org/bot123456:AAE_abcdefghijklmnopqrstuvwxyz0123456789/sendMessage", "https://api.telegram.org/bot[TERSEMBUNYI]/sendMessage"},
		{"tanpa token", "https://example.com/hooks/abc", "https://example.com/hooks/abc"},
		{"userinfo query fragmen dibuang", "https://user:pass@example.com/api/webhooks/1/token?x=1#frag", "https://example.com/api/webhooks/1/[TERSEMBUNYI]"},
		{"kurung siku asal tetap tersandi", "https://example.com/a%5Bb%5D/c", "https://example.com/a%5Bb%5D/c"},
		{"url tidak sah", "://", "[URL TIDAK SAH]"},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			dapat := sanitizeAuditURL(k.masuk)
			if dapat != k.mau {
				t.Errorf("sanitizeAuditURL(%q) = %q, mau %q", k.masuk, dapat, k.mau)
			}
			if strings.Contains(dapat, "%5BTERSEMBUNYI%5D") {
				t.Errorf("sanitizeAuditURL(%q) masih memuat penanda tersandi: %q", k.masuk, dapat)
			}
		})
	}
}

// TestAdminPresetValidasiHTTP membuktikan 400 per field untuk masukan
// preset yang tidak sah (pola V-WH-03 di permukaan baru).
func TestAdminPresetValidasiHTTP(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	const jalur = "/api/admin/automation/webhooks"
	kasus := []struct {
		nama string
		body map[string]any
		kode string
	}{
		{"kind asing", map[string]any{"name": "x1", "kind": "myspace", "url": "https://example.com/h", "events": []string{"*"}, "secret": "whsec_rahasia_uji_preset"}, "invalid_kind"},
		{"telegram token rusak", map[string]any{"name": "x2", "kind": "telegram", "bot_token": "abc", "config": map[string]any{"chat_id": "1"}, "events": []string{"*"}}, "invalid_bot_token"},
		{"telegram tanpa chat_id", map[string]any{"name": "x3", "kind": "telegram", "bot_token": tokenBotUjiAdmin, "config": map[string]any{}, "events": []string{"*"}}, "invalid_config"},
		{"discord host asing", map[string]any{"name": "x4", "kind": "discord", "url": "https://example.com/api/webhooks/1/2", "events": []string{"*"}}, "invalid_url"},
		{"generic membawa token", map[string]any{"name": "x5", "kind": "generic", "bot_token": tokenBotUjiAdmin, "url": "https://example.com/h", "events": []string{"*"}, "secret": "whsec_rahasia_uji_preset"}, "invalid_bot_token"},
		// Ronde 6 butir 3: URL kosong harus missing_url, bukan
		// invalid_url — sebelumnya cabang ini kode mati untuk
		// discord/slack karena validasiTujuanWebhook berjalan dulu.
		{"discord tanpa url", map[string]any{"name": "x6", "kind": "discord", "url": "", "events": []string{"*"}}, "missing_url"},
		{"slack tanpa url", map[string]any{"name": "x7", "kind": "slack", "url": "", "events": []string{"*"}}, "missing_url"},
		{"generic tanpa url", map[string]any{"name": "x8", "kind": "generic", "url": "", "events": []string{"*"}, "secret": "whsec_rahasia_uji_preset"}, "missing_url"},
	}
	for _, k := range kasus {
		t.Run(k.nama, func(t *testing.T) {
			res, respBody := c.do(http.MethodPost, jalur, k.body, true)
			if res.StatusCode != http.StatusBadRequest {
				t.Fatalf("status = %d, mau 400 (body: %s)", res.StatusCode, respBody)
			}
			if !strings.Contains(string(respBody), k.kode) {
				t.Errorf("body tidak memuat kode %q: %s", k.kode, respBody)
			}
		})
	}
}

// TestAdminPresetUpdateConfig membuktikan ubah config + rotasi token
// lewat PUT, termasuk penjaga no_changes untuk config yang sama persis.
func TestAdminPresetUpdateConfig(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	const jalur = "/api/admin/automation/webhooks"
	res, respBody := c.do(http.MethodPost, jalur, map[string]any{
		"name":      "preset-telegram-ubah-http",
		"kind":      "telegram",
		"bot_token": tokenBotUjiAdmin,
		"config":    map[string]any{"chat_id": "111"},
		"events":    []string{"provider.unhealthy"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook telegram: status %d, body %s", res.StatusCode, respBody)
	}
	var dto WebhookDTO
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO: %v", err)
	}
	jalurID := jalur + "/" + dto.ID

	// Config yang sama persis → 400 no_changes (B-469 berlaku juga di sini).
	res, respBody = c.do(http.MethodPut, jalurID, map[string]any{
		"config": map[string]any{"chat_id": "111"},
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "no_changes") {
		t.Errorf("config sama harus no_changes 400, dapat %d: %s", res.StatusCode, respBody)
	}

	// Config baru → 200 dan tersimpan.
	res, respBody = c.do(http.MethodPut, jalurID, map[string]any{
		"config": map[string]any{"chat_id": "@kanalpublik"},
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("ubah config: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO ubah: %v", err)
	}
	var cfg map[string]any
	if err := json.Unmarshal(dto.Config, &cfg); err != nil || cfg["chat_id"] != "@kanalpublik" {
		t.Errorf("config sesudah ubah salah: %s", dto.Config)
	}

	// Rotasi token → URL tersusun ulang.
	tokenBaru := "987654321:AAE_abcdefghijklmnopqrstuvwxyz0123456789"
	res, respBody = c.do(http.MethodPut, jalurID, map[string]any{"bot_token": tokenBaru}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("rotasi token: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO rotasi: %v", err)
	}
	if dto.URL != sanitizeAuditURL(webhooks.SusunURLTelegram(tokenBaru)) || strings.Contains(dto.URL, "AAE_") {
		t.Errorf("URL sesudah rotasi harus bentuk tersamar dari URL tersusun baru: %q", dto.URL)
	}
}

// TestAdminPresetUpdateURLValidasi membuktikan penolakan URL khas
// tujuan pada PUT adalah 400 invalid_url di lapisan handler, bukan
// 500 dari error repo (temuan Neon PR #27 ronde 1 butir 2).
func TestAdminPresetUpdateURLValidasi(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	const jalur = "/api/admin/automation/webhooks"

	res, respBody := c.do(http.MethodPost, jalur, map[string]any{
		"name":   "preset-discord-ubah-url",
		"kind":   "discord",
		"url":    "https://discord.com/api/webhooks/123456789012345678/token-rahasia",
		"events": []string{"budget.exceeded"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook discord: status %d, body %s", res.StatusCode, respBody)
	}
	var dto WebhookDTO
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO: %v", err)
	}
	res, respBody = c.do(http.MethodPut, jalur+"/"+dto.ID, map[string]any{
		"url": "https://example.com/api/webhooks/1/2",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "invalid_url") {
		t.Errorf("PUT url discord host asing harus 400 invalid_url, dapat %d: %s", res.StatusCode, respBody)
	}

	res, respBody = c.do(http.MethodPost, jalur, map[string]any{
		"name":      "preset-telegram-ubah-url",
		"kind":      "telegram",
		"bot_token": tokenBotUjiAdmin,
		"config":    map[string]any{"chat_id": "111"},
		"events":    []string{"provider.unhealthy"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook telegram: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO telegram: %v", err)
	}
	res, respBody = c.do(http.MethodPut, jalur+"/"+dto.ID, map[string]any{
		"url": "https://api.telegram.org/bot123:abc/sendMessage",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "invalid_url") {
		t.Errorf("PUT url mentah telegram harus 400 invalid_url, dapat %d: %s", res.StatusCode, respBody)
	}
}

// TestAdminPresetRonde2 membuktikan dua kontrak ronde 2: uji draf
// generic tanpa secret ditolak 400 missing_secret (secret acak akan
// selalu gagal diverifikasi penerima generic — temuan Neon butir 1),
// dan PUT config tidak sah ditolak 400 invalid_config (butir 8).
func TestAdminPresetRonde2(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	res, respBody := c.do(http.MethodPost, "/api/admin/automation/webhooks/test-draft", map[string]any{
		"kind":   "generic",
		"url":    "https://example.com/hook",
		"events": []string{"*"},
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "missing_secret") {
		t.Errorf("uji draf generic tanpa secret harus 400 missing_secret, dapat %d: %s", res.StatusCode, respBody)
	}

	const jalur = "/api/admin/automation/webhooks"
	res, respBody = c.do(http.MethodPost, jalur, map[string]any{
		"name":   "preset-discord-config-rusak",
		"kind":   "discord",
		"url":    "https://discord.com/api/webhooks/123456789012345678/token-rahasia",
		"events": []string{"budget.exceeded"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook discord: status %d, body %s", res.StatusCode, respBody)
	}
	var dto WebhookDTO
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO: %v", err)
	}
	res, respBody = c.do(http.MethodPut, jalur+"/"+dto.ID, map[string]any{
		"config": map[string]any{"username": 123},
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "invalid_config") {
		t.Errorf("PUT config tidak sah harus 400 invalid_config, dapat %d: %s", res.StatusCode, respBody)
	}
}

// TestAdminPresetTestDraft membuktikan uji kirim dari draf formulir:
// draf generic terkirim ke penerima tanpa baris DB dibuat, dan draf
// preset yang tidak sah ditolak 400 sebelum jaringan disentuh.
func TestAdminPresetTestDraft(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	var terkirim atomic.Int32
	var bodyTerakhir atomic.Value
	penerima := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		terkirim.Add(1)
		b, _ := io.ReadAll(r.Body)
		bodyTerakhir.Store(string(b))
		w.WriteHeader(http.StatusOK)
	}))
	defer penerima.Close()

	kebijakanUji := security.SSRFPolicy{AllowHTTP: true, AllowPrivate: true}
	env.handlers.dispatcher = webhooks.NewDispatcher(webhooks.NewRepo(env.pool), env.cipher, nil,
		kebijakanUji, slog.New(slog.NewTextHandler(io.Discard, nil)))

	const jalurDraf = "/api/admin/automation/webhooks/test-draft"
	res, respBody := c.do(http.MethodPost, jalurDraf, map[string]any{
		"kind":   "generic",
		"url":    penerima.URL + "/hooks",
		"secret": "whsec_rahasia_uji_draf",
		"events": []string{"provider.unhealthy"},
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("uji draf generic: status %d, body %s", res.StatusCode, respBody)
	}
	var ping WebhookPingResponse
	if err := json.Unmarshal(respBody, &ping); err != nil || ping.Status != "ok" {
		t.Fatalf("respons draf salah: %s", respBody)
	}
	if n := terkirim.Load(); n != 1 {
		t.Fatalf("penerima menerima %d ping draf, mau 1", n)
	}
	if b, _ := bodyTerakhir.Load().(string); !strings.Contains(b, "ping.test") {
		t.Errorf("body draf harus payload ping.test, dapat %q", b)
	}

	// Draf telegram token rusak → 400 invalid_bot_token, jaringan utuh.
	res, respBody = c.do(http.MethodPost, jalurDraf, map[string]any{
		"kind":      "telegram",
		"bot_token": "abc",
		"config":    map[string]any{"chat_id": "1"},
		"events":    []string{"*"},
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "invalid_bot_token") {
		t.Errorf("draf telegram rusak harus 400 invalid_bot_token, dapat %d: %s", res.StatusCode, respBody)
	}
	if n := terkirim.Load(); n != 1 {
		t.Errorf("penerima tersentuh draf tidak sah: %d ping", n)
	}

	// Draf discord tanpa url → 400 missing_url (temuan Neon PR #27
	// ronde 6 butir 3), bukan invalid_url.
	res, respBody = c.do(http.MethodPost, jalurDraf, map[string]any{
		"kind":   "discord",
		"url":    "",
		"events": []string{"*"},
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "missing_url") {
		t.Errorf("uji draf discord tanpa url harus 400 missing_url, dapat %d: %s", res.StatusCode, respBody)
	}
	if n := terkirim.Load(); n != 1 {
		t.Errorf("penerima tersentuh draf tidak sah: %d ping", n)
	}
}

// TestAdminPresetUpdateURLWriteOnly membuktikan URL preset bersifat
// write-only (temuan Neon PR #27 ronde 6 butir 2): ubah nama tanpa
// menyebut url mempertahankan URL tersimpan (DTO tetap tersamar),
// url kosong yang disebut eksplisit ditolak 400 invalid_url, dan
// rotasi lewat url baru yang sah tersimpan (DTO tetap tersamar).
func TestAdminPresetUpdateURLWriteOnly(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	const jalur = "/api/admin/automation/webhooks"
	urlMentah := "https://discord.com/api/webhooks/123456789012345678/token-rahasia"
	res, respBody := c.do(http.MethodPost, jalur, map[string]any{
		"name":   "preset-discord-write-only",
		"kind":   "discord",
		"url":    urlMentah,
		"events": []string{"budget.exceeded"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat webhook discord: status %d, body %s", res.StatusCode, respBody)
	}
	var dto WebhookDTO
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO: %v", err)
	}
	jalurID := jalur + "/" + dto.ID
	urlTersamar := sanitizeAuditURL(urlMentah)

	// Ubah nama saja (tanpa field url) → 200; URL tersimpan utuh.
	res, respBody = c.do(http.MethodPut, jalurID, map[string]any{
		"name": "preset-discord-write-only-baru",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("ubah nama tanpa url: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO ubah: %v", err)
	}
	if dto.URL != urlTersamar {
		t.Errorf("DTO url sesudah ubah nama harus tetap %q, dapat %q", urlTersamar, dto.URL)
	}

	// GET detail membuktikan URL tersimpan tidak berubah.
	res, respBody = c.do(http.MethodGet, jalurID, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("baca detail: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO detail: %v", err)
	}
	if dto.URL != urlTersamar {
		t.Errorf("DTO url detail harus tetap %q, dapat %q", urlTersamar, dto.URL)
	}

	// url kosong yang disebut eksplisit → 400 invalid_url (klien
	// menghilangkannya dari payload; API menolaknya bila dikirim).
	res, respBody = c.do(http.MethodPut, jalurID, map[string]any{
		"url": "",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(respBody), "invalid_url") {
		t.Errorf("PUT url kosong eksplisit harus 400 invalid_url, dapat %d: %s", res.StatusCode, respBody)
	}

	// Rotasi ke URL baru yang sah → 200 dan DTO tersamar baru.
	urlBaru := "https://discord.com/api/webhooks/987654321098765432/token-baru-rahasia"
	res, respBody = c.do(http.MethodPut, jalurID, map[string]any{
		"url": urlBaru,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("rotasi url: status %d, body %s", res.StatusCode, respBody)
	}
	dto = WebhookDTO{}
	if err := json.Unmarshal(respBody, &dto); err != nil {
		t.Fatalf("parse DTO rotasi: %v", err)
	}
	if dto.URL != sanitizeAuditURL(urlBaru) || strings.Contains(dto.URL, "token-baru-rahasia") {
		t.Errorf("DTO url sesudah rotasi harus tersamar baru, dapat %q", dto.URL)
	}
}
