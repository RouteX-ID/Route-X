package ratelimit

// Uji pengunci BE-21 (issue #49, sisi ratelimit): Invalidate harus
// membersihkan cache negatif gagalMuat, bukan hanya dimuat — mutasi
// admin atas batas laju sesaat sesudah kegagalan muat tidak boleh
// diabaikan sampai jedaGagalMuat habis.

import (
	"context"
	"errors"
	"testing"

	"github.com/NexGen-X/Route-X/internal/apikey"
	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

func TestBE21InvalidateMembersihkanCacheNegatifRateLimit(t *testing.T) {
	src := &sumber{err: errors.New("db sesaat tidak terjangkau")}
	e := NewEngine(src, nil)
	ctx := context.Background()
	targets := []policy.Target{{Scope: policy.ScopeGlobal}}

	// Muat pertama gagal: gagalMuat terisi, sumber terbaca sekali.
	_ = e.Requests(ctx, targets, apikey.Limits{})
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("jumlahDibaca sesudah muat gagal = %d, mau 1", n)
	}
	// Sumber pulih dengan satu baris batas global. Tanpa Invalidate,
	// cache negatif menahan pembacaan ulang: hasil masih kosong.
	src.ganti([]*policy.RateLimit{
		baris(policy.ScopeGlobal, "", func(r *policy.RateLimit) { r.RequestsPerMinute = pointer(60) }),
	}, nil)
	if got := e.Requests(ctx, targets, apikey.Limits{}); len(got) != 0 {
		t.Fatalf("tanpa Invalidate hasil harus masih basi (0 cakupan), dapat %d — premis uji BE-21 gugur", len(got))
	}
	if n := src.jumlahDibaca(); n != 1 {
		t.Fatalf("jumlahDibaca tanpa Invalidate = %d, mau tetap 1 (cache negatif menahan)", n)
	}
	// Sesudah Invalidate: pembacaan segar terjadi dan batas terlihat.
	e.Invalidate()
	got := e.Requests(ctx, targets, apikey.Limits{})
	if n := src.jumlahDibaca(); n != 2 {
		t.Fatalf("jumlahDibaca sesudah Invalidate = %d, mau 2 (muat ulang dipaksa)", n)
	}
	if len(got) != 1 {
		t.Errorf("sesudah Invalidate jumlah cakupan = %d, mau 1", len(got))
	}
}
