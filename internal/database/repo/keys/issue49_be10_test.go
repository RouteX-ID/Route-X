package keys

// issue49_be10_test.go — pengunci BE-10 (issue #49): rotasi kunci wajib
// memindahkan kebijakan yang menamai kunci lama (anggaran + batas laju
// berkakupan api_key, aturan perutean bermatch kunci itu) ke kunci
// pengganti, di transaksi yang sama.

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestBE10RotasiMemindahkanKebijakanKunci(t *testing.T) {
	ctx, pool, r := testEnv(t)
	owner := newUser(t, ctx, pool)
	admin := newUser(t, ctx, pool)

	p := fullParams(owner, admin, time.Now().Add(720*time.Hour))
	old := mustCreate(t, ctx, r, p)

	// Tanam tiga kebijakan yang menamai kunci lama.
	if _, err := pool.Exec(ctx, `insert into budgets (name, scope, scope_id, period, limit_usd)
		values ('pagu-be10', 'api_key', $1, 'monthly', 25)`, old.Key.ID); err != nil {
		t.Fatalf("tanam budgets: %v", err)
	}
	if _, err := pool.Exec(ctx, `insert into rate_limits (scope, scope_id, requests_per_minute)
		values ('api_key', $1, 120)`, old.Key.ID); err != nil {
		t.Fatalf("tanam rate_limits: %v", err)
	}
	if _, err := pool.Exec(ctx, `insert into routing_rules (name, match_api_key_id)
		values ('aturan-be10', $1)`, old.Key.ID); err != nil {
		t.Fatalf("tanam routing_rules: %v", err)
	}

	created, err := RotateKey(ctx, pool, testPepper, old.Key.ID, &admin)
	if err != nil {
		t.Fatalf("RotateKey: %v", err)
	}
	baru := created.Key.ID
	if baru == old.Key.ID {
		t.Fatal("rotasi tidak menghasilkan pengenal baru")
	}

	hitung := func(query string, args ...any) int {
		var n int
		if err := pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
			t.Fatalf("hitung %q: %v", query, err)
		}
		return n
	}
	if n := hitung(`select count(*) from budgets where scope = 'api_key' and scope_id = $1`, baru); n != 1 {
		t.Errorf("budgets menunjuk kunci baru = %d, mau 1", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope = 'api_key' and scope_id = $1`, baru); n != 1 {
		t.Errorf("rate_limits menunjuk kunci baru = %d, mau 1", n)
	}
	if n := hitung(`select count(*) from routing_rules where match_api_key_id = $1`, baru); n != 1 {
		t.Errorf("routing_rules menunjuk kunci baru = %d, mau 1", n)
	}
	if n := hitung(`select count(*) from budgets where scope_id = $1`, old.Key.ID); n != 0 {
		t.Errorf("budgets masih menunjuk kunci lama = %d, mau 0", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope_id = $1`, old.Key.ID); n != 0 {
		t.Errorf("rate_limits masih menunjuk kunci lama = %d, mau 0", n)
	}
	if n := hitung(`select count(*) from routing_rules where match_api_key_id = $1`, old.Key.ID); n != 0 {
		t.Errorf("routing_rules masih menunjuk kunci lama = %d, mau 0", n)
	}
}

// TestBE10b — pengunci temuan Neon ronde 1 PR #52 atas BE-10:
// (a) rotasi dengan ID berhuruf besar tetap memindahkan kebijakan
// berkakupan teks (budgets/rate_limits scope_id bertipe text);
// (b) kebijakan kunci LAIN dan cakupan selain api_key tidak ikut
// berubah; (c) blokir bans yang masih AKTIF pindah ke pengganti,
// sedangkan blokir yang sudah dicabut tertinggal sebagai riwayat.
func TestBE10bRotasiHurufBesarIsolasiDanBlokir(t *testing.T) {
	ctx, pool, r := testEnv(t)
	owner := newUser(t, ctx, pool)
	admin := newUser(t, ctx, pool)

	p := fullParams(owner, admin, time.Now().Add(720*time.Hour))
	old := mustCreate(t, ctx, r, p)
	lain := mustCreate(t, ctx, r, p)

	tanam := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("tanam %q: %v", query, err)
		}
	}
	tanam(`insert into budgets (name, scope, scope_id, period, limit_usd)
		values ('pagu-be10b', 'api_key', $1, 'monthly', 25)`, old.Key.ID)
	tanam(`insert into budgets (name, scope, scope_id, period, limit_usd)
		values ('pagu-lain-be10b', 'api_key', $1, 'monthly', 50)`, lain.Key.ID)
	tanam(`insert into budgets (name, scope, scope_id, period, limit_usd)
		values ('pagu-user-be10b', 'user', $1, 'monthly', 75)`, owner)
	tanam(`insert into rate_limits (scope, scope_id, requests_per_minute)
		values ('api_key', $1, 120)`, old.Key.ID)
	tanam(`insert into rate_limits (scope, scope_id, requests_per_minute)
		values ('api_key', $1, 60)`, lain.Key.ID)
	// Blokir aktif (tanpa kedaluwarsa) + blokir lama yang sudah dicabut.
	tanam(`insert into bans (subject_kind, subject, reason)
		values ('api_key', $1, 'uji aktif be10b')`, old.Key.ID)
	tanam(`insert into bans (subject_kind, subject, reason, lifted_at, lifted_by)
		values ('api_key', $1, 'uji riwayat be10b', now(), $2)`, old.Key.ID, admin)

	// Rotasi dipanggil dengan ID berhuruf besar, seperti jalur HTTP
	// yang meneruskan parameter path apa adanya.
	created, err := RotateKey(ctx, pool, testPepper, strings.ToUpper(old.Key.ID), &admin)
	if err != nil {
		t.Fatalf("RotateKey huruf besar: %v", err)
	}
	baru := created.Key.ID

	hitung := func(query string, args ...any) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
			t.Fatalf("hitung %q: %v", query, err)
		}
		return n
	}
	if n := hitung(`select count(*) from budgets where scope = 'api_key' and scope_id = $1`, baru); n != 1 {
		t.Errorf("budgets kunci baru = %d, mau 1 (rotasi huruf besar wajib tetap memindahkan)", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope = 'api_key' and scope_id = $1`, baru); n != 1 {
		t.Errorf("rate_limits kunci baru = %d, mau 1", n)
	}
	if n := hitung(`select count(*) from budgets where scope_id = $1`, lain.Key.ID); n != 1 {
		t.Errorf("budgets kunci lain berubah = %d baris tersisa, mau 1", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope_id = $1`, lain.Key.ID); n != 1 {
		t.Errorf("rate_limits kunci lain berubah = %d baris tersisa, mau 1", n)
	}
	if n := hitung(`select count(*) from budgets where scope = 'user' and scope_id = $1`, owner); n != 1 {
		t.Errorf("budgets cakupan user berubah = %d baris tersisa, mau 1", n)
	}
	if n := hitung(`select count(*) from bans where subject_kind = 'api_key' and subject = $1 and lifted_at is null`, baru); n != 1 {
		t.Errorf("blokir aktif pada kunci baru = %d, mau 1 (blokir wajib ikut pindah)", n)
	}
	if n := hitung(`select count(*) from bans where subject_kind = 'api_key' and subject = $1 and lifted_at is null`, old.Key.ID); n != 0 {
		t.Errorf("blokir aktif masih pada kunci lama = %d, mau 0", n)
	}
	if n := hitung(`select count(*) from bans where subject_kind = 'api_key' and subject = $1 and lifted_at is not null`, old.Key.ID); n != 1 {
		t.Errorf("riwayat blokir tercabut pada kunci lama = %d, mau 1 (tertinggal sebagai riwayat)", n)
	}
}
