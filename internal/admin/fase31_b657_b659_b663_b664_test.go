package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/identity"
	"github.com/NexGen-X/Route-X/internal/security"
)

// FASE 31 — kontrak Clear/null tunggal (B-657, B-659, B-663, B-664).
// Bukti asal: Putaran Bersih #18 PB18-03/05/10/11 (sapuan W3 dari
// KEADAAN — seluruh resource × field nullable). Wataknya satu:
// null eksplisit pada field nullable tidak boleh melebur menjadi
// "absen" lalu hilang senyap di balik 200; satu niat, satu nasib,
// di semua resource.

// TestFase31B657FilterNullMengosongkan mengunci B-657:
// updateContentFilter — max_request_bytes dan pattern_type adalah
// field nullable (OpenAPI menyatakan max_request_bytes
// nullable:true) yang tak bisa di-Clear dengan ejaan apa pun;
// null tercampur perubahan lain hilang SENYAP di balik 200.
//
// Kontrak yang dikunci (B-657 + kontrak null tunggal B-659):
// Clear berjalan pada kind yang tidak mewajibkan field itu
// (CHECK content_filters_shape_valid); Clear atas field yang
// WAJIB bagi kind-nya ditolak 400 spesifik field_required_for_kind
// — jujur dan menyebut field-nya, bukan senyap dan bukan
// constraint_violation generik.
func TestFase31B657FilterNullMengosongkan(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	bacaFilter := func(id string) ContentFilterDTO {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/gateway/content-filters/"+id, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET filter status = %d", resGet.StatusCode)
		}
		var got ContentFilterDTO
		_ = json.Unmarshal(bodyGet, &got)
		return got
	}
	buatFilter := func(body map[string]any) ContentFilterDTO {
		t.Helper()
		res, respBody := client.do(http.MethodPost, "/api/admin/gateway/content-filters", body, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("buat filter status = %d (body: %s)", res.StatusCode, respBody)
		}
		var f ContentFilterDTO
		if err := json.Unmarshal(respBody, &f); err != nil {
			t.Fatalf("urai filter: %v", err)
		}
		return f
	}

	// Filter pola yang juga memasang batas ukuran (keadaan probe
	// Putaran #18 persis: max_request_bytes + pattern_type).
	fPola := buatFilter(map[string]any{
		"name":              "Filter B-657 Pola",
		"kind":              "blocked_pattern",
		"priority":          10,
		"pattern":           "kata-terlarang-31",
		"pattern_type":      "substring",
		"max_request_bytes": int64(4096),
	})

	// (a) max_request_bytes null sendirian → 200 + kosong (dulu
	// 400 no_changes karena null melebur absen; pada kind pola
	// field ini tidak wajib sehingga Clear sah).
	res, body := client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fPola.ID, map[string]any{
		"max_request_bytes": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT max_request_bytes null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := bacaFilter(fPola.ID); got.MaxRequestBytes != nil {
		t.Errorf("max_request_bytes = %v, mau null sesudah Clear", *got.MaxRequestBytes)
	}

	// (b) null tercampur perubahan lain → 200, nama berubah DAN
	// batas benar kosong (dulu: 200 tetapi nilai tetap di DB).
	res, _ = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fPola.ID, map[string]any{
		"max_request_bytes": int64(4096),
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT pasang ulang max_request_bytes status = %d", res.StatusCode)
	}
	res, body = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fPola.ID, map[string]any{
		"max_request_bytes": nil,
		"name":              "Filter B-657 Pola Baru",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT campuran null+nama status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := bacaFilter(fPola.ID); got.MaxRequestBytes != nil || got.Name != "Filter B-657 Pola Baru" {
		t.Errorf("sesudah PUT campuran: max=%v nama=%q, mau null/nama baru", got.MaxRequestBytes, got.Name)
	}

	// (c) null atas yang sudah kosong → 200 diam bergaya endpoint
	// set (B-469 permukaan ini), keadaan tetap kosong.
	res, _ = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fPola.ID, map[string]any{
		"max_request_bytes": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT null atas null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}

	// (d) pattern_type adalah jangkar bentuk kind pola: Clear di
	// sini ditolak 400 spesifik, TANPA tulisan parsial (nama ikut
	// tidak berubah), dan pattern_type tetap terpasang.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fPola.ID, map[string]any{
		"pattern_type": nil,
		"name":         "Filter B-657 Pola Lain",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "field_required_for_kind") {
		t.Fatalf("PUT pattern_type null pada kind pola: status = %d body = %s, mau 400 field_required_for_kind", res.StatusCode, body)
	}
	if got := bacaFilter(fPola.ID); got.PatternType != "substring" || got.Name != "Filter B-657 Pola Baru" {
		t.Errorf("sesudah penolakan: pattern_type=%q nama=%q, mau substring/nama sebelumnya", got.PatternType, got.Name)
	}

	// Filter ukuran dengan pattern_type sebagai field tambahan
	// (tidak wajib bagi kind-nya).
	fSize := buatFilter(map[string]any{
		"name":              "Filter B-657 Size",
		"kind":              "request_size",
		"priority":          20,
		"max_request_bytes": int64(4096),
		"pattern_type":      "substring",
	})

	// (e) pattern_type null pada kind ukuran → 200 + kolom NULL
	// di DB (DTO meratakan NULL menjadi "", buktinya dari SQL).
	res, body = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fSize.ID, map[string]any{
		"pattern_type": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT pattern_type null pada kind ukuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	var tipeNull bool
	if err := env.pool.QueryRow(ctx, `SELECT pattern_type IS NULL FROM content_filters WHERE id = $1`, fSize.ID).Scan(&tipeNull); err != nil {
		t.Fatalf("baca pattern_type DB: %v", err)
	}
	if !tipeNull {
		t.Errorf("pattern_type di DB tidak NULL sesudah Clear via null")
	}

	// (f) max_request_bytes adalah jangkar bentuk kind ukuran:
	// Clear tercampur ditolak 400 spesifik dan nilai tetap.
	res, body = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fSize.ID, map[string]any{
		"max_request_bytes": nil,
		"name":              "Filter B-657 Size Baru",
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "field_required_for_kind") {
		t.Fatalf("PUT max_request_bytes null pada kind ukuran: status = %d body = %s, mau 400 field_required_for_kind", res.StatusCode, body)
	}
	if got := bacaFilter(fSize.ID); got.MaxRequestBytes == nil || *got.MaxRequestBytes != 4096 {
		t.Errorf("max_request_bytes = %v, mau tetap 4096 sesudah penolakan", got.MaxRequestBytes)
	}
}

// TestFase31B659NullTidakHilangSenyap mengunci B-659 di semua
// situs yang dienumerasi Putaran #18: field yang Clear-nya hanya
// via "" menelan null secara senyap bila tercampur perubahan lain
// (egress region, routing match_model_id/match_api_key_id/
// virtual_alias, filter model_id, alias api_keys rpm_limit/
// tpm_limit). Kontrak tunggal: null eksplisit = Clear.
func TestFase31B659NullTidakHilangSenyap(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	var modelUUID string
	if err := env.pool.QueryRow(ctx, "select id from models where model_id = 'gpt-5' limit 1").Scan(&modelUUID); err != nil {
		t.Fatalf("cari UUID model gpt-5: %v", err)
	}

	t.Run("egress-region", func(t *testing.T) {
		res, body := client.do(http.MethodPost, "/api/admin/upstreams/egress-pools", map[string]any{
			"name":      "pool-b659",
			"kind":      "http",
			"proxy_url": "http://pengguna:GANTI_rahasia@proxy.contoh.test:18080",
			"region":    "id-jkt",
		}, true)
		if res.StatusCode != http.StatusCreated && res.StatusCode != http.StatusOK {
			t.Fatalf("buat egress pool status = %d (body: %s)", res.StatusCode, body)
		}
		var pool EgressPoolDTO
		if err := json.Unmarshal(body, &pool); err != nil {
			t.Fatalf("urai egress pool: %v", err)
		}
		res, body = client.do(http.MethodPut, "/api/admin/upstreams/egress-pools/"+pool.ID, map[string]any{
			"region": nil,
			"name":   "pool-b659-baru",
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("PUT region null campuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
		}
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/upstreams/egress-pools/"+pool.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET egress pool status = %d", resGet.StatusCode)
		}
		var got EgressPoolDTO
		_ = json.Unmarshal(bodyGet, &got)
		if got.Region != nil {
			t.Errorf("region = %q, mau null sesudah Clear via null", *got.Region)
		}
		if got.Name != "pool-b659-baru" {
			t.Errorf("nama pool = %q, mau nama baru", got.Name)
		}
	})

	t.Run("routing-match-model-id", func(t *testing.T) {
		res, body := client.do(http.MethodPost, "/api/admin/gateway/routing-rules", map[string]any{
			"name":           "aturan-b659-model",
			"strategy":       "priority",
			"match_model_id": modelUUID,
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("buat aturan status = %d (body: %s)", res.StatusCode, body)
		}
		var rule RoutingRuleDTO
		if err := json.Unmarshal(body, &rule); err != nil {
			t.Fatalf("urai aturan: %v", err)
		}
		res, body = client.do(http.MethodPut, "/api/admin/gateway/routing-rules/"+rule.ID, map[string]any{
			"match_model_id": nil,
			"name":           "aturan-b659-model-baru",
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("PUT match_model_id null campuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
		}
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/gateway/routing-rules/"+rule.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET aturan status = %d", resGet.StatusCode)
		}
		var got RoutingRuleDTO
		_ = json.Unmarshal(bodyGet, &got)
		if got.MatchModelID != nil {
			t.Errorf("match_model_id = %q, mau null sesudah Clear via null", *got.MatchModelID)
		}
		if got.Name != "aturan-b659-model-baru" {
			t.Errorf("nama aturan = %q, mau nama baru", got.Name)
		}
	})

	t.Run("routing-match-api-key-id", func(t *testing.T) {
		// Kunci API sungguhan untuk diikatkan.
		res, body := client.do(http.MethodPost, "/api/admin/access/api-keys/", map[string]any{
			"name": "kunci-b659",
		}, true)
		if res.StatusCode != http.StatusCreated && res.StatusCode != http.StatusOK {
			t.Fatalf("buat api key status = %d (body: %s)", res.StatusCode, body)
		}
		var key struct {
			Key struct {
				ID string `json:"id"`
			} `json:"key"`
		}
		if err := json.Unmarshal(body, &key); err != nil || key.Key.ID == "" {
			t.Fatalf("urai api key: %v (body: %s)", err, body)
		}
		res, body = client.do(http.MethodPost, "/api/admin/gateway/routing-rules", map[string]any{
			"name":             "aturan-b659-kunci",
			"strategy":         "priority",
			"match_api_key_id": key.Key.ID,
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("buat aturan kunci status = %d (body: %s)", res.StatusCode, body)
		}
		var rule RoutingRuleDTO
		if err := json.Unmarshal(body, &rule); err != nil {
			t.Fatalf("urai aturan kunci: %v", err)
		}
		res, body = client.do(http.MethodPut, "/api/admin/gateway/routing-rules/"+rule.ID, map[string]any{
			"match_api_key_id": nil,
			"name":             "aturan-b659-kunci-baru",
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("PUT match_api_key_id null campuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
		}
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/gateway/routing-rules/"+rule.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET aturan kunci status = %d", resGet.StatusCode)
		}
		var got RoutingRuleDTO
		_ = json.Unmarshal(bodyGet, &got)
		if got.MatchAPIKeyID != nil {
			t.Errorf("match_api_key_id = %q, mau null sesudah Clear via null", *got.MatchAPIKeyID)
		}
	})

	t.Run("routing-virtual-alias", func(t *testing.T) {
		rule := simpanAlias(t, env, client, "aturan-b659-alias", "alias-b659")
		res, body := client.do(http.MethodPut, "/api/admin/gateway/routing-rules/"+rule.ID, map[string]any{
			"virtual_alias": nil,
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("PUT virtual_alias null status = %d, mau 200 (body: %s)", res.StatusCode, body)
		}
		_, alias := kolomPipelineAlias(t, env, rule.ID)
		if alias != "" {
			t.Errorf("virtual_alias di DB = %q, mau kosong (NULL) sesudah Clear via null", alias)
		}
	})

	t.Run("filter-model-id", func(t *testing.T) {
		// Filter pola bercakupan model: model_id di sini cakupan,
		// bukan jangkar bentuk — Clear via null harus berjalan.
		res, body := client.do(http.MethodPost, "/api/admin/gateway/content-filters", map[string]any{
			"name":         "Filter B-659 Model",
			"kind":         "blocked_pattern",
			"priority":     10,
			"pattern":      "pola-b659",
			"pattern_type": "substring",
			"model_id":     modelUUID,
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("buat filter model status = %d (body: %s)", res.StatusCode, body)
		}
		var f ContentFilterDTO
		if err := json.Unmarshal(body, &f); err != nil {
			t.Fatalf("urai filter model: %v", err)
		}
		res, body = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+f.ID, map[string]any{
			"model_id": nil,
			"name":     "Filter B-659 Model Baru",
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("PUT model_id null campuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
		}
		resGet, bodyGet := client.do(http.MethodGet, "/api/admin/gateway/content-filters/"+f.ID, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET filter model status = %d", resGet.StatusCode)
		}
		var got ContentFilterDTO
		_ = json.Unmarshal(bodyGet, &got)
		if got.ModelID != "" {
			t.Errorf("model_id filter = %q, mau kosong sesudah Clear via null", got.ModelID)
		}
		if got.Name != "Filter B-659 Model Baru" {
			t.Errorf("nama filter = %q, mau nama baru", got.Name)
		}

		// Pada kind model_restriction, model_id adalah jangkar
		// bentuk: Clear ditolak 400 spesifik (kontrak B-659:
		// Clear atau 400 jujur), ikatan tetap.
		res, body = client.do(http.MethodPost, "/api/admin/gateway/content-filters", map[string]any{
			"name":     "Filter B-659 Restriksi",
			"kind":     "model_restriction",
			"priority": 10,
			"model_id": modelUUID,
		}, true)
		if res.StatusCode != http.StatusCreated {
			t.Fatalf("buat filter restriksi status = %d (body: %s)", res.StatusCode, body)
		}
		var fr ContentFilterDTO
		if err := json.Unmarshal(body, &fr); err != nil {
			t.Fatalf("urai filter restriksi: %v", err)
		}
		res, body = client.do(http.MethodPut, "/api/admin/gateway/content-filters/"+fr.ID, map[string]any{
			"model_id": nil,
		}, true)
		if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "field_required_for_kind") {
			t.Fatalf("PUT model_id null pada kind restriksi: status = %d body = %s, mau 400 field_required_for_kind", res.StatusCode, body)
		}
	})

	t.Run("api-keys-alias-rpm-tpm", func(t *testing.T) {
		res, body := client.do(http.MethodPost, "/api/admin/access/api-keys/", map[string]any{
			"name":           "kunci-b659-alias",
			"rate_limit_rpm": 120,
			"rate_limit_tpm": 6000,
		}, true)
		if res.StatusCode != http.StatusCreated && res.StatusCode != http.StatusOK {
			t.Fatalf("buat api key alias status = %d (body: %s)", res.StatusCode, body)
		}
		var key struct {
			Key struct {
				ID string `json:"id"`
			} `json:"key"`
		}
		if err := json.Unmarshal(body, &key); err != nil || key.Key.ID == "" {
			t.Fatalf("urai api key alias: %v (body: %s)", err, body)
		}
		// null lewat nama ALIAS (rpm_limit/tpm_limit) tercampur
		// perubahan lain — dulu melebur absen dan nilai tetap.
		res, body = client.do(http.MethodPut, "/api/admin/access/api-keys/"+key.Key.ID, map[string]any{
			"rpm_limit": nil,
			"tpm_limit": nil,
			"name":      "kunci-b659-alias-baru",
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("PUT alias null campuran status = %d, mau 200 (body: %s)", res.StatusCode, body)
		}
		var rpm, tpm *int64
		if err := env.pool.QueryRow(ctx, `SELECT rate_limit_rpm, rate_limit_tpm FROM api_keys WHERE id = $1`, key.Key.ID).Scan(&rpm, &tpm); err != nil {
			t.Fatalf("baca limit api key DB: %v", err)
		}
		if rpm != nil || tpm != nil {
			t.Errorf("rate_limit_rpm/tpm di DB = %v/%v, mau NULL/NULL sesudah Clear via alias null", rpm, tpm)
		}
	})
}

// TestFase31B663DisplayNameBisaDikosongkan mengunci B-663:
// users.display_name adalah kolom nullable yang tak bisa
// dikosongkan dengan ejaan apa pun — null tercampur hilang
// senyap, "" ditolak/dibiarkan. Kontrak B-659 berlaku di sini:
// null (dan "") berarti Clear ke NULL (repo UpdateProfile sudah
// memetakan nama kosong menjadi NULL; handler yang menelannya).
func TestFase31B663DisplayNameBisaDikosongkan(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	usersRepo := identity.NewUsers(env.pool)
	sasaran, err := usersRepo.Create(ctx, identity.NewUser{
		Email:              "b663@routex.internal",
		DisplayName:        "Nama Tampil B-663",
		Password:           security.Secret(testPassword),
		MustChangePassword: false,
	})
	if err != nil {
		t.Fatalf("buat pengguna sasaran: %v", err)
	}

	namaDiDB := func() (string, bool) {
		t.Helper()
		var nama *string
		if err := env.pool.QueryRow(ctx, `SELECT display_name FROM users WHERE id = $1`, sasaran.ID).Scan(&nama); err != nil {
			t.Fatalf("baca display_name DB: %v", err)
		}
		if nama == nil {
			return "", true
		}
		return *nama, false
	}
	pasangNama := func() {
		t.Helper()
		res, body := client.do(http.MethodPut, "/api/admin/access/users/"+sasaran.ID, map[string]any{
			"name": "Nama Tampil B-663",
		}, true)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("pasang nama status = %d (body: %s)", res.StatusCode, body)
		}
	}

	// (a) null sendirian → 200 + display_name NULL.
	res, body := client.do(http.MethodPut, "/api/admin/access/users/"+sasaran.ID, map[string]any{
		"name": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT name null status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if _, null := namaDiDB(); !null {
		t.Errorf("display_name tidak NULL sesudah Clear via null")
	}

	// (b) "" juga Clear (satu niat satu ejaan hasil).
	pasangNama()
	res, body = client.do(http.MethodPut, "/api/admin/access/users/"+sasaran.ID, map[string]any{
		"name": "",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT name \"\" status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if _, null := namaDiDB(); !null {
		t.Errorf("display_name tidak NULL sesudah Clear via \"\"")
	}

	// (c) null tercampur perubahan lain → keduanya berlaku
	// (dulu: peran berubah, nama tetap — senyap).
	pasangNama()
	res, body = client.do(http.MethodPut, "/api/admin/access/users/"+sasaran.ID, map[string]any{
		"name": nil,
		"role": "admin",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT campuran null+role status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if _, null := namaDiDB(); !null {
		t.Errorf("display_name tidak NULL sesudah Clear tercampur")
	}
	u, err := usersRepo.GetByID(ctx, sasaran.ID)
	if err != nil {
		t.Fatalf("baca pengguna: %v", err)
	}
	if !u.IsAdmin {
		t.Errorf("peran tidak berubah menjadi admin pada PUT campuran")
	}

	// (d) Clear atas nama yang sudah kosong, sendirian → 400
	// no_changes (penjaga B-400/B-433 tetap berlaku).
	res, body = client.do(http.MethodPut, "/api/admin/access/users/"+sasaran.ID, map[string]any{
		"name": nil,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "no_changes") {
		t.Errorf("PUT null atas nama kosong: status = %d body = %s, mau 400 no_changes", res.StatusCode, body)
	}
}

// TestFase31B664ModelStringKosongKonsisten mengunci B-664: satu
// niat, satu nasib di resource model — "" pada teks nullable
// (family) = Clear ke NULL (bukan tersimpan "" sebagai representasi
// kosong kedua); "" pada field terbatas-nilai (routing_strategy)
// = 400 validasi spesifik dari handler yang menyebut field dan
// nilai sahnya, bukan constraint_violation generik dari CHECK DB.
func TestFase31B664ModelStringKosongKonsisten(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	var modelID string
	if err := env.pool.QueryRow(ctx, "select id from models where model_id = 'gpt-5' limit 1").Scan(&modelID); err != nil {
		t.Fatalf("cari UUID model gpt-5: %v", err)
	}
	url := "/api/admin/upstreams/models/" + modelID
	baca := func() ModelDTO {
		t.Helper()
		resGet, bodyGet := client.do(http.MethodGet, url, nil, false)
		if resGet.StatusCode != http.StatusOK {
			t.Fatalf("GET model status = %d", resGet.StatusCode)
		}
		// GET model membungkus DTO dalam objek "model" (plus
		// aliases/mappings); PUT menjawab DTO telanjang.
		var bungkus struct {
			Model ModelDTO `json:"model"`
		}
		_ = json.Unmarshal(bodyGet, &bungkus)
		return bungkus.Model
	}

	// family: pasang nilai, lalu "" → Clear ke NULL.
	res, body := client.do(http.MethodPut, url, map[string]any{"family": "keluarga-b664"}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT family status = %d (body: %s)", res.StatusCode, body)
	}
	res, body = client.do(http.MethodPut, url, map[string]any{"family": ""}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT family \"\" status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
	if got := baca(); got.Family != nil {
		t.Errorf("family = %q, mau null sesudah Clear via \"\"", *got.Family)
	}

	// routing_strategy: pasang nilai sah, lalu "" → 400 spesifik.
	res, body = client.do(http.MethodPut, url, map[string]any{"routing_strategy": "priority"}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("PUT routing_strategy priority status = %d (body: %s)", res.StatusCode, body)
	}
	res, body = client.do(http.MethodPut, url, map[string]any{"routing_strategy": ""}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "invalid_routing_strategy") {
		t.Errorf("PUT routing_strategy \"\": status = %d body = %s, mau 400 invalid_routing_strategy", res.StatusCode, body)
	}
	if got := baca(); got.RoutingStrategy == nil || *got.RoutingStrategy != "priority" {
		t.Errorf("routing_strategy berubah oleh PUT yang ditolak: %v", got.RoutingStrategy)
	}

	// Nilai tak dikenal juga 400 spesifik dari handler, bukan
	// constraint_violation mentah dari lapisan DB.
	res, body = client.do(http.MethodPut, url, map[string]any{"routing_strategy": "acak-b664"}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "invalid_routing_strategy") {
		t.Errorf("PUT routing_strategy acak: status = %d body = %s, mau 400 invalid_routing_strategy", res.StatusCode, body)
	}
}
