package billing

// Uji pengunci B-1251 (sisi billing): Verdict dari Tahan membawa estimasi
// permintaan yang diperiksa; Verdict dari Check tidak — pembeda itulah yang
// dipakai penyusun pesan penolakan untuk tidak menyebut blokir estimasi
// sebagai "anggaran sudah habis".

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

func TestB1251TahanMengisiEstimasiVerdict(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("global", policy.ScopeGlobal, "", "0.001", "0", nil),
	}}
	e := NewEnforcer(src, nil)

	v, _ := e.Tahan(context.Background(), nil, upstream.MustParseUSD("0.008"))
	if !v.Blocked {
		t.Fatal("Tahan tidak memblokir: belanja 0 + estimasi 0.008 vs batas 0.001 harus diblokir")
	}
	if v.Estimasi != upstream.MustParseUSD("0.008") {
		t.Errorf("Estimasi = %s, mau 0.008", v.Estimasi)
	}
}

func TestB1251CheckTidakMengisiEstimasi(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("global", policy.ScopeGlobal, "", "0.001", "0.001", nil),
	}}
	e := NewEnforcer(src, nil)

	v := e.Check(context.Background(), nil)
	if !v.Blocked {
		t.Fatal("Check tidak memblokir anggaran yang pemakaiannya mencapai batas")
	}
	if v.Estimasi != 0 {
		t.Errorf("Estimasi = %s, mau 0 pada jalur Check", v.Estimasi)
	}
}
