package router

import (
	"context"
	"errors"
	"slices"
	"sync/atomic"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// RT01: kemampuan gambar/penalaran disaring per pemetaan. False eksplisit
// tersaring, true dan nil (belum diketahui, data lama) tetap lolos.
func TestRT01SaringVisionReasoningPerPemetaan(t *testing.T) {
	s := NewSelector()
	buat := func() []*upstream.RouteCandidate {
		return []*upstream.RouteCandidate{
			kandidat("teks-saja", 1, 1, func(c *upstream.RouteCandidate) {
				c.SupportsVision = ptr(false)
				c.SupportsReasoning = ptr(false)
			}),
			kandidat("lengkap", 2, 1, func(c *upstream.RouteCandidate) {
				c.SupportsVision = ptr(true)
				c.SupportsReasoning = ptr(true)
			}),
			kandidat("lama", 3, 1), // nil/nil: belum diketahui
		}
	}
	kasus := []struct {
		nama string
		kaps []string
		mau  []string
	}{
		{"teks", []string{upstream.CapText}, []string{"teks-saja", "lengkap", "lama"}},
		{"gambar", []string{upstream.CapText, upstream.CapVision}, []string{"lengkap", "lama"}},
		{"penalaran", []string{upstream.CapText, upstream.CapReasoning}, []string{"lengkap", "lama"}},
		{"gabungan", []string{upstream.CapText, upstream.CapVision, upstream.CapReasoning}, []string{"lengkap", "lama"}},
	}
	for _, k := range kasus {
		got := nama(s.Order(Request{Capabilities: k.kaps}, nil, buat()))
		if !slices.Equal(got, k.mau) {
			t.Errorf("%s: kandidat = %v, mau %v", k.nama, got, k.mau)
		}
	}
	// Semua eksplisit tidak mendukung: kosong (diagnosis spesifik di gateway).
	semua := []*upstream.RouteCandidate{
		kandidat("a", 1, 1, func(c *upstream.RouteCandidate) { c.SupportsVision = ptr(false) }),
		kandidat("b", 2, 1, func(c *upstream.RouteCandidate) { c.SupportsVision = ptr(false) }),
	}
	if got := s.Order(Request{Capabilities: []string{upstream.CapVision}}, nil, semua); len(got) != 0 {
		t.Errorf("semua vision=false: kandidat = %v, mau kosong", nama(got))
	}
}

// sumberTertahan menahan pemuatan pertama sampai dilepas test, lalu
// mengembalikan potret LAMA yang sudah terbaca sebelum penahanan —
// persis balapan RT02.
type sumberTertahan struct {
	panggil atomic.Int64
	masuk   chan struct{}
	lepas   chan struct{}
	lama    []*upstream.RoutingRule
	baru    []*upstream.RoutingRule
	errLama error
}

func (s *sumberTertahan) ActiveRules(context.Context) ([]*upstream.RoutingRule, error) {
	if s.panggil.Add(1) == 1 {
		close(s.masuk)
		<-s.lepas
		return s.lama, s.errLama
	}
	return s.baru, nil
}

// RT02 sukses: pemuatan lama yang selesai sesudah Invalidate tidak boleh
// mengisi kembali cache; permintaan berikutnya memakai aturan baru
// tanpa menunggu TTL.
func TestRT02PemuatanLamaTidakMengisiCacheSesudahInvalidate(t *testing.T) {
	src := &sumberTertahan{
		masuk: make(chan struct{}), lepas: make(chan struct{}),
		lama: []*upstream.RoutingRule{baris("lama", 10, StrategyPriority)},
		baru: []*upstream.RoutingRule{baris("baru", 10, StrategyPriority)},
	}
	e := NewEngine(src, NewSelector(), nil)
	selesai := make(chan Decision, 1)
	go func() {
		selesai <- e.Route(context.Background(), Request{}, []*upstream.RouteCandidate{kandidat("a", 1, 1)})
	}()
	<-src.masuk
	e.Invalidate()
	close(src.lepas)
	got := <-selesai
	if got.Rule == nil || got.Rule.Name != "baru" {
		t.Fatalf("Rule pemuatan tersela = %v, mau baru", got.Rule)
	}
	lagi := e.Route(context.Background(), Request{}, []*upstream.RouteCandidate{kandidat("a", 1, 1)})
	if lagi.Rule == nil || lagi.Rule.Name != "baru" {
		t.Fatalf("Rule sesudahnya = %v, mau baru (cache tidak terisi potret lama)", lagi.Rule)
	}
}

// RT02 gagal: kegagalan pemuatan lama sesudah Invalidate tidak boleh
// memasang cache negatif yang menahan pemuatan aturan baru.
func TestRT02KegagalanLamaTidakMemasangCacheNegatifSesudahInvalidate(t *testing.T) {
	src := &sumberTertahan{
		masuk: make(chan struct{}), lepas: make(chan struct{}),
		errLama: errors.New("db sesaat"),
		baru:    []*upstream.RoutingRule{baris("baru", 10, StrategyPriority)},
	}
	e := NewEngine(src, NewSelector(), nil)
	selesai := make(chan Decision, 1)
	go func() {
		selesai <- e.Route(context.Background(), Request{}, []*upstream.RouteCandidate{kandidat("a", 1, 1)})
	}()
	<-src.masuk
	e.Invalidate()
	close(src.lepas)
	got := <-selesai
	if got.Rule == nil || got.Rule.Name != "baru" {
		t.Fatalf("Rule sesudah kegagalan lama = %v, mau baru", got.Rule)
	}
	if n := src.panggil.Load(); n != 2 {
		t.Errorf("pembacaan sumber = %d, mau 2 (gagal lama dibuang lalu muat ulang)", n)
	}
}
