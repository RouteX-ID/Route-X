package admin

// Uji pengunci Putaran #53 (K-2): validasi pasangan relay B-1304 dulu
// hanya berjalan pada jalur IKAT (buat/ubah provider menilai pool
// providernya sendiri; set pool kredensial menilai base_url saat itu).
// Dua urutan operasi yang masing-masing sah bisa menyelipkan pasangan
// yang pasti gagal saat pemakaian:
//
//  1. Ikat pool relay ke kredensial pada base_url port 443 (sah), lalu
//     ubah base_url provider ke port 8443 — perubahan base_url tidak
//     menilai ulang pool milik kredensial.
//  2. Ubah URL sebuah pool dari proxy maju (sah untuk :8443) menjadi
//     relay generik — perubahan URL pool tidak menilai pasangan
//     pemakainya sama sekali.
//
// Kedua urutan kini ditolak 400 relay_target_forbidden dengan pesan
// yang sama seperti penolakan B-1304; kontrol positifnya (pasangan yang
// tetap sah) tetap lolos.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

const (
	baseTerlarangP53 = "https://api.example.com:8443/v1"
	baseSahP53       = "https://api.example.com/v1"
	urlRelayP53      = "https://routex-relay-uji.workers.dev"
)

func siapkanPasanganP53(t *testing.T) (*testEnv, *adminClient, *upstream.EgressPool, *upstream.EgressPool) {
	t.Helper()
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	egressRepo, err := upstream.NewEgressRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewEgressRepo: %v", err)
	}
	env.handlers.egressRepo = egressRepo

	aktif := true
	poolRelay, err := egressRepo.Create(context.Background(), upstream.CreateEgressParams{
		Name: "pool-relay-p53", Kind: upstream.EgressHTTP,
		ProxyURL: security.Secret(urlRelayP53), Enabled: &aktif,
	})
	if err != nil {
		t.Fatalf("buat pool relay: %v", err)
	}
	poolBiasa, err := egressRepo.Create(context.Background(), upstream.CreateEgressParams{
		Name: "pool-biasa-p53", Kind: upstream.EgressHTTP,
		ProxyURL: security.Secret("http://127.0.0.1:18080"), Enabled: &aktif,
	})
	if err != nil {
		t.Fatalf("buat pool biasa: %v", err)
	}
	return env, c, poolRelay, poolBiasa
}

func buatProviderP53(t *testing.T, c *adminClient, nama, base string, poolID *string) string {
	t.Helper()
	body := map[string]any{"name": nama, "kind": "openai_compatible", "base_url": base}
	if poolID != nil {
		body["egress_pool_id"] = *poolID
	}
	res, respBody := c.do(http.MethodPost, "/api/admin/upstreams/providers", body, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat provider %s: status %d (body: %s)", nama, res.StatusCode, respBody)
	}
	var prov struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(respBody, &prov); err != nil || prov.ID == "" {
		t.Fatalf("urai provider %s: %v (body: %s)", nama, err, respBody)
	}
	return prov.ID
}

func buatKredensialP53(t *testing.T, env *testEnv, providerID, label string) string {
	t.Helper()
	credRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	cred, err := credRepo.Create(context.Background(), upstream.CreateCredentialParams{
		ProviderID: providerID, Label: label, Secret: security.Secret("GANTI_kunci_uji_p53"),
	})
	if err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}
	return cred.ID
}

// Urutan 1: pool relay terikat ke kredensial lebih dulu (sah), lalu
// base_url provider digeser ke :8443 → wajib 400.
func TestP53UbahBaseURLMenilaiPoolKredensial(t *testing.T) {
	env, c, poolRelay, poolBiasa := siapkanPasanganP53(t)
	provID := buatProviderP53(t, c, "prov-p53-urutan1", baseSahP53, nil)
	credID := buatKredensialP53(t, env, provID, "kunci-p53-urutan1")
	urlPool := "/api/admin/upstreams/providers/" + provID + "/credentials/" + credID + "/egress-pool"

	res, body := c.do(http.MethodPut, urlPool, map[string]any{"egress_pool_id": poolRelay.ID}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("ikat pool relay ke kredensial (sah): status %d (body: %s)", res.StatusCode, body)
	}

	res, body = c.do(http.MethodPut, "/api/admin/upstreams/providers/"+provID, map[string]any{
		"base_url": baseTerlarangP53,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("ubah base_url ke :8443 saat kredensial berpool relay: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}

	// Kontrol: pool kredensial diganti pool BIASA lebih dulu — base_url
	// yang sama kini sah (aturan khusus relay generik) → 200.
	res, body = c.do(http.MethodPut, urlPool, map[string]any{"egress_pool_id": poolBiasa.ID}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("ikat pool biasa ke kredensial: status %d (body: %s)", res.StatusCode, body)
	}
	res, body = c.do(http.MethodPut, "/api/admin/upstreams/providers/"+provID, map[string]any{
		"base_url": baseTerlarangP53,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Errorf("ubah base_url ke :8443 saat kredensial berpool biasa: status %d, mau 200 (body: %s)", res.StatusCode, body)
	}
}

// Urutan 2a: URL pool yang terikat di tingkat PROVIDER berubah dari
// proxy maju menjadi relay generik melawan base_url :8443 → wajib 400.
func TestP53UbahURLPoolMenilaiPasanganProvider(t *testing.T) {
	_, c, _, poolBiasa := siapkanPasanganP53(t)
	_ = buatProviderP53(t, c, "prov-p53-urutan2a", baseTerlarangP53, &poolBiasa.ID)

	res, body := c.do(http.MethodPut, "/api/admin/upstreams/egress-pools/"+poolBiasa.ID, map[string]any{
		"proxy_url": urlRelayP53,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("ubah URL pool menjadi relay saat provider :8443 terikat: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}

	// Kontrol: URL diganti ke proxy maju lain → 200.
	res, body = c.do(http.MethodPut, "/api/admin/upstreams/egress-pools/"+poolBiasa.ID, map[string]any{
		"proxy_url": "http://proxy-kedua.contoh.internal:3128",
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Errorf("ubah URL pool ke proxy maju lain: status %d, mau 200 (body: %s)", res.StatusCode, body)
	}
}

// Urutan 2b: sama seperti 2a tetapi ikatannya di tingkat KREDENSIAL.
func TestP53UbahURLPoolMenilaiPasanganKredensial(t *testing.T) {
	env, c, _, poolBiasa := siapkanPasanganP53(t)
	provID := buatProviderP53(t, c, "prov-p53-urutan2b", baseTerlarangP53, nil)
	credID := buatKredensialP53(t, env, provID, "kunci-p53-urutan2b")

	res, body := c.do(http.MethodPut,
		"/api/admin/upstreams/providers/"+provID+"/credentials/"+credID+"/egress-pool",
		map[string]any{"egress_pool_id": poolBiasa.ID}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("ikat pool biasa ke kredensial (sah untuk :8443): status %d (body: %s)", res.StatusCode, body)
	}

	res, body = c.do(http.MethodPut, "/api/admin/upstreams/egress-pools/"+poolBiasa.ID, map[string]any{
		"proxy_url": urlRelayP53,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "pool relay generik") {
		t.Errorf("ubah URL pool menjadi relay saat kredensial provider :8443 terikat: status %d, mau 400 berisi pesan relay (body: %s)", res.StatusCode, body)
	}
}
