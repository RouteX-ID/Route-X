package database

import (
	"context"
	"testing"
	"time"
)

// B-1447 (Batch Keputusan): migrasi 0030 memangkas stream_started +
// stream_completed dari constraint request_events_kind_valid.
//
// Kedua kind itu tidak pernah diterbitkan kode produksi mana pun,
// sementara attempt_started / retry_scheduled / failover — yang
// mulai diterbitkan sungguhan oleh timeline pada batch yang sama —
// sudah ada di kosakata sejak 0006 dan harus tetap diterima.
// Spek ini membuktikan: (1) instalasi segar (skema 30) menolak dua
// kind stream dan menerima tiga kind B-1447; (2) naik dari skema 29
// (yang masih menerima kind stream) ke 30 menutup penerimaan itu
// tanpa menyentuh baris lama yang sah.

func turunkanKe29(ctx context.Context, t *testing.T, db *DB) {
	t.Helper()
	if _, err := db.Pool.Exec(ctx, `
		alter table request_events drop constraint if exists request_events_kind_valid;
		alter table request_events
			add constraint request_events_kind_valid check (kind in (
				'attempt_started', 'attempt_succeeded', 'attempt_failed',
				'retry_scheduled', 'failover', 'circuit_open', 'rate_limited',
				'budget_exceeded', 'content_blocked', 'stream_started', 'stream_completed',
				'cache_hit', 'finish_reason_unknown', 'attempt_skipped'
			));
		delete from `+ledgerTable+` where version = 30;
	`); err != nil {
		t.Fatalf("menurunkan ke keadaan 29: %v", err)
	}
}

func sisipEvent(ctx context.Context, db *DB, kind string) error {
	_, err := db.Pool.Exec(ctx,
		`insert into request_events (request_pk, seq, kind) values (gen_random_uuid(), 1, $1)`, kind)
	return err
}

func TestMigrasi0030PangkasEventStream(t *testing.T) {
	if testing.Short() {
		t.Skip("butuh PostgreSQL")
	}
	baseDSN := testDSN(t)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	// --- Keadaan 1: instalasi segar (skema 30) ---------------------------
	dsn, _ := newTestSchema(ctx, t, baseDSN)
	db, err := Connect(ctx, testConfig(dsn), discardLogger())
	if err != nil {
		t.Fatalf("Connect segar: %v", err)
	}
	defer db.Close()
	if _, err := Migrate(ctx, db, discardLogger()); err != nil {
		t.Fatalf("Migrate segar: %v", err)
	}
	for _, kind := range []string{"stream_started", "stream_completed"} {
		if err := sisipEvent(ctx, db, kind); err == nil {
			t.Errorf("kind %q diterima di skema 30; mau ditolak constraint request_events_kind_valid", kind)
		}
	}
	for _, kind := range []string{"attempt_started", "retry_scheduled", "failover"} {
		if err := sisipEvent(ctx, db, kind); err != nil {
			t.Errorf("kind %q (B-1447) ditolak di skema 30: %v", kind, err)
		}
	}

	// --- Keadaan 2: naik dari skema 29 -----------------------------------
	dsn2, _ := newTestSchema(ctx, t, baseDSN)
	db2, err := Connect(ctx, testConfig(dsn2), discardLogger())
	if err != nil {
		t.Fatalf("Connect 29: %v", err)
	}
	defer db2.Close()
	if _, err := Migrate(ctx, db2, discardLogger()); err != nil {
		t.Fatalf("Migrate awal (29): %v", err)
	}
	turunkanKe29(ctx, t, db2)
	// Keadaan 29 memang masih menerima kind stream — inilah yang ditutup 0030.
	if err := sisipEvent(ctx, db2, "stream_started"); err != nil {
		t.Fatalf("menanam baris stream_started di skema 29 (harus sah di sana): %v", err)
	}
	// Baris lama yang sah di kedua skema tidak boleh disentuh migrasi.
	if err := sisipEvent(ctx, db2, "attempt_started"); err != nil {
		t.Fatalf("menanam baris attempt_started di skema 29: %v", err)
	}
	// Baris stream warisan dibuang dulu: kind-nya tidak pernah
	// diterbitkan produksi, jadi keadaan produksi tidak memuatnya —
	// dan constraint baru memang menolaknya sebagai baris BARU.
	if _, err := db2.Pool.Exec(ctx, `delete from request_events where kind = 'stream_started'`); err != nil {
		t.Fatalf("membersihkan baris uji stream_started: %v", err)
	}
	applied, err := Migrate(ctx, db2, discardLogger())
	if err != nil {
		t.Fatalf("Migrate 0030 di atas skema 29: %v", err)
	}
	if applied != 1 {
		t.Fatalf("applied = %d, mau 1 (hanya 0030)", applied)
	}
	if err := sisipEvent(ctx, db2, "stream_completed"); err == nil {
		t.Errorf("kind stream_completed diterima sesudah naik ke 30; mau ditolak constraint")
	}
	if err := sisipEvent(ctx, db2, "failover"); err != nil {
		t.Errorf("kind failover ditolak sesudah naik ke 30: %v", err)
	}
	var n int
	if err := db2.Pool.QueryRow(ctx,
		`select count(*) from request_events where kind = 'attempt_started'`).Scan(&n); err != nil || n != 1 {
		t.Errorf("baris attempt_started warisan berubah/hilang: n=%d err=%v", n, err)
	}
}
