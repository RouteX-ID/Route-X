package apikey

// Uji pengunci B-1298: cakupan identik (Scope+ID sama) yang muncul
// lebih dari sekali dalam satu panggilan tidak boleh menaikkan
// penghitung lebih dari sekali. Sebelum perbaikan, AllowScopes
// membangun jendela dari setiap entri — duplikat menaikkan kunci
// Redis yang sama dua kali untuk satu request (Remaining 8 dari 10
// sesudah satu request, bukan 9). Pasangan jalurnya ikut dijaga:
// RecordTokensScopes (jendela token) dan RefundScopesAt (pengembalian)
// memakai deduplikasi yang sama supaya kenaikan dan pengembaliannya
// tidak pernah timpang (kontrak B-378).

import (
	"context"
	"testing"
)

func TestB1298CakupanIdentikDihitungSekali(t *testing.T) {
	env := newLimiterEnv(t)
	ctx := context.Background()

	sc := ScopeLimits{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 10}}
	d := env.limiter.AllowScopes(ctx, []ScopeLimits{sc, sc})
	if !d.Allowed {
		t.Fatalf("request pertama ditolak: %+v", d)
	}
	if d.Remaining != 9 {
		t.Errorf("satu request dengan cakupan ganda menyisakan Remaining=%d, mau 9 (penghitung naik dua kali)", d.Remaining)
	}
	keys := env.mr.Keys()
	if len(keys) != 1 {
		t.Fatalf("kunci redis = %v, mau tepat 1", keys)
	}
	v, err := env.mr.Get(keys[0])
	if err != nil {
		t.Fatalf("membaca penghitung: %v", err)
	}
	if v != "1" {
		t.Errorf("nilai penghitung = %q, mau \"1\" untuk satu request", v)
	}

	// Kontrol: dua cakupan BERBEDA tetap dihitung masing-masing.
	sc2 := ScopeLimits{Scope: ScopeIP, ID: "203.0.113.7", Limits: Limits{RPM: 10}}
	d2 := env.limiter.AllowScopes(ctx, []ScopeLimits{sc, sc2})
	if !d2.Allowed {
		t.Fatalf("request kedua ditolak: %+v", d2)
	}
	if v2, err := env.mr.Get(keys[0]); err != nil || v2 != "2" {
		t.Errorf("penghitung cakupan pertama = %q (err %v), mau \"2\" sesudah request kedua", v2, err)
	}
}

// TestB1298RefundSimetrisDenganKenaikan mengunci sisi pengembalian:
// sesudah dua request sah (penghitung 2), SATU refund dengan daftar
// cakupan terduplikasi hanya boleh menurunkan tepat 1. Tanpa
// deduplikasi di jalur refund, refund itu menurunkan 2 dan memakan
// hitungan request sah lain (kontrak B-378).
func TestB1298RefundSimetrisDenganKenaikan(t *testing.T) {
	env := newLimiterEnv(t)
	ctx := context.Background()
	now := env.limiter.now()

	sc := ScopeLimits{Scope: ScopeAPIKey, ID: testKeyID, Limits: Limits{RPM: 10}}
	for i := 0; i < 2; i++ {
		if d := env.limiter.AllowScopes(ctx, []ScopeLimits{sc}); !d.Allowed {
			t.Fatalf("request %d ditolak: %+v", i+1, d)
		}
	}
	env.limiter.RefundScopesAt(ctx, []ScopeLimits{sc, sc}, now)

	keys := env.mr.Keys()
	if len(keys) != 1 {
		t.Fatalf("kunci redis = %v, mau tepat 1", keys)
	}
	v, err := env.mr.Get(keys[0])
	if err != nil {
		t.Fatalf("membaca penghitung: %v", err)
	}
	if v != "1" {
		t.Errorf("penghitung sesudah satu refund = %q, mau \"1\" (refund ikut terduplikasi)", v)
	}
}
