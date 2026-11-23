package worker

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/oauth"
	"github.com/NexGen-X/Route-X/internal/security"
)

// penyegarUjiP52 menyusun PenyegarOAuth uji di atas lingkungan G8 dengan
// klien token palsu.
func penyegarUjiP52(env *lingkunganRefreshG8, klien OAuthTokenRefresher) *PenyegarOAuth {
	return &PenyegarOAuth{
		pool:      env.pool,
		oauthRepo: env.oauthRepo,
		deps:      env.deps(klien),
		logger:    slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
}

// kecilkanTungguKunciP52 mengecilkan jeda/batas tunggu kunci refresh
// selama satu test (K-2) dan memulihkannya sesudahnya.
func kecilkanTungguKunciP52(t *testing.T, jeda, batas time.Duration) {
	t.Helper()
	jedaLama, batasLama := jedaTungguKunciRefreshOAuth, batasTungguKunciRefreshOAuth
	jedaTungguKunciRefreshOAuth, batasTungguKunciRefreshOAuth = jeda, batas
	t.Cleanup(func() {
		jedaTungguKunciRefreshOAuth, batasTungguKunciRefreshOAuth = jedaLama, batasLama
	})
}

// TestP52RefreshProviderMencatatGagalDekripsi membuktikan K-1 Putaran #52:
// sesi yang refresh token-nya tak terbaca (ciphertext dirusak) wajib
// meninggalkan catatan di last_refresh_error sesudah refresh on-demand
// gagal memuatnya — versi lama hanya menulis log, sehingga sesi tampil
// sehat di UI tanpa catatan apa pun.
func TestP52RefreshProviderMencatatGagalDekripsi(t *testing.T) {
	tanpaJeda(t)
	ctx := context.Background()
	env := siapkanRefreshG8(t, false)

	if _, err := env.pool.Exec(ctx,
		`update provider_oauth_sessions set refresh_token_encrypted = refresh_token_encrypted || 'x' where id = $1`,
		env.meta.ID); err != nil {
		t.Fatalf("merusak ciphertext sesi: %v", err)
	}
	klien := &klienOAuthPalsu{perilaku: func(int) (*oauth.TokenResult, error) {
		return &oauth.TokenResult{AccessToken: security.Secret("akses-p52"), ExpiresIn: 3600}, nil
	}}
	p := penyegarUjiP52(env, klien)

	if err := p.RefreshProvider(ctx, env.meta.ProviderID); err != nil {
		t.Fatalf("RefreshProvider: %v", err)
	}
	if klien.jumlah.Load() != 0 {
		t.Errorf("penyedia terpanggil %d kali, ingin 0 (sesi tak termuat)", klien.jumlah.Load())
	}
	meta, err := env.oauthRepo.GetSession(ctx, env.meta.ID)
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if meta.LastRefreshError == nil || *meta.LastRefreshError == "" {
		t.Errorf("last_refresh_error kosong sesudah gagal dekripsi pada jalur on-demand, ingin tercatat")
	}
}

// TestP52RefreshProviderMenungguKunci membuktikan K-2 Putaran #52: bila
// kunci refresh sedang dipegang pihak lain, RefreshProvider MENUNGGU
// sampai kunci bebas lalu benar-benar me-refresh — versi lama menyerah
// seketika dan request pemicu gugur walau refresh pemenang selesai
// sepersekian detik kemudian.
func TestP52RefreshProviderMenungguKunci(t *testing.T) {
	tanpaJeda(t)
	kecilkanTungguKunciP52(t, 20*time.Millisecond, 5*time.Second)
	ctx := context.Background()
	env := siapkanRefreshG8(t, false)

	unlock, ok, err := TryAdvisoryLock(ctx, env.pool, LockOAuthRefresh)
	if err != nil || !ok {
		t.Fatalf("pegang kunci awal: ok=%v err=%v", ok, err)
	}
	go func() {
		time.Sleep(400 * time.Millisecond)
		unlock()
	}()

	klien := &klienOAuthPalsu{perilaku: func(int) (*oauth.TokenResult, error) {
		return &oauth.TokenResult{AccessToken: security.Secret("akses-p52-k2"), ExpiresIn: 3600}, nil
	}}
	p := penyegarUjiP52(env, klien)

	if err := p.RefreshProvider(ctx, env.meta.ProviderID); err != nil {
		t.Fatalf("RefreshProvider: %v", err)
	}
	if klien.jumlah.Load() != 1 {
		t.Errorf("penyedia terpanggil %d kali, ingin 1 (refresh terjadi sesudah menunggu kunci)", klien.jumlah.Load())
	}
	rahasia, err := env.credRepo.Reveal(ctx, env.meta.CredentialID)
	if err != nil {
		t.Fatalf("Reveal kredensial: %v", err)
	}
	if rahasia.Reveal() != "akses-p52-k2" {
		t.Errorf("access token = %q, ingin akses-p52-k2", rahasia.Reveal())
	}
}

// TestP52RefreshProviderMenyerahTerbatas menjaga kontrak lama K-2: bila
// kunci tak kunjung bebas melewati batas tunggu, RefreshProvider menyerah
// tanpa error dan tanpa memanggil penyedia — penantian tidak boleh
// menggantung jalur request tanpa batas.
func TestP52RefreshProviderMenyerahTerbatas(t *testing.T) {
	tanpaJeda(t)
	kecilkanTungguKunciP52(t, 20*time.Millisecond, 300*time.Millisecond)
	ctx := context.Background()
	env := siapkanRefreshG8(t, false)

	unlock, ok, err := TryAdvisoryLock(ctx, env.pool, LockOAuthRefresh)
	if err != nil || !ok {
		t.Fatalf("pegang kunci awal: ok=%v err=%v", ok, err)
	}
	defer unlock()

	klien := &klienOAuthPalsu{perilaku: func(int) (*oauth.TokenResult, error) {
		return &oauth.TokenResult{AccessToken: security.Secret("akses-p52"), ExpiresIn: 3600}, nil
	}}
	p := penyegarUjiP52(env, klien)

	mulai := time.Now()
	if err := p.RefreshProvider(ctx, env.meta.ProviderID); err != nil {
		t.Fatalf("RefreshProvider: %v", err)
	}
	if durasi := time.Since(mulai); durasi > 3*time.Second {
		t.Errorf("RefreshProvider menggantung %v, ingin menyerah dalam batas tunggu", durasi)
	}
	if klien.jumlah.Load() != 0 {
		t.Errorf("penyedia terpanggil %d kali, ingin 0 (kunci tak pernah bebas)", klien.jumlah.Load())
	}
}
