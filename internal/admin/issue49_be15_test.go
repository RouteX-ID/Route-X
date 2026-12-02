package admin

// Uji pengunci BE-15 (issue #49): perbandingan kepemilikan ProviderID
// di handler bersarang tidak peka kapital. ID provider dari path bisa
// tiba berhuruf kapital (tautan/ID yang disalin dari sistem lain);
// repo mengkanonikkannya, jadi pemeriksaan persis lama menjawab 404
// palsu untuk kredensial yang sah milik provider itu — sementara
// ketidakcocokan sungguhan tetap 404 anti-bocor (B-1516).

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/security"
)

func TestBE15HapusKredensialDenganIDProviderKapital(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()

	providerRepo := upstream.NewProviderRepo(env.pool)
	credentialRepo, _ := upstream.NewCredentialRepo(env.pool, env.cipher)

	provA, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-a", DisplayName: "Provider BE15 A", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provA: %v", err)
	}
	provB, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-b", DisplayName: "Provider BE15 B", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provB: %v", err)
	}
	credA, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: provA.ID, Label: "key-be15", Secret: security.Secret("sk-be15"),
	})
	if err != nil {
		t.Fatalf("buat credA: %v", err)
	}

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	// Kontrol negatif: lewat provider LAIN berhuruf kapital tetap 404.
	res, _ := client.do(http.MethodDelete,
		"/api/admin/upstreams/providers/"+strings.ToUpper(provB.ID)+"/credentials/"+credA.ID, nil, true)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("hapus credA lewat provB kapital = %d, mau 404", res.StatusCode)
	}

	// Jalur sah: lewat provider PEMILIK berhuruf kapital harus berhasil.
	res, raw := client.do(http.MethodDelete,
		"/api/admin/upstreams/providers/"+strings.ToUpper(provA.ID)+"/credentials/"+credA.ID, nil, true)
	if res.StatusCode == http.StatusNotFound {
		t.Fatalf("hapus credA lewat provA kapital = 404 — 404 palsu BE-15 (body: %s)", raw)
	}
	if res.StatusCode >= 300 {
		t.Fatalf("hapus credA lewat provA kapital = %d, mau 2xx (body: %s)", res.StatusCode, raw)
	}
	if _, err := credentialRepo.Get(ctx, credA.ID); err == nil {
		t.Error("kredensial masih ada sesudah penghapusan yang menjawab 2xx")
	}
}
