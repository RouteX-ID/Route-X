package auth

import (
	"context"
	"testing"
	"time"
)

// TestLoginFallbackMemoriMenahanSprayingSaatRedisMati adalah uji inti
// B-1831 untuk permukaan login: dengan fallback menyala, matinya Redis
// tidak lagi mematikan penahan password spraying — batas per IP dan per
// email tetap ditegakkan, dari penghitung in-memory.
func TestLoginFallbackMemoriMenahanSprayingSaatRedisMati(t *testing.T) {
	limiter, mr := newLimiter(t,
		WithLoginMemoryFallback(true),
		WithLoginRateLimits(3, 2),
		WithLoginRateWindow(time.Minute))
	mr.Close()
	ctx := context.Background()

	// Sumbu IP: tiga percobaan dari IP yang sama (email berganti) lolos,
	// keempat ditolak dengan Retry-After di dalam lebar jendela.
	for i := 0; i < 3; i++ {
		if ok, _ := limiter.Allow(ctx, "203.0.113.9", "orang-"+string(rune('a'+i))+"@example.test"); !ok {
			t.Fatalf("percobaan IP ke-%d ditolak, mau lolos", i+1)
		}
	}
	ok, retryAfter := limiter.Allow(ctx, "203.0.113.9", "orang-x@example.test")
	if ok {
		t.Fatal("percobaan IP keempat diloloskan padahal batas memori 3 sudah habis")
	}
	if retryAfter <= 0 || retryAfter > time.Minute {
		t.Errorf("retryAfter = %v, mau di antara 0 dan lebar jendela", retryAfter)
	}

	// Sumbu email: dua percobaan untuk email yang sama (IP berganti)
	// lolos, ketiga ditolak.
	for i := 0; i < 2; i++ {
		ip := "198.51.100." + string(rune('1'+i))
		if ok, _ := limiter.Allow(ctx, ip, "korban@example.test"); !ok {
			t.Fatalf("percobaan email ke-%d ditolak, mau lolos", i+1)
		}
	}
	if ok, _ := limiter.Allow(ctx, "192.0.2.55", "korban@example.test"); ok {
		t.Error("percobaan email ketiga diloloskan padahal batas memori 2 sudah habis")
	}
}

// TestLoginFallbackMemoriResetEmailMelepasPenghitungMemori memastikan
// login yang berhasil selama pemadaman melepas penghitung email di
// memori — bukan hanya mencoba DEL ke Redis yang sedang mati.
func TestLoginFallbackMemoriResetEmailMelepasPenghitungMemori(t *testing.T) {
	limiter, mr := newLimiter(t,
		WithLoginMemoryFallback(true),
		WithLoginRateLimits(0, 2),
		WithLoginRateWindow(time.Minute))
	mr.Close()
	ctx := context.Background()

	for i := 0; i < 2; i++ {
		if ok, _ := limiter.Allow(ctx, "203.0.113.9", "pemilik@example.test"); !ok {
			t.Fatalf("percobaan ke-%d ditolak, mau lolos", i+1)
		}
	}
	if ok, _ := limiter.Allow(ctx, "203.0.113.9", "pemilik@example.test"); ok {
		t.Fatal("percobaan ketiga diloloskan padahal batas email memori habis")
	}
	limiter.ResetEmail(ctx, "pemilik@example.test")
	if ok, _ := limiter.Allow(ctx, "203.0.113.9", "pemilik@example.test"); !ok {
		t.Error("percobaan sesudah ResetEmail ditolak — penghitung memori tidak terlepas")
	}
}

// TestLoginFallbackMatiSamaDenganFailOpenLama memastikan fallback yang
// tidak dinyalakan tidak mengubah perilaku lama sedikit pun: Redis mati
// tetap meloloskan (TestLimiterFailsOpen menutup jalur yang sama; uji ini
// mengunci bahwa opsi yang ada tetapi MATI tidak menyalakan apa pun).
func TestLoginFallbackMatiSamaDenganFailOpenLama(t *testing.T) {
	limiter, mr := newLimiter(t,
		WithLoginMemoryFallback(false),
		WithLoginRateLimits(1, 1),
		WithLoginRateWindow(time.Minute))
	mr.Close()
	ctx := context.Background()

	for i := 0; i < 5; i++ {
		if ok, _ := limiter.Allow(ctx, "203.0.113.9", "a@example.test"); !ok {
			t.Fatalf("percobaan %d ditolak padahal fallback mati (fail-open lama)", i+1)
		}
	}
}
