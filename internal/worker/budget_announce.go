package worker

import (
	"context"
	"log/slog"
)

// PenyapuPengumuman adalah kemampuan menyapu pengumuman anggaran yang
// tertunda: mengumumkan anggaran yang sudah melewati ambang/batas tetapi
// belum diberitahukan, dan mengembalikan jumlahnya. Dipenuhi
// *billing.Enforcer (SapuPengumuman).
type PenyapuPengumuman interface {
	SapuPengumuman(ctx context.Context) int
}

// BudgetAnnounceJob menerbitkan pengumuman anggaran (webhook budget.threshold
// / budget.exceeded + penanda alerted_at) yang tertunda karena tidak ada
// permintaan berikutnya yang memicu pra-cek Guard (B-1256).
//
// Tanpa job ini pengumuman hanya lahir dari jalur permintaan: pelampauan
// yang terjadi pada permintaan terakhir sebelum gateway sepi tidak pernah
// diumumkan. Job ini menyapu berkala di atas Enforcer yang sama dengan
// Guard; penandaan bersyarat di repo membuat sapuan yang tumpang tindih
// dengan pengumuman dari Guard tetap tepat-satu-kali, jadi tidak perlu
// advisory lock.
type BudgetAnnounceJob struct {
	penyapu PenyapuPengumuman
	logger  *slog.Logger
}

// NewBudgetAnnounceJob membuat BudgetAnnounceJob. penyapu nil berarti job
// tidak melakukan apa pun (anggaran tidak terpasang).
func NewBudgetAnnounceJob(penyapu PenyapuPengumuman, logger *slog.Logger) *BudgetAnnounceJob {
	if logger == nil {
		logger = slog.Default()
	}
	return &BudgetAnnounceJob{penyapu: penyapu, logger: logger}
}

func (j *BudgetAnnounceJob) Name() string { return "budget_announcer" }

// Run menyapu satu putaran. Kegagalan di dalam sapuan sudah dicatat Enforcer
// sebagai peringatan dan tidak menggagalkan job: putaran berikutnya mencoba
// lagi, dan pengumuman yang hilang bukan alasan menjatuhkan supervisor.
func (j *BudgetAnnounceJob) Run(ctx context.Context) error {
	if j.penyapu == nil {
		return nil
	}
	if n := j.penyapu.SapuPengumuman(ctx); n > 0 {
		j.logger.InfoContext(ctx, "pengumuman anggaran tertunda diterbitkan penyapu berkala",
			"jumlah_anggaran", n)
	}
	return nil
}
