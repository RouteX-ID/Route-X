package gateway

import (
	"context"
	"net/http"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
)

// Uji pengunci B-1888 sisi gateway: L-01 provider (sisa < estimasi
// tersisih + tahanan paralel), reservasi estimasi tier fallback, dan
// jalan gagal sesudah kebijakan melepas tahanan.

// (e) Provider sisa di bawah estimasi tersisih walau spent < limit,
// dan provider yang lolos menahan estimasinya untuk permintaan
// paralel berikutnya.
func TestB1888ProviderSisaDiBawahEstimasiTersisih(t *testing.T) {
	src := &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "bp", Name: "pagu provider", Scope: policy.ScopeProvider, ScopeID: "prov-a",
		Period: policy.PeriodMonthly, LimitUSD: upstream.MustParseUSD("5"),
		SpentUSD: upstream.MustParseUSD("4.90"), ActionOnExceed: policy.ActionBlock,
		AlertThresholdPct: 80, Enabled: true,
	}}}
	g := guardUji(t, src)
	ctx := context.Background()

	// Sisa $0.10 < estimasi $0.20: tersisih, padahal spent < limit.
	if habis, _ := g.ProviderAnggaranHabis(ctx, "prov-a", upstream.MustParseUSD("0.20")); !habis {
		t.Error("provider sisa $0.10 lolos untuk estimasi $0.20 (L-01)")
	}
	// Estimasi $0.10 tepat sebesar sisa: lolos dan menahan.
	habis, pelepas := g.ProviderAnggaranHabis(ctx, "prov-a", upstream.MustParseUSD("0.10"))
	if habis {
		t.Fatal("provider tersisih untuk estimasi tepat sebesar sisa")
	}
	// Paralel berikutnya melihat tahanan itu.
	if habis, _ := g.ProviderAnggaranHabis(ctx, "prov-a", upstream.MustParseUSD("0.01")); !habis {
		t.Error("permintaan paralel lolos melewati tahanan provider")
	}
	pelepas()
	if habis, lepas2 := g.ProviderAnggaranHabis(ctx, "prov-a", upstream.MustParseUSD("0.10")); habis {
		t.Error("provider tetap tersisih sesudah pelepas")
	} else {
		lepas2()
	}
}

// (f) Tier fallback menahan estimasi tier-nya: persiapan kedua
// selagi tahanan pertama aktif ditolak anggaran, dan sesudah pelepas
// persiapan berikutnya lolos lagi.
func TestB1888TierFallbackMenahanEstimasiTier(t *testing.T) {
	m2 := &upstream.Model{ID: "m-t2", ModelID: "tier2-model", Enabled: true}
	src := &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "bt", Name: "anggaran model tier-2", Scope: policy.ScopeModel, ScopeID: "m-t2",
		Period: policy.PeriodMonthly, LimitUSD: upstream.MustParseUSD("1"),
		SpentUSD: upstream.MustParseUSD("0"), ActionOnExceed: policy.ActionBlock,
		AlertThresholdPct: 80, Enabled: true,
	}}}
	h := &Handlers{
		models: &modelDanPemetaan{
			model:    m2,
			pemetaan: []*upstream.ProviderModel{{ID: "pm-t2", ModelID: "m-t2"}},
		},
		candidates: &petaKandidat{cands: map[string][]*upstream.RouteCandidate{
			"m-t2": {kandidatRute("utama", "upstream-t2")},
		}},
		guard:    guardUji(t, src),
		penaksir: &penaksirStatisSaja{nilai: upstream.MustParseUSD("0.80"), ok: true},
		logger:   loggerSenyap(),
	}
	pr := &persiapan{
		req:   &providers.ChatRequest{Model: "tier1-model", Messages: []providers.Message{{Role: "user", Content: "halo"}}},
		model: &upstream.Model{ID: "m-t1", ModelID: "tier1-model", Enabled: true},
	}
	ctx := context.Background()

	_, _, _, rj, _, pelepas := h.siapkanTierFallback(ctx, "tier2-model", nil, pr, false)
	if rj != nil {
		t.Fatalf("persiapan tier pertama ditolak: %+v", rj)
	}
	// Estimasi tier $0.80 tertahan dari pagu $1: persiapan paralel
	// kedua tidak muat.
	_, _, _, rj2, _, pelepas2 := h.siapkanTierFallback(ctx, "tier2-model", nil, pr, false)
	if rj2 == nil {
		pelepas2()
		t.Fatal("persiapan tier paralel lolos melewati tahanan estimasi tier (L-01)")
	}
	if rj2.Status != http.StatusPaymentRequired {
		t.Errorf("status penolakan tier paralel = %d, mau 402", rj2.Status)
	}
	pelepas()
	_, _, _, rj3, _, pelepas3 := h.siapkanTierFallback(ctx, "tier2-model", nil, pr, false)
	if rj3 != nil {
		t.Errorf("persiapan tier sesudah pelepas tetap ditolak: %+v", rj3)
	} else {
		pelepas3()
	}
}

// (g) Jalan gagal sesudah kebijakan lolos (tanpa kandidat) melepas
// tahanan: permintaan berikutnya tidak kena phantom lockout, dan
// jalur sukses pun melepas di akhir permintaan.
func TestB1888JalanGagalSesudahKebijakanMelepasTahanan(t *testing.T) {
	model := modelUji()
	src := &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "bg", Name: "anggaran global", Scope: policy.ScopeGlobal,
		Period: policy.PeriodMonthly, LimitUSD: upstream.MustParseUSD("1"),
		SpentUSD: upstream.MustParseUSD("0"), ActionOnExceed: policy.ActionBlock,
		AlertThresholdPct: 80, Enabled: true,
	}}}
	s := susun(t, providerSukses(), func(s *susunan, d *HandlersDeps) {
		d.Models = &modelDanPemetaan{
			model:    model,
			pemetaan: []*upstream.ProviderModel{{ID: "pm-1", ModelID: model.ID}},
		}
		s.cands = &sumberKandidat{} // tanpa kandidat
		d.Candidates = s.cands
		d.Guard = guardUji(t, src)
		d.Penaksir = &penaksirStatisSaja{nilai: upstream.MustParseUSD("0.80"), ok: true}
	})

	// Estimasi $0.80 dari pagu $1 lolos kebijakan, lalu gagal tanpa
	// kandidat (503). Dua kali berurutan: yang kedua TIDAK boleh
	// berubah jadi 402 phantom lockout.
	for i := 1; i <= 2; i++ {
		w := s.panggil(t, http.MethodPost, "/chat/completions", bodyChatMinimal, nil)
		if w.Code == http.StatusPaymentRequired {
			t.Fatalf("permintaan %d kena 402 phantom lockout (body: %s)", i, w.Body.String())
		}
		if w.Code != http.StatusServiceUnavailable {
			t.Fatalf("permintaan %d status = %d, mau 503 tanpa kandidat (body: %s)", i, w.Code, w.Body.String())
		}
	}

	// Kandidat muncul: dua permintaan sukses berurutan, keduanya 200 —
	// pelepas akhir permintaan bekerja.
	s.cands.cands = []*upstream.RouteCandidate{kandidatRute("utama", "gpt-4o-mini-2024")}
	for i := 1; i <= 2; i++ {
		w := s.panggil(t, http.MethodPost, "/chat/completions", bodyChatMinimal, nil)
		if w.Code != http.StatusOK {
			t.Fatalf("permintaan sukses %d status = %d, mau 200 (body: %s)", i, w.Code, w.Body.String())
		}
	}
}
