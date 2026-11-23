package gateway

import (
	"context"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/cache"
)

// TestBreakerEpisodeSenyapMenerbitkanClosedLaluOpened memverifikasi
// Putaran Bersih #51: sebuah episode open bisa berakhir TANPA pencatatan
// apa pun — kuncinya kedaluwarsa oleh TTL (keyTTL) saat tak ada lalu
// lintas, persis seperti yang dibuktikan live di goresan (breaker membuka,
// diam >120 detik, membuka lagi; circuit.opened kedua tidak pernah
// terkirim dan circuit.closed episode pertama juga tidak). Ingatan
// transisi di proses tidak boleh menelan episode berikutnya: pendengar
// wajib menerima closed untuk episode yang berakhir senyap, lalu opened
// untuk episode baru — sementara pembukaan kelanjutan episode (probe
// gagal, total 0) tetap tidak menghasilkan opened kedua.
func TestBreakerEpisodeSenyapMenerbitkanClosedLaluOpened(t *testing.T) {
	e := newBreakerEnv(t, cfgUji())
	ctx := context.Background()
	p := &pengumpulTransisi{}
	e.breaker.SetStateChangeListener(p.dengar)
	t.Cleanup(func() { _ = e.breaker.Close(ctx) })

	// Episode pertama: opened tepat sekali.
	e.bukaBreaker(t, breakerProviderA, breakerModelA)
	got := tungguTransisi(t, p, 1)
	if len(got) != 1 || got[0] != StateOpen {
		t.Fatalf("event = %v, mau tepat [open]", got)
	}

	// Episode berakhir senyap: kunci dihapus langsung dari Redis,
	// mensimulasikan kedaluwarsa TTL (di produksi keyTTL menghapusnya
	// tanpa satu pun panggilan Record). Jam dimajukan jauh melewati
	// window supaya tak ada ember lama yang terbawa.
	kunci := cache.CircuitBreakerKey(breakerProviderA, breakerModelA)
	if err := e.rdb.Client().Del(ctx, kunci).Err(); err != nil {
		t.Fatalf("Del kunci: %v", err)
	}
	e.advance(10 * time.Minute)
	if st := e.state(t, breakerProviderA, breakerModelA); st != StateClosed {
		t.Fatalf("state sesudah kunci hilang = %s, mau closed", st)
	}

	// Kegagalan baru membuka lagi dari jendela baru: pendengar menerima
	// closed (episode senyap) lalu opened (episode baru).
	e.bukaBreaker(t, breakerProviderA, breakerModelA)
	got = tungguTransisi(t, p, 3)
	if len(got) != 3 || got[1] != StateClosed || got[2] != StateOpen {
		t.Fatalf("event = %v, mau [open closed open]", got)
	}

	// Kelanjutan episode yang sama (probe gagal) tetap BUKAN opened
	// kedua — penjagaan V-BR-11 tidak berubah.
	e.advance(cfgUji().OpenDuration)
	if izin, _ := e.allow(t, breakerProviderA, breakerModelA); !izin {
		t.Fatal("probe tidak diizinkan")
	}
	e.recordProbe(t, breakerProviderA, breakerModelA, false)
	time.Sleep(250 * time.Millisecond)
	if got := p.ambil(); len(got) != 3 {
		t.Fatalf("event sesudah probe gagal = %v, mau tetap 3 (open closed open)", got)
	}

	// Pemulihan menutup pasangan dengan benar.
	e.advance(cfgUji().OpenDuration)
	if izin, _ := e.allow(t, breakerProviderA, breakerModelA); !izin {
		t.Fatal("probe kedua tidak diizinkan")
	}
	e.recordProbe(t, breakerProviderA, breakerModelA, true)
	got = tungguTransisi(t, p, 4)
	if len(got) != 4 || got[3] != StateClosed {
		t.Fatalf("event = %v, mau [open closed open closed]", got)
	}
}
