package policy

// Spek pengunci B-1406 dan B-1407 (Batch Perbaikan #37, Unit 6).
// Diadaptasi dari tes bukti sensus Putaran #37 pekerja W-E
// (pb37we_test.go) menjadi regresi permanen.

import (
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// B-1406: BanFor harus menormalkan subjek persis seperti CreateBan
// (B-342) — ban yang dibuat dari bentuk 4-in-6 harus ditemukan oleh
// pencarian dengan bentuk kirim yang sama.
func TestB1406BanForMenormalkanSubjekSepertiCreateBan(t *testing.T) {
	ctx, r := newRepo(t)

	if _, err := r.CreateBan(ctx, CreateBanParams{
		SubjectKind: BanSubjectIP, Subject: "::ffff:10.0.0.9", Reason: "uji",
	}); err != nil {
		t.Fatalf("CreateBan ip 4-in-6: %v", err)
	}
	// Kontrol positif: bentuk kanonis menemukan ban.
	if _, err := r.BanFor(ctx, BanSubjectIP, "10.0.0.9"); err != nil {
		t.Fatalf("kontrol BanFor kanonis: %v", err)
	}
	if _, err := r.BanFor(ctx, BanSubjectIP, "::ffff:10.0.0.9"); err != nil {
		t.Errorf("BanFor(::ffff:10.0.0.9) = %v, mau ban yang baru dibuat", err)
	}

	if _, err := r.CreateBan(ctx, CreateBanParams{
		SubjectKind: BanSubjectIPRange, Subject: "::ffff:10.0.0.0/120", Reason: "uji",
	}); err != nil {
		t.Fatalf("CreateBan ip_range 4-in-6: %v", err)
	}
	if _, err := r.BanFor(ctx, BanSubjectIPRange, "10.0.0.0/24"); err != nil {
		t.Fatalf("kontrol BanFor range kanonis: %v", err)
	}
	if _, err := r.BanFor(ctx, BanSubjectIPRange, "::ffff:10.0.0.0/120"); err != nil {
		t.Errorf("BanFor(::ffff:10.0.0.0/120) = %v, mau ban yang baru dibuat", err)
	}
}

// B-1407: bagian ID kursor yang bukan UUID harus menjadi kesalahan
// klien (repo.ErrConstraint), bukan ErrNotFound — berlaku untuk semua
// pemakai decodeCursor bersama (budgets, filters, rate_limits).
func TestB1407KursorIDBukanUUIDHarusErrConstraint(t *testing.T) {
	ctx, r := newRepo(t)
	kursor := time.Now().UTC().Format(time.RFC3339Nano) + "|bukan-uuid"

	if _, _, err := r.ListBudgets(ctx, repo.Page{Cursor: kursor}); !errors.Is(err, repo.ErrConstraint) {
		t.Errorf("ListBudgets kursor id aneh: err = %v, mau membungkus repo.ErrConstraint", err)
	}
	if _, _, err := r.ListFilters(ctx, repo.Page{Cursor: kursor}); !errors.Is(err, repo.ErrConstraint) {
		t.Errorf("ListFilters kursor id aneh: err = %v, mau membungkus repo.ErrConstraint", err)
	}
	if _, _, err := r.ListRateLimits(ctx, repo.Page{Cursor: kursor}); !errors.Is(err, repo.ErrConstraint) {
		t.Errorf("ListRateLimits kursor id aneh: err = %v, mau membungkus repo.ErrConstraint", err)
	}
}
