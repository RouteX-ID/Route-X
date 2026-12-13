package billing

// Uji pengunci B-1289: target terduplikasi dalam satu panggilan
// Tahan tidak boleh menggandakan tahanan (maupun Alerts) untuk
// anggaran yang sama. Sebelum perbaikan, Tahan(60) dengan target
// ganda pada pagu 100 mencatat tahanan 120, sehingga Tahan(30)
// berikutnya terblokir padahal sisa yang benar adalah 40.
// Pemanggil produksi saat ini selalu unik — cacatnya laten — tetapi
// Enforcer tidak boleh bergantung pada kedisiplinan pemanggil.

import (
	"context"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func TestB1289TahanTargetGandaTidakMenggandakan(t *testing.T) {
	now := time.Date(2026, 11, 17, 10, 0, 0, 0, time.UTC)
	src := &sumber{budgets: []*policy.Budget{
		anggaran("b1", policy.ScopeProvider, "p1", "100", "0", func(b *policy.Budget) {
			b.ActionOnExceed = policy.ActionBlock
		}),
	}}
	e := NewEnforcer(src, nil, WithClock(func() time.Time { return now }))

	target := policy.Target{Scope: policy.ScopeProvider, ID: "p1"}
	ganda := []policy.Target{target, target}

	if v, _ := e.Tahan(context.Background(), ganda, upstream.MustParseUSD("60")); v.Blocked {
		t.Fatal("Tahan(60) dengan target ganda ditolak padahal pagu 100")
	}
	if v, _ := e.Tahan(context.Background(), []policy.Target{target}, upstream.MustParseUSD("30")); v.Blocked {
		t.Fatal("Tahan(30) terblokir — tahanan tercatat ganda, sisa benar 40 seharusnya lolos")
	}
	// Total tahanan kini 90; 20 lagi harus terblokir (sisa 10 < 20).
	if v, _ := e.Tahan(context.Background(), []policy.Target{target}, upstream.MustParseUSD("20")); !v.Blocked {
		t.Error("Tahan(20) lolos padahal sisa tahanan seharusnya 10 — tahanan tercatat kurang dari seharusnya")
	}
}
