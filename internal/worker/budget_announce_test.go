package worker

// Uji pengunci B-1256 (sisi worker): job penyapu memanggil penyapu
// pengumuman tepat satu kali per Run dan tidak menggagalkan supervisor
// walau tidak ada yang diumumkan atau penyapu tidak terpasang.

import (
	"context"
	"testing"
)

type penyapuHitung struct{ panggilan int }

func (p *penyapuHitung) SapuPengumuman(context.Context) int {
	p.panggilan++
	return 0
}

func TestB1256JobMenyapuSekaliPerRun(t *testing.T) {
	p := &penyapuHitung{}
	j := NewBudgetAnnounceJob(p, nil)
	if j.Name() != "budget_announcer" {
		t.Errorf("Name = %q, mau budget_announcer", j.Name())
	}
	if err := j.Run(context.Background()); err != nil {
		t.Fatalf("Run: %v", err)
	}
	if p.panggilan != 1 {
		t.Errorf("penyapu dipanggil %d kali, mau tepat 1", p.panggilan)
	}
}

func TestB1256JobTanpaPenyapuAman(t *testing.T) {
	j := NewBudgetAnnounceJob(nil, nil)
	if err := j.Run(context.Background()); err != nil {
		t.Errorf("Run tanpa penyapu: %v", err)
	}
}
