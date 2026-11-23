package admin

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

func kodeGalatBody(t *testing.T, body []byte) string {
	t.Helper()
	var env struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if err := json.Unmarshal(body, &env); err != nil {
		t.Fatalf("urai envelope error: %v (body %s)", err, body)
	}
	return env.Error.Code
}

// TestB1514CreateEgressPoolURLKosongKodeMissing adalah pengunci
// B-1514: cabang missing_proxy_url di createEgressPool tak
// pernah tercapai karena ValidateProxyURL menolak URL kosong
// lebih dulu sebagai invalid_proxy_url (skema kosong). Cek
// kosong kini berjalan lebih dulu, sesuai maksud kode khususnya
// dan sejajar penjaga "!= \"\"" di updateEgressPool.
func TestB1514CreateEgressPoolURLKosongKodeMissing(t *testing.T) {
	env := setupTestEnv(t)
	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)
	const url = "/api/admin/upstreams/egress-pools"

	res, body := c.do(http.MethodPost, url, map[string]any{
		"name": "pool-b1514", "proxy_url": "",
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("proxy_url kosong: status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if kode := kodeGalatBody(t, body); kode != "missing_proxy_url" {
		t.Errorf("proxy_url kosong: code = %q, mau missing_proxy_url (body: %s)", kode, body)
	}

	// Kontrol: URL terisi tetapi skemanya ditolak tetap
	// invalid_proxy_url — urutan validasi untuk nilai terisi
	// tidak berubah.
	res, body = c.do(http.MethodPost, url, map[string]any{
		"name": "pool-b1514-kontrol", "proxy_url": "ftp://proxy.contoh.id:2121",
	}, true)
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("proxy_url skema ftp: status = %d, mau 400 (body: %s)", res.StatusCode, body)
	}
	if kode := kodeGalatBody(t, body); kode != "invalid_proxy_url" {
		t.Errorf("proxy_url skema ftp: code = %q, mau invalid_proxy_url (body: %s)", kode, body)
	}
}

// TestB1516SetEgressPoolBedaPemilik404 adalah pengunci B-1516:
// setCredentialEgressPool dulu menjawab 403 "Kredensial bukan
// milik provider ini" untuk kredensial milik provider lain —
// membenarkan keberadaan kredensial itu, sementara operasi
// saudara (sesi OAuth, detach pemetaan) menjawab 404 anti-bocor
// untuk ketidakcocokan pemilik yang sama. Kini ketidakcocokan
// menjawab 404 yang tak terbedakan dari kredensial tak ada.
func TestB1516SetEgressPoolBedaPemilik404(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()

	providerRepo := upstream.NewProviderRepo(env.pool)
	credentialRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	provA, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1516-a", DisplayName: "Provider B-1516 A", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provider A: %v", err)
	}
	provB, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-b1516-b", DisplayName: "Provider B-1516 B", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provider B: %v", err)
	}
	credB, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: provB.ID, Label: "key-b1516", Secret: security.Secret("GANTI_kunci_uji_b1516"),
	})
	if err != nil {
		t.Fatalf("buat kredensial B: %v", err)
	}
	credA, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: provA.ID, Label: "key-b1516-a", Secret: security.Secret("GANTI_kunci_uji_b1516_a"),
	})
	if err != nil {
		t.Fatalf("buat kredensial A: %v", err)
	}

	c := env.newClient(t)
	c.login("superadmin@routex.internal", testPassword)

	// Kredensial milik B diminta lewat path A: 404 anti-bocor.
	urlSalah := "/api/admin/upstreams/providers/" + provA.ID + "/credentials/" + credB.ID + "/egress-pool"
	res, body := c.do(http.MethodPut, urlSalah, map[string]any{"egress_pool_id": nil}, true)
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("kredensial beda pemilik: status = %d, mau 404 (body: %s)", res.StatusCode, body)
	}
	if kode := kodeGalatBody(t, body); kode != "not_found" {
		t.Errorf("kredensial beda pemilik: code = %q, mau not_found (body: %s)", kode, body)
	}

	// Kontrol: kredensial yang memang milik A menjawab normal
	// (lepas ikatan saat tak terikat adalah no-op 200).
	urlBenar := "/api/admin/upstreams/providers/" + provA.ID + "/credentials/" + credA.ID + "/egress-pool"
	res, body = c.do(http.MethodPut, urlBenar, map[string]any{"egress_pool_id": nil}, true)
	if res.StatusCode != http.StatusOK {
		t.Errorf("kredensial pemilik sah: status = %d, mau 200 (body: %s)", res.StatusCode, body)
	}
}
