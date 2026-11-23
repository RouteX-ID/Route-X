package billing

// Uji pengunci B-1288: SapuPengumuman wajib mengembalikan jumlah
// anggaran yang pengumumannya BENAR-BENAR diterbitkan oleh panggilan
// itu — bukan jumlah anggaran yang dinilai perlu diumumkan. Sebelum
// perbaikan ia mengembalikan len(perlu): pada interleaving kalah
// balapan (instance lain menandai lebih dulu, Mark* menjawab false)
// dan pada kegagalan enqueue (klaim dibatalkan B-1286) angka yang
// dicatat BudgetAnnounceJob sebagai "diterbitkan" adalah 1 padahal
// yang terbit 0 (reproduksi Putaran #33:
// TestPB33W3HitunganSapuMelebihkan).
//
// Semantik hitungan: per ANGGARAN (field log worker adalah
// jumlah_anggaran) — satu anggaran yang menerbitkan ambang sekaligus
// terlampaui pada sapuan yang sama tetap dihitung satu.

import (
	"context"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

// sumberKalahBalapanB1288 meniru interleaving antar-instance:
// ActiveBudgets membaca baris SEBELUM instance lain menandai (penanda
// masih nil pada salinan), tetapi saat giliran Mark*Alerted penanda
// sudah terisi pihak lain sehingga repo menjawab false (tidak pertama).
type sumberKalahBalapanB1288 struct{ b *policy.Budget }

func (s *sumberKalahBalapanB1288) ActiveBudgets(context.Context) ([]*policy.Budget, error) {
	klon := *s.b
	return []*policy.Budget{&klon}, nil
}
func (s *sumberKalahBalapanB1288) MarkAlerted(context.Context, string) (bool, error) {
	return false, nil
}
func (s *sumberKalahBalapanB1288) MarkThresholdAlerted(context.Context, string) (bool, error) {
	return false, nil
}
func (s *sumberKalahBalapanB1288) MarkExceededAlerted(context.Context, string) (bool, error) {
	return false, nil
}
func (s *sumberKalahBalapanB1288) UnmarkThresholdAlerted(context.Context, string) (bool, error) {
	return false, nil
}
func (s *sumberKalahBalapanB1288) UnmarkExceededAlerted(context.Context, string) (bool, error) {
	return false, nil
}

func anggaranMeledakB1288() *policy.Budget {
	return anggaran("global-b1288", policy.ScopeGlobal, "", "0.005", "0.025", func(b *policy.Budget) {
		b.ActionOnExceed = policy.ActionWarn
	})
}

func TestB1288SapuKalahBalapanMenghitungNol(t *testing.T) {
	src := &sumberKalahBalapanB1288{b: anggaranMeledakB1288()}
	queue := &antreanWebhookUji{}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(queue))

	if n := e.SapuPengumuman(context.Background()); n != 0 {
		t.Errorf("SapuPengumuman = %d, mau 0 — instance ini kalah balapan penandaan dan menerbitkan 0 pengumuman", n)
	}
	queue.mu.Lock()
	defer queue.mu.Unlock()
	if len(queue.events) != 0 {
		t.Errorf("event webhook = %v, mau kosong pada skenario kalah balapan", queue.events)
	}
}

func TestB1288SapuEnqueueGagalMenghitungNol(t *testing.T) {
	src := &sumberB1286{budgets: []*policy.Budget{anggaranMeledakB1288()}}
	queue := &antreanB1286{gagal: true}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(queue))

	if n := e.SapuPengumuman(context.Background()); n != 0 {
		t.Errorf("SapuPengumuman = %d, mau 0 — enqueue gagal dan klaim dibatalkan (B-1286), tidak ada yang terbit", n)
	}
}

func TestB1288SapuSuksesMenghitungAnggaranTerbit(t *testing.T) {
	src := &sumberB1286{budgets: []*policy.Budget{anggaranMeledakB1288()}}
	queue := &antreanB1286{}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(queue))

	if n := e.SapuPengumuman(context.Background()); n != 1 {
		t.Errorf("SapuPengumuman = %d, mau 1 anggaran terbit", n)
	}
	if queue.hitung("budget.exceeded") != 1 {
		t.Errorf("event budget.exceeded = %d, mau tepat 1", queue.hitung("budget.exceeded"))
	}
	// Sapuan kedua: penanda sudah terisi di sumber — tidak ada yang
	// dinilai perlu, dan hitungannya tetap jujur 0.
	if n := e.SapuPengumuman(context.Background()); n != 0 {
		t.Errorf("sapuan kedua = %d, mau 0 (sudah diberitahukan)", n)
	}
}
