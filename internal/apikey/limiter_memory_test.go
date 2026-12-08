package apikey

import (
	"context"
	"sync"
	"testing"
	"time"
)

// TestFallbackMemoriMenegakkanBatasSaatRedisMati adalah uji inti B-1831:
// dengan fallback memori menyala, matinya Redis tidak lagi mematikan
// penegakan — batas yang sama tetap berlaku, dari penghitung in-memory,
// dan setiap keputusannya ditandai Degraded.
func TestFallbackMemoriMenegakkanBatasSaatRedisMati(t *testing.T) {
	env := newLimiterEnv(t, WithFailMemoryFallback(true))
	env.mr.Close()

	ctx := context.Background()
	limits := Limits{RPS: 2, RPM: 3}

	for i, mauSisa := range []int64{1, 0} {
		d := env.limiter.Allow(ctx, testKeyID, limits, testIP)
		if !d.Allowed {
			t.Fatalf("request %d ditolak, mau lolos: %+v", i+1, d)
		}
		if !d.Degraded {
			t.Errorf("request %d: keputusan fallback tidak ditandai Degraded", i+1)
		}
		if d.Remaining != mauSisa {
			t.Errorf("request %d: sisa = %d, mau %d", i+1, d.Remaining, mauSisa)
		}
	}

	d := env.limiter.Allow(ctx, testKeyID, limits, testIP)
	if d.Allowed {
		t.Fatal("request ketiga diloloskan padahal batas RPS 2 sudah habis di memori")
	}
	if d.Scope != ScopeAPIKey || d.Limit != LimitRPS {
		t.Errorf("penolakan melaporkan (%q, %q), mau (%q, %q)", d.Scope, d.Limit, ScopeAPIKey, LimitRPS)
	}
	if d.RetryAfter <= 0 || d.RetryAfter > time.Second {
		t.Errorf("RetryAfter = %v, mau di antara 0 dan lebar jendela detik", d.RetryAfter)
	}
	// Metrik fail-open tetap naik pada jalur fallback: pemadaman Redis
	// harus terlihat persis seperti sebelumnya, yang berubah hanya
	// penegakannya tidak hilang.
	if got := counterValue(t, env.metrics.Registry(), "routex_rate_limit_failopen_total",
		map[string]string{"op": "enforce"}); got != 3 {
		t.Errorf("metrik fail-open = %v, mau 3 (satu per pemeriksaan fallback)", got)
	}
	// Penolakan dari memori menaikkan metrik penolakan yang sama dengan
	// penolakan kuota jalur Redis — tanpa ini penolakan selama pemadaman
	// tidak terlihat di dasbor.
	if got := counterValue(t, env.metrics.Registry(), "routex_rate_limit_rejected_total",
		map[string]string{"scope": ScopeAPIKey, "limit": LimitRPS}); got != 1 {
		t.Errorf("metrik penolakan = %v, mau 1", got)
	}
}

// TestFallbackMemoriParitasDenganRedis menjalankan urutan request yang
// sama ke dua limiter — satu dengan Redis sehat, satu dengan Redis mati
// dan fallback menyala — dan menuntut Decision yang sama persis, kecuali
// tanda Degraded. Inilah bukti bahwa mesin memori meniru skrip Lua,
// bukan menafsir ulang batasnya.
func TestFallbackMemoriParitasDenganRedis(t *testing.T) {
	sehat := newLimiterEnv(t)
	cadangan := newLimiterEnv(t, WithFailMemoryFallback(true))
	cadangan.mr.Close()

	ctx := context.Background()
	limits := Limits{RPS: 3, RPM: 5, Daily: 7}

	for i := 0; i < 5; i++ {
		a := sehat.limiter.Allow(ctx, testKeyID, limits, testIP)
		b := cadangan.limiter.Allow(ctx, testKeyID, limits, testIP)
		if a.Allowed != b.Allowed || a.Scope != b.Scope || a.Limit != b.Limit ||
			a.LimitValue != b.LimitValue || a.Remaining != b.Remaining ||
			!a.ResetAt.Equal(b.ResetAt) || a.RetryAfter != b.RetryAfter {
			t.Fatalf("request %d: jalur Redis = %+v, jalur memori = %+v", i+1, a, b)
		}
		if a.Degraded {
			t.Errorf("request %d: jalur Redis sehat ditandai Degraded", i+1)
		}
		if !b.Degraded {
			t.Errorf("request %d: jalur memori tidak ditandai Degraded", i+1)
		}
	}
}

// TestFallbackMemoriJendelaBerganti memastikan penghitung memori mulai
// dari nol lagi pada jendela berikutnya, seperti penghitung Redis yang
// kuncinya berganti nomor bucket.
func TestFallbackMemoriJendelaBerganti(t *testing.T) {
	env := newLimiterEnv(t, WithFailMemoryFallback(true))
	env.mr.Close()

	ctx := context.Background()
	limits := Limits{RPS: 1}

	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); !d.Allowed {
		t.Fatalf("request pertama ditolak: %+v", d)
	}
	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); d.Allowed {
		t.Fatal("request kedua dalam detik yang sama diloloskan")
	}
	env.advance(time.Second)
	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); !d.Allowed {
		t.Errorf("request di detik berikutnya ditolak, mau lolos: %+v", d)
	}
}

// TestFallbackMemoriRecordDanPeekToken memastikan sisi token ikut
// ditegakkan dari memori: RecordTokensScopes benar-benar mencatat
// (bukan sekadar lolos seperti fail-open lama), dan TokensExceededScopes
// membaca catatan itu.
func TestFallbackMemoriRecordDanPeekToken(t *testing.T) {
	env := newLimiterEnv(t, WithFailMemoryFallback(true))
	env.mr.Close()

	ctx := context.Background()
	limits := TokenLimits{TPM: 100}

	if d := env.limiter.RecordTokens(ctx, testKeyID, limits, 60); !d.Allowed {
		t.Fatalf("pencatatan 60 token dilaporkan habis: %+v", d)
	} else if !d.Degraded {
		t.Error("keputusan record fallback tidak ditandai Degraded")
	}
	if d := env.limiter.TokensExceeded(ctx, testKeyID, limits); !d.Allowed {
		t.Errorf("peek sesudah 60/100 token melaporkan habis: %+v", d)
	}
	if d := env.limiter.RecordTokens(ctx, testKeyID, limits, 50); d.Allowed {
		t.Error("pencatatan yang membawa total ke 110/100 tidak dilaporkan habis")
	}
	if d := env.limiter.TokensExceeded(ctx, testKeyID, limits); d.Allowed {
		t.Error("peek sesudah anggaran token habis di memori tetap meloloskan")
	}
}

// TestFallbackMemoriRefundMengembalikanKuota memastikan pembatalan
// kenaikan selama pemadaman menurunkan penghitung MEMORI (bukan hanya
// mencoba Redis lalu menyerah), dan penurunannya dijepit di nol seperti
// refundScript.
func TestFallbackMemoriRefundMengembalikanKuota(t *testing.T) {
	env := newLimiterEnv(t, WithFailMemoryFallback(true))
	env.mr.Close()

	ctx := context.Background()
	limits := Limits{RPS: 1}
	scopes := []ScopeLimits{{Scope: ScopeAPIKey, ID: testKeyID, Limits: limits}}

	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); !d.Allowed {
		t.Fatalf("request pertama ditolak: %+v", d)
	}
	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); d.Allowed {
		t.Fatal("request kedua diloloskan padahal kuota habis")
	}
	env.limiter.RefundScopes(ctx, scopes)
	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); !d.Allowed {
		t.Errorf("request sesudah refund ditolak, mau lolos: %+v", d)
	}
	// Refund ganda tidak boleh membuat penghitung negatif: sesudah dua
	// refund atas satu kenaikan, tepat satu request yang lolos.
	env.limiter.RefundScopes(ctx, scopes)
	env.limiter.RefundScopes(ctx, scopes)
	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); !d.Allowed {
		t.Errorf("request sesudah refund ganda ditolak: %+v", d)
	}
	if d := env.limiter.Allow(ctx, testKeyID, limits, testIP); d.Allowed {
		t.Error("penghitung memori turun di bawah nol oleh refund ganda")
	}
}

// TestFallbackMemoriKalahDariFailClosed mengunci presedensi: operator
// yang menyalakan fail-closed tidak boleh dilembutkan oleh fallback.
func TestFallbackMemoriKalahDariFailClosed(t *testing.T) {
	env := newLimiterEnv(t, WithFailClosed(true), WithFailMemoryFallback(true))
	env.mr.Close()

	d := env.limiter.Allow(context.Background(), testKeyID, Limits{RPS: 100}, testIP)
	if d.Allowed {
		t.Fatal("request diloloskan padahal fail-closed aktif bersama fallback")
	}
	if d.Scope != "infrastruktur" {
		t.Errorf("penolakan berscope %q, mau %q (keputusan fail-closed)", d.Scope, "infrastruktur")
	}
}

// TestFallbackMemoriKonkurensiTidakMelebihiBatas menjalankan Allow
// bersamaan selama pemadaman: tepat sebanyak batas yang boleh lolos,
// tidak lebih — atomicitas mutex meniru atomicitas skrip Lua.
func TestFallbackMemoriKonkurensiTidakMelebihiBatas(t *testing.T) {
	env := newLimiterEnv(t, WithFailMemoryFallback(true))
	env.mr.Close()

	const batas = 10
	const total = 50
	var wg sync.WaitGroup
	lolos := make(chan struct{}, total)
	for i := 0; i < total; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if d := env.limiter.Allow(context.Background(), testKeyID, Limits{RPS: batas}, testIP); d.Allowed {
				lolos <- struct{}{}
			}
		}()
	}
	wg.Wait()
	close(lolos)
	if got := len(lolos); got != batas {
		t.Errorf("request yang lolos = %d, mau tepat %d", got, batas)
	}
}

// TestFallbackMemoriRecordTidakMenaikkanMetrikFailOpen mengunci BE-24
// pada jalur fallback: pencatatan token pasca-respons tetap ditulis ke
// memori (supaya TokensExceededScopes membaca catatan yang benar),
// tetapi tidak boleh menaikkan metrik fail-open atau menulis log
// peringatan — derau itu menyembunyikan kegagalan jalur periksa yang
// sungguhan.
func TestFallbackMemoriRecordTidakMenaikkanMetrikFailOpen(t *testing.T) {
	env := newLimiterEnv(t, WithFailMemoryFallback(true))
	env.mr.Close()

	ctx := context.Background()
	limits := TokenLimits{TPM: 100}

	if d := env.limiter.RecordTokens(ctx, testKeyID, limits, 60); !d.Allowed {
		t.Fatalf("pencatatan 60 token dilaporkan habis: %+v", d)
	}
	if got := counterValue(t, env.metrics.Registry(), "routex_rate_limit_failopen_total",
		map[string]string{"op": "record"}); got != 0 {
		t.Errorf("metrik fail-open op=record = %v, mau 0 (BE-24)", got)
	}
	if d := env.limiter.RecordTokens(ctx, testKeyID, limits, 50); d.Allowed {
		t.Error("pencatatan yang membawa total ke 110/100 tidak dilaporkan habis")
	}
	if got := counterValue(t, env.metrics.Registry(), "routex_rate_limit_failopen_total",
		map[string]string{"op": "record"}); got != 0 {
		t.Errorf("metrik fail-open op=record = %v sesudah dua pencatatan, mau 0 (BE-24)", got)
	}
}

// TestPenghitungMemoriSapuanBerjedaDanBerbatas mengunci dua pengaman
// pertumbuhan map (ronde 1 Neon PR #73):
//
//   - sapuan penuh hanya berjalan bila sudah lewat jeda minimum sejak
//     sapuan terakhir — map besar berisi entri yang belum kedaluwarsa
//     tidak dipindai O(n) pada setiap panggilan;
//   - map tidak tumbuh melewati batas keras: kunci baru yang masuk saat
//     batas tersentuh mengusir entri ber-akhir-jendela paling awal.
func TestPenghitungMemoriSapuanBerjedaDanBerbatas(t *testing.T) {
	now := time.Date(2026, 9, 2, 10, 30, 30, 0, time.UTC)
	m := newPenghitungMemori()
	jendela := func(id string) window {
		return window{scope: ScopeAPIKey, limit: LimitRPS, id: id, bucket: "0",
			value: 10, resetAt: now.Add(time.Second)}
	}

	isiKedaluwarsa := func(n int) {
		for i := 0; i < n; i++ {
			w := window{scope: ScopeAPIKey, limit: LimitRPS, id: "lama-" + time.Duration(i).String(),
				bucket: "0", value: 10, resetAt: now.Add(-time.Second)}
			m.entri[w.key()] = &entriMemori{nilai: 1, resetAt: w.resetAt}
		}
	}

	// 5000 entri kedaluwarsa disapu pada panggilan pertama.
	isiKedaluwarsa(5000)
	if _, counts := m.terapkan(modeEnforce, 1, []window{jendela("baru-a")}, now); counts[0] != 1 {
		t.Fatalf("hitungan kunci baru = %v, mau 1", counts[0])
	}
	if got := len(m.entri); got != 1 {
		t.Errorf("ukuran map sesudah sapuan pertama = %d, mau 1 (hanya kunci baru)", got)
	}

	// Isi lagi 5000 entri kedaluwarsa pada jam yang SAMA: sapuan kedua
	// wajib dilewati karena jeda minimum belum lewat — map tetap besar,
	// tetapi entri kedaluwarsa tetap dibaca nol saat disentuh.
	isiKedaluwarsa(5000)
	if _, counts := m.terapkan(modeEnforce, 1, []window{jendela("baru-b")}, now); counts[0] != 1 {
		t.Fatalf("hitungan kunci baru kedua = %v, mau 1", counts[0])
	}
	if got := len(m.entri); got != 5002 {
		t.Errorf("ukuran map sesudah panggilan dalam jeda = %d, mau 5002 (sapuan dilewati)", got)
	}

	// Enam detik kemudian jeda terlewati: sapuan berjalan lagi dan
	// membersihkan seluruh entri kedaluwarsa beserta kunci yang
	// jendelanya sudah lewat.
	if _, counts := m.terapkan(modeEnforce, 1, []window{jendela("baru-c")}, now.Add(6*time.Second)); counts[0] != 1 {
		t.Fatalf("hitungan kunci baru ketiga = %v, mau 1", counts[0])
	}
	if got := len(m.entri); got != 1 {
		t.Errorf("ukuran map sesudah sapuan kedua = %d, mau 1 (hanya kunci baru)", got)
	}

	// Batas keras: isi map sampai penuh dengan entri yang belum
	// kedaluwarsa, lalu masukkan kunci baru — ukurannya tetap dan kunci
	// baru tetap terlacak (satu entri tertua diusir untuk memberi ruang).
	m.entri = make(map[string]*entriMemori)
	m.sapuanTerakhir = time.Time{}
	for i := 0; i < maksEntriMemori; i++ {
		w := window{scope: ScopeAPIKey, limit: LimitRPS, id: "penuh-" + time.Duration(i).String(),
			bucket: "0", value: 10, resetAt: now.Add(24 * time.Hour)}
		m.entri[w.key()] = &entriMemori{nilai: 1, resetAt: w.resetAt}
	}
	if _, counts := m.terapkan(modeEnforce, 1, []window{jendela("baru-d")}, now); counts[0] != 1 {
		t.Fatalf("hitungan kunci baru saat map penuh = %v, mau 1", counts[0])
	}
	if got := len(m.entri); got != maksEntriMemori {
		t.Errorf("ukuran map saat penuh = %d, mau %d", got, maksEntriMemori)
	}
}

// TestPenghitungMemoriMapPenuhTidakMengusirJendelaSendiri mengunci
// temuan baru ronde 2 Neon PR #73: saat map jenuh oleh entri berumur
// panjang, satu permintaan yang menyisipkan beberapa jendela
// (terpendek dulu: RPS → RPM → Daily) tidak boleh mengusir jendela
// pendek yang baru disisipkannya sendiri. Ruang disiapkan sekali per
// permintaan dengan kunci batch dikecualikan dari pengusiran.
func TestPenghitungMemoriMapPenuhTidakMengusirJendelaSendiri(t *testing.T) {
	now := time.Date(2026, 9, 2, 10, 30, 30, 0, time.UTC)
	m := newPenghitungMemori()
	for i := 0; i < maksEntriMemori; i++ {
		w := window{scope: ScopeAPIKey, limit: LimitRPS, id: "penuh-" + time.Duration(i).String(),
			bucket: "0", value: 10, resetAt: now.Add(24 * time.Hour)}
		m.entri[w.key()] = &entriMemori{nilai: 1, resetAt: w.resetAt}
	}

	windows := []window{
		{scope: ScopeAPIKey, limit: LimitRPS, id: "baru", bucket: "0", value: 10, resetAt: now.Add(time.Second)},
		{scope: ScopeAPIKey, limit: LimitRPM, id: "baru", bucket: "0", value: 100, resetAt: now.Add(time.Minute)},
		{scope: ScopeAPIKey, limit: LimitDaily, id: "baru", bucket: "0", value: 1000, resetAt: now.Add(24 * time.Hour)},
	}
	exceeded, counts := m.terapkan(modeEnforce, 1, windows, now)
	if exceeded != 0 {
		t.Fatalf("terapkan melaporkan terlampaui = %d, mau 0", exceeded)
	}
	for i, mau := range []int64{1, 1, 1} {
		if counts[i] != mau {
			t.Errorf("hitungan jendela %d = %d, mau %d", i, counts[i], mau)
		}
	}
	if got := len(m.entri); got != maksEntriMemori {
		t.Errorf("ukuran map = %d, mau %d", got, maksEntriMemori)
	}
	// Ketiga kunci jendela yang baru dimasukkan harus tetap ada —
	// bukan diusir oleh penyisipan jendela berikutnya dalam permintaan
	// yang sama.
	for i, w := range windows {
		if _, ada := m.entri[w.key()]; !ada {
			t.Errorf("jendela %d (%s) hilang dari map sesudah terapkan", i, w.limit)
		}
	}
}
