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
