package database

import (
	"context"
	"testing"
	"time"
)

// B-1448 + lapisan DB B-1446 (Putaran Bersih Logika #38, K38-16/K38-14):
// migrasi 0029 memasang penjaga yang hilang — usage_hourly/usage_daily
// .unpriced_count terikat (nonnegatif, <= request_count) dan
// rate_limits_limits_positive (nilai hadir > 0, NULL tetap sah).
// Spek ini membuktikan tiga keadaan: (1) instalasi segar menerima
// constraint tervalidasi penuh dan penjaga bekerja; (2) migrasi naik
// di atas skema 28 yang berisi data SAH tanpa menolaknya; (3) data
// warisan KOTOR tidak menggagalkan migrasi — constraint terpasang
// NOT VALID mengikuti pola 0019, baris baru tetap dijaga, dan
// constraintnya tercatat belum tervalidasi agar operator tahu.

func turunkanKe28(ctx context.Context, t *testing.T, db *DB) {
	t.Helper()
	if _, err := db.Pool.Exec(ctx, `
		alter table usage_hourly drop constraint usage_hourly_unpriced_bounded;
		alter table usage_daily drop constraint usage_daily_unpriced_bounded;
		alter table rate_limits drop constraint rate_limits_limits_positive;
		delete from `+ledgerTable+` where version = 29;
	`); err != nil {
		t.Fatalf("menurunkan ke keadaan 28: %v", err)
	}
}

func convalidated(ctx context.Context, t *testing.T, db *DB, nama string) bool {
	t.Helper()
	var ok bool
	if err := db.Pool.QueryRow(ctx,
		`select c.convalidated from pg_constraint c
		 join pg_namespace n on n.oid = c.connamespace
		 where c.conname = $1 and n.nspname = current_schema()`, nama).Scan(&ok); err != nil {
		t.Fatalf("membaca pg_constraint %s: %v", nama, err)
	}
	return ok
}

func TestMigrasi0029PenjagaNilai(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	baseDSN := testDSN(t)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	// --- Keadaan 1: instalasi segar -------------------------------------
	dsn, _ := newTestSchema(ctx, t, baseDSN)
	db, err := Connect(ctx, testConfig(dsn), discardLogger())
	if err != nil {
		t.Fatalf("Connect segar: %v", err)
	}
	defer db.Close()
	if _, err := Migrate(ctx, db, discardLogger()); err != nil {
		t.Fatalf("Migrate segar: %v", err)
	}
	for _, nama := range []string{"usage_hourly_unpriced_bounded", "usage_daily_unpriced_bounded", "rate_limits_limits_positive"} {
		if !convalidated(ctx, t, db, nama) {
			t.Errorf("instalasi segar: constraint %s harus tervalidasi penuh", nama)
		}
	}
	// Penjaga bekerja atas baris baru.
	if _, err := db.Pool.Exec(ctx, `insert into usage_hourly (bucket, request_count, unpriced_count)
		values ('2026-01-01T00:00:00Z', 5, 6)`); err == nil {
		t.Errorf("usage_hourly unpriced_count=6 > request_count=5 diterima; mau ditolak constraint")
	}
	if _, err := db.Pool.Exec(ctx, `insert into usage_hourly (bucket, request_count, unpriced_count)
		values ('2026-01-01T01:00:00Z', 5, -1)`); err == nil {
		t.Errorf("usage_hourly unpriced_count=-1 diterima; mau ditolak constraint")
	}
	if _, err := db.Pool.Exec(ctx, `insert into usage_hourly (bucket, request_count, unpriced_count)
		values ('2026-01-01T02:00:00Z', 5, 5)`); err != nil {
		t.Errorf("usage_hourly unpriced_count=5 = request_count (sah) ditolak: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `insert into rate_limits (scope, requests_per_minute)
		values ('global', 0)`); err == nil {
		t.Errorf("rate_limits requests_per_minute=0 diterima; mau ditolak constraint")
	}
	if _, err := db.Pool.Exec(ctx, `insert into rate_limits (scope, requests_per_minute)
		values ('global', -5)`); err == nil {
		t.Errorf("rate_limits requests_per_minute=-5 diterima; mau ditolak constraint")
	}
	if _, err := db.Pool.Exec(ctx, `insert into rate_limits (scope, requests_per_minute, tokens_per_minute)
		values ('global', null, 100)`); err != nil {
		t.Errorf("rate_limits kolom NULL + nilai positif (sah) ditolak: %v", err)
	}

	// --- Keadaan 2: di atas skema 28 berisi data sah --------------------
	dsn2, _ := newTestSchema(ctx, t, baseDSN)
	db2, err := Connect(ctx, testConfig(dsn2), discardLogger())
	if err != nil {
		t.Fatalf("Connect 28-sah: %v", err)
	}
	defer db2.Close()
	if _, err := Migrate(ctx, db2, discardLogger()); err != nil {
		t.Fatalf("Migrate awal (28-sah): %v", err)
	}
	turunkanKe28(ctx, t, db2)
	if _, err := db2.Pool.Exec(ctx, `insert into usage_daily (bucket, request_count, unpriced_count)
		values ('2026-01-01T00:00:00Z', 7, 3)`); err != nil {
		t.Fatalf("menanam data sah usage_daily: %v", err)
	}
	if _, err := db2.Pool.Exec(ctx, `insert into rate_limits (scope, requests_per_minute)
		values ('global', 60)`); err != nil {
		t.Fatalf("menanam data sah rate_limits: %v", err)
	}
	applied, err := Migrate(ctx, db2, discardLogger())
	if err != nil {
		t.Fatalf("Migrate 0029 di atas data sah: %v", err)
	}
	if applied != 1 {
		t.Fatalf("applied = %d, mau 1 (hanya 0029)", applied)
	}
	if !convalidated(ctx, t, db2, "rate_limits_limits_positive") {
		t.Errorf("di atas data sah: rate_limits_limits_positive harus tervalidasi penuh")
	}
	var rpm int
	if err := db2.Pool.QueryRow(ctx, `select requests_per_minute from rate_limits where scope = 'global'`).Scan(&rpm); err != nil || rpm != 60 {
		t.Errorf("data sah rate_limits berubah/hilang: rpm=%d err=%v", rpm, err)
	}

	// --- Keadaan 3: warisan kotor -> NOT VALID, migrasi tetap naik ------
	dsn3, _ := newTestSchema(ctx, t, baseDSN)
	db3, err := Connect(ctx, testConfig(dsn3), discardLogger())
	if err != nil {
		t.Fatalf("Connect warisan: %v", err)
	}
	defer db3.Close()
	if _, err := Migrate(ctx, db3, discardLogger()); err != nil {
		t.Fatalf("Migrate awal (warisan): %v", err)
	}
	turunkanKe28(ctx, t, db3)
	if _, err := db3.Pool.Exec(ctx, `insert into rate_limits (scope, requests_per_minute)
		values ('global', 0)`); err != nil {
		t.Fatalf("menanam baris kotor rate_limits: %v", err)
	}
	applied, err = Migrate(ctx, db3, discardLogger())
	if err != nil {
		t.Fatalf("Migrate 0029 di atas warisan kotor harus tetap naik: %v", err)
	}
	if applied != 1 {
		t.Fatalf("applied = %d, mau 1 (hanya 0029)", applied)
	}
	if convalidated(ctx, t, db3, "rate_limits_limits_positive") {
		t.Errorf("warisan kotor: rate_limits_limits_positive harus tercatat BELUM tervalidasi (NOT VALID)")
	}
	// Baris baru tetap dijaga walau constraint NOT VALID.
	if _, err := db3.Pool.Exec(ctx, `insert into rate_limits (scope, scope_id, requests_per_minute)
		values ('ip', '10.0.0.9', -1)`); err == nil {
		t.Errorf("baris baru requests_per_minute=-1 diterima walau constraint NOT VALID; mau ditolak")
	}
}
