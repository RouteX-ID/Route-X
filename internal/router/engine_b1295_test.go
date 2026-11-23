package router

// Uji pengunci B-1295 (K33-16, sisi router): aturan menerapkan pola
// anti-amplifikasi V-LN-11 yang sama seperti internal/billing dan
// internal/ratelimit — cache negatif berumur jedaGagalMuat + query
// ber-context lepas bertenggat sendiri. Sebelumnya sumber aturan yang
// gagal dipanggil sekali per Route (5× untuk 5 Route berurutan) dan
// galatnya dicatat Route sebagai ERROR setiap kali. Reproduksi
// Putaran #33: TestPB33W2AturanTanpaCacheNegatif.

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// sumberAturanB1295 adalah RuleSource tiruan yang menghitung panggilan
// dan bisa disetel gagal/pulih di tengah jalan.
type sumberAturanB1295 struct {
	mu     sync.Mutex
	rows   []*upstream.RoutingRule
	err    error
	dibaca int
}

func (s *sumberAturanB1295) ActiveRules(context.Context) ([]*upstream.RoutingRule, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.dibaca++
	if s.err != nil {
		return nil, s.err
	}
	return s.rows, nil
}

func (s *sumberAturanB1295) ganti(rows []*upstream.RoutingRule, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rows, s.err = rows, err
}

func (s *sumberAturanB1295) jumlahDibaca() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.dibaca
}

func barisKhususB1295() *upstream.RoutingRule {
	model := "m1"
	return baris("khusus", 10, StrategyLowestCost, func(r *upstream.RoutingRule) {
		r.MatchModelID = &model
	})
}

// TestB1295SumberGagalDipanggilSekaliPerJendela: 5 Route berurutan
// saat sumber mati = 1 query, bukan 5.
func TestB1295SumberGagalDipanggilSekaliPerJendela(t *testing.T) {
	src := &sumberAturanB1295{err: errors.New("postgres tidak menjawab (uji B-1295)")}
	jam := waktuUji{t: time.Now()}
	e := NewEngine(src, NewSelector(), nil, WithClock(jam.now))

	cands := []*upstream.RouteCandidate{kandidat("a", 1, 1)}
	for i := 0; i < 5; i++ {
		e.Route(context.Background(), Request{ModelID: "m1"}, cands)
	}
	if n := src.jumlahDibaca(); n != 1 {
		t.Errorf("sumber gagal dipanggil %d kali untuk 5 Route, mau tepat 1 (cache negatif V-LN-11)", n)
	}
}

// TestB1295PulihSesudahJendela: di dalam jendela negatif Route
// memakai cache lama tanpa query; sesudah jendela lewat, pemuatan
// ulang terjadi dan aturan baru berlaku.
func TestB1295PulihSesudahJendela(t *testing.T) {
	src := &sumberAturanB1295{err: errors.New("postgres tidak menjawab (uji B-1295)")}
	jam := waktuUji{t: time.Now()}
	e := NewEngine(src, NewSelector(), nil, WithRuleTTL(time.Second), WithClock(jam.now))

	cands := []*upstream.RouteCandidate{kandidat("a", 1, 1)}
	e.Route(context.Background(), Request{ModelID: "m1"}, cands)
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("pembacaan awal = %d, mau 1", n)
	}

	src.ganti([]*upstream.RoutingRule{barisKhususB1295()}, nil)
	jam.maju(2 * time.Second)
	if got := e.Route(context.Background(), Request{ModelID: "m1"}, cands); got.Rule != nil {
		t.Error("aturan baru berlaku sebelum jendela negatif lewat — pemuatan ulang terlalu dini")
	}
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("pembacaan di dalam jendela = %d, mau tetap 1", n)
	}

	jam.maju(4 * time.Second)
	got := e.Route(context.Background(), Request{ModelID: "m1"}, cands)
	if got.Rule == nil || got.Rule.Name != "khusus" {
		t.Errorf("Rule = %v, mau khusus sesudah jendela negatif lewat dan sumber pulih", got.Rule)
	}
	if n := src.jumlahDibaca(); n != 2 {
		t.Errorf("pembacaan sesudah jendela = %d, mau 2", n)
	}
}

// TestB1295InvalidateMengalahkanCacheNegatif: Invalidate adalah
// tindakan operator eksplisit (API admin sesudah mengubah aturan) —
// ia memaksa pemuatan ulang sekarang, tidak menunggu jendela gagal.
func TestB1295InvalidateMengalahkanCacheNegatif(t *testing.T) {
	src := &sumberAturanB1295{err: errors.New("postgres tidak menjawab (uji B-1295)")}
	jam := waktuUji{t: time.Now()}
	e := NewEngine(src, NewSelector(), nil, WithClock(jam.now))

	cands := []*upstream.RouteCandidate{kandidat("a", 1, 1)}
	e.Route(context.Background(), Request{ModelID: "m1"}, cands)
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("pembacaan awal = %d, mau 1", n)
	}

	src.ganti([]*upstream.RoutingRule{barisKhususB1295()}, nil)
	e.Invalidate()

	got := e.Route(context.Background(), Request{ModelID: "m1"}, cands)
	if got.Rule == nil || got.Rule.Name != "khusus" {
		t.Errorf("Rule = %v, mau khusus sesudah Invalidate di dalam jendela negatif", got.Rule)
	}
	if n := src.jumlahDibaca(); n != 2 {
		t.Errorf("pembacaan sesudah Invalidate = %d, mau 2", n)
	}
}
