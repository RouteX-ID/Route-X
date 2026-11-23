package contentfilter

// Uji pengunci B-1295 (K33-16): muat menerapkan pola anti-amplifikasi
// V-LN-11 yang sudah dipakai internal/billing dan internal/ratelimit —
// cache negatif berumur jedaGagalMuat + query ber-context lepas
// bertenggat sendiri. Sebelumnya sumber yang gagal dipanggil sekali
// per Check (5× untuk 5 Check berurutan, terserial di mutex pemuatan
// dengan ctx pemanggil): brownout database teramplifikasi tepat saat
// ia paling sakit. Reproduksi Putaran #33:
// TestPB33W2MuatTanpaCacheNegatif.

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

func barisPemblokirB1295() *policy.ContentFilter {
	return row("f-b1295", "a", policy.FilterBlockedPattern, func(f *policy.ContentFilter) {
		f.Pattern = "terlarang-b1295"
		f.PatternType = policy.PatternSubstring
	})
}

// TestB1295SumberGagalDipanggilSekaliPerJendela: 5 Check berurutan
// saat sumber mati = 1 query, bukan 5.
func TestB1295SumberGagalDipanggilSekaliPerJendela(t *testing.T) {
	src := &sumber{err: errors.New("database mati (uji B-1295)")}
	sekarang := time.Now()
	e := NewEngine(src, nil, WithClock(func() time.Time { return sekarang }))

	for i := 0; i < 5; i++ {
		e.Check(context.Background(), Subject{Text: "halo"})
	}
	if n := src.jumlahDibaca(); n != 1 {
		t.Errorf("sumber gagal dipanggil %d kali untuk 5 Check, mau tepat 1 (cache negatif V-LN-11)", n)
	}
}

// TestB1295PulihSesudahJendelaDanSumberSehatTetapSegar: sesudah jeda
// gagal lewat, Check berikutnya mencoba lagi dan memuat aturan baru;
// sesudah berhasil, TTL positif yang lama tetap berlaku (tidak ada
// pembacaan ulang di dalam TTL).
func TestB1295PulihSesudahJendelaDanSumberSehatTetapSegar(t *testing.T) {
	src := &sumber{err: errors.New("database mati (uji B-1295)")}
	sekarang := time.Now()
	e := NewEngine(src, nil, WithClock(func() time.Time { return sekarang }))

	e.Check(context.Background(), Subject{Text: "terlarang-b1295"})
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("pembacaan awal = %d, mau 1", n)
	}

	// Sumber pulih, tetapi jendela negatif belum lewat: belum dicoba lagi.
	src.mu.Lock()
	src.err = nil
	src.rows = []*policy.ContentFilter{barisPemblokirB1295()}
	src.mu.Unlock()
	sekarang = sekarang.Add(2 * time.Second)
	if v := e.Check(context.Background(), Subject{Text: "terlarang-b1295"}); v.Blocked {
		t.Error("aturan terlarang-b1295 berlaku sebelum jendela negatif lewat — pemuatan ulang terjadi terlalu dini")
	}
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("pembacaan di dalam jendela = %d, mau tetap 1", n)
	}

	// Jendela lewat: dicoba lagi, aturan baru berlaku.
	sekarang = sekarang.Add(4 * time.Second)
	if v := e.Check(context.Background(), Subject{Text: "terlarang-b1295"}); !v.Blocked {
		t.Error("aturan terlarang-b1295 tidak berlaku sesudah jendela negatif lewat dan sumber pulih")
	}
	if n := src.jumlahDibaca(); n != 2 {
		t.Fatalf("pembacaan sesudah jendela = %d, mau 2", n)
	}

	// Sumber sehat tetap segar sesuai TTL positif: Check berikutnya
	// tidak membaca ulang.
	e.Check(context.Background(), Subject{Text: "halo"})
	if n := src.jumlahDibaca(); n != 2 {
		t.Errorf("pembacaan di dalam TTL positif = %d, mau tetap 2", n)
	}
}

// TestB1295InvalidateMengalahkanCacheNegatif: Invalidate adalah
// tindakan operator eksplisit (mutasi admin) — ia memaksa pembacaan
// ulang sekarang, tidak menunggu jendela gagal.
func TestB1295InvalidateMengalahkanCacheNegatif(t *testing.T) {
	src := &sumber{err: errors.New("database mati (uji B-1295)")}
	sekarang := time.Now()
	e := NewEngine(src, nil, WithClock(func() time.Time { return sekarang }))

	e.Check(context.Background(), Subject{Text: "halo"})
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("pembacaan awal = %d, mau 1", n)
	}

	src.mu.Lock()
	src.err = nil
	src.rows = []*policy.ContentFilter{barisPemblokirB1295()}
	src.mu.Unlock()
	e.Invalidate()

	if v := e.Check(context.Background(), Subject{Text: "terlarang-b1295"}); !v.Blocked {
		t.Error("aturan baru tidak berlaku sesudah Invalidate di dalam jendela negatif")
	}
	if n := src.jumlahDibaca(); n != 2 {
		t.Errorf("pembacaan sesudah Invalidate = %d, mau 2", n)
	}
}
