package billing

// Uji pengunci BE-19 + BE-21 (issue #49, sisi billing):
//
// BE-19: CheckTarget hanya menilai anggaran bercakupan persis target itu.
// Anggaran global yang habis TIDAK boleh menyamar sebagai blokir provider
// pada penyaringan kandidat (dulu ProviderAnggaranHabis memakai Check yang
// selalu mengevaluasi e.global lebih dulu → semua provider disisihkan →
// 503 no_provider_for_model alih-alih 402 dari gerbang utama).
//
// BE-21: Invalidate harus membersihkan cache negatif gagalMuat, bukan
// hanya dimuat — mutasi admin sesaat sesudah kegagalan muat tidak boleh
// diabaikan sampai jedaGagalMuat habis.

import (
	"context"
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

func TestBE19CheckTargetMengabaikanAnggaranGlobal(t *testing.T) {
	src := &sumber{budgets: []*policy.Budget{
		anggaran("global", policy.ScopeGlobal, "", "100", "100", nil),         // global habis
		anggaran("prov-a", policy.ScopeProvider, "prov-a", "100", "10", nil),  // provider sehat
		anggaran("prov-b", policy.ScopeProvider, "prov-b", "100", "100", nil), // provider habis
	}}
	e := NewEnforcer(src, nil)
	ctx := context.Background()

	// Check biasa tetap memblokir karena global — kontrak gerbang utama.
	if v := e.Check(ctx, []policy.Target{{Scope: policy.ScopeProvider, ID: "prov-a"}}); !v.Blocked {
		t.Fatal("Check harus memblokir saat anggaran global habis")
	}
	// CheckTarget atas provider sehat: TIDAK terblokir walau global habis.
	if v := e.CheckTarget(ctx, policy.Target{Scope: policy.ScopeProvider, ID: "prov-a"}); v.Blocked {
		t.Errorf("CheckTarget(prov-a) terblokir oleh anggaran global — itulah bug BE-19 (Budget=%v)", v.Budget)
	}
	// CheckTarget atas provider yang anggarannya sendiri habis: terblokir,
	// dan pemblokirnya anggaran provider itu sendiri.
	v := e.CheckTarget(ctx, policy.Target{Scope: policy.ScopeProvider, ID: "prov-b"})
	if !v.Blocked {
		t.Fatal("CheckTarget(prov-b) tidak memblokir padahal anggaran prov-b habis")
	}
	if v.Budget == nil || v.Budget.ID != "prov-b" {
		t.Errorf("pemblokir CheckTarget(prov-b) = %v, mau prov-b", v.Budget)
	}
	// Target global / tanpa ID: tidak pernah terblokir dari CheckTarget.
	if v := e.CheckTarget(ctx, policy.Target{Scope: policy.ScopeGlobal}); v.Blocked {
		t.Error("CheckTarget(global) harus selalu lolos — global dinilai gerbang utama")
	}
}

func TestBE21InvalidateMembersihkanCacheNegatifBilling(t *testing.T) {
	src := &sumber{err: errors.New("db sesaat tidak terjangkau")}
	e := NewEnforcer(src, nil)
	ctx := context.Background()

	// Muat pertama gagal: gagalMuat terisi, sumber terbaca sekali.
	_ = e.CheckTarget(ctx, policy.Target{Scope: policy.ScopeProvider, ID: "prov-a"})
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("jumlahDibaca sesudah muat gagal = %d, mau 1", n)
	}
	// Sumber pulih dan kini punya anggaran provider yang habis. Tanpa
	// Invalidate, cache negatif menahan pembacaan ulang (masih basi).
	src.mu.Lock()
	src.err = nil
	src.budgets = []*policy.Budget{anggaran("prov-a", policy.ScopeProvider, "prov-a", "100", "100", nil)}
	src.mu.Unlock()
	if v := e.CheckTarget(ctx, policy.Target{Scope: policy.ScopeProvider, ID: "prov-a"}); v.Blocked {
		t.Fatal("tanpa Invalidate hasil harus masih basi (tidak terblokir) — premis uji BE-21 gugur")
	}
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("jumlahDibaca tanpa Invalidate = %d, mau tetap 1 (cache negatif menahan)", n)
	}
	// Sesudah Invalidate: pembacaan segar terjadi dan blokir terlihat.
	e.Invalidate()
	v := e.CheckTarget(ctx, policy.Target{Scope: policy.ScopeProvider, ID: "prov-a"})
	if n := src.jumlahDibaca(); n != 2 {
		t.Fatalf("jumlahDibaca sesudah Invalidate = %d, mau 2 (muat ulang dipaksa)", n)
	}
	if !v.Blocked {
		t.Error("sesudah Invalidate, anggaran prov-a yang habis harus terblokir")
	}
}
