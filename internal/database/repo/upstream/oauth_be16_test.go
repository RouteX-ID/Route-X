package upstream

// Uji pengunci BE-16 (issue #49): exchange ulang akun yang sama dengan
// kapitalisasi email berbeda TIDAK boleh membelah akun menjadi dua
// kredensial/sesi. Email dikanonikkan huruf kecil di SimpanHasilExchange
// dan kredensial lama ditemukan lewat sesi (bukan hanya label persis).

import (
	"context"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/oauth"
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

// Ronde 2 PR #54: baris sesi WARISAN yang sudah telanjur tersimpan
// ber-email kapital campuran (dari sebelum normalisasi B-1414) tidak
// boleh melahirkan sesi kedua saat exchange berikutnya tiba berhuruf
// kecil — kunci konflik upsert adalah teks persis, jadi baris lama
// harus dinormalkan dulu di dalam SimpanHasilExchange.
func TestBE16BarisWarisanKapitalTidakMembelahSesi(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	pool := newTestPool(ctx, t)
	cipher := testCipher(t, 0x0C)
	oauthRepo, err := NewOAuthRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	provider := seedProvider(ctx, t, pool, "be16-warisan")
	kedaluwarsa := time.Now().Add(time.Hour)

	cred1, meta1, err := oauthRepo.SimpanHasilExchange(ctx, SimpanHasilExchangeParams{
		ProviderID:   provider.ID,
		Label:        "oauth:pemilik@contoh.test",
		AccountEmail: "pemilik@contoh.test",
		AccountName:  "Pemilik",
		AccessToken:  security.Secret("akses-warisan-pertama"),
		RefreshToken: security.Secret("refresh-warisan"),
		ExpiresAt:    kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("SimpanHasilExchange pertama: %v", err)
	}

	// Simulasi baris warisan: kapital campuran tertulis langsung.
	if _, err := pool.Exec(ctx,
		`update provider_oauth_sessions set account_email = 'Pemilik@Contoh.test' where id = $1`,
		meta1.ID); err != nil {
		t.Fatalf("menulis baris warisan: %v", err)
	}

	cred2, meta2, err := oauthRepo.SimpanHasilExchange(ctx, SimpanHasilExchangeParams{
		ProviderID:   provider.ID,
		Label:        "oauth:pemilik@contoh.test",
		AccountEmail: "pemilik@contoh.test",
		AccountName:  "Pemilik",
		AccessToken:  security.Secret("akses-warisan-kedua"),
		RefreshToken: security.Secret("refresh-warisan"),
		ExpiresAt:    kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("SimpanHasilExchange kedua: %v", err)
	}
	if cred2 != cred1 || meta2.ID != meta1.ID {
		t.Errorf("akun terbelah oleh baris warisan: cred %s vs %s, sesi %s vs %s", cred1, cred2, meta1.ID, meta2.ID)
	}
	sessions, err := oauthRepo.ListSessionsByProviderID(ctx, provider.ID)
	if err != nil {
		t.Fatalf("ListSessionsByProviderID: %v", err)
	}
	if len(sessions) != 1 {
		t.Fatalf("jumlah sesi = %d, mau tepat 1", len(sessions))
	}
	if sessions[0].AccountEmail != "pemilik@contoh.test" {
		t.Errorf("email sesi tersimpan = %q, mau kanonik huruf kecil", sessions[0].AccountEmail)
	}
}

// Ronde 3 PR #54: akun yang SUDAH terbelah sebelum BE-16 (dua baris:
// warisan kapital + kanonik huruf kecil) tidak boleh membuat exchange
// berikutnya gagal 23505. Pencocokan persis menemukan baris kanonik
// lebih dulu, jadi UPDATE normalisasi tidak pernah dijalankan.
// URUTAN PENTING: baris warisan dibuat LEBIH DULU (created_at lebih
// awal, seperti di produksi — exchange pra-BE-16 menyimpan kapital,
// exchange pasca-BE-16 menyimpan kanonik); ListSessionsByProviderID
// mengurutkan created_at menaik, jadi tanpa pencocokan persis loop
// selalu berhenti di baris warisan dan UPDATE-nya menabrak baris
// kanonik (23505).
func TestBE16AkunSudahTerbelahTidakGagal23505(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()

	pool := newTestPool(ctx, t)
	cipher := testCipher(t, 0x0D)
	oauthRepo, err := NewOAuthRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewOAuthRepo: %v", err)
	}
	credRepo, err := NewCredentialRepo(pool, cipher)
	if err != nil {
		t.Fatalf("NewCredentialRepo: %v", err)
	}
	provider := seedProvider(ctx, t, pool, "be16-terbelah")
	kedaluwarsa := time.Now().Add(time.Hour)

	sisipkanSesi := func(email string) (string, string) {
		cred, err := credRepo.Create(ctx, CreateCredentialParams{
			ProviderID: provider.ID, Label: "oauth:" + email,
			Secret: security.Secret("akses-terbelah-" + email),
		})
		if err != nil {
			t.Fatalf("CreateCredential %s: %v", email, err)
		}
		id, err := newID()
		if err != nil {
			t.Fatalf("newID: %v", err)
		}
		enkripsi, err := cipher.EncryptSecret(security.Secret("refresh-terbelah"),
			security.OAuthSessionAAD(id))
		if err != nil {
			t.Fatalf("EncryptSecret: %v", err)
		}
		if _, err := pool.Exec(ctx, `
			insert into provider_oauth_sessions (
				id, provider_id, credential_id, account_email, account_name,
				client_id, encryption_key_id, refresh_token_encrypted,
				token_uri, redirect_uri, scopes, last_refreshed_at, last_refresh_error,
				enabled
			) values (
				$1, $2, $3, $4, $5,
				$6, $7, $8,
				$9, $10, $11, now(), null,
				true
			)`,
			id, provider.ID, cred.ID, email, "Pemilik",
			oauth.DefaultAntigravityClientID, cipher.KeyID(), enkripsi,
			oauth.GoogleTokenEndpoint, oauth.DefaultRedirectURI, []byte("[]"),
		); err != nil {
			t.Fatalf("menyisipkan sesi %s: %v", email, err)
		}
		return cred.ID, id
	}

	// Warisan dulu (created_at lebih awal), kanonik sesudahnya.
	_, idWarisan := sisipkanSesi("Pemilik@Contoh.test")
	credKanonik, idKanonik := sisipkanSesi("pemilik@contoh.test")

	// Exchange ulang akun yang sama: harus BERHASIL memakai baris
	// kanonik — bukan gagal 23505 karena menormalkan baris warisan.
	cred3, meta3, err := oauthRepo.SimpanHasilExchange(ctx, SimpanHasilExchangeParams{
		ProviderID:   provider.ID,
		Label:        "oauth:pemilik@contoh.test",
		AccountEmail: "pemilik@contoh.test",
		AccountName:  "Pemilik",
		AccessToken:  security.Secret("akses-terbelah-ketiga"),
		RefreshToken: security.Secret("refresh-terbelah"),
		ExpiresAt:    kedaluwarsa,
	})
	if err != nil {
		t.Fatalf("SimpanHasilExchange sesudah terbelah: %v", err)
	}
	if cred3 != credKanonik || meta3.ID != idKanonik {
		t.Errorf("exchange memakai baris warisan: cred %s vs %s, sesi %s vs %s", cred3, credKanonik, meta3.ID, idKanonik)
	}
	_ = idWarisan
}
