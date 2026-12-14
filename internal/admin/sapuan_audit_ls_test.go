package admin

// sapuan_audit_ls_test.go — pengunci LS-01/LS-02/LS-03 sapuan
// audit (Neon #145/#146): filter enabled egress-pools, user_id
// sesi rusak 400, limit health-checks/pricing-history, order
// requests tervalidasi, dan keys GetByID salah bentuk 404.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

// LS-01: ?enabled=false hanya pool NONAKTIF (sebelumnya semua),
// ?enabled=true hanya aktif, tanpa parameter semua.
func TestSapuanAuditEgressEnabledFalseHanyaNonaktif(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	egressRepo, err := upstream.NewEgressRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("egress repo: %v", err)
	}
	aktif, nonaktif := true, false
	for _, p := range []struct {
		nama    string
		enabled *bool
	}{
		{"pool-sapuan-aktif", &aktif},
		{"pool-sapuan-nonaktif", &nonaktif},
	} {
		if _, err := egressRepo.Create(ctx, upstream.CreateEgressParams{
			Name: p.nama, Kind: upstream.EgressHTTP,
			ProxyURL: security.Secret("http://127.0.0.1:3128"), Enabled: p.enabled,
		}); err != nil {
			t.Fatalf("buat %s: %v", p.nama, err)
		}
	}

	namaPool := func(jalur string) []string {
		res, body := client.do(http.MethodGet, jalur, nil, false)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("GET %s status=%d body=%s", jalur, res.StatusCode, body)
		}
		var daftar struct {
			Items []struct {
				Name    string `json:"name"`
				Enabled bool   `json:"enabled"`
			} `json:"items"`
		}
		if err := json.Unmarshal(body, &daftar); err != nil {
			t.Fatalf("urai %s: %v body=%s", jalur, err, body)
		}
		var nama []string
		for _, it := range daftar.Items {
			if strings.HasPrefix(it.Name, "pool-sapuan-") {
				nama = append(nama, it.Name)
			}
		}
		return nama
	}
	if got := namaPool("/api/admin/upstreams/egress-pools?enabled=false"); len(got) != 1 || got[0] != "pool-sapuan-nonaktif" {
		t.Errorf("enabled=false = %v, mau hanya [pool-sapuan-nonaktif]", got)
	}
	if got := namaPool("/api/admin/upstreams/egress-pools?enabled=true"); len(got) != 1 || got[0] != "pool-sapuan-aktif" {
		t.Errorf("enabled=true = %v, mau hanya [pool-sapuan-aktif]", got)
	}
	if got := namaPool("/api/admin/upstreams/egress-pools"); len(got) != 2 {
		t.Errorf("tanpa enabled = %v, mau 2 pool", got)
	}
}

// LS-02 + LS-03: validasi query/status yang diselaraskan.
func TestSapuanAuditValidasiQueryDanStatus(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	// Provider + 2 health check + model/mapping + 2 baris harga
	// untuk membuktikan limit benar-benar diterapkan, bukan hanya
	// divalidasi.
	res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "prov-sapuan-ls", "kind": "openai",
		"base_url": "https://api.openai.com/v1",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("create provider status=%d body=%s", res.StatusCode, body)
	}
	var prov struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &prov)
	for i := 0; i < 2; i++ {
		if _, err := env.pool.Exec(ctx,
			`insert into health_checks (provider_id, status) values ($1, 'healthy')`, prov.ID); err != nil {
			t.Fatalf("sisip health check: %v", err)
		}
	}
	var modelID, mappingID string
	if err := env.pool.QueryRow(ctx, `
		insert into models (model_id, display_name)
		values ('model-sapuan-ls', 'Model Sapuan LS') returning id::text`).Scan(&modelID); err != nil {
		t.Fatalf("sisip model: %v", err)
	}
	if err := env.pool.QueryRow(ctx, `
		insert into provider_models (model_id, provider_id, upstream_model_name)
		values ($1, $2, 'model-sapuan-ls') returning id::text`, modelID, prov.ID).Scan(&mappingID); err != nil {
		t.Fatalf("sisip mapping: %v", err)
	}
	// Satu baris berlaku + satu riwayat lampau (indeks satu-harga-
	// berlaku melarang dua baris current).
	for _, q := range []string{
		`insert into model_pricing (provider_model_id, input_usd_per_mtok, output_usd_per_mtok)
		 values ($1, 1.0, 2.0)`,
		`insert into model_pricing (provider_model_id, input_usd_per_mtok, output_usd_per_mtok, effective_from, effective_to)
		 values ($1, 0.5, 1.0, now() - interval '2 days', now() - interval '1 day')`,
	} {
		if _, err := env.pool.Exec(ctx, q, mappingID); err != nil {
			t.Fatalf("sisip harga: %v", err)
		}
	}

	hitungItem := func(jalur string) int {
		res, body := client.do(http.MethodGet, jalur, nil, false)
		if res.StatusCode != http.StatusOK {
			t.Fatalf("GET %s status=%d body=%s", jalur, res.StatusCode, body)
		}
		var daftar struct {
			Items []json.RawMessage `json:"items"`
		}
		if err := json.Unmarshal(body, &daftar); err != nil {
			t.Fatalf("urai %s: %v", jalur, err)
		}
		return len(daftar.Items)
	}
	// LS-03 limit health-checks & pricing-history diterapkan.
	if n := hitungItem("/api/admin/upstreams/providers/" + prov.ID + "/health-checks?limit=1"); n != 1 {
		t.Errorf("health-checks?limit=1 = %d item, mau 1", n)
	}
	if n := hitungItem("/api/admin/upstreams/models/mappings/" + mappingID + "/pricing/history?limit=1"); n != 1 {
		t.Errorf("pricing/history?limit=1 = %d item, mau 1", n)
	}

	for _, k := range []struct {
		nama   string
		jalur  string
		status int
		kode   string
	}{
		// LS-03: limit rusak di kedua daftar baru -> 400.
		{"health limit rusak", "/api/admin/upstreams/providers/" + prov.ID + "/health-checks?limit=rusak", 400, "invalid_parameter"},
		{"health limit nol", "/api/admin/upstreams/providers/" + prov.ID + "/health-checks?limit=0", 400, "invalid_parameter"},
		{"pricing limit rusak", "/api/admin/upstreams/models/mappings/" + mappingID + "/pricing/history?limit=rusak", 400, "invalid_parameter"},
		{"pricing limit negatif", "/api/admin/upstreams/models/mappings/" + mappingID + "/pricing/history?limit=-1", 400, "invalid_parameter"},
		// LS-03: order requests selain asc/desc/kosong -> 400.
		{"order naik", "/api/admin/requests?order=naik", 400, "invalid_parameter"},
		{"order ASC kapital", "/api/admin/requests?order=ASC", 400, "invalid_parameter"},
		{"order asc", "/api/admin/requests?order=asc", 200, ""},
		{"order desc", "/api/admin/requests?order=desc", 200, ""},
		{"order kosong", "/api/admin/requests", 200, ""},
		// LS-02: user_id sesi bukan UUID -> 400; UUID sah tanpa
		// sesi -> 200 kosong.
		{"sessions user_id rusak", "/api/admin/access/sessions?user_id=bukan-uuid", 400, "invalid_parameter"},
		{"sessions user_id sah", "/api/admin/access/sessions?user_id=00000000-0000-0000-0000-0000000000aa", 200, ""},
		// LS-03: api key salah bentuk -> 404 (bukan 400).
		{"api key bukan uuid", "/api/admin/access/api-keys/bukan-uuid", 404, ""},
		{"api key allowed bukan uuid", "/api/admin/access/api-keys/bukan-uuid/allowed", 404, ""},
	} {
		res, body := client.do(http.MethodGet, k.jalur, nil, false)
		if res.StatusCode != k.status {
			t.Errorf("%s: GET %s status=%d, mau %d (body %s)", k.nama, k.jalur, res.StatusCode, k.status, body)
			continue
		}
		if k.kode != "" && !strings.Contains(string(body), `"`+k.kode+`"`) {
			t.Errorf("%s: body tanpa kode %q: %s", k.nama, k.kode, body)
		}
	}
}
