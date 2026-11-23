package upstream

import (
	"context"
	"testing"
	"time"
)

// Spek pengunci B-1267 di lapisan data: sakelar system_as_user
// tersimpan, terbaca kembali, bisa dibalik lewat Update sebagian, dan
// ikut terbawa RouteCandidates — rantai yang mengantarnya ke
// ProviderTarget gateway. Bawaan kolom (migrasi 0031) adalah false:
// provider yang dibuat tanpa menyebutnya berperilaku seperti sebelum
// fitur ini ada.
func TestProviderSystemAsUserIntegration(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	pool := newTestPool(ctx, t)
	providers := NewProviderRepo(pool)

	bawaan, err := providers.Create(ctx, CreateProviderParams{
		Name: "google-bawaan", DisplayName: "Google Bawaan", Kind: KindGoogle,
		BaseURL: "https://generativelanguage.googleapis.com",
	})
	if err != nil {
		t.Fatalf("Create bawaan: %v", err)
	}
	if bawaan.SystemAsUser {
		t.Error("provider tanpa penyebutan harus SystemAsUser=false (bawaan migrasi 0031)")
	}

	nyala, err := providers.Create(ctx, CreateProviderParams{
		Name: "antigravity-nyala", DisplayName: "Antigravity Nyala", Kind: KindGoogle,
		BaseURL:      "https://daily-cloudcode-pa.googleapis.com",
		SystemAsUser: ptr(true),
	})
	if err != nil {
		t.Fatalf("Create nyala: %v", err)
	}
	if !nyala.SystemAsUser {
		t.Fatal("Create dengan SystemAsUser=true tidak tersimpan")
	}

	dibaca, err := providers.Get(ctx, nyala.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if !dibaca.SystemAsUser {
		t.Error("Get tidak membaca kembali system_as_user=true")
	}

	// Update yang tidak menyebut sakelar tidak boleh mengubahnya.
	digantiNama, err := providers.Update(ctx, nyala.ID, UpdateProviderParams{
		DisplayName: ptr("Antigravity Nyala Baru"),
	})
	if err != nil {
		t.Fatalf("Update nama: %v", err)
	}
	if !digantiNama.SystemAsUser {
		t.Error("Update tanpa penyebutan membalik sakelar menjadi false")
	}

	// Balikan eksplisit tersimpan.
	dimatikan, err := providers.Update(ctx, nyala.ID, UpdateProviderParams{
		SystemAsUser: ptr(false),
	})
	if err != nil {
		t.Fatalf("Update sakelar: %v", err)
	}
	if dimatikan.SystemAsUser {
		t.Error("Update SystemAsUser=false tidak tersimpan")
	}
	if _, err := providers.Update(ctx, nyala.ID, UpdateProviderParams{
		SystemAsUser: ptr(true),
	}); err != nil {
		t.Fatalf("Update sakelar nyala lagi: %v", err)
	}

	// Kandidat rute membawa sakelarnya ke gateway.
	model := seedModel(ctx, t, pool, "gemini-b1267", CapText)
	seedAttachment(ctx, t, pool, model.ID, nyala.ID, nil)
	kandidat, err := providers.RouteCandidates(ctx, RouteQuery{ModelID: model.ID})
	if err != nil {
		t.Fatalf("RouteCandidates: %v", err)
	}
	if len(kandidat) != 1 {
		t.Fatalf("mau 1 kandidat, dapat %d", len(kandidat))
	}
	if !kandidat[0].SystemAsUser {
		t.Error("RouteCandidates tidak membawa system_as_user=true")
	}
}
