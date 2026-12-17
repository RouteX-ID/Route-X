package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database/repo"
	"github.com/NexGen-X/Route-X/internal/safego"
	"github.com/NexGen-X/Route-X/internal/webhooks"
)

// WebhookClaimer mendefinisikan operasi klaim antrean dan pemulihan sewa webhook.
type WebhookClaimer interface {
	ClaimDue(ctx context.Context, workerID string, limit int) ([]*webhooks.Delivery, error)
	RecoverStuck(ctx context.Context, stuckDuration time.Duration) (int64, error)
	RenewLeases(ctx context.Context, deliveries []*webhooks.Delivery) error
}

// WebhookDispatcher mendefinisikan pengiriman satu delivery webhook.
type WebhookDispatcher interface {
	Dispatch(ctx context.Context, delivery *webhooks.Delivery) error
}

// WebhookWorker memproses antrean pengiriman webhook dengan klaim FOR UPDATE SKIP LOCKED.
//
// Aturan 6 & 7:
//   - Mengambil antrean siap kirim (next_attempt_at <= now()) dengan FOR UPDATE SKIP LOCKED.
//     Ini memungkinkan beberapa worker berjalan paralel tanpa tabrakan atau saling tunggu.
//   - Menjalankan pemulihan sewa tertinggal (status 'delivering' > 5 menit) secara berkala.
//   - Backoff disimpan di next_attempt_at dan dihitung dengan equal jitter.
type WebhookWorker struct {
	pool          *pgxpool.Pool
	repo          WebhookClaimer
	dispatcher    WebhookDispatcher
	workerID      string
	batchSize     int
	stuckInterval time.Duration
	lastRecovery  time.Time
	// concurrency membatasi pengiriman serentak dalam satu putaran.
	concurrency int
	// leaseRenewInterval adalah jeda pembaruan sewa item yang sedang terbang.
	leaseRenewInterval time.Duration
	// maksTimeoutKirim adalah timeout kirim terbesar yang diizinkan untuk
	// satu webhook (timeout_ms maksimum 120000, lihat validasi admin).
	// Dipakai memutuskan apakah gelombang baru masih muat sebelum tenggat
	// putaran supervisor (WH03/B-1926).
	maksTimeoutKirim time.Duration
	// cadanganCatat adalah sisa waktu minimum yang disisakan sesudah
	// timeout kirim untuk mencatat hasil ke basis data sebelum tenggat.
	cadanganCatat time.Duration
	logger        *slog.Logger
}

// NewWebhookWorker membuat instance baru WebhookWorker.
func NewWebhookWorker(
	pool *pgxpool.Pool,
	repo WebhookClaimer,
	dispatcher WebhookDispatcher,
	logger *slog.Logger,
) *WebhookWorker {
	if logger == nil {
		logger = slog.Default()
	}
	hostname, _ := os.Hostname()
	wid := fmt.Sprintf("worker-%s-%d", hostname, os.Getpid())

	return &WebhookWorker{
		pool:               pool,
		repo:               repo,
		dispatcher:         dispatcher,
		workerID:           wid,
		batchSize:          25,
		stuckInterval:      2 * time.Minute,
		concurrency:        5,
		leaseRenewInterval: 30 * time.Second,
		maksTimeoutKirim:   120 * time.Second,
		cadanganCatat:      15 * time.Second,
		logger:             logger,
	}
}

func (w *WebhookWorker) Name() string { return "webhook_delivery_worker" }

// Run memproses antrean webhook dalam gelombang seukuran slot paralel.
//
// WH03/B-1926: versi lama mengklaim seluruh batch (25) di awal lalu
// mengantrekannya di memori di belakang semafor konkurensi (5). Beban yang
// diizinkan konfigurasi — 25 tujuan × respons 90 detik dengan timeout 120
// detik — butuh lima gelombang × 90 = 450 detik, melewati tenggat putaran
// supervisor 300 detik (interval 1 detik, lantai 5 menit). Saat tenggat
// membatalkan putaran, item yang sudah terklaim tetapi belum mulai tetap
// terkunci 'delivering' sampai pemulihan sewa, menunda ekor antrean.
// Sekarang klaim hanya secukupnya untuk slot yang tersedia: gelombang
// pengisi baru diklaim setiap slot bebas DAN sisa tenggat masih memuat
// satu timeout kirim maksimum plus cadangan waktu
// mencatat hasil. Item yang belum muat tetap 'pending' untuk putaran
// berikutnya (tick supervisor 1 detik), bukan terkunci. Tenggat supervisor
// sendiri tidak dibuang/diperpanjang.
//
// WH04/B-1927: galat Dispatch adalah galat infrastruktur/pencatatan —
// HTTP gagal yang berhasil dicatat untuk retry kembali sebagai nil dari
// Dispatcher. Galat per item dikumpulkan per indeks dan dikembalikan
// sebagai errors.Join sesudah semua gelombang selesai, supaya supervisor
// mencatat putaran failed (metrik outcome=error), bukan ok senyap.
func (w *WebhookWorker) Run(ctx context.Context) error {
	now := time.Now()

	// 1. Jalankan pemulihan sewa tersangkut bila interval sudah lewat
	if now.Sub(w.lastRecovery) >= w.stuckInterval {
		w.runStuckRecovery(ctx)
		w.lastRecovery = now
	}

	if err := ctx.Err(); err != nil {
		return err
	}

	slot := max(w.concurrency, 1)
	var errs []error
	diproses := 0
	gagalCatat := 0

	// Sewa item yang sedang terbang dijaga berkala (audit3 V-WH-12):
	// tanpa pembaruan, item yang sedang dikirim bisa melewati ambang
	// stuck (5 menit) dan dipulihkan — lalu dikirim ganda — oleh
	// instance lain. Item yang belum diklaim tidak punya sewa.
	// Delivery utuh diteruskan ke RenewLeases (WH02/B-1925): pembaruan
	// sewa bersyarat identitas klaim unik per delivery, bukan ID+worker.
	var muTerbang sync.Mutex
	terbangKlaim := map[int64]*webhooks.Delivery{}
	stopJaga := w.jagaSewa(ctx, func() []*webhooks.Delivery {
		muTerbang.Lock()
		defer muTerbang.Unlock()
		deliveries := make([]*webhooks.Delivery, 0, len(terbangKlaim))
		for _, d := range terbangKlaim {
			deliveries = append(deliveries, d)
		}
		return deliveries
	})
	defer stopJaga()

	// Hasil per item masuk lewat kanal terbatas seukuran slot (WH04):
	// galat infrastruktur/pencatatan dikumpulkan, bukan ditelan log.
	selesai := make(chan error, slot)
	terbang := 0
	kumpulkan := func(err error) {
		diproses++
		if err == nil {
			return
		}
		errs = append(errs, err)
		if errors.Is(err, webhooks.ErrGagalMencatatHasil) {
			gagalCatat++
		}
	}

	// Klaim secukupnya untuk slot yang tersedia (WH03): awalnya seukuran
	// slot, lalu satu klaim pengisi setiap slot bebas — endpoint lambat
	// tidak menahan delivery sehat di gelombang berikutnya (V-WH-07),
	// dan tidak pernah ada item terklaim yang belum mulai.
klaim:
	for diproses+terbang < w.batchSize {
		if terbang == slot {
			kumpulkan(<-selesai)
			terbang--
			continue
		}
		// Hentikan pengambilan menjelang tenggat: klaim baru yang tidak
		// muat (timeout maksimum + cadangan pencatatan) tidak diambil
		// sama sekali. Ini bukan kegagalan putaran — sisa antrean
		// diambil putaran berikutnya dengan tenggat segar.
		if !w.muatSebelumTenggat(ctx) {
			w.logger.DebugContext(ctx, "berhenti mengklaim webhook: sisa tenggat putaran tidak memuat timeout kirim maksimum plus cadangan pencatatan",
				"diproses", diproses, "terbang", terbang, "worker_id", w.workerID)
			break
		}
		if ctx.Err() != nil {
			break
		}

		limit := min(slot-terbang, w.batchSize-diproses-terbang)
		deliveries, err := w.repo.ClaimDue(ctx, w.workerID, limit)
		if err != nil {
			errs = append(errs, repo.Err("mengambil antrean webhook due", err))
			break
		}
		if len(deliveries) == 0 {
			break
		}

		for _, d := range deliveries {
			terbang++
			muTerbang.Lock()
			terbangKlaim[d.ID] = d
			muTerbang.Unlock()
			go func(d *webhooks.Delivery) {
				defer safego.Pulihkan(w.logger, "webhook-dispatch")
				err := w.dispatcher.Dispatch(ctx, d)
				if err != nil {
					w.logger.WarnContext(ctx, "gagal memproses webhook delivery",
						"delivery_id", d.ID, "webhook_id", d.WebhookID, "event", d.Event,
						"attempt", d.AttemptCount+1, "error", err)
				}
				muTerbang.Lock()
				delete(terbangKlaim, d.ID)
				muTerbang.Unlock()
				selesai <- err
			}(d)
		}

		// Klaim kurang dari limit berarti antrean due habis; jangan
		// memutar ClaimDue kosong sampai batchSize tercapai.
		if len(deliveries) < limit {
			break klaim
		}
	}
	// Tunggu item yang sudah mulai sampai selesai tercatat; item yang
	// belum diklaim tetap pending untuk putaran berikutnya.
	for terbang > 0 {
		kumpulkan(<-selesai)
		terbang--
	}

	if len(errs) > 0 {
		// Hitung hasil pengiriman dan gagal menyimpan terpisah (WH04):
		// jumlah_diproses adalah item yang dicoba, jumlah_gagal_mencatat
		// subset yang hasilnya tidak tersimpan. Supervisor menilai
		// putaran ini failed dari galat yang dikembalikan.
		w.logger.WarnContext(ctx, "putaran webhook selesai dengan galat",
			"jumlah_diproses", diproses,
			"jumlah_gagal_mencatat", gagalCatat,
			"jumlah_galat", len(errs),
			"worker_id", w.workerID)
		return fmt.Errorf("putaran webhook: %d diproses, %d gagal mencatat hasil: %w",
			diproses, gagalCatat, errors.Join(errs...))
	}
	return nil
}

// muatSebelumTenggat melaporkan apakah satu gelombang baru masih muat
// sebelum tenggat context putaran: sisa waktu harus melebihi timeout kirim
// maksimum yang diizinkan ditambah cadangan pencatatan hasil, supaya item
// gelombang itu selesai DAN tercatat sebelum supervisor membatalkan
// putaran (WH03/B-1926). Tanpa tenggat context tidak ada batas yang
// perlu dijaga; pembatalan eksternal tetap aman karena klaim hanya
// seukuran slot yang langsung mulai.
func (w *WebhookWorker) muatSebelumTenggat(ctx context.Context) bool {
	tenggat, ok := ctx.Deadline()
	if !ok {
		return true
	}
	return time.Until(tenggat) > w.maksTimeoutKirim+w.cadanganCatat
}

// jagaSewa memperbarui locked_at item yang sedang terbang setiap
// leaseRenewInterval sampai fungsi berhenti yang dikembalikan dipanggil
// (putaran selesai). Delivery diambil ulang dari penyedia pada setiap
// tick karena klaim pengisi slot berubah selama putaran berjalan, dan
// identitas klaim tiap delivery (WH02/B-1925) ikut terbawa utuh.
func (w *WebhookWorker) jagaSewa(ctx context.Context, penyedia func() []*webhooks.Delivery) func() {
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer safego.Pulihkan(w.logger, "webhook-jaga-sewa")
		defer close(done)
		t := time.NewTicker(w.leaseRenewInterval)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				func() {
					defer safego.Pulihkan(w.logger, "webhook-jaga-sewa-tick")
					deliveries := penyedia()
					if len(deliveries) == 0 {
						return
					}
					if err := w.repo.RenewLeases(ctx, deliveries); err != nil {
						w.logger.WarnContext(ctx, "gagal memperbarui sewa webhook terbang", "error", err)
					}
				}()
			}
		}
	}()
	return func() {
		cancel()
		<-done
	}
}

// runStuckRecovery memulihkan pengiriman yang tersangkut dengan advisory lock.
func (w *WebhookWorker) runStuckRecovery(ctx context.Context) {
	unlock, ok, err := TryAdvisoryLock(ctx, w.pool, LockWebhookRecovery)
	if err != nil || !ok {
		return
	}
	defer unlock()

	recovered, err := w.repo.RecoverStuck(ctx, 5*time.Minute)
	if err != nil {
		w.logger.WarnContext(ctx, "pemulihan sewa webhook tersangkut gagal", "error", err)
		return
	}
	if recovered > 0 {
		w.logger.InfoContext(ctx, "berhasil memulihkan pengiriman webhook tersangkut", "jumlah", recovered)
	}
}
