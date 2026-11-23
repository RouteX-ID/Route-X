package billing

// Uji pengunci B-1286: kegagalan enqueue webhook TIDAK boleh lagi
// menghilangkan pengumuman anggaran selamanya. Sebelum perbaikan,
// Announce/umumkanAmbang menandai alerted_at SEBELUM Enqueue dan
// kegagalan enqueue hanya dicatat — penanda yang terlanjur tertulis
// membuat ShouldAlert* tidak pernah benar lagi, sehingga sapuan B-1256
// tidak punya apa pun untuk diterbitkan ulang (reproduksi Putaran #33:
// TestPB33W3PengumumanHilangSaatEnqueueGagal).
//
// Perbaikannya: penanda adalah klaim tepat-satu-kali; pengumum yang
// gagal menerbitkan membatalkan klaimnya (Unmark*Alerted), dan
// kesempatan berikutnya menerbitkan ulang. Jalur sukses tidak berubah:
// tepat satu event per penanda, tanpa ganda-terbit.

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/database/repo/policy"
)

// sumberB1286 meniru semantik repo asli: Mark* menulis penanda ke objek
// anggaran yang sama (seperti baris DB yang dibaca ulang sapuan
// berikutnya) dan hanya penanda pertama yang menang; Unmark*
// mengosongkannya kembali.
type sumberB1286 struct {
	mu      sync.Mutex
	budgets []*policy.Budget
}

func (s *sumberB1286) ActiveBudgets(context.Context) ([]*policy.Budget, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.budgets, nil
}

func (s *sumberB1286) MarkAlerted(ctx context.Context, id string) (bool, error) {
	return s.MarkThresholdAlerted(ctx, id)
}

func (s *sumberB1286) MarkThresholdAlerted(_ context.Context, id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, b := range s.budgets {
		if b.ID == id && b.AlertedAt == nil {
			now := time.Now()
			b.AlertedAt = &now
			return true, nil
		}
	}
	return false, nil
}

func (s *sumberB1286) MarkExceededAlerted(_ context.Context, id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, b := range s.budgets {
		if b.ID == id && b.ExceededAlertedAt == nil {
			now := time.Now()
			b.ExceededAlertedAt = &now
			return true, nil
		}
	}
	return false, nil
}

func (s *sumberB1286) UnmarkThresholdAlerted(_ context.Context, id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, b := range s.budgets {
		if b.ID == id && b.AlertedAt != nil {
			b.AlertedAt = nil
			return true, nil
		}
	}
	return false, nil
}

func (s *sumberB1286) UnmarkExceededAlerted(_ context.Context, id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, b := range s.budgets {
		if b.ID == id && b.ExceededAlertedAt != nil {
			b.ExceededAlertedAt = nil
			return true, nil
		}
	}
	return false, nil
}

// antreanB1286 adalah enqueuer yang bisa disetel gagal lalu pulih,
// meniru antrean webhook yang sakit sesaat.
type antreanB1286 struct {
	mu     sync.Mutex
	gagal  bool
	events []string
}

func (a *antreanB1286) Enqueue(_ context.Context, event string, _ any) (int, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.gagal {
		return 0, errors.New("antrean webhook sedang gagal (uji B-1286)")
	}
	a.events = append(a.events, event)
	return 1, nil
}

func (a *antreanB1286) pulih() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.gagal = false
}

func (a *antreanB1286) hitung(event string) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	n := 0
	for _, e := range a.events {
		if e == event {
			n++
		}
	}
	return n
}

func (a *antreanB1286) jumlah() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.events)
}

// TestB1286PengumumanTerbitUlangSesudahEnqueueGagal adalah pasangan
// langsung probe Putaran #33: anggaran terlampaui dengan ambang
// terlompat (satu request membawa spent melewati ambang sekaligus
// batas). Sapuan pertama berjalan saat enqueue gagal — TIDAK ada event
// dan TIDAK ada penanda yang tertinggal; sesudah antrean pulih, sapuan
// berikutnya menerbitkan budget.threshold DAN budget.exceeded, dan
// sapuan ketiga tidak menggandakan apa pun.
func TestB1286PengumumanTerbitUlangSesudahEnqueueGagal(t *testing.T) {
	b := anggaran("b1286-meledak", policy.ScopeGlobal, "", "1", "2", func(b *policy.Budget) {
		b.ActionOnExceed = policy.ActionWarn
	})
	src := &sumberB1286{budgets: []*policy.Budget{b}}
	q := &antreanB1286{gagal: true}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(q))

	e.SapuPengumuman(context.Background())
	if n := q.jumlah(); n != 0 {
		t.Fatalf("prasyarat: enqueue gagal harusnya 0 event, dapat %d", n)
	}
	if b.AlertedAt != nil || b.ExceededAlertedAt != nil {
		t.Fatalf("penanda tertinggal sesudah enqueue gagal (alerted=%v, exceeded=%v) — klaim wajib dibatalkan agar pengumuman bisa terbit ulang",
			b.AlertedAt, b.ExceededAlertedAt)
	}

	q.pulih()
	e.SapuPengumuman(context.Background())
	if got := q.hitung("budget.threshold"); got != 1 {
		t.Errorf("budget.threshold terbit %d kali sesudah antrean pulih, mau tepat 1", got)
	}
	if got := q.hitung("budget.exceeded"); got != 1 {
		t.Errorf("budget.exceeded terbit %d kali sesudah antrean pulih, mau tepat 1", got)
	}

	e.SapuPengumuman(context.Background())
	if n := q.jumlah(); n != 2 {
		t.Errorf("sapuan ketiga menerbitkan ulang: total event = %d, mau 2 (tanpa ganda-terbit)", n)
	}
}

// TestB1286AmbangTerbitUlangSesudahEnqueueGagal: jalur ambang murni
// (spent di antara ambang dan batas) — pola yang sama lewat
// umumkanAmbang: gagal enqueue tidak mengunci alerted_at.
func TestB1286AmbangTerbitUlangSesudahEnqueueGagal(t *testing.T) {
	b := anggaran("b1286-ambang", policy.ScopeGlobal, "", "100", "85", nil)
	src := &sumberB1286{budgets: []*policy.Budget{b}}
	q := &antreanB1286{gagal: true}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(q))

	e.SapuPengumuman(context.Background())
	if n := q.jumlah(); n != 0 {
		t.Fatalf("prasyarat: enqueue gagal harusnya 0 event, dapat %d", n)
	}
	if b.AlertedAt != nil {
		t.Fatalf("alerted_at tertinggal sesudah enqueue ambang gagal — klaim wajib dibatalkan")
	}

	q.pulih()
	e.SapuPengumuman(context.Background())
	if got := q.hitung("budget.threshold"); got != 1 {
		t.Errorf("budget.threshold terbit %d kali sesudah antrean pulih, mau tepat 1", got)
	}

	e.SapuPengumuman(context.Background())
	if n := q.jumlah(); n != 1 {
		t.Errorf("total event = %d, mau 1 (tanpa ganda-terbit)", n)
	}
}

// TestB1286JalurSuksesTidakBerubah: tanpa kegagalan apa pun, penanda
// TIDAK dibatalkan dan event terbit tepat sekali — pembatalan klaim
// hanya untuk penerbitan yang gagal.
func TestB1286JalurSuksesTidakBerubah(t *testing.T) {
	b := anggaran("b1286-sukses", policy.ScopeGlobal, "", "1", "2", func(b *policy.Budget) {
		b.ActionOnExceed = policy.ActionWarn
	})
	src := &sumberB1286{budgets: []*policy.Budget{b}}
	q := &antreanB1286{}
	e := NewEnforcer(src, nil, WithWebhookEnqueuer(q))

	e.SapuPengumuman(context.Background())
	if n := q.jumlah(); n != 2 {
		t.Fatalf("event = %d, mau 2 (threshold + exceeded)", n)
	}
	if b.AlertedAt == nil || b.ExceededAlertedAt == nil {
		t.Errorf("penanda jalur sukses harus bertahan (alerted=%v, exceeded=%v)", b.AlertedAt, b.ExceededAlertedAt)
	}
	e.SapuPengumuman(context.Background())
	if n := q.jumlah(); n != 2 {
		t.Errorf("sapuan kedua menggandakan: total event = %d, mau 2", n)
	}
}
