package billing

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

// Uji pengunci B-1888 sisi billing: pelepas reservasi, Invalidate
// membersihkan hold, dan Check/CheckTarget menghitung tahanan aktif.

func TestB1888PelepasMembebaskanRuangSebelumTTL(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("g", policy.ScopeGlobal, "", "1.00", "0", nil),
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()

	v, pelepas := e.Tahan(ctx, nil, upstream.MustParseUSD("1.00"))
	if v.Blocked {
		t.Fatal("tahanan pertama ditolak padahal anggaran kosong")
	}
	if pelepas == nil {
		t.Fatal("pelepas nil, mau non-nil selalu")
	}
	if v, _ := e.Tahan(ctx, nil, upstream.MustParseUSD("0.01")); !v.Blocked {
		t.Fatal("tahanan kedua lolos padahal seluruh pagu sedang ditahan")
	}
	pelepas()
	// Sisa penuh bebas lagi jauh sebelum TTL 10 menit — tanpa pelepas
	// ini phantom lockout B-1888.
	if v, lepas2 := e.Tahan(ctx, nil, upstream.MustParseUSD("1.00")); v.Blocked {
		t.Error("tahanan sebesar sisa penuh ditolak sesudah pelepas")
	} else {
		lepas2()
	}
}

func TestB1888PelepasDuaKaliTidakMenghapusTahananLain(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("g", policy.ScopeGlobal, "", "1.00", "0", nil),
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()

	_, lepasA := e.Tahan(ctx, nil, upstream.MustParseUSD("0.60"))
	_, lepasB := e.Tahan(ctx, nil, upstream.MustParseUSD("0.40"))
	lepasA()
	lepasA() // dua kali: aman, tidak menyentuh tahanan B
	if v, _ := e.Tahan(ctx, nil, upstream.MustParseUSD("0.61")); !v.Blocked {
		t.Error("tahanan B ikut terhapus pelepas A yang dipanggil dua kali")
	}
	if v, lepasC := e.Tahan(ctx, nil, upstream.MustParseUSD("0.60")); v.Blocked {
		t.Error("ruang bekas A tidak bebas")
	} else {
		lepasC()
	}
	lepasB()
}

func TestB1888InvalidateMembersihkanHold(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("g", policy.ScopeGlobal, "", "1.00", "0", nil),
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()

	_, pelepas := e.Tahan(ctx, nil, upstream.MustParseUSD("1.00"))
	e.Invalidate()
	if v, lepas2 := e.Tahan(ctx, nil, upstream.MustParseUSD("1.00")); v.Blocked {
		t.Error("hold hantu tetap mengunci sesudah Invalidate operator")
	} else {
		lepas2()
	}
	pelepas() // pelepas lama sesudah Invalidate: no-op aman
}

func TestB1888CheckDanCheckTargetMenghitungTahanan(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("g", policy.ScopeGlobal, "", "1.00", "0.20", nil),
		anggaran("p", policy.ScopeProvider, "prov-a", "1.00", "0.20", nil),
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()
	target := policy.Target{Scope: policy.ScopeProvider, ID: "prov-a"}

	if v := e.Check(ctx, []policy.Target{target}); v.Blocked {
		t.Fatal("Check memblokir sebelum ada tahanan")
	}
	// Tahan 0.80: spent 0.20 + tahanan 0.80 = pagu penuh di kedua cakupan.
	_, pelepas := e.Tahan(ctx, []policy.Target{target}, upstream.MustParseUSD("0.80"))
	if v := e.Check(ctx, []policy.Target{target}); !v.Blocked {
		t.Error("Check lolos walau spent+tahanan mencapai limit")
	}
	if v := e.CheckTarget(ctx, target); !v.Blocked {
		t.Error("CheckTarget lolos walau spent+tahanan mencapai limit")
	}
	pelepas()
	if v := e.Check(ctx, []policy.Target{target}); v.Blocked {
		t.Error("Check tetap memblokir sesudah pelepas")
	}
	if v := e.CheckTarget(ctx, target); v.Blocked {
		t.Error("CheckTarget tetap memblokir sesudah pelepas")
	}
}

func TestB1888TahanTargetTidakMenahanGlobal(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("g", policy.ScopeGlobal, "", "1.00", "0", nil),
		anggaran("p", policy.ScopeProvider, "prov-a", "1.00", "0", nil),
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()
	target := policy.Target{Scope: policy.ScopeProvider, ID: "prov-a"}

	_, pelepas := e.TahanTarget(ctx, target, upstream.MustParseUSD("1.00"))
	defer pelepas()
	// Pagu global tidak ikut tertahan: reservasi utama masih bisa
	// menahan sisa penuhnya.
	if v, lepas := e.Tahan(ctx, nil, upstream.MustParseUSD("1.00")); v.Blocked {
		t.Error("TahanTarget ikut menahan anggaran global (hitung ganda)")
	} else {
		lepas()
	}
	if v := e.CheckTarget(ctx, target); !v.Blocked {
		t.Error("CheckTarget provider lolos walau tahanannya memenuhi pagu")
	}
}

// N-3: Announce/SapuPengumuman tidak menghapus tahanan aktif.
func TestB1888AnnounceSapuTidakMenghapusTahanan(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("g", policy.ScopeGlobal, "", "1.00", "0", nil),
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()
	_, pelepas := e.Tahan(ctx, nil, upstream.MustParseUSD("0.80"))
	defer pelepas()
	e.Announce(ctx, src.budgets)
	e.SapuPengumuman(ctx)
	if v, _ := e.Tahan(ctx, nil, upstream.MustParseUSD("0.30")); !v.Blocked {
		t.Error("tahanan aktif hilang sesudah Announce/SapuPengumuman")
	}
}
