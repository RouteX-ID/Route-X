package worker

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/NexGen-X/Route-X/internal/database"
)

// poolDuaKoneksi membuka pool kedua (maksimum 2 koneksi) ke database
// khusus yang sama dengan pool migrasi testPoolDatabaseSendiri.
func poolDuaKoneksi(t *testing.T, pool *pgxpool.Pool) *pgxpool.Pool {
	t.Helper()
	cfg, err := pgxpool.ParseConfig(pool.Config().ConnString())
	if err != nil {
		t.Fatalf("ParseConfig pool uji: %v", err)
	}
	cfg.MaxConns = 2
	cfg.MinConns = 0
	pool2, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatalf("membuka pool dua koneksi: %v", err)
	}
	t.Cleanup(pool2.Close)
	return pool2
}

// TestPartitionMaintainerPoolDuaKoneksi membuktikan DB01 (audit
// e175746): dengan pool maksimum 2, putaran partisi selesai karena
// kedua kunci advisory dan semua query partisi memakai SATU koneksi
// pinjaman; koneksi kedua tetap bebas untuk query lain selama putaran,
// dan tidak ada koneksi tertahan sesudahnya. Versi lama meminjam tiga
// koneksi (kunci partisi, kunci migrasi, query) sehingga putaran
// menggantung sampai tenggat konteks.
func TestPartitionMaintainerPoolDuaKoneksi(t *testing.T) {
	pool := testPoolDatabaseSendiri(t)
	pool2 := poolDuaKoneksi(t, pool)
	ctx := context.Background()

	job := NewPartitionMaintainerJob(pool2, nil)
	runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	selesai := make(chan error, 1)
	go func() { selesai <- job.Run(runCtx) }()

	// Query paralel lewat pool yang sama tidak boleh terblokir
	// sepanjang putaran.
	selCtx, selCancel := context.WithTimeout(ctx, 10*time.Second)
	defer selCancel()
	var satu int
	if err := pool2.QueryRow(selCtx, "select 1").Scan(&satu); err != nil {
		t.Fatalf("SELECT paralel terblokir selama putaran partisi: %v", err)
	}

	if err := <-selesai; err != nil {
		t.Fatalf("Run partisi pada pool 2 koneksi gagal: %v", err)
	}
	if got := pool2.Stat().AcquiredConns(); got != 0 {
		t.Errorf("koneksi tertahan sesudah putaran = %d, mau 0", got)
	}
	// Kedua kunci benar-benar lepas: keduanya bisa diambil lagi.
	for _, kunci := range []int64{LockPartition, database.MigrationAdvisoryLockKey} {
		unlock, ok, err := TryAdvisoryLock(ctx, pool, kunci)
		if err != nil || !ok {
			t.Fatalf("kunci %d tidak lepas sesudah putaran: ok=%v err=%v", kunci, ok, err)
		}
		unlock()
	}
}

// TestPartitionMaintainerKunciMigrasiSibuk membuktikan jalur kunci
// migrasi sibuk pada pool 2: putaran menyerah lewat tenggat konteks
// tanpa menahan koneksi dan tanpa membocorkan kunci partisi.
func TestPartitionMaintainerKunciMigrasiSibuk(t *testing.T) {
	pool := testPoolDatabaseSendiri(t)
	pool2 := poolDuaKoneksi(t, pool)
	ctx := context.Background()

	unlockMigrasi, ok, err := TryAdvisoryLock(ctx, pool, database.MigrationAdvisoryLockKey)
	if err != nil || !ok {
		t.Fatalf("memegang kunci migrasi untuk uji: ok=%v err=%v", ok, err)
	}
	defer unlockMigrasi()

	job := NewPartitionMaintainerJob(pool2, nil)
	runCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if err := job.Run(runCtx); err == nil {
		t.Fatal("Run dengan kunci migrasi sibuk harus gagal/dilewati, bukan sukses")
	}
	if got := pool2.Stat().AcquiredConns(); got != 0 {
		t.Errorf("koneksi tertahan sesudah putaran gagal = %d, mau 0", got)
	}
	unlock, ok, err := TryAdvisoryLock(ctx, pool, LockPartition)
	if err != nil || !ok {
		t.Fatalf("kunci partisi bocor sesudah putaran gagal: ok=%v err=%v", ok, err)
	}
	unlock()
}
