package worker

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// klaimPalsu adalah WebhookClaimer tiruan tanpa database yang meniru
// ClaimDue asli: menghormati limit dan baris terklaim keluar dari antrean
// (sejak WH03/B-1926 worker mengklaim per gelombang seukuran slot).
type klaimPalsu struct {
	batch []*webhooks.Delivery

	mu         sync.Mutex
	renewIDs   []int64
	renewSemua [][]int64
	renewCall  int
	sudahKlaim int
}

func (k *klaimPalsu) ClaimDue(_ context.Context, _ string, limit int) ([]*webhooks.Delivery, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	n := min(limit, len(k.batch)-k.sudahKlaim)
	out := append([]*webhooks.Delivery(nil), k.batch[k.sudahKlaim:k.sudahKlaim+n]...)
	k.sudahKlaim += n
	return out, nil
}

func (k *klaimPalsu) RecoverStuck(_ context.Context, _ time.Duration) (int64, error) {
	return 0, nil
}

func (k *klaimPalsu) RenewLeases(_ context.Context, deliveries []*webhooks.Delivery) error {
	k.mu.Lock()
	defer k.mu.Unlock()
	k.renewCall++
	k.renewIDs = k.renewIDs[:0]
	for _, d := range deliveries {
		k.renewIDs = append(k.renewIDs, d.ID)
	}
	k.renewSemua = append(k.renewSemua, append([]int64(nil), k.renewIDs...))
	return nil
}

// kirimPalsu adalah WebhookDispatcher tiruan yang tidur per pengiriman dan
// mencatat tingkat keserentakan maksimum yang tercapai.
type kirimPalsu struct {
	tidur time.Duration

	mu        sync.Mutex
	serentak  int
	puncak    int
	selesaiID map[int64]bool
}

func (k *kirimPalsu) Dispatch(_ context.Context, d *webhooks.Delivery) error {
	k.mu.Lock()
	k.serentak++
	if k.serentak > k.puncak {
		k.puncak = k.serentak
	}
	k.mu.Unlock()

	time.Sleep(k.tidur)

	k.mu.Lock()
	k.serentak--
	if k.selesaiID == nil {
		k.selesaiID = map[int64]bool{}
	}
	k.selesaiID[d.ID] = true
	k.mu.Unlock()
	return nil
}

func batchUji(n int) []*webhooks.Delivery {
	out := make([]*webhooks.Delivery, n)
	for i := range out {
		out[i] = &webhooks.Delivery{ID: int64(i + 1), WebhookID: "wh-uji", Event: "provider.unhealthy"}
	}
	return out
}

func pekerjaUji(repo WebhookClaimer, disp WebhookDispatcher) *WebhookWorker {
	w := NewWebhookWorker(nil, repo, disp, nil)
	// Lewati pemulihan sewa pada Run pertama supaya test tidak menyentuh pool.
	w.lastRecovery = time.Now()
	return w
}

// TestWebhookWorkerDispatchParalel membuktikan V-WH-07 tertutup: batch tidak
// lagi dikirim serial — endpoint lambat tidak menahan delivery sehat.
func TestWebhookWorkerDispatchParalel(t *testing.T) {
	const n = 6
	kirim := &kirimPalsu{tidur: 300 * time.Millisecond}
	w := pekerjaUji(&klaimPalsu{batch: batchUji(n)}, kirim)

	mulai := time.Now()
	if err := w.Run(context.Background()); err != nil {
		t.Fatalf("Run: %v", err)
	}
	durasi := time.Since(mulai)

	// Serial murni akan memakan 6×300ms = 1,8 detik; paralel terbatas (5)
	// menyelesaikannya dalam ±2 gelombang ≈ 600ms.
	if durasi > 1200*time.Millisecond {
		t.Fatalf("batch %d delivery × 300ms selesai dalam %v — masih terlalu serial", n, durasi)
	}
	if kirim.puncak < 2 {
		t.Fatalf("puncak keserentakan = %d, mau minimal 2", kirim.puncak)
	}
	if len(kirim.selesaiID) != n {
		t.Fatalf("delivery selesai = %d, mau %d", len(kirim.selesaiID), n)
	}
}

// TestWebhookWorkerMenjagaSewaBatch membuktikan V-WH-12 tertutup: selama
// gelombang berjalan, sewa (locked_at) item yang sedang dikirim diperbarui
// berkala oleh worker pemiliknya sehingga tidak dianggap tersangkut
// instance lain. Sejak WH03/B-1926 klaim per gelombang seukuran slot,
// jadi item ekor belum terklaim dan tidak punya sewa yang perlu dijaga;
// yang dibuktikan di sini setiap item terklaim sewanya diperbarui selama
// giliran kirimnya, dengan identitas klaim utuh (WH02/B-1925: RenewLeases
// menerima delivery, bukan ID+workerID).
func TestWebhookWorkerMenjagaSewaBatch(t *testing.T) {
	klaim := &klaimPalsu{batch: batchUji(3)}
	kirim := &kirimPalsu{tidur: 150 * time.Millisecond}
	w := pekerjaUji(klaim, kirim)
	w.concurrency = 1 // satu slot: gelombang berisi satu delivery
	w.leaseRenewInterval = 25 * time.Millisecond

	if err := w.Run(context.Background()); err != nil {
		t.Fatalf("Run: %v", err)
	}

	klaim.mu.Lock()
	defer klaim.mu.Unlock()
	if klaim.renewCall == 0 {
		t.Fatal("RenewLeases tidak pernah dipanggil selama gelombang berjalan")
	}
	diperbarui := map[int64]bool{}
	for _, ids := range klaim.renewSemua {
		if len(ids) != 1 {
			t.Fatalf("RenewLeases memperbarui %d ID dalam satu gelombang konkurensi 1, mau 1", len(ids))
		}
		diperbarui[ids[0]] = true
	}
	if len(diperbarui) != 3 {
		t.Fatalf("sewa diperbarui untuk %d delivery, mau seluruh 3 delivery pada gilirannya", len(diperbarui))
	}
}
