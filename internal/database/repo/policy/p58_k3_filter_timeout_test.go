package policy

import (
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// P58 K-3 (sisi repo): GetFilter dan ListFilters — jalur yang dipakai DTO
// admin — harus membawa eval_timeout_count dan last_timeout_at yang
// ditulis RecordEvalTimeout. Sebelum perbaikan filterColumns tidak
// memilih kedua kolom itu, jadi nilainya tidak pernah meninggalkan
// database lewat jalur baca filter.
func TestP58FilterTerbacaMemuatTimeout(t *testing.T) {
	ctx, r := newRepo(t)
	f, err := r.CreateFilter(ctx, CreateFilterParams{
		Name: "pola mahal p58", Kind: FilterBlockedPattern,
		Pattern: "(a+)+b", PatternType: PatternRegex, MaxEvalMS: 5,
	})
	if err != nil {
		t.Fatalf("CreateFilter: %v", err)
	}
	for i := 0; i < 2; i++ {
		if err := r.RecordEvalTimeout(ctx, f.ID); err != nil {
			t.Fatalf("RecordEvalTimeout ke-%d: %v", i+1, err)
		}
	}

	got, err := r.GetFilter(ctx, f.ID)
	if err != nil {
		t.Fatalf("GetFilter: %v", err)
	}
	if got.EvalTimeoutCount != 2 {
		t.Errorf("GetFilter EvalTimeoutCount = %d, mau 2", got.EvalTimeoutCount)
	}
	if got.LastTimeoutAt == nil {
		t.Error("GetFilter LastTimeoutAt masih nil")
	}

	items, _, err := r.ListFilters(ctx, repo.Page{Limit: 50})
	if err != nil {
		t.Fatalf("ListFilters: %v", err)
	}
	ditemukan := false
	for _, it := range items {
		if it.ID == f.ID {
			ditemukan = true
			if it.EvalTimeoutCount != 2 {
				t.Errorf("ListFilters EvalTimeoutCount = %d, mau 2", it.EvalTimeoutCount)
			}
			if it.LastTimeoutAt == nil {
				t.Error("ListFilters LastTimeoutAt masih nil")
			}
		}
	}
	if !ditemukan {
		t.Error("filter uji tidak ada di ListFilters")
	}
}
