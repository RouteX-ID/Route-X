package gateway

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/router"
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

// N-3/W-2: cascade Tier1 gagal -> Tier2 pada pagu global ketat
// (sisa < est1+est2, sisa >= max) tidak boleh self-block 402.
func TestB1888CascadeTierFallbackTidakSelfBlock(t *testing.T) {
	src := &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "bg", Name: "global", Scope: policy.ScopeGlobal,
		Period: policy.PeriodMonthly, LimitUSD: upstream.MustParseUSD("1"),
		SpentUSD: upstream.MustParseUSD("0"), ActionOnExceed: policy.ActionBlock,
		AlertThresholdPct: 80, Enabled: true,
	}}}
	rule := &upstream.RoutingRule{
		ID: "r-w2", Name: "W2", MatchModelID: ptrString("m-t1"),
		Strategy: "priority", MaxAttempts: 1, Enabled: true,
		Description: ptrString(`[combo:pipeline=[{"tier":2,"model":"tier2-model"}]]`),
	}
	h, _ := siapCombo3Tier(t, rule, func(nama string) *providerTiruan {
		chat := chatGagal(providers.ErrKindServer)
		if nama == "prov-t2" {
			chat = chatSukses("tier2 ok")
		}
		return &providerTiruan{nama: nama, kind: providers.KindOpenAI, chat: chat}
	})
	h.models = &petaModelPemetaan{petaModel: h.models.(*petaModel)}
	h.guard = guardUji(t, src)
	h.penaksir = &penaksirStatisSaja{nilai: upstream.MustParseUSD("0.60"), ok: true}

	w := panggilChatB1888(h, bodyComboChat)
	if w.Code != http.StatusOK {
		t.Fatalf("cascade status = %d, mau 200 bukan 402 self-block (body: %s)", w.Code, w.Body.String())
	}
}

// aliranProbe memeriksa tahanan masih aktif saat stream dibaca (W-1).
type aliranProbe struct {
	probe func() bool
	hasil *bool
	i     int
}

func (s *aliranProbe) Recv() (*providers.StreamEvent, error) {
	if s.i == 0 {
		// Recv pertama diintip ExecuteStream SEBELUM
		// cobaTierFallbackMengalir kembali (R-2): probe di sini
		// lulus palsu walau defer pelepasTier dikembalikan.
		s.i++
		return peristiwa("chunk-tier2"), nil
	}
	if s.i == 1 {
		// Recv kedua baru terjadi saat chatMengalir membaca stream
		// sesudah cobaTierFallbackMengalir return — di sinilah
		// tahanan tier2 wajib masih aktif (W-1).
		s.i++
		v := s.probe()
		s.hasil = &v
		return peristiwa("[DONE]"), nil
	}
	return nil, io.EOF
}
func (s *aliranProbe) Close() error { return nil }

// N-3/W-1+W-2 streaming: tahanan tier2 masih aktif selama stream
// dibaca, dan cascade tidak self-block.
func TestB1888CascadeStreamingTahananHidupSelamaStream(t *testing.T) {
	src := &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "bg", Name: "global", Scope: policy.ScopeGlobal,
		Period: policy.PeriodMonthly, LimitUSD: upstream.MustParseUSD("1"),
		SpentUSD: upstream.MustParseUSD("0"), ActionOnExceed: policy.ActionBlock,
		AlertThresholdPct: 80, Enabled: true,
	}}}
	rule := &upstream.RoutingRule{
		ID: "r-w1", Name: "W1", MatchModelID: ptrString("m-t1"),
		Strategy: "priority", MaxAttempts: 1, Enabled: true,
		Description: ptrString(`[combo:pipeline=[{"tier":2,"model":"tier2-model"}]]`),
	}
	var probe *aliranProbe
	var hRef *Handlers
	h, _ := siapCombo3Tier(t, rule, func(nama string) *providerTiruan {
		p := &providerTiruan{nama: nama, kind: providers.KindOpenAI}
		if nama == "prov-t1" {
			p.alir = func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
				return nil, providers.Newf(providers.ErrKindServer, nama, "gagal")
			}
		} else {
			p.alir = func(_ context.Context, _ *providers.ChatRequest) (providers.Stream, error) {
				probe = &aliranProbe{probe: func() bool {
					// Paralel: estimasi $0.60 tidak muat di sisa pagu
					// selagi tahanan tier2 $0.60 aktif.
					rj, lepas := hRef.guard.PeriksaAnggaranDenganReservasi(
						context.Background(), nil, upstream.MustParseUSD("0.60"))
					lepas()
					return rj != nil
				}}
				return probe, nil
			}
		}
		return p
	})
	hRef = h
	h.models = &petaModelPemetaan{petaModel: h.models.(*petaModel)}
	h.guard = guardUji(t, src)
	h.penaksir = &penaksirStatisSaja{nilai: upstream.MustParseUSD("0.60"), ok: true}

	w := panggilChatB1888(h, `{"model":"tier1-model","stream":true,"messages":[{"role":"user","content":"halo"}]}`)
	if w.Code != http.StatusOK {
		t.Fatalf("cascade streaming status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	if probe == nil || probe.hasil == nil || !*probe.hasil {
		t.Error("tahanan tier2 sudah lepas saat stream dibaca (W-1)")
	}
}

// N-3/W-3: combo pipeline model jangkar + anggota berbagi ProviderID
// pada pagu provider ketat tidak menyisihkan provider sendiri.
func TestB1888ComboProviderBersamaTidakDitahanDuaKali(t *testing.T) {
	src := &sumberKebijakan{budgets: []*policy.Budget{{
		ID: "bp", Name: "provider", Scope: policy.ScopeProvider, ScopeID: "prov-sama",
		Period: policy.PeriodMonthly, LimitUSD: upstream.MustParseUSD("1"),
		SpentUSD: upstream.MustParseUSD("0"), ActionOnExceed: policy.ActionBlock,
		AlertThresholdPct: 80, Enabled: true,
	}}}
	h, factory := siapCombo3Tier(t,
		aturanPipeline("r-w3", router.StrategyPriority, 2, []string{"tier1-model", "tier2-model"}, 1),
		func(nama string) *providerTiruan {
			return &providerTiruan{nama: nama, kind: providers.KindOpenAI, chat: chatSukses("ok")}
		})
	sama1 := kandidatRute("sama", "upstream-t1")
	sama2 := kandidatRute("sama", "upstream-t2")
	sama2.ProviderModelID = "pm-sama-2"
	h.candidates = &petaKandidat{cands: map[string][]*upstream.RouteCandidate{
		"m-t1": {sama1}, "m-t2": {sama2},
	}}
	// R-3: hanya upstream-t2 (anggota combo) yang sukses. Bila W-3
	// rusak, kandidatCombo runtuh dan jalur jatuh ke kandidat jangkar
	// [sama1] gagal 502 — tes tidak lagi lolos palsu 200.
	factory.perNama["sama"] = &providerTiruan{nama: "sama", kind: providers.KindOpenAI,
		chat: func(ctx context.Context, req *providers.ChatRequest) (*providers.ChatResponse, error) {
			if req.Model == "upstream-t2" {
				return chatSukses("ok upstream-t2")(ctx, req)
			}
			return chatGagal(providers.ErrKindServer)(ctx, req)
		}}
	h.models = &petaModelPemetaan{petaModel: h.models.(*petaModel)}
	h.guard = guardUji(t, src)
	h.penaksir = &penaksirStatisSaja{nilai: upstream.MustParseUSD("0.60"), ok: true}

	w := panggilChatB1888(h, bodyComboChat)
	if w.Code != http.StatusOK {
		t.Fatalf("combo provider bersama status = %d, mau 200 (body: %s)", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "ok upstream-t2") {
		t.Fatalf("balasan bukan dari upstream-t2, rencana combo runtuh (body: %s)", w.Body.String())
	}
}

func panggilChatB1888(h *Handlers, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	r := httptest.NewRequest(http.MethodPost, "/chat/completions", strings.NewReader(body))
	h.Routes().ServeHTTP(w, r)
	return w
}

// petaModelPemetaan: petaModel + ListProviderModels agar estimasiBiaya
// benar-benar menghasilkan estimasi (tanpa pemetaan estimasi = 0).
type petaModelPemetaan struct{ *petaModel }

func (p *petaModelPemetaan) ListProviderModels(_ context.Context, f upstream.ProviderModelFilter) ([]*upstream.ProviderModel, error) {
	return []*upstream.ProviderModel{{ID: "pm-" + f.ModelID, ModelID: f.ModelID}}, nil
}
