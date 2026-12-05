package worker

// Uji pengunci BE-24 (issue #49, sisi worker): BudgetResetterJob.Run
// mengembalikan kegagalan reset per-anggaran sebagai error gabungan —
// bukan hanya baris log dengan Run menjawab nil — supaya penjadwal
// dan pemantau melihat reset yang gagal sebagai kegagalan job.

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
)

type repoResetPalsu struct {
	kedaluwarsa []*policy.Budget
	gagalID     string
	direset     []string
}

func (r *repoResetPalsu) ExpiredBudgets(context.Context, time.Time) ([]*policy.Budget, error) {
	return r.kedaluwarsa, nil
}

func (r *repoResetPalsu) CalculateSpend(context.Context, string, string, time.Time, *time.Time) (upstream.USD, error) {
	return 0, nil
}

func (r *repoResetPalsu) ResetPeriodWithSpend(_ context.Context, id string, start time.Time, end *time.Time, spent upstream.USD, _ time.Time, _ *time.Time) (*policy.Budget, error) {
	if id == r.gagalID {
		return nil, errors.New("db menolak reset")
	}
	r.direset = append(r.direset, id)
	return &policy.Budget{ID: id}, nil
}

func TestBE24RunMengembalikanKegagalanReset(t *testing.T) {
	// Ronde 3 PR #54: TryAdvisoryLock memperlakukan pool nil sebagai
	// no-op (worker.go) dan repo di sini sepenuhnya tiruan — uji ini
	// adalah unit test murni tanpa ketergantungan PostgreSQL, jadi
	// tetap berjalan pada go test -short seperti uji BudgetResetterJob
	// ber-repo tiruan lainnya.
	mulai := time.Now().UTC().AddDate(0, -2, 0)
	akhir := time.Now().UTC().AddDate(0, -1, 0)
	buat := func(id string) *policy.Budget {
		return &policy.Budget{
			ID: id, Name: id, Scope: policy.ScopeGlobal,
			Period: policy.PeriodMonthly, PeriodStart: mulai, PeriodEnd: &akhir,
		}
	}
	repoPalsu := &repoResetPalsu{
		kedaluwarsa: []*policy.Budget{buat("bg-gagal"), buat("bg-lolos")},
		gagalID:     "bg-gagal",
	}
	job := NewBudgetResetterJob(nil, repoPalsu, time.UTC, nil)

	err := job.Run(context.Background())
	if err == nil {
		t.Fatal("Run menjawab nil padahal satu reset gagal — kegagalan hanya terlihat di log (BE-24)")
	}
	// Anggaran yang sehat tetap direset: kegagalan satu tidak membatalkan lainnya.
	if len(repoPalsu.direset) != 1 || repoPalsu.direset[0] != "bg-lolos" {
		t.Errorf("yang direset = %v, mau [bg-lolos]", repoPalsu.direset)
	}
}
