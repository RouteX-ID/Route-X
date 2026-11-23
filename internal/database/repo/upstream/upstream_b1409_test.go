package upstream

// Spek pengunci B-1409 s/d B-1414 (Batch Perbaikan #37, Unit 6).
// Diadaptasi dari tes bukti sensus Putaran #37 pekerja W-E
// (pb37we_test.go) menjadi regresi permanen.

import (
	"context"
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/security"
)

// B-1409: alias yang dibuat dengan spasi pinggir harus tersimpan
// terpangkas dan bisa diselesaikan dengan nama bersihnya — Resolve
// adalah jalur tanya setiap request inference.
func TestB1409AddAliasMemangkasSpasiPinggir(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	models := NewModelRepo(pool)

	m, err := models.Create(ctx, CreateModelParams{ModelID: "b1409-model", DisplayName: "B1409"})
	if err != nil {
		t.Fatalf("Create model: %v", err)
	}
	a, err := models.AddAlias(ctx, m.ID, "  b1409-alias  ", nil)
	if err != nil {
		t.Fatalf("AddAlias: %v", err)
	}
	if a.Alias != "b1409-alias" {
		t.Errorf("alias tersimpan = %q, mau %q (terpangkas)", a.Alias, "b1409-alias")
	}
	if _, err := models.Resolve(ctx, "b1409-alias"); err != nil {
		t.Errorf("Resolve(b1409-alias) = %v, mau model %s", err, m.ID)
	}
	// Alias yang kosong sesudah dipangkas ditolak, bukan disimpan
	// sebagai baris lahir mati (pola FindByAlias di paket yang sama).
	if _, err := models.AddAlias(ctx, m.ID, "   ", nil); !errors.Is(err, repo.ErrInvalidReference) {
		t.Errorf("AddAlias spasi saja: err = %v, mau membungkus repo.ErrInvalidReference", err)
	}
}

// B-1410: VirtualAlias aturan routing yang dibuat dengan spasi
// pinggir harus tersimpan terpangkas — FindByAlias memangkas sisi
// tanyanya, jadi bentuk mentah tidak pernah ditemukan.
func TestB1410FindByAliasSpasiPinggir(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	routing := NewRoutingRepo(pool)

	alias := "  b1410-valias  "
	if _, err := routing.Create(ctx, CreateRoutingRuleParams{Name: "b1410-rule", VirtualAlias: &alias}); err != nil {
		t.Fatalf("Create rule: %v", err)
	}
	if _, err := routing.FindByAlias(ctx, "b1410-valias"); err != nil {
		t.Errorf("FindByAlias(b1410-valias) = %v, mau aturan yang baru dibuat", err)
	}
}

// B-1411: Search daftar provider/routing/model harus memangkas spasi
// pinggir, seperti Filter.Search traffic (B-1356).
func TestB1411SearchSpasiPinggir(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)

	providers := NewProviderRepo(pool)
	if _, err := providers.Create(ctx, CreateProviderParams{
		Name: "b1411prov", DisplayName: "B1411 Prov", Kind: KindOpenAICompatible, BaseURL: "http://127.0.0.1:9",
	}); err != nil {
		t.Fatalf("Create provider: %v", err)
	}
	// Kontrol positif.
	if got, _, err := providers.List(ctx, ProviderFilter{Search: "b1411prov"}, repo.Page{}); err != nil || len(got) != 1 {
		t.Fatalf("kontrol List provider search bersih: n=%d err=%v", len(got), err)
	}
	if got, _, err := providers.List(ctx, ProviderFilter{Search: "  b1411prov  "}, repo.Page{}); err != nil || len(got) != 1 {
		t.Errorf("List provider search ber-spasi: n=%d err=%v, mau 1", len(got), err)
	}

	routing := NewRoutingRepo(pool)
	if _, err := routing.Create(ctx, CreateRoutingRuleParams{Name: "b1411rule"}); err != nil {
		t.Fatalf("Create rule: %v", err)
	}
	if got, _, err := routing.List(ctx, RoutingRuleFilter{Search: "b1411rule"}, repo.Page{}); err != nil || len(got) != 1 {
		t.Fatalf("kontrol List routing search bersih: n=%d err=%v", len(got), err)
	}
	if got, _, err := routing.List(ctx, RoutingRuleFilter{Search: "  b1411rule  "}, repo.Page{}); err != nil || len(got) != 1 {
		t.Errorf("List routing search ber-spasi: n=%d err=%v, mau 1", len(got), err)
	}

	models := NewModelRepo(pool)
	if _, err := models.Create(ctx, CreateModelParams{ModelID: "b1411-model", DisplayName: "B1411"}); err != nil {
		t.Fatalf("Create model: %v", err)
	}
	if got, _, err := models.List(ctx, ModelFilter{Search: "b1411-model"}, repo.Page{}); err != nil || len(got) != 1 {
		t.Fatalf("kontrol List model search bersih: n=%d err=%v", len(got), err)
	}
	if got, _, err := models.List(ctx, ModelFilter{Search: "  b1411-model  "}, repo.Page{}); err != nil || len(got) != 1 {
		t.Errorf("List model search ber-spasi: n=%d err=%v, mau 1", len(got), err)
	}
}

// B-1412: UpdateRefreshStatus pada sesi yang tidak ada harus
// ErrNotFound, seperti UpdateRefreshToken dan
// UpdateCodeAssistProject di berkas yang sama.
func TestB1412UpdateRefreshStatusSesiHantu(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	oauthRepo, err := NewOAuthRepo(pool, testCipher(t, 0x37))
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	hantu, err := newID()
	if err != nil {
		t.Fatalf("newID: %v", err)
	}
	if err := oauthRepo.UpdateRefreshStatus(ctx, hantu, nil); !errors.Is(err, repo.ErrNotFound) {
		t.Errorf("UpdateRefreshStatus sesi hantu: err = %v, mau membungkus repo.ErrNotFound", err)
	}
}

// B-1413: scopes sesi yang rusak bentuknya di DB tidak boleh ditelan:
// GetSession harus mengembalikan error, bukan meta dengan Scopes
// kosong.
func TestB1413ScopesRusakTidakBolehDitelan(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	cipher := testCipher(t, 0x38)
	providers := NewProviderRepo(pool)
	creds, err := NewCredentialRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	oauthRepo, err := NewOAuthRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	p, err := providers.Create(ctx, CreateProviderParams{
		Name: "b1413oauth", DisplayName: "B1413 OAuth", Kind: KindGoogle, BaseURL: "https://example.invalid",
	})
	if err != nil {
		t.Fatalf("Create provider: %v", err)
	}
	c, err := creds.Create(ctx, CreateCredentialParams{
		ProviderID: p.ID, Label: "oauth:b1413@example.com", Secret: security.Secret("access-token-uji"),
	})
	if err != nil {
		t.Fatalf("Create credential: %v", err)
	}
	meta, err := oauthRepo.UpsertSession(ctx, UpsertOAuthSessionParams{
		ProviderID: p.ID, CredentialID: c.ID, AccountEmail: "b1413@example.com",
		Scopes: []string{"scope-a", "scope-b"}, RefreshToken: security.Secret("refresh-token-uji"),
	})
	if err != nil {
		t.Fatalf("UpsertSession: %v", err)
	}
	// Kontrol positif: scopes sehat terbaca utuh.
	if len(meta.Scopes) != 2 {
		t.Fatalf("kontrol scopes sehat: %v", meta.Scopes)
	}
	// Rusak bentuk scopes di luar jalur repo (tiruan korupsi/edit manual DB).
	if _, err := pool.Exec(ctx, `update provider_oauth_sessions set scopes = '"bukan-array"'::jsonb where id = $1`, meta.ID); err != nil {
		t.Fatalf("merusak scopes: %v", err)
	}
	got, err := oauthRepo.GetSession(ctx, meta.ID)
	if err == nil {
		t.Errorf("GetSession scopes rusak: err = nil dan Scopes = %v, mau error yang menyatakan scopes tidak bisa dibaca", got.Scopes)
	}
}

// B-1414: upsert sesi untuk akun yang sama dengan kapitalisasi email
// berbeda harus memperbarui sesi yang sama (satu akun = satu sesi per
// provider), bukan membuat sesi kedua.
func TestB1414UpsertEmailKapitalisasiBerbeda(t *testing.T) {
	ctx := context.Background()
	pool := newTestPool(ctx, t)
	cipher := testCipher(t, 0x39)
	providers := NewProviderRepo(pool)
	creds, err := NewCredentialRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	oauthRepo, err := NewOAuthRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	p, err := providers.Create(ctx, CreateProviderParams{
		Name: "b1414oauth", DisplayName: "B1414 OAuth", Kind: KindGoogle, BaseURL: "https://example.invalid",
	})
	if err != nil {
		t.Fatalf("Create provider: %v", err)
	}
	c, err := creds.Create(ctx, CreateCredentialParams{
		ProviderID: p.ID, Label: "oauth:b1414@example.com", Secret: security.Secret("access-token-uji"),
	})
	if err != nil {
		t.Fatalf("Create credential: %v", err)
	}
	pertama, err := oauthRepo.UpsertSession(ctx, UpsertOAuthSessionParams{
		ProviderID: p.ID, CredentialID: c.ID, AccountEmail: "  B1414@Example.com  ",
		RefreshToken: security.Secret("refresh-token-uji"),
	})
	if err != nil {
		t.Fatalf("UpsertSession pertama: %v", err)
	}
	// Email tersimpan adalah bentuk ternormalisasi (pangkas + huruf kecil).
	if pertama.AccountEmail != "b1414@example.com" {
		t.Errorf("email tersimpan = %q, mau %q (ternormalisasi)", pertama.AccountEmail, "b1414@example.com")
	}
	if _, err := oauthRepo.UpsertSession(ctx, UpsertOAuthSessionParams{
		ProviderID: p.ID, CredentialID: c.ID, AccountEmail: "b1414@example.com",
		RefreshToken: security.Secret("refresh-token-uji-2"),
	}); err != nil {
		t.Fatalf("UpsertSession kedua: %v", err)
	}
	sessions, err := oauthRepo.ListSessionsByProviderID(ctx, p.ID)
	if err != nil {
		t.Fatalf("ListSessionsByProviderID: %v", err)
	}
	if len(sessions) != 1 {
		t.Errorf("jumlah sesi untuk satu akun = %d, mau 1 (upsert kedua memperbarui, bukan menggandakan)", len(sessions))
	}
}
