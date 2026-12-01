package keys

// issue49_be10_test.go — pengunci BE-10 (issue #49): rotasi kunci wajib
// memindahkan kebijakan yang menamai kunci lama (anggaran + batas laju
// berkakupan api_key, aturan perutean bermatch kunci itu) ke kunci
// pengganti, di transaksi yang sama.

import (
	"context"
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
