package gateway

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/contentfilter"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/ratelimit"
)

// B-1565: peristiwa ratelimit.exceeded diterbitkan juga dari titik-titik
// penolakan yang sebelumnya senyap (batas provider kebijakan + kolom
// provider), dan SELURUH penerbitan peristiwa ini melewati dedup per
// (cakupan, pengenal, jenis batas) per jendela — badai 429 tidak boleh
// menjadi badai webhook. Test-test di berkas ini adalah penguncinya.

// guardUjiEvent menyusun Guard dengan Rates + Limiter + sink webhook palsu.
func guardUjiEvent(t *testing.T, src *sumberKebijakan, sink *sinkWebhookPalsu) *Guard {
	t.Helper()
	return NewGuard(GuardDeps{
		Rates:    ratelimit.NewEngine(src, loggerSenyap()),
		Limiter:  limiterUji(t),
		Webhooks: sink,
		Logger:   loggerSenyap(),
	})
}

func hitungEvent(sink *sinkWebhookPalsu, event string) int {
	n := 0
	for _, e := range sink.events {
		if e == event {
			n++
		}
	}
	return n
}

// Penolakan batas laju cakupan MODEL tetap menerbitkan peristiwa (produser
// lama, tanpa regresi), tetapi pengulangan penolakan dalam jendela yang
// sama ditekan dedup menjadi SATU peristiwa.
func TestB1565BatasModelSatuPeristiwaPerJendela(t *testing.T) {
	src := &sumberKebijakan{limits: []*policy.RateLimit{{
		Scope: policy.ScopeModel, ScopeID: "model-uuid-1", RequestsPerMinute: pointerG(1), Enabled: true,
	}}}
	sink := &sinkWebhookPalsu{}
	g := guardUjiEvent(t, src, sink)
	ctx := context.Background()

	if _, rj := g.PeriksaBatasModel(ctx, "model-uuid-1", "model-kanonis-1"); rj != nil {
		t.Fatalf("pemeriksaan pertama ditolak: %+v", rj)
	}
	for i := 0; i < 3; i++ {
		if _, rj := g.PeriksaBatasModel(ctx, "model-uuid-1", "model-kanonis-1"); rj == nil {
			t.Fatalf("pemeriksaan ke-%d lolos, mau ditolak", i+2)
		}
	}
	if n := hitungEvent(sink, "ratelimit.exceeded"); n != 1 {
		t.Fatalf("peristiwa ratelimit.exceeded = %d, mau tepat 1 (dedup per jendela); events=%v", n, sink.events)
	}
	p := sink.cari("ratelimit.exceeded")
	if p["scope"] != "model" || p["limit"] != "rpm" {
		t.Errorf("payload scope/limit = %v/%v, mau model/rpm", p["scope"], p["limit"])
	}
	if p["model_id"] != "model-uuid-1" {
		t.Errorf("payload model_id = %v, mau model-uuid-1", p["model_id"])
	}
	// O-2 putaran #56: payload juga membawa nama kanonis yang dikenal
	// klien, bukan hanya UUID internal.
	if p["model"] != "model-kanonis-1" {
		t.Errorf("payload model = %v, mau model-kanonis-1 (nama kanonis klien)", p["model"])
	}
}

// Penolakan batas cakupan PROVIDER dari tabel rate_limits kini menerbitkan
// peristiwa (sebelum B-1565 titik ini senyap total), terdedup per jendela.
func TestB1565BatasProviderMemancarkanPeristiwa(t *testing.T) {
	src := &sumberKebijakan{limits: []*policy.RateLimit{{
		Scope: policy.ScopeProvider, ScopeID: "prov-utama", RequestsPerMinute: pointerG(1), Enabled: true,
	}}}
	sink := &sinkWebhookPalsu{}
	g := guardUjiEvent(t, src, sink)

	if err := g.PeriksaBatasProvider(context.Background(), "prov-utama", "Utama"); err != nil {
		t.Fatalf("pemeriksaan pertama menolak: %v", err)
	}
	for i := 0; i < 3; i++ {
		err := g.PeriksaBatasProvider(context.Background(), "prov-utama", "Utama")
		if err == nil || err.Kind != providers.ErrKindRateLimit {
			t.Fatalf("pemeriksaan ke-%d = %v, mau ErrKindRateLimit", i+2, err)
		}
	}
	if n := hitungEvent(sink, "ratelimit.exceeded"); n != 1 {
		t.Fatalf("peristiwa ratelimit.exceeded = %d, mau tepat 1; events=%v", n, sink.events)
	}
	p := sink.cari("ratelimit.exceeded")
	if p["scope"] != "provider" {
		t.Errorf("payload scope = %v, mau provider", p["scope"])
	}
	if p["provider_id"] != "prov-utama" {
		t.Errorf("payload provider_id = %v, mau prov-utama", p["provider_id"])
	}
}

// Penolakan kolom rate_limit_rpm provider (PeriksaKolomProvider) kini juga
// menerbitkan peristiwa bercakupan provider_column, terdedup per jendela.
func TestB1565KolomProviderMemancarkanPeristiwa(t *testing.T) {
	sink := &sinkWebhookPalsu{}
	g := guardUjiEvent(t, &sumberKebijakan{}, sink)
	rpm := 1
	cand := &upstream.RouteCandidate{
		ProviderID: "prov-kolom", ProviderName: "Kolom", RateLimitRPM: &rpm,
	}

	if err := g.PeriksaKolomProvider(context.Background(), cand); err != nil {
		t.Fatalf("pemeriksaan pertama menolak: %v", err)
	}
	for i := 0; i < 3; i++ {
		err := g.PeriksaKolomProvider(context.Background(), cand)
		if err == nil || err.Kind != providers.ErrKindRateLimit {
			t.Fatalf("pemeriksaan ke-%d = %v, mau ErrKindRateLimit", i+2, err)
		}
	}
	if n := hitungEvent(sink, "ratelimit.exceeded"); n != 1 {
		t.Fatalf("peristiwa ratelimit.exceeded = %d, mau tepat 1; events=%v", n, sink.events)
	}
	p := sink.cari("ratelimit.exceeded")
	if p["scope"] != "provider_column" {
		t.Errorf("payload scope = %v, mau provider_column", p["scope"])
	}
	if p["provider_id"] != "prov-kolom" {
		t.Errorf("payload provider_id = %v, mau prov-kolom", p["provider_id"])
	}
}

// GerbangToken adalah produser lama; badai penolakan token dalam satu
// jendela kini terbit tepat SATU peristiwa, bukan satu per penolakan.
func TestB1565GerbangTokenBadaiSatuPeristiwa(t *testing.T) {
	src := &sumberKebijakan{limits: []*policy.RateLimit{{
		Scope: policy.ScopeGlobal, DailyTokenLimit: pointerG(int64(10)), Enabled: true,
	}}}
	sink := &sinkWebhookPalsu{}
	g := NewGuard(GuardDeps{
		Filters:  contentfilter.NewEngine(src, loggerSenyap()),
		Rates:    ratelimit.NewEngine(src, loggerSenyap()),
		Limiter:  limiterUji(t),
		Webhooks: sink,
		Logger:   loggerSenyap(),
	})
	targets := []policy.Target{{Scope: policy.ScopeGlobal}}

	g.CatatToken(context.Background(), nil, targets, 50)
	for i := 0; i < 3; i++ {
		if rj := g.GerbangToken(context.Background(), nil, targets); rj == nil {
			t.Fatalf("gerbang ke-%d lolos, mau ditolak", i+1)
		}
	}
	if n := hitungEvent(sink, "ratelimit.exceeded"); n != 1 {
		t.Fatalf("peristiwa ratelimit.exceeded = %d, mau tepat 1 (dedup); events=%v", n, sink.events)
	}
}

// Tanpa ganda lintas lapisan: permintaan yang LOLOS batas model tetapi
// ditolak gerbang token menghasilkan tepat satu peristiwa (milik gerbang
// token) — lapisan model yang lolos tidak menerbitkan apa pun.
func TestB1565TanpaGandaAntarLapisan(t *testing.T) {
	src := &sumberKebijakan{limits: []*policy.RateLimit{
		{Scope: policy.ScopeModel, ScopeID: "model-uuid-1", RequestsPerMinute: pointerG(100), Enabled: true},
		{Scope: policy.ScopeGlobal, DailyTokenLimit: pointerG(int64(10)), Enabled: true},
	}}
	sink := &sinkWebhookPalsu{}
	g := NewGuard(GuardDeps{
		Filters:  contentfilter.NewEngine(src, loggerSenyap()),
		Rates:    ratelimit.NewEngine(src, loggerSenyap()),
		Limiter:  limiterUji(t),
		Webhooks: sink,
		Logger:   loggerSenyap(),
	})
	targets := []policy.Target{{Scope: policy.ScopeGlobal}}

	if _, rj := g.PeriksaBatasModel(context.Background(), "model-uuid-1", "model-kanonis-1"); rj != nil {
		t.Fatalf("batas model menolak: %+v", rj)
	}
	g.CatatToken(context.Background(), nil, targets, 50)
	if rj := g.GerbangToken(context.Background(), nil, targets); rj == nil {
		t.Fatal("gerbang token lolos, mau ditolak")
	}
	if n := hitungEvent(sink, "ratelimit.exceeded"); n != 1 {
		t.Fatalf("peristiwa ratelimit.exceeded = %d, mau tepat 1; events=%v", n, sink.events)
	}
	if p := sink.cari("ratelimit.exceeded"); p["limit"] != "daily_tokens" {
		t.Errorf("payload limit = %v, mau daily_tokens (peristiwa milik gerbang token)", p["limit"])
	}
}
