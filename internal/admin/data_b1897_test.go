package admin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/config"
	"github.com/NexGen-X/Route-X/internal/database"
	"github.com/NexGen-X/Route-X/internal/security"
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

	// M-2: penolakan dump klien wajib berkelas
	// errBackupTidakKompatibel (-> 400 incompatible_backup di
	// handler), bukan error operasional (-> 500).
	if _, err := env.handler.jalankanRestore(ctx, berkas, env.pool.Config().ConnString()); !errors.Is(err, errBackupTidakKompatibel) {
		t.Fatalf("restore dump terkini rusak: err = %v, mau membungkus errBackupTidakKompatibel", err)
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

// M-4 sapuan audit: deleteUser membersihkan polimorfik turunan
// transitif (api_key + provider BYOK + ban aktif keduanya, ban
// tercabut dipertahankan), membersihkan counter rate limit key
// turunan, memancarkan api_key.revoked untuk key turunan, dan
// menginvalidasi priceCache/contentFilters/cache respons karena
// BYOK ikut terhapus. deleteModel (jalur yang
// sebelumnya juga tanpa uji integrasi) membersihkan polimorfik
// scope model.
func TestSapuanAuditHapusUserTransitifDanModel(t *testing.T) {
	env := setupTestEnv(t)
	client := env.newClient(t)
	client.login("superadmin@routex.internal", testPassword)
	ctx := context.Background()

	// Redis counter + stub cache + mesin cache respons.
	mr := miniredis.RunT(t)
	rdb, err := cache.Connect(ctx, &config.Config{
		AppEnv:   config.EnvDevelopment,
		RedisURL: security.Secret("redis://" + mr.Addr()),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatalf("cache.Connect: %v", err)
	}
	t.Cleanup(func() { _ = rdb.Close() })
	env.handlers.redis = rdb.Client()
	harga := &stubCacheInvalidasi{}
	filter := &stubCacheInvalidasi{}
	env.handlers.priceCache = harga
	env.handlers.contentFilters = filter
	mesin, _ := mesinCacheDenganRedis(t)
	env.handlers.responseCache = mesin
	tanamEntriLaluNonaktifkan(t, mesin, "kunci-sapuan-audit")
	sink := &sinkEventPalsu{}
	env.handlers.webhookEvents = sink

	// Korban + turunan api_key & provider BYOK.
	res, body := client.do(http.MethodPost, "/api/admin/access/users", map[string]any{
		"email": "korban-sapuan@routex.internal", "name": "Korban Sapuan",
		"password": "GANTI_sandi_korban_2026", "role": "user",
	}, true)
	if res.StatusCode != http.StatusCreated {
		t.Fatalf("buat korban status=%d body=%s", res.StatusCode, body)
	}
	var korban struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(body, &korban); err != nil || korban.ID == "" {
		t.Fatalf("urai korban: %v body=%s", err, body)
	}
	var keyID, provID, modelID string
	if err := env.pool.QueryRow(ctx, `
		insert into api_keys (name, key_hash, key_prefix, last4, owner_user_id)
		values ('kunci-sapuan', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'sk_test_', '1906', $1)
		returning id::text`, korban.ID).Scan(&keyID); err != nil {
		t.Fatalf("sisip api key korban: %v", err)
	}
	if err := env.pool.QueryRow(ctx, `
		insert into providers (name, display_name, kind, base_url, is_byok, owner_user_id)
		values ('byok-sapuan', 'BYOK Sapuan', 'openai', 'https://api.openai.com/v1', true, $1)
		returning id::text`, korban.ID).Scan(&provID); err != nil {
		t.Fatalf("sisip provider BYOK korban: %v", err)
	}
	if err := env.pool.QueryRow(ctx, `
		insert into models (model_id, display_name)
		values ('model-sapuan-audit', 'Model Sapuan Audit') returning id::text`).Scan(&modelID); err != nil {
		t.Fatalf("sisip model: %v", err)
	}

	sisip := []string{
		`insert into budgets (name, scope, scope_id, period, limit_usd) values ('b-user', 'user', '` + korban.ID + `', 'monthly', 10)`,
		`insert into rate_limits (scope, scope_id, requests_per_minute) values ('user', '` + korban.ID + `', 5)`,
		`insert into budgets (name, scope, scope_id, period, limit_usd) values ('b-key', 'api_key', '` + keyID + `', 'monthly', 10)`,
		`insert into rate_limits (scope, scope_id, requests_per_minute) values ('api_key', '` + keyID + `', 5)`,
		`insert into budgets (name, scope, scope_id, period, limit_usd) values ('b-prov', 'provider', '` + provID + `', 'monthly', 10)`,
		`insert into rate_limits (scope, scope_id, requests_per_minute) values ('provider', '` + provID + `', 5)`,
		`insert into budgets (name, scope, scope_id, period, limit_usd) values ('b-model', 'model', '` + modelID + `', 'monthly', 10)`,
		`insert into rate_limits (scope, scope_id, requests_per_minute) values ('model', '` + modelID + `', 5)`,
		`insert into bans (subject_kind, subject, reason) values ('user', '` + korban.ID + `', 'ban aktif user')`,
		`insert into bans (subject_kind, subject, reason, lifted_at) values ('user', '` + korban.ID + `', 'riwayat user', now())`,
		`insert into bans (subject_kind, subject, reason) values ('api_key', '` + keyID + `', 'ban aktif key')`,
		`insert into bans (subject_kind, subject, reason, lifted_at) values ('api_key', '` + keyID + `', 'riwayat key', now())`,
	}
	for _, q := range sisip {
		if _, err := env.pool.Exec(ctx, q); err != nil {
			t.Fatalf("sisip polimorfik %q: %v", q, err)
		}
	}
	counter := cache.Key(cache.NamespaceRateLimit, "apikey", keyID) + ":harian"
	mr.Set(counter, "42")

	hitung := func(q string, args ...any) int {
		var n int
		if err := env.pool.QueryRow(ctx, q, args...).Scan(&n); err != nil {
			t.Fatalf("hitung %q: %v", q, err)
		}
		return n
	}

	res, body = client.do(http.MethodDelete, "/api/admin/access/users/"+korban.ID, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("delete user status=%d body=%s", res.StatusCode, body)
	}
	if n := hitung(`select count(*) from users where id = $1`, korban.ID); n != 0 {
		t.Errorf("user tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from api_keys where id = $1`, keyID); n != 0 {
		t.Errorf("api_key turunan tersisa %d, mau 0 (cascade)", n)
	}
	if n := hitung(`select count(*) from providers where id = $1`, provID); n != 0 {
		t.Errorf("provider BYOK turunan tersisa %d, mau 0 (cascade)", n)
	}
	if n := hitung(`select count(*) from budgets where scope_id in ($1, $2, $3)`, korban.ID, keyID, provID); n != 0 {
		t.Errorf("budgets yatim user/key/provider tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope_id in ($1, $2, $3)`, korban.ID, keyID, provID); n != 0 {
		t.Errorf("rate_limits yatim user/key/provider tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from bans where subject in ($1, $2) and lifted_at is null`, korban.ID, keyID); n != 0 {
		t.Errorf("ban aktif yatim tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from bans where subject in ($1, $2) and lifted_at is not null`, korban.ID, keyID); n != 2 {
		t.Errorf("riwayat ban tercabut = %d, mau 2 dipertahankan", n)
	}
	if mr.Exists(counter) {
		t.Errorf("counter rate limit key turunan %q tidak dibersihkan deleteUser", counter)
	}
	if !sink.punya("api_key.revoked") {
		t.Errorf("api_key.revoked tidak dipancarkan deleteUser untuk key turunan; events=%v", sink.events)
	}
	if harga.dipanggil == 0 {
		t.Errorf("priceCache tidak diinvalidasi deleteUser ber-BYOK")
	}
	if filter.dipanggil == 0 {
		t.Errorf("contentFilters tidak diinvalidasi deleteUser ber-BYOK")
	}
	if entriMasihHidup(t, mesin, "kunci-sapuan-audit") {
		t.Errorf("cache respons tidak dikosongkan deleteUser ber-BYOK")
	}

	// deleteModel: polimorfik scope model ikut bersih.
	harga.dipanggil = 0
	filter.dipanggil = 0
	res, body = client.do(http.MethodDelete, "/api/admin/upstreams/models/"+modelID, nil, true)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("delete model status=%d body=%s", res.StatusCode, body)
	}
	if n := hitung(`select count(*) from models where id = $1`, modelID); n != 0 {
		t.Errorf("model tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from budgets where scope_id = $1`, modelID); n != 0 {
		t.Errorf("budgets yatim model tersisa %d, mau 0", n)
	}
	if n := hitung(`select count(*) from rate_limits where scope_id = $1`, modelID); n != 0 {
		t.Errorf("rate_limits yatim model tersisa %d, mau 0", n)
	}
	if harga.dipanggil == 0 || filter.dipanggil == 0 {
		t.Errorf("deleteModel tidak menginvalidasi harga/filter: %d/%d", harga.dipanggil, filter.dipanggil)
	}
}

// M-2 sapuan audit: klasifikasi galat Migrate restore — isi dump
// (400) vs infrastruktur/biner (500).
func TestSapuanAuditKlasifikasiGalatMigrateRestore(t *testing.T) {
	for _, k := range []struct {
		nama string
		err  error
		mau  bool
	}{
		{"checksum ledger", database.ErrChecksumMismatch, true},
		{"skema inti tidak lengkap", database.ErrSkemaTidakLengkap, true},
		{"kolom ledger hilang 42703", &pgconn.PgError{Code: "42703"}, true},
		{"data melanggar CHECK 23514", &pgconn.PgError{Code: "23514"}, true},
		{"koneksi putus 08006", &pgconn.PgError{Code: "08006"}, false},
		{"sumber daya habis 53300", &pgconn.PgError{Code: "53300"}, false},
		{"server mati 57P03", &pgconn.PgError{Code: "57P03"}, false},
		{"deadlock 40P01", &pgconn.PgError{Code: "40P01"}, false},
		{"lock 55P03", &pgconn.PgError{Code: "55P03"}, false},
		{"hak akses 42501", &pgconn.PgError{Code: "42501"}, false},
		{"pool tidak terjangkau", database.ErrUnavailable, false},
		{"pool tertutup", database.ErrClosed, false},
		{"file migrasi rusak (biner)", database.ErrInvalidMigration, false},
		{"konteks batal", context.Canceled, false},
		{"gagal konek", &pgconn.ConnectError{}, false},
		{"galat tak dikenal", errors.New("entah"), false},
	} {
		if got := galatMigrateDumpTidakKompatibel(k.err); got != k.mau {
			t.Errorf("%s: galatMigrateDumpTidakKompatibel = %v, mau %v", k.nama, got, k.mau)
		}
		// Bungkus %w seperti jalur Migrate sungguhan tidak boleh
		// mengubah vonis.
		if got := galatMigrateDumpTidakKompatibel(fmt.Errorf("bungkus: %w", k.err)); got != k.mau {
			t.Errorf("%s terbungkus: = %v, mau %v", k.nama, got, k.mau)
		}
	}
}

// M-2 sapuan audit: dump berledger RAPAT 1..terkini tetapi checksum
// palsu lolos periksaLedgerRestore lalu gagal di Migrate
// (ErrChecksumMismatch) — wajib berkelas errBackupTidakKompatibel
// (400), bukan error operasional (500), dan produksi tidak berubah.
func TestSapuanAuditRestoreChecksumPalsu400(t *testing.T) {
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
		if v > 1 {
			nilai.WriteString(",")
		}
		fmt.Fprintf(&nilai, "(%d, 'm%d', 'checksum-palsu-%d')", v, v, v)
	}
	dump := fmt.Sprintf(`
CREATE TABLE public.schema_migrations (
    version bigint PRIMARY KEY, name text NOT NULL,
    checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.schema_migrations (version, name, checksum) VALUES %s;
CREATE TABLE public.penanda (isi text);
INSERT INTO public.penanda VALUES ('dump-checksum-palsu');
`, nilai.String())
	berkas := filepath.Join(t.TempDir(), "dump-checksum-palsu.sql")
	if err := os.WriteFile(berkas, []byte(dump), 0o600); err != nil {
		t.Fatalf("tulis dump: %v", err)
	}

	_, err = env.handler.jalankanRestore(ctx, berkas, env.pool.Config().ConnString())
	if !errors.Is(err, errBackupTidakKompatibel) {
		t.Fatalf("restore checksum palsu: err = %v, mau membungkus errBackupTidakKompatibel (400)", err)
	}
	if !errors.Is(err, database.ErrChecksumMismatch) {
		t.Fatalf("restore checksum palsu: err = %v, mau rantai ErrChecksumMismatch utuh", err)
	}
	if isi := env.isiPenanda(env.namaDB); len(isi) != 1 || isi[0] != "produksi-utuh" {
		t.Fatalf("produksi berubah sesudah restore ditolak: %v", isi)
	}
}
