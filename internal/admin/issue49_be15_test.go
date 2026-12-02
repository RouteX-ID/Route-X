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
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/oauth"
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

// --- Ronde 2 PR #54: uji menembus titik-titik yang BENAR-BENAR diubah
// BE-15 (tinjauan Neon ronde 1 menunjukkan uji pertama hanya menyentuh
// deleteCredential, yang tidak berubah di PR ini). Kelima titik:
// toggleCredential (jalur no-op), setCredentialEgressPool,
// detachProviderModel, refreshOAuthSession, pastikanSesiMilikProvider.

func TestBE15EgressPoolDenganIDProviderKapital(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	providerRepo := upstream.NewProviderRepo(env.pool)
	credentialRepo, _ := upstream.NewCredentialRepo(env.pool, env.cipher)

	provA, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-eg-a", DisplayName: "BE15 Egress A", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provA: %v", err)
	}
	provB, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-eg-b", DisplayName: "BE15 Egress B", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provB: %v", err)
	}
	credA, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: provA.ID, Label: "key-be15-eg", Secret: security.Secret("GANTI_kunci_be15_eg"),
	})
	if err != nil {
		t.Fatalf("buat credA: %v", err)
	}
	credB, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: provB.ID, Label: "key-be15-eg-b", Secret: security.Secret("GANTI_kunci_be15_eg_b"),
	})
	if err != nil {
		t.Fatalf("buat credB: %v", err)
	}

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	atas := strings.ToUpper(provA.ID)

	// Kontrol negatif: kredensial B lewat path A kapital tetap 404.
	res, _ := client.do(http.MethodPut,
		"/api/admin/upstreams/providers/"+atas+"/credentials/"+credB.ID+"/egress-pool",
		map[string]any{"egress_pool_id": nil}, true)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("egress-pool credB lewat provA kapital = %d, mau 404", res.StatusCode)
	}
	// Jalur sah: lepas ikatan (no-op) kredensial A lewat path kapital.
	res, raw := client.do(http.MethodPut,
		"/api/admin/upstreams/providers/"+atas+"/credentials/"+credA.ID+"/egress-pool",
		map[string]any{"egress_pool_id": nil}, true)
	if res.StatusCode != http.StatusOK {
		t.Errorf("egress-pool credA lewat provA kapital = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
}

func TestBE15DetachModelDenganIDProviderKapital(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	providerRepo := upstream.NewProviderRepo(env.pool)
	modelRepo := upstream.NewModelRepo(env.pool)

	provA, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-dm-a", DisplayName: "BE15 Detach A", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provA: %v", err)
	}
	provB, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-dm-b", DisplayName: "BE15 Detach B", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provB: %v", err)
	}
	var modelID string
	if err := env.pool.QueryRow(ctx,
		`select id::text from models order by created_at limit 1`).Scan(&modelID); err != nil {
		t.Fatalf("ambil model katalog: %v", err)
	}
	pm, err := modelRepo.AttachProvider(ctx, upstream.AttachProviderParams{
		ModelID: modelID, ProviderID: provA.ID, UpstreamModelName: "model-be15",
	})
	if err != nil {
		t.Fatalf("AttachProvider: %v", err)
	}

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	// Kontrol negatif: detach lewat provider LAIN berhuruf kapital 404.
	res, _ := client.do(http.MethodDelete,
		"/api/admin/upstreams/providers/"+strings.ToUpper(provB.ID)+"/models/"+pm.ID, nil, true)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("detach lewat provB kapital = %d, mau 404", res.StatusCode)
	}
	if _, err := modelRepo.GetProviderModel(ctx, pm.ID); err != nil {
		t.Fatalf("pemetaan hilang sesudah detach yang ditolak: %v", err)
	}
	// Jalur sah: detach lewat pemilik berhuruf kapital berhasil.
	res, raw := client.do(http.MethodDelete,
		"/api/admin/upstreams/providers/"+strings.ToUpper(provA.ID)+"/models/"+pm.ID, nil, true)
	if res.StatusCode >= 300 {
		t.Fatalf("detach lewat provA kapital = %d, mau 2xx (body: %s)", res.StatusCode, raw)
	}
	if _, err := modelRepo.GetProviderModel(ctx, pm.ID); err == nil {
		t.Error("pemetaan masih ada sesudah detach yang menjawab 2xx")
	}
}

func TestBE15ToggleNoOpDenganIDProviderKapitalTanpaAudit(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	providerRepo := upstream.NewProviderRepo(env.pool)
	credentialRepo, _ := upstream.NewCredentialRepo(env.pool, env.cipher)

	prov, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-tg", DisplayName: "BE15 Toggle", Kind: "openai", BaseURL: "https://api.openai.com",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	cred, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "key-be15-tg", Secret: security.Secret("GANTI_kunci_be15_tg"),
	})
	if err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	// Kredensial baru aktif; toggle ke enabled=true adalah no-op
	// (B-469): jalur no-op menjawab 200 TANPA baris audit. Sebelum
	// BE-15, ID kapital membuat pemeriksaan no-op gagal dan permintaan
	// jatuh ke jalur transaksi yang menulis audit "toggle".
	res, raw := client.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+strings.ToUpper(prov.ID)+"/credentials/"+cred.ID+"/toggle",
		map[string]any{"enabled": true}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("toggle no-op kapital = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
	var n int
	if err := env.pool.QueryRow(ctx,
		`select count(*) from audit_logs where action = 'toggle' and resource_id = $1`,
		cred.ID).Scan(&n); err != nil {
		t.Fatalf("hitung audit toggle: %v", err)
	}
	if n != 0 {
		t.Errorf("baris audit toggle = %d, mau 0 — jalur no-op BE-15 tidak terambil untuk ID kapital", n)
	}
}

func TestBE15SesiOAuthDenganIDProviderKapital(t *testing.T) {
	env := setupTestEnv(t)
	ctx := context.Background()
	providerRepo := upstream.NewProviderRepo(env.pool)
	credentialRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	oauthRepo, err := upstream.NewOAuthRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	env.handlers.oauthRepo = oauthRepo
	env.handlers.oauthClient = oauth.NewGoogleOAuthClient(nil)

	prov, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-oauth", DisplayName: "BE15 OAuth", Kind: "google",
		BaseURL: "https://generativelanguage.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	provLain, err := providerRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-be15-oauth-b", DisplayName: "BE15 OAuth B", Kind: "google",
		BaseURL: "https://generativelanguage.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider lain: %v", err)
	}
	kedaluwarsa := time.Now().Add(time.Hour)
	cred, err := credentialRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "oauth:be15@contoh.test",
		Secret: security.Secret("GANTI_kunci_be15_oauth"), ExpiresAt: &kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}
	sesi, err := oauthRepo.UpsertSession(ctx, upstream.UpsertOAuthSessionParams{
		ProviderID: prov.ID, CredentialID: cred.ID,
		AccountEmail: "be15@contoh.test", ClientID: "client-be15",
		RefreshToken: security.Secret("refresh-be15"),
	})
	if err != nil {
		t.Fatalf("buat sesi: %v", err)
	}

	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	atas := strings.ToUpper(prov.ID)

	// pastikanSesiMilikProvider: toggle lewat provider LAIN kapital 404.
	res, _ := client.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+strings.ToUpper(provLain.ID)+"/oauth/sessions/"+sesi.ID+"/toggle",
		map[string]any{"enabled": false}, true)
	if res.StatusCode != http.StatusNotFound {
		t.Errorf("toggle sesi lewat provider lain kapital = %d, mau 404", res.StatusCode)
	}
	// Toggle lewat pemilik kapital: 200 dan sesi nonaktif.
	res, raw := client.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+atas+"/oauth/sessions/"+sesi.ID+"/toggle",
		map[string]any{"enabled": false}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("toggle sesi lewat pemilik kapital = %d, mau 200 (body: %s)", res.StatusCode, raw)
	}
	// refreshOAuthSession: sesi nonaktif menjawab 409 session_disabled,
	// BUKAN 404 — 404 di sini berarti pemeriksaan kepemilikan kapital
	// menggugurkannya sebelum keadaan sesi dinilai.
	res, raw = client.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+atas+"/oauth/refresh",
		map[string]any{"session_id": sesi.ID}, true)
	if res.StatusCode == http.StatusNotFound {
		t.Fatalf("refresh lewat pemilik kapital = 404 — pemeriksaan kepemilikan BE-15 menggugurkannya (body: %s)", raw)
	}
	periksaKonflik409(t, res, raw, "session_disabled", "tidak bisa di-refresh")
}
