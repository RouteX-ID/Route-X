package router

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// D13: simulasi keputusan awal harus memakai mesin yang sama dengan
// Order, menjelaskan kandidat yang gugur dengan alasan yang terbukti
// dari saringan yang sama, dan TIDAK menggeser keadaan routing live
// (penghitung round robin, salt jitter weighted).

func TestSimulateAlasanGugurDanUrutan(t *testing.T) {
	s := NewSelector()
	rule := &Rule{
		ID:       "aturan-1",
		Strategy: StrategyPriority,
		Providers: []RuleProvider{
			{ProviderID: "prov-lolos", Position: 0},
			{ProviderID: "prov-stream", Position: 1},
			{ProviderID: "prov-vision", Position: 2},
			{ProviderID: "prov-konteks", Position: 3},
			{ProviderID: "prov-takdiketahui", Position: 4},
		},
	}
	req := Request{
		ModelID:      "model-1",
		Capabilities: []string{upstream.CapText, upstream.CapVision},
		Streaming:    true,
		Tokens:       TokenEstimate{InputTokens: 900, OutputTokens: 200},
	}
	cands := []*upstream.RouteCandidate{
		kandidat("luar-aturan", 1, 1),
		kandidat("stream", 1, 1, func(c *upstream.RouteCandidate) { c.SupportsStreaming = false }),
		kandidat("vision", 1, 1, func(c *upstream.RouteCandidate) { c.SupportsVision = ptr(false) }),
		kandidat("konteks", 1, 1, func(c *upstream.RouteCandidate) { c.MaxContextWindow = ptr(1000) }),
		// Vision tidak diketahui (nil) TIDAK disaring mesin nyata;
		// simulasi wajib menampilkannya lolos, bukan mengarang dukungan.
		kandidat("takdiketahui", 5, 1),
		kandidat("lolos", 9, 1, func(c *upstream.RouteCandidate) { c.SupportsVision = ptr(true) }),
	}

	hasil := s.Simulate(req, rule, cands)
	if len(hasil) != len(cands) {
		t.Fatalf("hasil %d kandidat, mau %d (semua kandidat dijelaskan)", len(hasil), len(cands))
	}

	// Yang lolos tampil lebih dulu terurut strategi, lalu yang gugur.
	var lolos []string
	alasan := map[string]AlasanGugur{}
	for _, h := range hasil {
		if h.Lolos {
			if h.Urutan != len(lolos)+1 {
				t.Errorf("%s urutan %d, mau %d", h.Candidate.ProviderName, h.Urutan, len(lolos)+1)
			}
			if h.Alasan != "" {
				t.Errorf("%s lolos tetapi beralasan gugur %q", h.Candidate.ProviderName, h.Alasan)
			}
			lolos = append(lolos, h.Candidate.ProviderName)
		} else {
			if h.Urutan != 0 {
				t.Errorf("%s gugur tetapi berurutan %d", h.Candidate.ProviderName, h.Urutan)
			}
			alasan[h.Candidate.ProviderName] = h.Alasan
		}
	}
	if mau := []string{"takdiketahui", "lolos"}; !slices.Equal(lolos, mau) {
		t.Errorf("lolos = %v, mau %v (prioritas naik)", lolos, mau)
	}
	mauAlasan := map[string]AlasanGugur{
		"luar-aturan": AlasanTidakDiizinkanAturan,
		"stream":      AlasanStreamingTidakDidukung,
		"vision":      AlasanVisionTidakDidukung,
		"konteks":     AlasanKonteksTidakMuat,
	}
	for namaK, mau := range mauAlasan {
		if alasan[namaK] != mau {
			t.Errorf("%s alasan = %q, mau %q", namaK, alasan[namaK], mau)
		}
	}

	// Urutan lolos simulasi sama persis dengan Order mesin nyata
	// untuk strategi deterministik.
	nyata := nama(s.Order(req, rule, slices.Clone(cands)))
	if !slices.Equal(lolos, nyata) {
		t.Errorf("simulasi %v != Order nyata %v", lolos, nyata)
	}
}

func TestSimulateRoundRobinTidakMenggeserRotasi(t *testing.T) {
	s := NewSelector()
	rule := &Rule{ID: "rr", Strategy: StrategyRoundRobin}
	req := Request{ModelID: "model-1"}
	buat := func() []*upstream.RouteCandidate {
		return []*upstream.RouteCandidate{
			kandidat("a", 1, 1), kandidat("b", 2, 1), kandidat("c", 3, 1),
		}
	}

	// Satu permintaan nyata lebih dulu supaya penghitung tidak nol.
	_ = s.Order(req, rule, buat())

	sim1 := s.Simulate(req, rule, buat())
	sim2 := s.Simulate(req, rule, buat())
	namaSim := func(hasil []KandidatSimulasi) []string {
		var out []string
		for _, h := range hasil {
			if h.Lolos {
				out = append(out, h.Candidate.ProviderName)
			}
		}
		return out
	}
	if !slices.Equal(namaSim(sim1), namaSim(sim2)) {
		t.Fatalf("simulasi RR berurutan berbeda: %v vs %v (simulasi menggeser rotasi)", namaSim(sim1), namaSim(sim2))
	}
	// Intipan simulasi = urutan permintaan nyata BERIKUTNYA.
	nyata := nama(s.Order(req, rule, buat()))
	if !slices.Equal(namaSim(sim1), nyata) {
		t.Errorf("intipan simulasi %v != Order berikutnya %v", namaSim(sim1), nyata)
	}
}

func TestSimulateWeightedSampelTanpaEfekSamping(t *testing.T) {
	acakTetap := func() float64 { return 0.5 }
	s := NewSelector(WithRandFunc(acakTetap))
	bobotAturan := 10
	rule := &Rule{
		ID:       "w",
		Strategy: StrategyWeighted,
		Providers: []RuleProvider{
			{ProviderID: "prov-a", Position: 0, Weight: &bobotAturan},
			{ProviderID: "prov-b", Position: 1},
		},
	}
	cands := []*upstream.RouteCandidate{kandidat("a", 1, 1), kandidat("b", 1, 3)}

	jitterSebelum := s.jitter.Load()
	hasil := s.Simulate(Request{ModelID: "m"}, rule, cands)
	if s.jitter.Load() != jitterSebelum {
		t.Errorf("simulasi weighted menggeser salt jitter live")
	}
	bobot := map[string]int{}
	for _, h := range hasil {
		if !h.Lolos {
			t.Fatalf("%s gugur padahal tidak ada saringan yang menolaknya", h.Candidate.ProviderName)
		}
		bobot[h.Candidate.ProviderName] = h.BobotEfektif
	}
	// Bobot khusus aturan menimpa bobot provider, sama seperti mesin.
	if bobot["a"] != 10 || bobot["b"] != 3 {
		t.Errorf("bobot efektif = %v, mau a=10 (timpaan aturan) b=3", bobot)
	}
}

func TestSimulateLatensiDanBiayaTerukur(t *testing.T) {
	latensi := sumberLatensiPeta{"pm-cepat": 40 * time.Millisecond}
	biaya := sumberBiayaPeta{"pm-cepat": 12345}
	s := NewSelector(WithLatencySource(latensi), WithCostSource(biaya))
	cands := []*upstream.RouteCandidate{kandidat("cepat", 9, 1), kandidat("gelap", 1, 1)}

	hasil := s.Simulate(Request{ModelID: "m"}, &Rule{Strategy: StrategyLowestLatency}, cands)
	if hasil[0].Candidate.ProviderName != "cepat" || !hasil[0].LatensiTerukur || hasil[0].Latensi != 40*time.Millisecond {
		t.Errorf("hasil[0] = %+v, mau cepat terukur 40ms di depan", hasil[0])
	}
	if hasil[1].LatensiTerukur {
		t.Errorf("kandidat tanpa pengukuran ditandai terukur")
	}

	hasil = s.Simulate(Request{ModelID: "m"}, &Rule{Strategy: StrategyLowestCost}, cands)
	if hasil[0].Candidate.ProviderName != "cepat" || !hasil[0].BiayaTerukur || hasil[0].Biaya != 12345 {
		t.Errorf("hasil[0] = %+v, mau cepat berbiaya terukur di depan", hasil[0])
	}
	if hasil[1].BiayaTerukur {
		t.Errorf("kandidat tanpa harga ditandai berbiaya terukur")
	}
}

type sumberLatensiPeta map[string]time.Duration

func (m sumberLatensiPeta) LatencyP95(id string) (time.Duration, bool) {
	d, ok := m[id]
	return d, ok
}

type sumberBiayaPeta map[string]upstream.USD

func (m sumberBiayaPeta) Cost(id string, _ TokenEstimate) (upstream.USD, bool) {
	v, ok := m[id]
	return v, ok
}

type sumberAturanGalat struct{ err error }

func (s sumberAturanGalat) ActiveRules(context.Context) ([]*upstream.RoutingRule, error) {
	return nil, s.err
}

func TestEngineSimulateGalatAturanTidakDisembunyikan(t *testing.T) {
	// Jalur nyata jatuh ke strategi bawaan saat aturan tak terbaca;
	// simulasi adalah alat penjelasan — ia wajib mengaku gagal,
	// bukan menampilkan "tidak ada aturan" yang belum terbukti.
	e := NewEngine(sumberAturanGalat{err: errors.New("db mati")}, NewSelector(), nil)
	_, err := e.Simulate(context.Background(), Request{ModelID: "m"},
		[]*upstream.RouteCandidate{kandidat("a", 1, 1)})
	if err == nil {
		t.Fatalf("Simulate menyembunyikan galat pemuatan aturan")
	}
}

func TestEngineSimulateMemilihAturanYangSama(t *testing.T) {
	sumber := sumberAturanTetap{baris: []*upstream.RoutingRule{{
		ID: "r1", Name: "khusus", Strategy: string(StrategyRoundRobin),
		MatchModelID: ptr("model-1"),
	}}}
	e := NewEngine(sumber, NewSelector(), nil)
	hasil, err := e.Simulate(context.Background(), Request{ModelID: "model-1"},
		[]*upstream.RouteCandidate{kandidat("a", 1, 1), kandidat("b", 2, 1)})
	if err != nil {
		t.Fatalf("Simulate: %v", err)
	}
	if hasil.Rule == nil || hasil.Rule.ID != "r1" || hasil.Strategy != StrategyRoundRobin {
		t.Errorf("aturan simulasi = %+v strategi %q, mau r1/round_robin", hasil.Rule, hasil.Strategy)
	}
	if len(hasil.Kandidat) != 2 {
		t.Errorf("kandidat simulasi %d, mau 2", len(hasil.Kandidat))
	}
}

type sumberAturanTetap struct{ baris []*upstream.RoutingRule }

func (s sumberAturanTetap) ActiveRules(context.Context) ([]*upstream.RoutingRule, error) {
	return s.baris, nil
}
