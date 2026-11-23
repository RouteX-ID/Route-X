package admin

// Uji pengunci B-1304: penolakan tujuan relay generik (PeriksaTujuanRelay,
// B-1287) wajib muncul saat PEMASANGAN pool, bukan baru saat pemakaian.
// Sebelum perbaikan, admin bisa mengikat pool relay Deno/Worker ke
// provider ber-base_url http atau berport non-443; ikatan tersimpan
// "berhasil" dan kegagalannya baru meledak pada permintaan pertama
// lewat RelayRoundTripper. Kini keempat jalur ikat — buat provider,
// ubah provider, buat kredensial, set pool kredensial — menolak
// dengan 400 dan pesan yang sama persis seperti penolakan saat
// pemakaian. Pool non-relay dan tujuan https:443 tetap lolos.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestB1304AttachRelayMenolakTujuanTerlarang(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	egressRepo, err := upstream.NewEgressRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewEgressRepo: %v", err)
	}
	env.handlers.egressRepo = egressRepo
	provRepo := upstream.NewProviderRepo(env.pool)
	credRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}

	aktif := true
	poolRelay, err := egressRepo.Create(ctx, upstream.CreateEgressParams{
		Name: "pool-relay-b1304", Kind: upstream.EgressHTTP,
		ProxyURL: security.Secret("https://routex-relay-uji.workers.dev"), Enabled: &aktif,
	})
	if err != nil {
		t.Fatalf("buat pool relay: %v", err)
	}
	poolBiasa, err := egressRepo.Create(ctx, upstream.CreateEgressParams{
		Name: "pool-biasa-b1304", Kind: upstream.EgressHTTP,
		ProxyURL: security.Secret("http://127.0.0.1:18080"), Enabled: &aktif,
	})
	if err != nil {
		t.Fatalf("buat pool biasa: %v", err)
	}

	const baseTerlarang = "https://api.example.com:8443/v1" // https tetapi port bukan 443
	const baseSah = "https://api.example.com/v1"

	// 1. Buat provider langsung terikat pool relay + tujuan terlarang → 400.
	res, body := c.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "prov-b1304-terlarang", "kind": "openai_compatible",
		"base_url": baseTerlarang, "egress_pool_id": poolRelay.ID,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("buat provider terlarang: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}

	// 2. Kontrol: pool relay yang sama + tujuan sah → 201.
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "prov-b1304-sah", "kind": "openai_compatible",
		"base_url": baseSah, "egress_pool_id": poolRelay.ID,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Errorf("buat provider sah: status %d, mau 201 (body: %s)", res.StatusCode, body)
	}

	// Provider tujuan terlarang TANPA pool (sah — dibuat lewat repo).
	provTelanjang, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1304-telanjang", DisplayName: "prov-b1304-telanjang",
		Kind: "openai_compatible", BaseURL: baseTerlarang,
	})
	if err != nil {
		t.Fatalf("buat provider telanjang: %v", err)
	}

	// 3. Ubah provider: ikat pool relay ke provider tujuan terlarang → 400.
	res, body = c.do(http.MethodPut, "/api/admin/upstreams/providers/"+provTelanjang.ID, map[string]any{
		"egress_pool_id": poolRelay.ID,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("ubah provider ikat relay: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}

	// 4. Buat kredensial terikat pool relay pada provider itu → 400.
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers/"+provTelanjang.ID+"/credentials", map[string]any{
		"label": "kunci-b1304", "api_key": "GANTI_kunci_uji_b1304",
		"egress_pool_id": poolRelay.ID,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("buat kredensial ikat relay: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}

	// 5. Set pool kredensial yang sudah ada ke pool relay → 400;
	//    ke pool BIASA (non-relay) → 200 walau tujuannya terlarang
	//    untuk relay (aturan ini khusus pool relay generik).
	cred, err := credRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: provTelanjang.ID, Label: "kunci-b1304-ada",
		Secret: security.Secret("GANTI_kunci_uji_b1304_ada"),
	})
	if err != nil {
		t.Fatalf("buat kredensial repo: %v", err)
	}
	urlPool := "/api/admin/upstreams/providers/" + provTelanjang.ID + "/credentials/" + cred.ID + "/egress-pool"
	res, body = c.do(http.MethodPut, urlPool, map[string]any{"egress_pool_id": poolRelay.ID}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("set pool kredensial ke relay: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}
	res, body = c.do(http.MethodPut, urlPool, map[string]any{"egress_pool_id": poolBiasa.ID}, true)
	if res.StatusCode != http.StatusOK {
		t.Errorf("set pool kredensial ke pool biasa: status %d, mau 200 (body: %s)", res.StatusCode, body)
	}

	// 6. Kontrol buat kredensial: pool relay pada provider tujuan sah → 201.
	var provSah struct {
		ID string `json:"id"`
	}
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "prov-b1304-sah2", "kind": "openai_compatible", "base_url": baseSah,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider sah kedua: status %d (body: %s)", res.StatusCode, body)
	}
	_ = json.Unmarshal(body, &provSah)
	res, body = c.do(http.MethodPost, "/api/admin/upstreams/providers/"+provSah.ID+"/credentials", map[string]any{
		"label": "kunci-b1304-sah", "api_key": "GANTI_kunci_uji_b1304_sah",
		"egress_pool_id": poolRelay.ID,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Errorf("buat kredensial relay sah: status %d, mau 201 (body: %s)", res.StatusCode, body)
	}
}
