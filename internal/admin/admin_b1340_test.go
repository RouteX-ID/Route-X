package admin

// Spek pengunci Batch #36 Unit 2 (B-1340, B-1341, B-1342 sisi handler,
// B-1343), diadaptasi dari tes kandidat Putaran Bersih Logika #36
// (K36-07 s/d K36-10). Setiap tes menyatakan perilaku yang seharusnya;
// di pohon pra-perbaikan tes-tes ini MERAH by assertion.

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/database/repo/traffic"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

// B-1340: putSetting meneruskan identity.ErrInvalidInput dari repo settings
// ke mapRepoError, yang tidak mengenal sentinel itu — kesalahan pemanggil
// murni jatuh ke 500. listAuditLogs di berkas yang sama menerjemahkannya
// secara eksplisit ke 400 justru karena itu (B-139).
func TestB1340PutSettingKesalahanKlienHarus400Bukan500(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	// (a) Body tanpa field value: repo Put menolak ErrInvalidInput.
	res, body := client.do(http.MethodPut, "/api/admin/system/settings/b1340-tanpa-nilai",
		map[string]any{"description": "tanpa nilai"}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Errorf("PUT setting tanpa value: status %d (body %s), mau 400 — kesalahan klien dijawab 500",
			res.StatusCode, strings.TrimSpace(string(body)))
	}

	// (b) Nilai sah tetapi melebihi batas 64 KiB B-1323: ErrInvalidInput yang sama.
	res, body = client.do(http.MethodPut, "/api/admin/system/settings/b1340-nilai-besar",
		map[string]any{"value": strings.Repeat("a", 70*1024)}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("PUT setting nilai >64KiB: status %d (body %s), mau 400 — batas B-1323 dijawab 500",
			res.StatusCode, strings.TrimSpace(string(body)))
	}
}

// B-1341 (kejujuran status): getSystemOverview memanggil
// egressRepo.List(ctx, false) — enabledOnly=false — lalu menyimpulkan
// EgressActiveMode "PROXIES on" dari keberadaan pool APA PUN. Satu pool
// NONAKTIF pun membuat dashboard menyatakan tunnel beroperasi.
func TestB1341OverviewPoolNonaktifTidakBolehModeProxiesOn(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	egressRepo, err := upstream.NewEgressRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("egress repo: %v", err)
	}
	nonaktif := false
	if _, err := egressRepo.Create(context.Background(), upstream.CreateEgressParams{
		Name:     "b1341-pool-mati",
		Kind:     upstream.EgressHTTP,
		ProxyURL: security.Secret("http://127.0.0.1:3128"),
		Enabled:  &nonaktif,
	}); err != nil {
		t.Fatalf("buat pool nonaktif: %v", err)
	}

	res, body := client.do(http.MethodGet, "/api/admin/system/overview", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("overview: status %d", res.StatusCode)
	}
	var ov SystemOverviewDTO
	if err := json.Unmarshal(body, &ov); err != nil {
		t.Fatalf("urai overview: %v", err)
	}
	if ov.EgressTotalRoutes != 1 {
		t.Fatalf("kontrol: egress_total_routes=%d, mau 1 (pool terdaftar memang terhitung)", ov.EgressTotalRoutes)
	}
	if ov.EgressActiveMode != "DIRECT" {
		t.Fatalf("mode egress %q padahal satu-satunya pool NONAKTIF, mau %q — status tampil tidak sesuai keadaan",
			ov.EgressActiveMode, "DIRECT")
	}
}

// B-1341 (pasangan): error egressRepo.List tidak boleh ditelan menjadi
// klaim DIRECT — handler sekandung getCacheStats menjawab 500 saat
// Stats() gagal; kegagalan membaca keadaan bukan keadaan itu sendiri.
func TestB1341OverviewErrorEgressTidakBolehDijawabDirect(t *testing.T) {
	pool, err := pgxpool.New(context.Background(), "postgres://routex@127.0.0.1:5999/routex_mati")
	if err != nil {
		t.Fatalf("pool mati: %v", err)
	}
	defer pool.Close()
	var kunci [32]byte
	copy(kunci[:], "kunci-enkripsi-uji-32-byte-tepat!")
	cipher, err := security.NewCipher(kunci[:])
	if err != nil {
		t.Fatalf("cipher: %v", err)
	}
	egressRepo, err := upstream.NewEgressRepo(pool, cipher)
	if err != nil {
		t.Fatalf("egress repo: %v", err)
	}

	h := &Handlers{egressRepo: egressRepo, logger: slog.New(slog.DiscardHandler)}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/admin/system/overview", nil)
	h.getSystemOverview(rec, req)

	if rec.Code == http.StatusOK {
		var ov SystemOverviewDTO
		if err := json.Unmarshal(rec.Body.Bytes(), &ov); err == nil && ov.EgressActiveMode == "DIRECT" {
			t.Fatalf("error membaca pool egress ditelan: overview menjawab 200 mode DIRECT (klaim perutean langsung) padahal keadaan pool TIDAK diketahui")
		}
		t.Fatalf("error membaca pool egress ditelan: overview menjawab 200 (body %s)", strings.TrimSpace(rec.Body.String()))
	}
}

// B-1342 (sisi handler): payload yang ADA tidak boleh dijawab 404 hanya
// karena created_at hilang — repo Payload wajib menoleransi waktu
// nol seperti Get/Events. created_at yang ADA tetapi rusak dijawab
// 400 sejak B-1902 (supersesi sadar: query rusak tidak lagi jatuh
// diam-diam ke zero-time).
func TestB1342PayloadTanpaCreatedAtSahHarusDitemukan(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	ctx := context.Background()
	tr := traffic.New(env.pool)
	id, createdAt, err := tr.Insert(ctx, traffic.Record{
		RequestID:      "b1342-req-1",
		Method:         "POST",
		Endpoint:       "/v1/chat/completions",
		RequestedModel: "model-uji",
		StatusCode:     200,
	})
	if err != nil {
		t.Fatalf("insert request: %v", err)
	}
	if err := tr.SavePayload(ctx, id, createdAt, traffic.Payload{
		RequestHeaders:  json.RawMessage(`{}`),
		RequestBody:     json.RawMessage(`{"minta":1}`),
		ResponseHeaders: json.RawMessage(`{}`),
		ResponseBody:    json.RawMessage(`{"jawab":2}`),
		SizeBytes:       20,
	}); err != nil {
		t.Fatalf("simpan payload: %v", err)
	}

	// Kontrol: created_at yang benar menemukan payload.
	res, _ := client.do(http.MethodGet,
		"/api/admin/requests/"+id+"/payload?created_at="+url.QueryEscape(createdAt.Format(time.RFC3339Nano)), nil, false)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("kontrol payload dengan created_at benar: status %d, mau 200", res.StatusCode)
	}

	// (a) Tanpa created_at sama sekali (parameter opsional menurut OpenAPI).
	res, _ = client.do(http.MethodGet, "/api/admin/requests/"+id+"/payload", nil, false)
	if res.StatusCode != http.StatusOK {
		t.Errorf("payload tanpa created_at: status %d, mau 200 — payload ADA tetapi dijawab tidak ditemukan", res.StatusCode)
	}

	// (b) created_at rusak bentuknya: 400 invalid_parameter (B-1902),
	// konsisten di handler detail/events/payload.
	res, _ = client.do(http.MethodGet, "/api/admin/requests/"+id+"/payload?created_at=kemarin-sore", nil, false)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("payload dengan created_at rusak: status %d, mau 400 (B-1902)", res.StatusCode)
	}
}

// B-1343: createWebhook menulis URL webhook ke metadata audit lewat
// sanitizeAuditURL, yang membuang userinfo/query/fragment tetapi membiarkan
// PATH utuh — padahal token bot Telegram dan token webhook Discord hidup
// justru di path (kelas V-WH-10 yang disamarkan dispatcher sendiri).
func TestB1343CreateWebhookAuditTidakBolehMemuatTokenPath(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)

	const token = "TOKENB1343RAHASIA9"
	res, body := client.do(http.MethodPost, "/api/admin/automation/webhooks", map[string]any{
		"name":   "b1343-telegram",
		"url":    "https://api.telegram.org/bot123456:" + token + "/sendMessage",
		"events": []string{"request.completed"},
		"secret": "whsec_b1343_rahasia_panjang",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("kontrol buat webhook telegram: status %d (body %s), mau 201", res.StatusCode, strings.TrimSpace(string(body)))
	}
	var wh WebhookDTO
	if err := json.Unmarshal(body, &wh); err != nil {
		t.Fatalf("urai webhook: %v", err)
	}

	page, err := identity.NewAudit(env.pool).List(context.Background(),
		identity.AuditFilter{ResourceType: "webhook", ResourceID: wh.ID}, repo.Page{Limit: 10})
	if err != nil {
		t.Fatalf("list audit: %v", err)
	}
	if len(page.Entries) == 0 {
		t.Fatalf("kontrol: tidak ada catatan audit create webhook %s", wh.ID)
	}
	adaTersamar := false
	for _, e := range page.Entries {
		if strings.Contains(string(e.Metadata), token) {
			t.Fatalf("metadata audit MEMUAT token bot dari path URL webhook: %s", string(e.Metadata))
		}
		// B-1699: penanda tersamar di metadata audit harus tampil
		// literal [TERSEMBUNYI], bukan tersandi %5BTERSEMBUNYI%5D.
		if strings.Contains(string(e.Metadata), "[TERSEMBUNYI]") {
			adaTersamar = true
		}
	}
	if !adaTersamar {
		t.Errorf("metadata audit harus memuat penanda tersamar literal [TERSEMBUNYI], tidak ditemukan pada %d entri", len(page.Entries))
	}
}
