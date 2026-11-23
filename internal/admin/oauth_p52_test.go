package admin

import (
	"net/http"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/security"
)

// TestP52RefreshManualMencatatGagalDekripsi membuktikan K-1 Putaran #52 di
// jalur refresh manual admin: sesi yang refresh token-nya tak terbaca
// (ciphertext dirusak) dijawab 502 generik DAN kegagalannya tercatat di
// last_refresh_error — versi lama menjawab 502 yang sama tetapi status
// sesi tetap kosong, sehingga sesi tampil sehat di UI.
func TestP52RefreshManualMencatatGagalDekripsi(t *testing.T) {
	env := setupTestEnv(t)
	ctx := t.Context()

	provRepo := upstream.NewProviderRepo(env.pool)
	prov, err := provRepo.Create(ctx, upstream.CreateProviderParams{
		Name: "prov-p52-k1", DisplayName: "Provider P52 K1", Kind: "google",
		BaseURL: "https://generativelanguage.googleapis.com",
	})
	if err != nil {
		t.Fatalf("buat provider: %v", err)
	}
	credRepo, err := upstream.NewCredentialRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	kedaluwarsa := time.Now().Add(time.Hour)
	cred, err := credRepo.Create(ctx, upstream.CreateCredentialParams{
		ProviderID: prov.ID, Label: "oauth:prov-p52-k1",
		Secret: security.Secret("akses-p52-k1"), ExpiresAt: &kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("buat kredensial: %v", err)
	}
	oauthRepo, err := upstream.NewOAuthRepo(env.pool, env.cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	meta, err := oauthRepo.UpsertSession(ctx, upstream.UpsertOAuthSessionParams{
		ProviderID:   prov.ID,
		CredentialID: cred.ID,
		AccountEmail: "p52-k1@contoh.test",
		ClientID:     "client-p52-k1",
		RefreshToken: security.Secret("refresh-p52-k1"),
	})
	if err != nil {
		t.Fatalf("UpsertSession: %v", err)
	}
	env.handlers.oauthRepo = oauthRepo
	env.handlers.oauthClient = oauth.NewGoogleOAuthClient(nil)

	// Rusak ciphertext refresh token: dekripsi wajib gagal (AEAD).
	if _, err := env.pool.Exec(ctx,
		`update provider_oauth_sessions set refresh_token_encrypted = refresh_token_encrypted || 'x' where id = $1`,
		meta.ID); err != nil {
		t.Fatalf("merusak ciphertext sesi: %v", err)
	}

	client := env.newClient(t)
	client.login(env.adminUser.Email, testPassword)
	res, body := client.do(http.MethodPost,
		"/api/admin/upstreams/providers/"+prov.ID+"/oauth/refresh",
		map[string]any{"session_id": meta.ID}, true)
	if res.StatusCode != http.StatusBadGateway {
		t.Fatalf("refresh manual sesi rusak: status %d, mau 502 (body %s)", res.StatusCode, body)
	}

	sesudah, err := oauthRepo.GetSession(ctx, meta.ID)
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if sesudah.LastRefreshError == nil || *sesudah.LastRefreshError == "" {
		t.Errorf("last_refresh_error kosong sesudah refresh manual gagal dekripsi, ingin tercatat")
	}
}
