package database

import (
	"context"
	"io/fs"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TestMigrasi0033Data membuktikan migrasi 0033 terhadap berkas ASLI:
// normalisasi nilai <= 0 lama menjadi NULL lalu CHECK menolak 0/-1,
// pembersihan yatim polimorfik (global/ip/ip_range dan ban tercabut
// dipertahankan), create_monthly_partition berbatas UTC walau sesi
// TimeZone=Asia/Jakarta dengan baris DEFAULT berpindah utuh, dan
// transisi upgrade partisi lama berbatas non-UTC dua bulan bersebelahan
// (temuan Blacksmith PR #110): Maret+April America/New_York dan Maret
// Asia/Jakarta dinormalisasi ke batas UTC, baris penyeberang batas
// mendarat di partisi bulannya, bulan berikutnya tidak tumpang tindih.
func TestMigrasi0033Data(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	baseDSN := testDSN(t)
	dsn, _ := newTestSchema(ctx, t, baseDSN)
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("membuka pool schema uji: %v", err)
	}
	t.Cleanup(pool.Close)

	// Tabel pra-0033 minimal: hanya kolom yang disentuh migrasi ini.
	ddl := []string{
		`create table providers (id uuid primary key default gen_random_uuid(),
			rate_limit_rpm int, rate_limit_tpm int, max_concurrent int)`,
		`create table provider_models (id uuid primary key default gen_random_uuid(),
			max_context_window int)`,
		`create table api_keys (id uuid primary key default gen_random_uuid())`,
		`create table users (id uuid primary key default gen_random_uuid())`,
		`create table models (id uuid primary key default gen_random_uuid())`,
		`create table budgets (id uuid primary key default gen_random_uuid(),
			scope text not null, scope_id text)`,
		`create table rate_limits (id uuid primary key default gen_random_uuid(),
			scope text not null, scope_id text)`,
		`create table bans (id uuid primary key default gen_random_uuid(),
			subject_kind text not null, subject text not null, lifted_at timestamptz)`,
		`create table uji_part (created_at timestamptz not null) partition by range (created_at)`,
		`create table uji_part_default partition of uji_part default`,
		// Partisi lama pra-0033 berbatas non-UTC. America/New_York Maret
		// 2026: [1 Mar 05.00 UTC, 1 Apr 04.00 UTC), April: [1 Apr 04.00
		// UTC, 1 Mei 04.00 UTC). Asia/Jakarta Maret 2026: [28 Feb 17.00
		// UTC, 31 Mar 17.00 UTC).
		`create table uji_lama (created_at timestamptz not null) partition by range (created_at)`,
		`create table uji_lama_202603 partition of uji_lama
			for values from ('2026-03-01 05:00:00+00') to ('2026-04-01 04:00:00+00')`,
		`create table uji_lama_202604 partition of uji_lama
			for values from ('2026-04-01 04:00:00+00') to ('2026-05-01 04:00:00+00')`,
		`create table uji_lama_default partition of uji_lama default`,
		`create table uji_timur (created_at timestamptz not null) partition by range (created_at)`,
		`create table uji_timur_202603 partition of uji_timur
			for values from ('2026-02-28 17:00:00+00') to ('2026-03-31 17:00:00+00')`,
		`create table uji_timur_default partition of uji_timur default`,
		// Tabel PERMANEN senama stash transisi (Blacksmith P1 PR #110):
		// DROP stash tak berkualifikasi mengikuti search_path fungsi
		// dan akan menghapus tabel ini; pg_temp. wajib melindunginya.
		`create table routex_pindah_uji_lama_202603 (penanda text)`,
		`create table routex_pindah_uji_lama_default (penanda text)`,
		`insert into routex_pindah_uji_lama_202603 values ('permanen-202603')`,
		`insert into routex_pindah_uji_lama_default values ('permanen-default')`,
	}
	for _, q := range ddl {
		if _, err := pool.Exec(ctx, q); err != nil {
			t.Fatalf("ddl pra-0033 %q: %v", q, err)
		}
	}

	var providerID, keyID string
	if err := pool.QueryRow(ctx,
		`insert into providers (rate_limit_rpm, rate_limit_tpm, max_concurrent)
		 values (0, -5, 10) returning id::text`).Scan(&providerID); err != nil {
		t.Fatalf("sisip provider lama: %v", err)
	}
	if _, err := pool.Exec(ctx,
		`insert into provider_models (max_context_window) values (0), (null), (128000)`); err != nil {
		t.Fatalf("sisip provider_models lama: %v", err)
	}
	if err := pool.QueryRow(ctx,
		`insert into api_keys default values returning id::text`).Scan(&keyID); err != nil {
		t.Fatalf("sisip api key: %v", err)
	}
	yatim := []string{
		// Yatim: induk tidak ada.
		`insert into budgets (scope, scope_id) values ('provider', '00000000-0000-0000-0000-000000000099')`,
		`insert into budgets (scope, scope_id) values ('model', 'nama-model-hantu')`,
		`insert into rate_limits (scope, scope_id) values ('user', '00000000-0000-0000-0000-000000000098')`,
		`insert into bans (subject_kind, subject) values ('api_key', '00000000-0000-0000-0000-000000000097')`,
		// Sah/dilindungi: induk ada, global, ip, ip_range, ban tercabut.
		`insert into budgets (scope, scope_id) values ('provider', '` + providerID + `')`,
		`insert into budgets (scope, scope_id) values ('global', null)`,
		`insert into rate_limits (scope, scope_id) values ('api_key', '` + keyID + `')`,
		`insert into rate_limits (scope, scope_id) values ('ip', '203.0.113.7')`,
		`insert into bans (subject_kind, subject) values ('ip_range', '203.0.113.0/24')`,
		`insert into bans (subject_kind, subject, lifted_at)
		 values ('user', '00000000-0000-0000-0000-000000000096', now())`,
	}
	for _, q := range yatim {
		if _, err := pool.Exec(ctx, q); err != nil {
			t.Fatalf("sisip yatim %q: %v", q, err)
		}
	}
	// Baris DEFAULT dalam rentang Maret 2026 UTC.
	if _, err := pool.Exec(ctx,
		`insert into uji_part values ('2026-03-15 12:00:00+00'), ('2026-05-01 00:00:00+00')`); err != nil {
		t.Fatalf("sisip baris partisi: %v", err)
	}
	// Baris penyeberang batas partisi lama: 1 Mar 02.00 UTC terdampar di
	// DEFAULT (Maret NY mulai 05.00), 1 Apr 02.00 UTC di partisi Maret,
	// 1 Mei 02.00 UTC di partisi April, 15 Jun di DEFAULT.
	if _, err := pool.Exec(ctx,
		`insert into uji_lama values
			('2026-03-01 02:00:00+00'), ('2026-03-15 12:00:00+00'),
			('2026-04-01 02:00:00+00'), ('2026-04-15 12:00:00+00'),
			('2026-05-01 02:00:00+00'), ('2026-06-15 12:00:00+00')`); err != nil {
		t.Fatalf("sisip baris partisi lama: %v", err)
	}
	// Celah Asia/Jakarta: 31 Mar 20.00 UTC di DEFAULT (Maret Jakarta
	// berakhir 17.00), 15 Apr di DEFAULT menunggu partisi April.
	if _, err := pool.Exec(ctx,
		`insert into uji_timur values
			('2026-03-15 12:00:00+00'), ('2026-03-31 20:00:00+00'),
			('2026-04-15 12:00:00+00')`); err != nil {
		t.Fatalf("sisip baris partisi timur: %v", err)
	}

	body, err := fs.ReadFile(migrationsFS, "migrations/0033_data_check_partisi.sql")
	if err != nil {
		t.Fatalf("baca migrasi 0033: %v", err)
	}
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire: %v", err)
	}
	if _, err := conn.Conn().PgConn().Exec(ctx, string(body)).ReadAll(); err != nil {
		t.Fatalf("jalankan migrasi 0033: %v", err)
	}
	conn.Release()

	// Normalisasi: 0/-5 menjadi NULL, 10 tetap.
	var rpm, tpm, mc *int
	if err := pool.QueryRow(ctx,
		`select rate_limit_rpm, rate_limit_tpm, max_concurrent from providers where id = $1`,
		providerID).Scan(&rpm, &tpm, &mc); err != nil {
		t.Fatalf("baca provider sesudah 0033: %v", err)
	}
	if rpm != nil || tpm != nil || mc == nil || *mc != 10 {
		t.Fatalf("normalisasi provider salah: rpm=%v tpm=%v max_concurrent=%v", rpm, tpm, mc)
	}
	var mcwNull int
	if err := pool.QueryRow(ctx,
		`select count(*) from provider_models where max_context_window is null`).Scan(&mcwNull); err != nil || mcwNull != 2 {
		t.Fatalf("max_context_window NULL = %d (err %v), mau 2", mcwNull, err)
	}

	// CHECK menolak 0/-1, NULL lolos.
	for _, q := range []string{
		`insert into providers (rate_limit_rpm) values (0)`,
		`insert into providers (max_concurrent) values (-1)`,
		`insert into provider_models (max_context_window) values (0)`,
	} {
		if _, err := pool.Exec(ctx, q); err == nil {
			t.Fatalf("CHECK harus menolak %q", q)
		}
	}
	if _, err := pool.Exec(ctx,
		`insert into providers (rate_limit_rpm) values (null)`); err != nil {
		t.Fatalf("NULL harus lolos CHECK: %v", err)
	}

	// Yatim bersih, yang dilindungi tetap.
	hitung := func(q string) int {
		var n int
		if err := pool.QueryRow(ctx, q).Scan(&n); err != nil {
			t.Fatalf("hitung %q: %v", q, err)
		}
		return n
	}
	if n := hitung(`select count(*) from budgets`); n != 2 {
		t.Fatalf("budgets tersisa %d, mau 2 (provider sah + global)", n)
	}
	if n := hitung(`select count(*) from rate_limits`); n != 2 {
		t.Fatalf("rate_limits tersisa %d, mau 2 (api_key sah + ip)", n)
	}
	if n := hitung(`select count(*) from bans`); n != 2 {
		t.Fatalf("bans tersisa %d, mau 2 (ip_range + ban tercabut)", n)
	}

	// Partisi: sesi Asia/Jakarta, batas tetap 00:00 UTC, baris berpindah.
	conn2, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire 2: %v", err)
	}
	defer conn2.Release()
	if _, err := conn2.Exec(ctx, `set timezone = 'Asia/Jakarta'`); err != nil {
		t.Fatalf("set timezone: %v", err)
	}
	var part string
	if err := conn2.QueryRow(ctx,
		`select create_monthly_partition('uji_part', date '2026-03-01')`).Scan(&part); err != nil {
		t.Fatalf("create_monthly_partition: %v", err)
	}
	if part != "uji_part_202603" {
		t.Fatalf("partisi = %q, mau uji_part_202603", part)
	}
	// pg_get_expr menampilkan bound mengikuti TimeZone sesi pembaca;
	// baca di sesi UTC untuk membuktikan instansnya 00:00 UTC.
	if _, err := conn2.Exec(ctx, `set timezone = 'UTC'`); err != nil {
		t.Fatalf("set timezone UTC: %v", err)
	}
	var bound string
	if err := conn2.QueryRow(ctx,
		`select pg_get_expr(relpartbound, oid) from pg_class where relname = 'uji_part_202603'`).Scan(&bound); err != nil {
		t.Fatalf("baca bound partisi: %v", err)
	}
	if !strings.Contains(bound, "2026-03-01 00:00:00+00") || !strings.Contains(bound, "2026-04-01 00:00:00+00") {
		t.Fatalf("bound partisi = %s, mau batas 00:00 UTC", bound)
	}
	if n := hitung(`select count(*) from uji_part_202603`); n != 1 {
		t.Fatalf("baris partisi Maret = %d, mau 1 (berpindah utuh dari DEFAULT)", n)
	}
	if n := hitung(`select count(*) from uji_part_default`); n != 1 {
		t.Fatalf("baris DEFAULT tersisa = %d, mau 1 (Mei)", n)
	}

	// Transisi upgrade (Blacksmith PR #110): membuat partisi Mei di
	// samping Maret+April America/New_York tidak boleh tumpang tindih;
	// kedua partisi lama dinormalisasi ke batas UTC dan baris
	// penyeberang batas mendarat di partisi bulannya. Sesi pembaca UTC
	// (conn2 sudah diset di atas) agar pg_get_expr menampilkan +00.
	batas := func(nama, awal, akhir string) {
		var b string
		if err := conn2.QueryRow(ctx,
			`select pg_get_expr(relpartbound, oid) from pg_class where relname = $1`,
			nama).Scan(&b); err != nil {
			t.Fatalf("baca bound %s: %v", nama, err)
		}
		if !strings.Contains(b, awal) || !strings.Contains(b, akhir) {
			t.Fatalf("bound %s = %s, mau %s s.d. %s", nama, b, awal, akhir)
		}
	}
	if _, err := conn2.Exec(ctx, `set timezone = 'Asia/Jakarta'`); err != nil {
		t.Fatalf("set timezone Jakarta lagi: %v", err)
	}
	if err := conn2.QueryRow(ctx,
		`select create_monthly_partition('uji_lama', date '2026-05-01')`).Scan(&part); err != nil {
		t.Fatalf("create_monthly_partition Mei sesudah partisi NY: %v", err)
	}
	if part != "uji_lama_202605" {
		t.Fatalf("partisi = %q, mau uji_lama_202605", part)
	}
	if _, err := conn2.Exec(ctx, `set timezone = 'UTC'`); err != nil {
		t.Fatalf("set timezone UTC lagi: %v", err)
	}
	batas("uji_lama_202603", "2026-03-01 00:00:00+00", "2026-04-01 00:00:00+00")
	batas("uji_lama_202604", "2026-04-01 00:00:00+00", "2026-05-01 00:00:00+00")
	batas("uji_lama_202605", "2026-05-01 00:00:00+00", "2026-06-01 00:00:00+00")
	for tabel, mau := range map[string]int{
		"uji_lama_202603":  2, // 1 Mar 02.00 (dari DEFAULT) + 15 Mar
		"uji_lama_202604":  2, // 1 Apr 02.00 (dari Maret) + 15 Apr
		"uji_lama_202605":  1, // 1 Mei 02.00 (dari April)
		"uji_lama_default": 1, // 15 Jun, bulannya belum berpartisi
		"uji_lama":         6, // total utuh, tidak ada baris hilang
	} {
		if n := hitung(`select count(*) from ` + tabel); n != mau {
			t.Fatalf("baris %s = %d, mau %d", tabel, n, mau)
		}
	}
	// Panggilan ulang bulan yang sudah ternormalisasi dan bulan
	// berikutnya berjalan biasa tanpa transisi lagi.
	for _, bulan := range []string{"2026-03-01", "2026-06-01"} {
		if err := conn2.QueryRow(ctx,
			`select create_monthly_partition('uji_lama', date '`+bulan+`')`).Scan(&part); err != nil {
			t.Fatalf("create_monthly_partition %s sesudah transisi: %v", bulan, err)
		}
	}
	batas("uji_lama_202606", "2026-06-01 00:00:00+00", "2026-07-01 00:00:00+00")
	for tabel, penanda := range map[string]string{
		"routex_pindah_uji_lama_202603":  "permanen-202603",
		"routex_pindah_uji_lama_default": "permanen-default",
	} {
		var isi string
		if err := pool.QueryRow(ctx, `select penanda from `+tabel).Scan(&isi); err != nil || isi != penanda {
			t.Fatalf("tabel permanen %s hilang/berubah: isi=%q err=%v", tabel, isi, err)
		}
	}
	if n := hitung(`select count(*) from uji_lama_202606`); n != 1 {
		t.Fatalf("baris Juni = %d, mau 1 (berpindah dari DEFAULT)", n)
	}

	// Celah Asia/Jakarta: membuat April menormalisasi Maret dan baris
	// celah 31 Mar 20.00 UTC mendarat di Maret, bukan terdampar.
	if err := conn2.QueryRow(ctx,
		`select create_monthly_partition('uji_timur', date '2026-04-01')`).Scan(&part); err != nil {
		t.Fatalf("create_monthly_partition April sesudah partisi Jakarta: %v", err)
	}
	batas("uji_timur_202603", "2026-03-01 00:00:00+00", "2026-04-01 00:00:00+00")
	batas("uji_timur_202604", "2026-04-01 00:00:00+00", "2026-05-01 00:00:00+00")
	for tabel, mau := range map[string]int{
		"uji_timur_202603":  2, // 15 Mar + celah 31 Mar 20.00
		"uji_timur_202604":  1, // 15 Apr dari DEFAULT
		"uji_timur_default": 0,
		"uji_timur":         3,
	} {
		if n := hitung(`select count(*) from ` + tabel); n != mau {
			t.Fatalf("baris %s = %d, mau %d", tabel, n, mau)
		}
	}
}
