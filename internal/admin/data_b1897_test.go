package admin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/NexGen-X/Route-X/internal/database"
)

// B-1897: validasi batas provider di handler (400 invalid_limit
// menyebut field) dan penghapusan baris polimorfik budgets/rate_limits/
// bans aktif dalam tx yang sama dengan penghapusan induknya.

func TestB1897ValidasiBatasProvider(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)

	for _, field := range []string{"rate_limit_rpm", "rate_limit_tpm", "max_concurrent"} {
		res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
			"name": "prov-b1897-" + field, "kind": "openai",
			"base_url": "https://api.openai.com/v1", field: 0,
		}, true)
		if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), field) || !strings.Contains(string(body), "\"invalid_limit\"") {
			t.Fatalf("create %s=0: status=%d body=%s, mau 400 menyebut field", field, res.StatusCode, body)
		}
	}

	res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "prov-b1897-sah", "kind": "openai",
		"base_url": "https://api.openai.com/v1", "rate_limit_rpm": 60,
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("create sah status=%d body=%s", res.StatusCode, body)
	}
	var prov struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &prov)

	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+prov.ID, map[string]any{
		"max_concurrent": -2,
	}, true)
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), "max_concurrent") || !strings.Contains(string(body), "\"invalid_limit\"") {
		t.Fatalf("update max_concurrent=-2: status=%d body=%s, mau 400 menyebut field", res.StatusCode, body)
	}
	// Null eksplisit tetap sah (tanpa batas).
	res, body = client.do(http.MethodPut, "/api/admin/upstreams/providers/"+prov.ID, map[string]any{
		"rate_limit_rpm": nil,
	}, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("update rate_limit_rpm=null status=%d body=%s, mau 200", res.StatusCode, body)
	}
}

func TestB1897HapusIndukMembersihkanPolimorfik(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	res, body := client.do(http.MethodPost, "/api/admin/upstreams/providers", map[string]any{
		"name": "prov-b1897-hapus", "kind": "openai",
		"base_url": "https://api.openai.com/v1",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("create provider status=%d body=%s", res.StatusCode, body)
	}
	var prov struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(body, &prov)

	var keyID string
	if err := env.pool.QueryRow(ctx, `
		insert into api_keys (name, key_hash, key_prefix, last4, owner_user_id)
		values ('kunci-b1897', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sk_test_', '1897', $1) returning id::text`, env.adminUser.ID).Scan(&keyID); err != nil {
		t.Fatalf("sisip api key: %v", err)
	}

	sisip := []string{
		`insert into budgets (name, scope, scope_id, period, limit_usd)
		 values ('b-prov', 'provider', '` + prov.ID + `', 'monthly', 10)`,
		`insert into rate_limits (scope, scope_id, requests_per_minute)
		 values ('provider', '` + prov.ID + `', 5)`,
		`insert into budgets (name, scope, scope_id, period, limit_usd)
		 values ('b-key', 'api_key', '` + keyID + `', 'monthly', 10)`,
		`insert into rate_limits (scope, scope_id, requests_per_minute)
		 values ('api_key', '` + keyID + `', 5)`,
		`insert into bans (subject_kind, subject, reason)
		 values ('api_key', '` + keyID + `', 'uji b1897')`,
		`insert into bans (subject_kind, subject, reason, lifted_at)
		 values ('api_key', '` + keyID + `', 'riwayat b1897', now())`,
	}
	for _, q := range sisip {
		if _, err := env.pool.Exec(ctx, q); err != nil {
			t.Fatalf("sisip polimorfik %q: %v", q, err)
		}
	}

	res, body = client.do(http.MethodDelete, "/api/admin/upstreams/providers/"+prov.ID, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("delete provider status=%d body=%s", res.StatusCode, body)
	}
	res, body = client.do(http.MethodDelete, "/api/admin/access/api-keys/"+keyID, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("delete api key status=%d body=%s", res.StatusCode, body)
	}

	hitung := func(q string, args ...any) int {
		var n int
		if err := env.pool.QueryRow(ctx, q, args...).Scan(&n); err != nil {
			t.Fatalf("hitung %q: %v", q, err)
		}
		return n
	}
	if n := hitung(`select count(*) from budgets where scope_id in ($1, $2)`, prov.ID, keyID); n != 0 {
		t.Fatalf("budgets yatim tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope_id in ($1, $2)`, prov.ID, keyID); n != 0 {
		t.Fatalf("rate_limits yatim tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from bans where subject = $1 and lifted_at is null`, keyID); n != 0 {
		t.Fatalf("ban aktif yatim tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from bans where subject = $1 and lifted_at is not null`, keyID); n != 1 {
		t.Fatalf("riwayat ban tercabut = %d, mau 1 dipertahankan", n)
	}
}

// B-1897: dump berlabel versi skema terkini tetapi skema intinya rusak
// (ledger palsu satu baris) wajib ditolak verifikasi Migrate di skratch
// SEBELUM penukaran — produksi tidak berubah.
func TestB1897RestoreDumpTerkiniRusakDitolak(t *testing.T) {
	env := siapkanLingkunganB104(t)
	ctx := context.Background()
	if _, err := env.maint.Exec(ctx, fmt.Sprintf(
		"ALTER USER %s WITH CREATEDB PASSWORD '%s'", pgxKutipIdent(env.role), kataSandiRoleB104)); err != nil {
		t.Fatalf("beri CREATEDB: %v", err)
	}
	env.tanamPenanda("produksi-utuh")

	terkini, err := database.LatestMigrationVersion()
	if err != nil {
		t.Fatalf("versi terkini: %v", err)
	}
	dump := fmt.Sprintf(`
CREATE TABLE public.schema_migrations (
    version bigint PRIMARY KEY, name text NOT NULL,
    checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.schema_migrations (version, name, checksum)
VALUES (%d, 'palsu', 'checksum-palsu');
CREATE TABLE public.penanda (isi text);
INSERT INTO public.penanda VALUES ('dump-rusak');
`, terkini)
	berkas := filepath.Join(t.TempDir(), "dump-rusak.sql")
	if err := os.WriteFile(berkas, []byte(dump), 0o600); err != nil {
		t.Fatalf("tulis dump: %v", err)
	}

	if _, err := env.handler.jalankanRestore(ctx, berkas, env.pool.Config().ConnString()); err == nil {
		t.Fatal("restore dump terkini rusak harus ditolak verifikasi, bukan ditukar")
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "produksi-utuh" {
		t.Fatalf("produksi berubah sesudah restore ditolak: %v", isi)
	}
}

// Blacksmith P1 PR #110: ledger restore wajib rapat 1..versi; celah
// (mis. 0033 tanpa 0019) atau kosong ditolak sebelum Migrate memutar
// ulang migrasi lama menimpa yang baru. W-5 Neon #119: tabel dump
// tanpa PK bisa menutupi celah dengan duplikat/NULL — unik wajib
// sama dengan jumlah baris.
func TestB1897LedgerRestoreRapat(t *testing.T) {
	for _, k := range []struct {
		jumlah, unik, min, maks int64
		mau                     bool
	}{
		{33, 33, 1, 33, true},
		{1, 1, 1, 1, true},
		{20, 20, 1, 20, true},  // dump versi lama rapat: sah, migrasi maju
		{32, 32, 1, 33, false}, // celah di tengah (0019 hilang)
		{1, 1, 33, 33, false},  // ledger palsu satu baris terkini
		{0, 0, 0, 0, false},    // kosong
		{33, 33, 0, 33, false}, // versi 0 bukan migrasi sah
		{34, 34, 1, 33, false}, // baris melebihi rentang
		{33, 32, 1, 33, false}, // duplikat 18 menutupi 19 hilang (tanpa PK)
		{33, 32, 1, 33, false}, // NULL menutupi 19 hilang (count DISTINCT abaikan NULL)
		{34, 33, 1, 33, false}, // duplikat di atas ledger rapat
	} {
		if got := ledgerRapat(k.jumlah, k.unik, k.min, k.maks); got != k.mau {
			t.Fatalf("ledgerRapat(%d,%d,%d,%d) = %v, mau %v", k.jumlah, k.unik, k.min, k.maks, got, k.mau)
		}
	}
}

// W-5 Neon #119 / Blacksmith P1: dump dengan schema_migrations TANPA
// primary key yang kehilangan 0019 tetapi menduplikat 0018 (33 baris,
// rentang 1..33) wajib ditolak di periksaLedgerRestore sebelum
// Migrate memutar ulang 0019 menimpa fungsi partisi 0033.
func TestB1897RestoreLedgerDuplikatTanpaPKDitolak(t *testing.T) {
	env := siapkanLingkunganB104(t)
	ctx := context.Background()
	if _, err := env.maint.Exec(ctx, fmt.Sprintf(
		"ALTER USER %s WITH CREATEDB PASSWORD '%s'", pgxKutipIdent(env.role), kataSandiRoleB104)); err != nil {
		t.Fatalf("beri CREATEDB: %v", err)
	}
	env.tanamPenanda("produksi-utuh")

	terkini, err := database.LatestMigrationVersion()
	if err != nil {
		t.Fatalf("versi terkini: %v", err)
	}
	var nilai strings.Builder
	for v := int64(1); v <= terkini; v++ {
		if v == 19 {
			continue // celah yang ditutupi duplikat 18 di bawah
		}
		fmt.Fprintf(&nilai, "(%d, 'm%d', 'checksum-%d'),", v, v, v)
	}
	nilai.WriteString("(18, 'm18-duplikat', 'checksum-18')")
	dump := fmt.Sprintf(`
CREATE TABLE public.schema_migrations (
    version bigint, name text, checksum text,
    applied_at timestamptz DEFAULT now());
INSERT INTO public.schema_migrations (version, name, checksum)
VALUES %s;
CREATE TABLE public.penanda (isi text);
INSERT INTO public.penanda VALUES ('dump-duplikat');
`, nilai.String())
	berkas := filepath.Join(t.TempDir(), "dump-duplikat.sql")
	if err := os.WriteFile(berkas, []byte(dump), 0o600); err != nil {
		t.Fatalf("tulis dump: %v", err)
	}

	_, err = env.handler.jalankanRestore(ctx, berkas, env.pool.Config().ConnString())
	if err == nil {
		t.Fatal("restore ledger duplikat tanpa PK harus ditolak, bukan ditukar")
	}
	if !strings.Contains(err.Error(), "ledger") {
		t.Fatalf("penolakan harus dari pemeriksaan ledger, dapat: %v", err)
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "produksi-utuh" {
		t.Fatalf("produksi berubah sesudah restore ditolak: %v", isi)
	}
}
