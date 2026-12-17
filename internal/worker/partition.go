package worker

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database"
	"github.com/NexGen-X/Route-X/internal/database/repo"
)

// PartitionMaintainerJob memastikan partisi bulanan masa depan selalu tersedia dan
// memeriksa bahwa partisi default tidak menampung baris nyasar.
//
// Aturan 5: Pemeliharaan partisi WAJIB memperingatkan bila partisi DEFAULT tidak kosong.
// Baris yang mendarat di DEFAULT berarti partisi bulanan terlambat dibuat dan pemangkasan
// retensi masa depan tidak bisa membuangnya lewat drop table.
type PartitionMaintainerJob struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
}

// NewPartitionMaintainerJob membuat instance baru PartitionMaintainerJob.
func NewPartitionMaintainerJob(pool *pgxpool.Pool, logger *slog.Logger) *PartitionMaintainerJob {
	if logger == nil {
		logger = slog.Default()
	}
	return &PartitionMaintainerJob{
		pool:   pool,
		logger: logger,
	}
}

func (p *PartitionMaintainerJob) Name() string { return "partition_maintainer" }

// TenggatPutaran membatasi satu putaran secara eksplisit (DB01 audit
// e175746): tanpa batas ini tenggat bawaan supervisor adalah dua
// interval (24 jam), jauh lebih lama daripada pekerjaan DDL partisi
// yang sah. 30 menit memberi ruang pembangunan partisi di tabel besar
// sambil tetap memastikan putaran macet tidak menahan kunci seharian.
func (p *PartitionMaintainerJob) TenggatPutaran() time.Duration { return 30 * time.Minute }

// tungguKunciMigrasi mencoba mengambil kunci advisory migrasi berulang kali
// pada koneksi pinjaman yang sama selama paling lama ±10 detik sebelum
// menyerah (ok=false).
func (p *PartitionMaintainerJob) tungguKunciMigrasi(ctx context.Context, conn *pgxpool.Conn) (bool, error) {
	for percobaan := 0; ; percobaan++ {
		ok, err := tryAdvisoryLockPadaKoneksi(ctx, conn, database.MigrationAdvisoryLockKey)
		if err != nil || ok {
			return ok, err
		}
		if percobaan >= 50 {
			return false, nil
		}
		select {
		case <-ctx.Done():
			return false, ctx.Err()
		case <-time.After(200 * time.Millisecond):
		}
	}
}

// Run membuat partisi untuk 1 dan 2 bulan ke depan, lalu memverifikasi partisi default.
//
// DB01 (audit e175746): SELURUH putaran — kunci partisi, kunci migrasi,
// dan semua query partisi — memakai SATU koneksi pinjaman. Versi lama
// meminjam koneksi terpisah per kunci lalu query lewat pool, sehingga
// pool maksimum 2 kehabisan koneksi untuk query-nya sendiri dan putaran
// menggantung sampai tenggat. Kunci dilepas terbalik (migrasi dulu,
// partisi terakhir); bila pelepasan mana pun gagal, koneksi dihancurkan
// (Hijack) alih-alih dikembalikan ke pool dengan kunci sesi bocor.
func (p *PartitionMaintainerJob) Run(ctx context.Context) error {
	if p.pool == nil {
		return ErrJobSkipped
	}
	conn, err := p.pool.Acquire(ctx)
	if err != nil {
		return repo.Err("mengambil koneksi untuk pemeliharaan partisi", err)
	}
	terkunciPartisi := false
	terkunciMigrasi := false
	defer func() {
		bersih := true
		if terkunciMigrasi && !unlockAdvisoryLockPadaKoneksi(conn, database.MigrationAdvisoryLockKey) {
			bersih = false
		}
		if terkunciPartisi && !unlockAdvisoryLockPadaKoneksi(conn, LockPartition) {
			bersih = false
		}
		if !bersih {
			hancurkanKoneksi(conn)
			return
		}
		conn.Release()
	}()

	ok, err := tryAdvisoryLockPadaKoneksi(ctx, conn, LockPartition)
	if err != nil {
		return repo.Err("advisory lock partition", err)
	}
	if !ok {
		return ErrJobSkipped
	}
	terkunciPartisi = true

	// Koordinasi dengan migrasi (audit3 V-DT-19): pembuatan partisi adalah DDL
	// yang juga dilakukan migrasi (0006/0007 memanggil fungsi yang sama). Kunci
	// worker dan kunci migrasi sengaja berbeda namespace agar worker tidak
	// menggagalkan migrasi — tetapi dua instance yang boot bersamaan tetap bisa
	// balapan: satu menjalankan migrasi, satu lagi (yang migrasinya sudah
	// selesai) membuat partisi, dan CREATE TABLE yang bertabrakan menggagalkan
	// salah satunya. Jadi job ini ikut memegang kunci migrasi selama bekerja.
	// Kuncinya ditunggu sebentar, bukan langsung menyerah: migrasi itu singkat,
	// dan menyerah berarti menunda pembuatan partisi satu interval penuh (12
	// jam) hanya karena boot yang tumpang tindih sesaat. Lewat batas tunggu,
	// putaran dilewati seperti biasa — migrasi tidak pernah diganggu.
	ok, err = p.tungguKunciMigrasi(ctx, conn)
	if err != nil {
		return repo.Err("advisory lock migrasi untuk partisi", err)
	}
	if !ok {
		return ErrJobSkipped
	}
	terkunciMigrasi = true

	tables := []string{"requests", "request_events", "request_payloads", "usage_hourly"}
	now := time.Now().UTC()

	// 1. Buat partisi untuk bulan ini, bulan depan, dan 2 bulan ke depan.
	// Ratakan ke hari ke-1 awal bulan sebelum penambahan bulan untuk mencegah normalisasi tanggal meluap
	// (misal 31 Januari + 1 bulan di Go menjadi 3 Maret bila tidak diratakan ke awal bulan).
	//
	// Kegagalan dicatat per (bulan, tabel) dan pekerjaan DILANJUTKAN (audit3
	// V-DT-10): versi fail-fast membuat satu tabel yang bermasalah menghentikan
	// pembuatan partisi SEMUA tabel lain dan melewatkan audit DEFAULT —
	// kegagalan lokal berubah menjadi kegagalan sistemik. Error gabungan tetap
	// dikembalikan di akhir supaya status putaran ini jujur tercatat gagal.
	partitionMonths := CalculatePartitionMonths(now, 2)
	var errs []error
	for _, targetDate := range partitionMonths {
		for _, table := range tables {
			var createdPart string
			err := conn.QueryRow(ctx, "select create_monthly_partition($1, $2::date)", table, targetDate).Scan(&createdPart)
			if err != nil {
				errs = append(errs, repo.Err(fmt.Sprintf("membuat partisi %s untuk %s", table, targetDate.Format("2006-01")), err))
				continue
			}
			p.logger.DebugContext(ctx, "partisi bulanan siap", "tabel", table, "partisi", createdPart)
		}
	}

	// 2. Periksa partisi DEFAULT: tidak boleh ada baris di sana.
	// Kegagalan MENGHITUNG adalah kegagalan pemeriksaan, bukan temuan
	// (DB03 audit e175746): galatnya masuk errs bernama tabel supaya
	// status putaran jujur tercatat gagal — versi lama hanya menulis
	// peringatan lalu continue, sehingga putaran yang sebagian gagal
	// terlihat sukses di supervisor. Tabel berikutnya tetap dihitung,
	// dan jumlah positif di bawah tetap sekadar peringatan.
	for _, table := range tables {
		defaultTable := table + "_default"
		var count int64
		err := conn.QueryRow(ctx, fmt.Sprintf("select count(*) from %s", defaultTable)).Scan(&count)
		if err != nil {
			p.logger.WarnContext(ctx, "gagal memeriksa jumlah baris partisi default", "tabel", defaultTable, "error", err)
			errs = append(errs, repo.Err(fmt.Sprintf("memeriksa jumlah baris partisi default %s", defaultTable), err))
			continue
		}
		if count > 0 {
			// Peringatan keras: ada data yang salah masuk ke partisi default!
			// Sejak migrasi 0019, RetentionWorker memindahkan baris-baris ini
			// sendiri saat retensi; peringatan di sini tetap berguna sebagai
			// deteksi dini (baris DEFAULT yang masih dalam masa retensi memang
			// belum waktunya dipindah).
			p.logger.WarnContext(ctx, "PERINGATAN KRITIS: partisi DEFAULT tidak kosong! Data mendarat di luar rentang partisi bulanan",
				"tabel", defaultTable, "jumlah_baris", count)
		}
	}

	return errors.Join(errs...)
}

// CalculatePartitionMonths menghitung awal bulan (tanggal 1) untuk n bulan ke depan.
//
// Tanggal selalu diratakan ke hari ke-1 bulan berjalan sebelum penambahan bulan.
// Tanpa perataan ini, pemanggilan pada tanggal 31 Januari akan dinormalkan Go menjadi
// 3 Maret (karena 31 Februari meluap), sehingga partisi bulan Februari terlewatkan secara diam-diam.
func CalculatePartitionMonths(now time.Time, count int) []time.Time {
	startOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	dates := make([]time.Time, 0, count+1)
	for m := 0; m <= count; m++ {
		dates = append(dates, startOfMonth.AddDate(0, m, 0))
	}
	return dates
}
