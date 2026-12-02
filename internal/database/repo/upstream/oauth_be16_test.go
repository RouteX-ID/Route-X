package upstream

// Uji pengunci BE-16 (issue #49): exchange ulang akun yang sama dengan
// kapitalisasi email berbeda TIDAK boleh membelah akun menjadi dua
// kredensial/sesi. Email dikanonikkan huruf kecil di SimpanHasilExchange
// dan kredensial lama ditemukan lewat sesi (bukan hanya label persis).

import (
	"context"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/security"
)

func TestBE16ExchangeUlangKapitalBerbedaTidakMembelahAkun(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	pool := newTestPool(ctx, t)
	cipher := testCipher(t, 0x0B)
	oauthRepo, err := NewOAuthRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	credRepo, err := NewCredentialRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	provider := seedProvider(ctx, t, pool, "be16-exchange")
	kedaluwarsa := time.Now().Add(time.Hour)

	// Exchange pertama: email kapital campuran, label mengikuti email mentah.
	cred1, meta1, err := oauthRepo.SimpanHasilExchange(ctx, SimpanHasilExchangeParams{
		ProviderID:   provider.ID,
		Label:        "oauth:Pemilik@Contoh.test",
		AccountEmail: "Pemilik@Contoh.test",
		AccountName:  "Pemilik",
		AccessToken:  security.Secret("akses-be16-pertama"),
		RefreshToken: security.Secret("refresh-be16"),
		ExpiresAt:    kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("SimpanHasilExchange pertama: %v", err)
	}

	// Exchange kedua: email huruf kecil semua (bentuk kanonik handler baru).
	cred2, meta2, err := oauthRepo.SimpanHasilExchange(ctx, SimpanHasilExchangeParams{
		ProviderID:   provider.ID,
		Label:        "oauth:pemilik@contoh.test",
		AccountEmail: "pemilik@contoh.test",
		AccountName:  "Pemilik",
		AccessToken:  security.Secret("akses-be16-kedua"),
		RefreshToken: security.Secret("refresh-be16"),
		ExpiresAt:    kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("SimpanHasilExchange kedua: %v", err)
	}

	if cred2 != cred1 {
		t.Errorf("kredensial terbelah: exchange pertama %s, kedua %s (BE-16)", cred1, cred2)
	}
	if meta2.ID != meta1.ID {
		t.Errorf("sesi terbelah: exchange pertama %s, kedua %s (BE-16)", meta1.ID, meta2.ID)
	}
	if meta2.AccountEmail != "pemilik@contoh.test" {
		t.Errorf("email tersimpan = %q, mau kanonik huruf kecil", meta2.AccountEmail)
	}
	// Rahasia kredensial yang sama kini yang terbaru.
	rahasia, err := credRepo.Reveal(ctx, cred1)
	if err != nil {
		t.Fatalf("Reveal: %v", err)
	}
	if rahasia.Reveal() != "akses-be16-kedua" {
		t.Errorf("access token = %q, mau akses-be16-kedua (diperbarui, bukan duplikat)", rahasia.Reveal())
	}
	// Tepat satu sesi dan satu kredensial OAuth untuk provider ini.
	sessions, err := oauthRepo.ListSessionsByProviderID(ctx, provider.ID)
	if err != nil {
		t.Fatalf("ListSessionsByProviderID: %v", err)
	}
	if len(sessions) != 1 {
		t.Errorf("jumlah sesi = %d, mau 1", len(sessions))
	}
	creds, err := credRepo.List(ctx, provider.ID)
	if err != nil {
		t.Fatalf("List kredensial: %v", err)
	}
	if len(creds) != 1 {
		t.Errorf("jumlah kredensial = %d, mau 1", len(creds))
	}
}
