package admin

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

// FASE 30 — keluarga Clear (B-645, B-646, B-647), kelanjutan B-632.
//
// B-645: updateRateLimit memakai pointer polos dan repo policy
// tanpa mekanisme Clear — null sendirian → 400 no_changes, null
// tercampur perubahan lain → 200 dengan null terabaikan SENYAP.
// B-646: updateAPIKey tidak memetakan null ke keys.Clear yang
// sudah ada; "" ditolak jujur tetapi null melebur absen.
// B-647: provider metadata: null tersimpan sebagai JSON null
// literal, melanggar kontrak DTO/OpenAPI (required, tak nullable)
// — keputusan induk: null eksplisit → Clear ke {}.

func TestFase30B645RateLimitNullMengosongkan(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	res, body := client.do(http.MethodPost, "/api/admin/gateway/rate-limits/", map[string]any{
		"scope":               "global",
		"requests_per_minute": 60,
		"daily_request_limit": 1000,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat rate limit status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat RateLimitDTO
	if err := json.Unmarshal(body, &dibuat); err != nil {
		t.Fatalf("urai DTO rate limit: %v", err)
	}

	baca := func() RateLimitDTO {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/gateway/rate-limits/"+dibuat.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET rate limit status = %d", resGet.StatusCode)
		}
		var got RateLimitDTO
		_ = json.Unmarshal(bodyGet, &got)
		return got
	}

	// (a) null sendirian → 200 + GET null; field lain utuh.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"requests_per_minute": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT rpm null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.RequestsPerMinute != nil || got.DailyRequestLimit == nil || *got.DailyRequestLimit != 1000 {
		t.Errorf("sesudah PUT null: rpm=%v daily=%v, mau null/1000", got.RequestsPerMinute, got.DailyRequestLimit)
	}

	// (b) null tercampur perubahan lain → 200 dan null BENAR
	// dikosongkan (dulu: 200 tetapi limit tetap terpasang).
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"requests_per_minute": 60,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT rpm=60 status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"requests_per_minute": nil,
		"tokens_per_minute":   500,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT campuran null+tpm status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.RequestsPerMinute != nil || got.TokensPerMinute == nil || *got.TokensPerMinute != 500 {
		t.Errorf("sesudah PUT campuran: rpm=%v tpm=%v, mau null/500", got.RequestsPerMinute, got.TokensPerMinute)
	}

	// (c) null atas field yang sudah null sendirian → 400 no_changes.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"requests_per_minute": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT null atas null: status = %d body = %s, mau 400 no_changes", res.StatusCode, body)
	}

	// (d) Clear atas SEMUA limit yang tersisa melanggar CHECK
	// rate_limits_at_least_one → 400 beralasan, bukan 500/200.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"tokens_per_minute":   nil,
		"daily_request_limit": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "minimal satu") {
		t.Errorf("PUT kosongkan semua: status = %d body = %s, mau 400 'minimal satu'", res.StatusCode, body)
	}
	if got := baca(); got.TokensPerMinute == nil || got.DailyRequestLimit == nil {
		t.Errorf("limit berubah sesudah penolakan (d): tpm=%v daily=%v, mau tetap 500/1000", got.TokensPerMinute, got.DailyRequestLimit)
	}

	// (e) set lagi sesudah Clear → 200.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/rate-limits/"+dibuat.ID, map[string]any{
		"requests_per_minute": 30,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT rpm=30 sesudah Clear status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.RequestsPerMinute == nil || *got.RequestsPerMinute != 30 {
		t.Errorf("rpm sesudah set ulang = %v, mau 30", got.RequestsPerMinute)
	}
}

func TestFase30B646APIKeyNullMengosongkan(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	kadaluwarsa := time.Now().Add(24 * time.Hour).UTC().Format(time.RFC3339)
	res, body := client.do(http.MethodPost, "/api/admin/access/api-keys", map[string]any{
		"name":              "kunci-b646",
		"rate_limit_rpm":    120,
		"daily_token_limit": 5000,
		"expires_at":        kadaluwarsa,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat api key status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat KeyDetailResponse
	if err := json.Unmarshal(body, &dibuat); err != nil {
		t.Fatalf("urai respons buat key: %v", err)
	}
	id := dibuat.Key.ID

	baca := func() KeyDTO {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/access/api-keys/"+id, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET api key status = %d", resGet.StatusCode)
		}
		var got KeyDetailResponse
		_ = json.Unmarshal(bodyGet, &got)
		return got.Key
	}
	if got := baca(); got.RateLimitRPM == nil || *got.RateLimitRPM != 120 || got.ExpiresAt == nil {
		t.Fatalf("key awal: rpm=%v expires=%v, mau 120/terisi", got.RateLimitRPM, got.ExpiresAt)
	}

	// (a) null sendirian → 200 + GET null; field lain utuh.
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"rate_limit_rpm": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT rpm null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.RateLimitRPM != nil || got.DailyTokenLimit == nil || *got.DailyTokenLimit != 5000 {
		t.Errorf("sesudah PUT null: rpm=%v daily_token=%v, mau null/5000", got.RateLimitRPM, got.DailyTokenLimit)
	}

	// (b) null tercampur perubahan lain → 200 dan null dikosongkan.
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"daily_token_limit": nil,
		"name":              "kunci-b646-baru",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT campuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.DailyTokenLimit != nil || got.Name != "kunci-b646-baru" {
		t.Errorf("sesudah PUT campuran: daily_token=%v name=%q, mau null/kunci-b646-baru", got.DailyTokenLimit, got.Name)
	}

	// (c) expires_at null → Clear (tanpa kedaluwarsa).
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"expires_at": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT expires_at null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.ExpiresAt != nil {
		t.Errorf("expires_at sesudah PUT null = %v, mau null", got.ExpiresAt)
	}

	// (d) expires_at "" — ejaan kedua niat yang sama — kini juga
	// Clear, bukan lagi nasib yang berbeda dari null.
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"expires_at": kadaluwarsa,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT expires_at nilai status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"expires_at": "",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT expires_at \"\" status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.ExpiresAt != nil {
		t.Errorf("expires_at sesudah PUT \"\" = %v, mau null", got.ExpiresAt)
	}

	// (e) null atas field yang sudah null sendirian → 400 no_changes.
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"rate_limit_rpm": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT null atas null: status = %d body = %s, mau 400 no_changes", res.StatusCode, body)
	}

	// (f) validasi nilai tetap berlaku: batas 0 → 400 invalid_limit.
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"rate_limit_rpm": 0,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "invalid_limit") {
		t.Errorf("PUT rpm=0: status = %d body = %s, mau 400 invalid_limit", res.StatusCode, body)
	}

	// (g) alias rpm_limit tetap bekerja sebagai Set.
	res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+id, map[string]any{
		"rpm_limit": 77,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT alias rpm_limit status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.RateLimitRPM == nil || *got.RateLimitRPM != 77 {
		t.Errorf("rpm sesudah alias = %v, mau 77", got.RateLimitRPM)
	}
}

func TestFase30B647ProviderMetadataNullMenjadiObjekKosong(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name":     "prov-b647",
		"kind":     "openai",
		"base_url": "https://api.openai.com/v1",
		"metadata": map[string]any{"a": 1},
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &dibuat)

	bacaMetadata := func() string {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/upstreams/providers/"+dibuat.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET provider status = %d", resGet.StatusCode)
		}
		var got struct {
			Metadata json.RawMessage `json:"metadata"`
		}
		_ = json.Unmarshal(bodyGet, &got)
		return string(got.Metadata)
	}
	if md := bacaMetadata(); md != `{"a":1}` {
		t.Fatalf("metadata awal = %s, mau {\"a\":1}", md)
	}

	// (a) PUT metadata: null → 200 + GET {} (Clear ke objek
	// kosong kanonik), BUKAN JSON null literal.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"metadata": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT metadata null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if md := bacaMetadata(); md != `{}` {
		t.Errorf("metadata sesudah PUT null = %s, mau {}", md)
	}

	// (b) metadata objek biasa tetap bekerja.
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"metadata": map[string]any{"b": 2},
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT metadata objek status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if md := bacaMetadata(); md != `{"b":2}` {
		t.Errorf("metadata sesudah PUT objek = %s, mau {\"b\":2}", md)
	}

	// (c) PUT null lagi sesudah (b) → 200 + {} — dan PUT null
	// atas metadata yang sudah {} → 400 no_changes (sama
	// secara semantik sesudah normalisasi).
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"metadata": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT metadata null kedua status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+dibuat.ID, map[string]any{
		"metadata": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT null atas {}: status = %d body = %s, mau 400 no_changes", res.StatusCode, body)
	}

	// (d) buat provider dengan metadata: null → tersimpan {}
	// sejak awal, bukan null literal.
	res, body = client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name":     "prov-b647-null",
		"kind":     "openai",
		"base_url": "https://api.openai.com/v1",
		"metadata": nil,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider metadata null status = %d, mau 201 (body: %s)", res.StatusCode, body)
	}
	var dibuat2 struct {
		ID       string          `json:"id"`
		Metadata json.RawMessage `json:"metadata"`
	}
	_ = json.Unmarshal(body, &dibuat2)
	if string(dibuat2.Metadata) == "null" {
		t.Errorf("metadata provider baru = null literal, mau {}")
	}
}
