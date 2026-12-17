package database

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TestMigrateMemulihkanBatasWaktuKoneksi membuktikan DB02 (audit
// e175746): Migrate mematikan statement_timeout/lock_timeout pada
// koneksi pinjamannya; nilai AKTUAL sebelum dimatikan (termasuk nilai
// khusus operator, bukan konstanta bawaan) wajib pulih sebelum koneksi
// kembali ke pool, pada jalur migrasi penuh, putaran tanpa
// perubahan, maupun jalur gagal. Pool satu koneksi memaksa pinjaman berikutnya memakai
// koneksi fisik yang sama.
func TestMigrateMemulihkanBatasWaktuKoneksi(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	baseDSN := testDSN(t)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	dsn, _ := newTestSchema(ctx, t, baseDSN)
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("ParseConfig: %v", err)
	}
	cfg.MaxConns = 1
	cfg.MinConns = 0
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams["statement_timeout"] = "30s"
	cfg.ConnConfig.RuntimeParams["lock_timeout"] = "7s"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("membuka pool: %v", err)
	}
	defer pool.Close()
	db := &DB{Pool: pool}

	periksa := func(tahap string) {
		t.Helper()
		conn, err := pool.Acquire(ctx)
		if err != nil {
			t.Fatalf("%s: Acquire: %v", tahap, err)
		}
		defer conn.Release()
		var stmt, lock string
		if err := conn.QueryRow(ctx,
			"select current_setting('statement_timeout'), current_setting('lock_timeout')").
			Scan(&stmt, &lock); err != nil {
			t.Fatalf("%s: membaca setelan: %v", tahap, err)
		}
		if stmt != "30s" || lock != "7s" {
			t.Errorf("%s: batas waktu sesudah Migrate = statement %q lock %q, mau 30s/7s (nilai khusus operator pulih, bukan 0)", tahap, stmt, lock)
		}
	}

	if _, err := Migrate(ctx, db, discardLogger()); err != nil {
		t.Fatalf("Migrate penuh: %v", err)
	}
	periksa("sesudah migrasi penuh")

	if _, err := Migrate(ctx, db, discardLogger()); err != nil {
		t.Fatalf("Migrate tanpa perubahan: %v", err)
	}
	periksa("sesudah migrasi tanpa perubahan")

	// Jalur gagal (CSV DB02: sukses, tanpa perubahan, DAN gagal):
	// checksum ledger yang dirusak membuat Migrate gagal SESUDAH
	// batas waktu dimatikan; nilai asal tetap wajib pulih.
	var versi int64
	var checksumAsal string
	if err := pool.QueryRow(ctx,
		"select version, checksum from schema_migrations order by version limit 1").
		Scan(&versi, &checksumAsal); err != nil {
		t.Fatalf("membaca ledger untuk jalur gagal: %v", err)
	}
	if _, err := pool.Exec(ctx,
		"update schema_migrations set checksum = 'rusak-uji-db02' where version = $1", versi); err != nil {
		t.Fatalf("merusak checksum ledger: %v", err)
	}
	if _, err := Migrate(ctx, db, discardLogger()); err == nil {
		t.Fatal("Migrate dengan checksum ledger rusak harus gagal")
	}
	periksa("sesudah migrasi gagal")
	if _, err := pool.Exec(ctx,
		"update schema_migrations set checksum = $1 where version = $2", checksumAsal, versi); err != nil {
		t.Fatalf("memulihkan checksum ledger: %v", err)
	}
}
