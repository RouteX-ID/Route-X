package auth

import (
	"context"
	"sync"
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

// TestLoginFallbackMemoriKonkurensiTidakMelebihiBatas menjalankan Allow
// bersamaan selama pemadaman: tepat sebanyak batas IP yang boleh lolos —
// mutex penghitung memori meniru atomicitas skrip Lua (ronde 1 Neon
// PR #73: cakupan ini sebelumnya hanya ada di paket apikey).
func TestLoginFallbackMemoriKonkurensiTidakMelebihiBatas(t *testing.T) {
	limiter, mr := newLimiter(t,
		WithLoginMemoryFallback(true),
		WithLoginRateLimits(10, 100),
		WithLoginRateWindow(time.Minute))
	mr.Close()

	const total = 50
	var wg sync.WaitGroup
	lolos := make(chan struct{}, total)
	for i := 0; i < total; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if ok, _ := limiter.Allow(context.Background(), "203.0.113.9", "korban@example.test"); ok {
				lolos <- struct{}{}
			}
		}()
	}
	wg.Wait()
	close(lolos)
	if got := len(lolos); got != 10 {
		t.Errorf("percobaan yang lolos = %d, mau tepat 10", got)
	}
}

// TestPenghitungLoginMemoriJendelaBerganti memastikan penghitung mulai
// dari nol lagi sesudah jendelanya lewat, seperti kunci Redis yang
// hilang sendiri (ronde 1 Neon PR #73).
func TestPenghitungLoginMemoriJendelaBerganti(t *testing.T) {
	now := time.Date(2026, 9, 2, 10, 30, 30, 0, time.UTC)
	m := newPenghitungLoginMemori()
	kunci := "login_ip:203.0.113.9:bucket-0"

	if hits, _ := m.naikkan(kunci, now, time.Minute); hits != 1 {
		t.Fatalf("hitungan pertama = %d, mau 1", hits)
	}
	if hits, _ := m.naikkan(kunci, now, time.Minute); hits != 2 {
		t.Fatalf("hitungan kedua = %d, mau 2", hits)
	}
	if hits, sisa := m.naikkan(kunci, now.Add(time.Minute+time.Second), time.Minute); hits != 1 {
		t.Fatalf("hitungan sesudah jendela berganti = %d, mau 1", hits)
	} else if sisa != time.Minute {
		t.Errorf("sisa masa berlaku sesudah jendela berganti = %v, mau %v", sisa, time.Minute)
	}
}

// TestPenghitungLoginMemoriSapuanBerjedaDanBerbatas mengunci dua pengaman
// pertumbuhan map (ronde 1 Neon PR #73): sapuan penuh hanya berjalan
// bila sudah lewat jeda minimum sejak sapuan terakhir, dan map tidak
// tumbuh melewati batas keras — kunci baru mengusir entri ber-akhir
// paling awal.
func TestPenghitungLoginMemoriSapuanBerjedaDanBerbatas(t *testing.T) {
	now := time.Date(2026, 9, 2, 10, 30, 30, 0, time.UTC)
	m := newPenghitungLoginMemori()

	isiKedaluwarsa := func(n int) {
		for i := 0; i < n; i++ {
			kunci := "lama-" + time.Duration(i).String()
			m.entri[kunci] = &entriLoginMemori{hits: 1, resetAt: now.Add(-time.Second)}
		}
	}

	isiKedaluwarsa(5000)
	if hits, _ := m.naikkan("baru-a", now, time.Minute); hits != 1 {
		t.Fatalf("hitungan kunci baru = %d, mau 1", hits)
	}
	if got := len(m.entri); got != 1 {
		t.Errorf("ukuran map sesudah sapuan pertama = %d, mau 1", got)
	}

	isiKedaluwarsa(5000)
	if hits, _ := m.naikkan("baru-b", now, time.Minute); hits != 1 {
		t.Fatalf("hitungan kunci baru kedua = %d, mau 1", hits)
	}
	if got := len(m.entri); got != 5002 {
		t.Errorf("ukuran map sesudah panggilan dalam jeda = %d, mau 5002 (sapuan dilewati)", got)
	}

	if hits, _ := m.naikkan("baru-c", now.Add(6*time.Second), time.Minute); hits != 1 {
		t.Fatalf("hitungan kunci baru ketiga = %d, mau 1", hits)
	}
	if got := len(m.entri); got != 3 {
		t.Errorf("ukuran map sesudah sapuan kedua = %d, mau 3 (tiga kunci hidup)", got)
	}

	m.entri = make(map[string]*entriLoginMemori)
	m.sapuanTerakhir = time.Time{}
	for i := 0; i < maksEntriLoginMemori; i++ {
		kunci := "penuh-" + time.Duration(i).String()
		m.entri[kunci] = &entriLoginMemori{hits: 1, resetAt: now.Add(24 * time.Hour)}
	}
	if hits, _ := m.naikkan("baru-d", now, time.Minute); hits != 1 {
		t.Fatalf("hitungan kunci baru saat map penuh = %d, mau 1", hits)
	}
	if got := len(m.entri); got != maksEntriLoginMemori {
		t.Errorf("ukuran map saat penuh = %d, mau %d", got, maksEntriLoginMemori)
	}
}
