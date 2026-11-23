package admin

// Spek pengunci B-1374, B-1375, B-1376, B-1377, B-1379, B-1380, B-1381
// (Putaran Bersih Logika #37, K37-08 s/d K37-11 dan K37-13 s/d K37-15),
// diadaptasi dari tes kandidat pekerja A (pb37wa_test.go).
//
//   - B-1374: GET /access/api-keys/{id}/allowed untuk kunci hantu wajib
//     404 — jalur baca menutup sukses-bohong yang sudah ditutup B-471 di
//     jalur tulis (daftar kosong di permukaan ini bermakna "tanpa
//     pembatasan").
//   - B-1375: GET /automation/webhooks/{id}/deliveries untuk webhook
//     hantu wajib 404, sejajar getWebhook pada ID yang sama — dengan
//     pengecualian terkunci B-115: riwayat delivery webhook yang sudah
//     dihapus tetap terbaca (dikunci TestHapusWebhookMempertahankan-
//     DeliveryB115), jadi 404 hanya untuk ID tanpa webhook DAN tanpa
//     riwayat apa pun.
//   - B-1376: POST /access/users/{id}/revoke-sessions untuk pengguna
//     hantu wajib 404 tanpa audit semu; pengguna nyata tanpa sesi tetap
//     200 count 0 (idempoten sah).
//   - B-1377: nama/secret webhook melebihi batas repo (1024 byte /
//     64 KiB, B-1339) wajib 400 di jalur create DAN update — repo
//     membungkus sentinel webhooks.ErrFieldTooLong dan mapRepoError
//     menerjemahkannya (sebelumnya error polos jatuh ke 500).
//   - B-1379: restore dengan body bukan multipart wajib menjawab kode
//     jujur invalid_content_type, bukan file_too_large.
//   - B-1380: respons 201 createAPIKey wajib dibangun dari keadaan
//     tersimpan (keyDetailResponse, B-112), bukan menggemakan slug/nama
//     mentah dari permintaan — isinya identik dengan GET kunci yang sama.
//   - B-1381: refreshOAuthSession wajib menolak body JSON rusak dengan
//     400 invalid_json (kontrak errBodyJSON); body kosong tetap 200
//     (refresh semua sesi, perilaku sah) dan JSON sah sesi hantu 404.

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/oauth"
)

// ---------------------------------------------------------------------------
// B-1374 — allowed kunci hantu → 404
// ---------------------------------------------------------------------------

func TestB1374GetAllowedKunciHantu(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Kontrol: kunci nyata → 200.
	res, body := client.do(http.MethodPost, "/api/admin/access/api-keys", map[string]any{
		"name": "kunci-b1374",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat kunci uji: status %d (body %s)", res.StatusCode, body)
	}
	var created struct {
		Key struct {
			ID string `json:"id"`
		} `json:"key"`
	}
	if err := json.Unmarshal(body, &created); err != nil || created.Key.ID == "" {
		t.Fatalf("urai kunci uji: err=%v body=%s", err, body)
	}
	res, _ = client.do(http.MethodGet, "/api/admin/access/api-keys/"+created.Key.ID+"/allowed", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol allowed kunci nyata: status %d, mau 200", res.StatusCode)
	}
	// Kunci yang tidak ada → 404, bukan 200 berisi daftar kosong.
	res, body = client.do(http.MethodGet, "/api/admin/access/api-keys/00000000-0000-0000-0000-0000000000aa/allowed", nil, false)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("allowed kunci hantu: status %d, mau 404 (body %s)", res.StatusCode, body)
	}
}

// ---------------------------------------------------------------------------
// B-1375 — deliveries webhook hantu → 404
// ---------------------------------------------------------------------------

func TestB1375ListDeliveriesWebhookHantu(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Sub-sumber-daya dari webhook yang tidak ada → 404.
	res, body := client.do(http.MethodGet, "/api/admin/automation/webhooks/00000000-0000-0000-0000-0000000000bb/deliveries", nil, false)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("deliveries webhook hantu: status %d, mau 404 (body %s)", res.StatusCode, body)
	}
	// Kontrol pembanding: getWebhook hantu memang 404.
	res, _ = client.do(http.MethodGet, "/api/admin/automation/webhooks/00000000-0000-0000-0000-0000000000bb", nil, false)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("kontrol getWebhook hantu: status %d, mau 404", res.StatusCode)
	}
	// Kontrol: webhook nyata → 200.
	id := buatWebhookUjiB1373(t, client)
	res, _ = client.do(http.MethodGet, "/api/admin/automation/webhooks/"+id+"/deliveries", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol deliveries webhook nyata: status %d, mau 200", res.StatusCode)
	}
}

// ---------------------------------------------------------------------------
// B-1376 — revoke-sessions pengguna hantu → 404
// ---------------------------------------------------------------------------

func TestB1376RevokeSessionsPenggunaHantu(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Kontrol: pengguna nyata tanpa sesi → 200 count 0 (idempoten sah).
	res, body := client.do(http.MethodPost, "/api/admin/access/users/"+env.viewerUser.ID+"/revoke-sessions", nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol revoke-sessions pengguna nyata: status %d, mau 200 (body %s)", res.StatusCode, body)
	}
	// Pengguna yang tidak ada → 404 (dan tanpa audit revoke_sessions semu).
	res, body = client.do(http.MethodPost, "/api/admin/access/users/00000000-0000-0000-0000-0000000000cc/revoke-sessions", nil, true)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("revoke-sessions pengguna hantu: status %d, mau 404 (body %s)", res.StatusCode, body)
	}
}

// ---------------------------------------------------------------------------
// B-1377 — batas panjang webhook → 400 (create dan update)
// ---------------------------------------------------------------------------

func TestB1377WebhookBatasPanjang(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// Kontrol: webhook wajar → 201.
	id := buatWebhookUjiB1373(t, client)

	// Create: nama 1025 byte (repo maks 1024) → 400.
	res, body := client.do(http.MethodPost, "/api/admin/automation/webhooks", map[string]any{
		"name":   strings.Repeat("a", 1025),
		"url":    "https://example.com/hooks",
		"events": []string{"api_key.created"},
		"secret": "rahasia-uji-b1377",
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("nama webhook 1025 byte (create): status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	// Create: secret 64KiB+1 (repo maks 64KiB) → 400.
	res, body = client.do(http.MethodPost, "/api/admin/automation/webhooks", map[string]any{
		"name":   "webhook-secret-panjang",
		"url":    "https://example.com/hooks",
		"events": []string{"api_key.created"},
		"secret": strings.Repeat("s", 64*1024+1),
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("secret webhook 64KiB+1 (create): status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	// Update: nama 1025 byte → 400.
	res, body = client.do(http.MethodPut, "/api/admin/automation/webhooks/"+id, map[string]any{
		"name": strings.Repeat("b", 1025),
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("nama webhook 1025 byte (update): status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	// Update: rotasi secret 64KiB+1 → 400.
	res, body = client.do(http.MethodPut, "/api/admin/automation/webhooks/"+id, map[string]any{
		"secret": strings.Repeat("s", 64*1024+1),
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("secret webhook 64KiB+1 (update): status %d, mau 400 (body %s)", res.StatusCode, body)
	}
}

// ---------------------------------------------------------------------------
// B-1379 — restore bukan multipart → kode jujur, bukan file_too_large
// ---------------------------------------------------------------------------

func TestB1379RestoreBukanMultipart(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	req, err := http.NewRequest(http.MethodPost, client.server.URL+"/api/admin/system/backup/restore",
		bytes.NewReader([]byte(`{}`)))
	if err != nil {
		t.Fatalf("buat request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", client.server.URL)
	req.Header.Set(auth.HeaderCSRFToken, client.csrf)
	res, err := client.http.Do(req)
	if err != nil {
		t.Fatalf("kirim request: %v", err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("restore bukan multipart: status %d, mau 400 (body %s)", res.StatusCode, body)
	}
	var envErr struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &envErr); err != nil {
		t.Fatalf("urai envelope error: %v (body %s)", err, body)
	}
	if envErr.Error.Code == "file_too_large" {
		t.Errorf("restore bukan multipart dijawab kode file_too_large — ukuran bukan sebab kegagalannya (body %s)", body)
	}
	if envErr.Error.Code != "invalid_content_type" {
		t.Errorf("kode error restore bukan multipart = %q, mau invalid_content_type (body %s)", envErr.Error.Code, body)
	}
}

// ---------------------------------------------------------------------------
// B-1380 — respons 201 createAPIKey dari keadaan tersimpan
// ---------------------------------------------------------------------------

func TestB1380ResponsBuatKunciSlugVsTersimpan(t *testing.T) {
	env := setupTestEnv(t)
	ctx := t.Context()
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	modelRepo := upstream.NewModelRepo(env.pool)
	model, err := modelRepo.Create(ctx, upstream.CreateModelParams{
		ModelID: "model-uji-b1380", DisplayName: "Model Uji B1380",
		Capabilities: []string{upstream.CapText},
	})
	if err != nil {
		t.Fatalf("buat model: %v", err)
	}
	provRepo := upstream.NewProviderRepo(env.pool)
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1380", DisplayName: "Provider B1380",
		Kind: "openai_compatible", BaseURL: "https://b1380.contoh.test/v1",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}

	res, body := client.do(http.MethodPost, "/api/admin/access/api-keys", map[string]any{
		"name":         "kunci-slug-b1380",
		"model_ids":    []string{"model-uji-b1380"},
		"provider_ids": []string{"prov-b1380"},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat kunci slug: status %d (body %s)", res.StatusCode, body)
	}
	var created struct {
		Key struct {
			ID               string   `json:"id"`
			AllowedModels    []string `json:"allowed_models"`
			AllowedProviders []string `json:"allowed_providers"`
		} `json:"key"`
	}
	if err := json.Unmarshal(body, &created); err != nil {
		t.Fatalf("urai respons buat: %v", err)
	}
	// Kontrol pembanding: GET menampilkan UUID tersimpan.
	res, body = client.do(http.MethodGet, "/api/admin/access/api-keys/"+created.Key.ID, nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol GET kunci: status %d", res.StatusCode)
	}
	var detail struct {
		Key struct {
			AllowedModels    []string `json:"allowed_models"`
			AllowedProviders []string `json:"allowed_providers"`
		} `json:"key"`
	}
	if err := json.Unmarshal(body, &detail); err != nil {
		t.Fatalf("urai detail: %v", err)
	}
	if len(detail.Key.AllowedModels) != 1 || detail.Key.AllowedModels[0] != model.ID ||
		len(detail.Key.AllowedProviders) != 1 || detail.Key.AllowedProviders[0] != prov.ID {
		t.Fatalf("kontrol GET tidak memuat UUID tersimpan: %s", body)
	}
	// Respons 201 wajib memuat keadaan tersimpan yang sama.
	if len(created.Key.AllowedModels) != 1 || created.Key.AllowedModels[0] != model.ID {
		t.Errorf("respons buat allowed_models = %v, mau [%s] (UUID tersimpan, sama seperti GET)", created.Key.AllowedModels, model.ID)
	}
	if len(created.Key.AllowedProviders) != 1 || created.Key.AllowedProviders[0] != prov.ID {
		t.Errorf("respons buat allowed_providers = %v, mau [%s] (UUID tersimpan, sama seperti GET)", created.Key.AllowedProviders, prov.ID)
	}
}

// ---------------------------------------------------------------------------
// B-1381 — refreshOAuthSession menolak JSON rusak
// ---------------------------------------------------------------------------

func TestB1381RefreshOAuthJSONRusak(t *testing.T) {
	env := setupTestEnv(t)
	ctx := t.Context()

	provRepo := upstream.NewProviderRepo(env.pool)
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1381", DisplayName: "Provider B1381", Kind: "google",
		BaseURL: "https://generativelanguage.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	oauthRepo, err := upstream.NewOAuthRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	env.handlers.oauthRepo = oauthRepo
	env.handlers.oauthClient = oauth.NewGoogleOAuthClient(nil)

	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)
	path := "/api/admin/upstreams/providers/" + prov.ID + "/oauth/refresh"

	// Kontrol 1: body kosong (refresh-semua yang sah, tanpa sesi) → 200.
	res, body := client.do(http.MethodPost, path, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol refresh body kosong: status %d, mau 200 (body %s)", res.StatusCode, body)
	}
	// Kontrol 2: JSON sah menyebut sesi hantu → 404.
	res, body = client.do(http.MethodPost, path, map[string]any{
		"session_id": "00000000-0000-0000-0000-0000000000dd",
	}, true)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("kontrol refresh sesi hantu: status %d, mau 404 (body %s)", res.StatusCode, body)
	}

	// Body JSON RUSAK → 400 invalid_json seperti semua handler lain;
	// error decode tidak boleh ditelan menjadi refresh-semua.
	req, err := http.NewRequest(http.MethodPost, client.server.URL+path, bytes.NewReader([]byte(`{"session_id": "terpotong`)))
	if err != nil {
		t.Fatalf("buat request mentah: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", client.server.URL)
	req.Header.Set(auth.HeaderCSRFToken, client.csrf)
	resRaw, err := client.http.Do(req)
	if err != nil {
		t.Fatalf("kirim request mentah: %v", err)
	}
	defer resRaw.Body.Close()
	bodyRaw, _ := io.ReadAll(resRaw.Body)
	if resRaw.StatusCode != http.StatusBadRequest {
		t.Errorf("refresh body JSON rusak: status %d, mau 400 (body %s)", resRaw.StatusCode, bodyRaw)
	}
}
