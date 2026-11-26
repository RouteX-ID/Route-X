package admin

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"

	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/config"
	"github.com/NexGen-X/Route-X/internal/database/repo/upstream"
	"github.com/NexGen-X/Route-X/internal/gateway"
	"github.com/NexGen-X/Route-X/internal/providers"
	"github.com/NexGen-X/Route-X/internal/security"
)

// Uji fitur Reset Data (B-1676): dua lingkup, konfirmasi ketik-ulang,
// cadangan server wajib lebih dulu, dan penolakan non-admin. Seluruh
// uji berjalan pada schema sekali pakai setupTestEnv; direktori
// cadangan diarahkan ke t.TempDir lewat var dirCadanganServer.

// arahkanDirCadangan mengganti daftar direktori cadangan server ke
// direktori sementara milik test dan mengembalikannya sesudahnya.
func arahkanDirCadangan(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	asli := dirCadanganServer
	dirCadanganServer = []string{dir}
	t.Cleanup(func() { dirCadanganServer = asli })
	return dir
}

// tanamDataReset menanam satu provider, satu kunci API, satu baris
// requests (+ partisi bulannya), dan satu baris agregat usage —
// perwakilan entitas (harus bertahan di lingkup operasional, hilang
// di lingkup pabrik) dan data operasional (hilang di kedua lingkup).
func tanamDataReset(t *testing.T, env *testEnv) {
	t.Helper()
	ctx := context.Background()
	if _, err := env.pool.Exec(ctx, `SELECT create_monthly_partition('requests', CURRENT_DATE)`); err != nil {
		t.Fatalf("buat partisi requests: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO providers (name, display_name, kind, base_url, last_health_status, last_health_at, last_latency_ms, consecutive_failures)
		VALUES ('penyedia-uji-reset', 'Penyedia Uji Reset', 'openai', 'https://example.invalid/v1', 'unhealthy', now(), 999, 3)`); err != nil {
		t.Fatalf("tanam provider: %v", err)
	}
	// Anggaran berjalan dengan spent terakumulasi + webhook dengan
	// cuplikan delivery terakhir: keduanya merujuk riwayat yang
	// dihapus reset operasional, jadi akumulasi/cuplikannya wajib
	// ikut dinolkan (temuan tinjauan PR #23).
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO budgets (name, scope, period, limit_usd, spent_usd, alerted_at, exceeded_alerted_at)
		VALUES ('Anggaran Uji Reset', 'global', 'total', 100, 42.5, now(), now())`); err != nil {
		t.Fatalf("tanam anggaran: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO webhooks (name, url, events, secret_ciphertext, encryption_key_id, masked_hint, last_delivery_at, last_delivery_status, consecutive_failures)
		VALUES ('Webhook Uji Reset', 'https://example.invalid/hook', ARRAY['request.completed'], 'v1.1234.ciphertext', '1234', 'whsec_****1234', now(), 'failed', 2)`); err != nil {
		t.Fatalf("tanam webhook: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO api_keys (name, key_hash, key_prefix, last4, owner_user_id)
		VALUES ('Kunci Uji Reset', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sk_live_', 'zzzz', $1)`, env.adminUser.ID); err != nil {
		t.Fatalf("tanam kunci api: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO requests (request_id, method, endpoint, requested_model, status_code, latency_ms)
		VALUES ('req-uji-reset', 'POST', '/v1/chat/completions', 'model-uji', 200, 12)`); err != nil {
		t.Fatalf("tanam requests: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO usage_daily (bucket, request_count) VALUES ('2026-01-01T00:00:00Z', 3)`); err != nil {
		t.Fatalf("tanam usage_daily: %v", err)
	}
	// Jejak turunan pada tabel konfigurasi lain (temuan tinjauan
	// PR #23 putaran 6): cuplikan health pool egress, jejak
	// pemakaian kunci API/kredensial, penghitung timeout filter
	// konten — reset operasional menolkannya, reset pabrik
	// menghapus barisnya. Pasangan FK integrations→content_filters
	// (moderation_integration_id ON DELETE RESTRICT) dan
	// routing_rules→routing_rule_providers membuktikan graf FK
	// lingkup pabrik tertutup oleh TRUNCATE CASCADE.
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO egress_pool (name, kind, proxy_url_encrypted, encryption_key_id, masked_hint, last_health_status, last_health_at, last_latency_ms)
		VALUES ('pool-uji-reset', 'http', 'v1.1234.ciphertext', '1234', 'http://****@127.0.0.1:9', 'unhealthy', now(), 321)`); err != nil {
		t.Fatalf("tanam pool egress: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		UPDATE api_keys SET last_used_at = now(), last_used_ip = '192.0.2.10' WHERE name = 'Kunci Uji Reset'`); err != nil {
		t.Fatalf("tanam jejak kunci api: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO provider_credentials (provider_id, ciphertext, encryption_key_id, masked_hint, last_used_at, auth_failures)
		SELECT id, 'v1.1234.ciphertext', '1234', 'sk-****zzzz', now(), 2 FROM providers WHERE name = 'penyedia-uji-reset'`); err != nil {
		t.Fatalf("tanam kredensial: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO integrations (kind, name) VALUES ('moderation', 'integrasi-uji-reset')`); err != nil {
		t.Fatalf("tanam integrasi: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO content_filters (name, kind, moderation_integration_id, eval_timeout_count, last_timeout_at)
		SELECT 'Filter Uji Reset', 'moderation', id, 3, now() FROM integrations WHERE name = 'integrasi-uji-reset'`); err != nil {
		t.Fatalf("tanam filter konten: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO routing_rules (name) VALUES ('Aturan Uji Reset')`); err != nil {
		t.Fatalf("tanam aturan perutean: %v", err)
	}
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO routing_rule_providers (rule_id, provider_id, position)
		SELECT r.id, p.id, 1 FROM routing_rules r, providers p
		WHERE r.name = 'Aturan Uji Reset' AND p.name = 'penyedia-uji-reset'`); err != nil {
		t.Fatalf("tanam kandidat aturan: %v", err)
	}
}

func hitungBaris(t *testing.T, env *testEnv, tabel string) int64 {
	t.Helper()
	var n int64
	if err := env.pool.QueryRow(context.Background(), "SELECT count(*) FROM "+tabel).Scan(&n); err != nil {
		t.Fatalf("hitung %s: %v", tabel, err)
	}
	return n
}

func kirimReset(t *testing.T, c *adminClient, lingkup, konfirmasi string) (*http.Response, ResetDataResponse, []byte) {
	t.Helper()
	res, mentah := c.do(http.MethodPost, "/api/admin/system/reset-data",
		map[string]string{"scope": lingkup, "confirmation": konfirmasi}, true)
	var dto ResetDataResponse
	if res.StatusCode == http.StatusOK {
		if err := json.Unmarshal(mentah, &dto); err != nil {
			t.Fatalf("urai respons reset: %v (body: %s)", err, mentah)
		}
	}
	return res, dto, mentah
}

func TestResetDataOperasional(t *testing.T) {
	env := setupTestEnv(t)
	dir := arahkanDirCadangan(t)
	tanamDataReset(t, env)

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, dto, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset operasional = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if dto.Scope != "operasional" || dto.Status != "success" {
		t.Errorf("dto reset = %+v, mau status success + scope operasional", dto)
	}
	if dto.Counts["requests"] != 1 || dto.Counts["usage_daily"] != 1 {
		t.Errorf("hitungan dampak = %v, mau requests=1 & usage_daily=1", dto.Counts)
	}
	if dto.Counts["budgets"] != 1 || dto.Counts["providers"] != 1 || dto.Counts["webhooks"] != 1 {
		t.Errorf("hitungan penolkan akumulasi = %v, mau budgets=1, providers=1, webhooks=1", dto.Counts)
	}
	if dto.Counts["egress_pool"] != 1 || dto.Counts["api_keys"] != 1 || dto.Counts["provider_credentials"] != 1 || dto.Counts["content_filters"] != 1 {
		t.Errorf("hitungan penolkan jejak = %v, mau egress_pool=1, api_keys=1, provider_credentials=1, content_filters=1", dto.Counts)
	}

	// Data operasional hilang, entitas bertahan.
	if n := hitungBaris(t, env, "requests"); n != 0 {
		t.Errorf("requests sesudah reset = %d, mau 0", n)
	}
	if n := hitungBaris(t, env, "usage_daily"); n != 0 {
		t.Errorf("usage_daily sesudah reset = %d, mau 0", n)
	}
	if n := hitungBaris(t, env, "providers"); n != 1 {
		t.Errorf("providers sesudah reset operasional = %d, mau 1 (tidak disentuh)", n)
	}
	if n := hitungBaris(t, env, "api_keys"); n != 1 {
		t.Errorf("api_keys sesudah reset operasional = %d, mau 1 (tidak disentuh)", n)
	}

	// Cadangan pra-reset ada di direktori server, gzip yang sah dan
	// memuat dump schema (bukan berkas kosong/setengah jadi).
	if dto.BackupFile == "" || dto.BackupSizeBytes <= 0 {
		t.Fatalf("dto cadangan kosong: %+v", dto)
	}
	berkas, err := os.Open(filepath.Join(dir, dto.BackupFile))
	if err != nil {
		t.Fatalf("buka berkas cadangan: %v", err)
	}
	defer berkas.Close()
	gz, err := gzip.NewReader(berkas)
	if err != nil {
		t.Fatalf("cadangan bukan gzip sah: %v", err)
	}
	isi, err := io.ReadAll(gz)
	if err != nil {
		t.Fatalf("baca isi cadangan: %v", err)
	}
	if !strings.Contains(string(isi), "penyedia-uji-reset") {
		t.Errorf("isi cadangan tidak memuat data pra-reset (provider yang ditanam tidak ditemukan)")
	}

	// Izin berkas cadangan wajib 0600: dump memuat seluruh isi basis
	// data (temuan tinjauan PR #23 putaran 9 — perilaku sudah ada
	// sejak awal, uji ini menguncinya supaya tidak lolos diam-diam).
	infoCadangan, err := os.Stat(filepath.Join(dir, dto.BackupFile))
	if err != nil {
		t.Fatalf("stat berkas cadangan: %v", err)
	}
	if infoCadangan.Mode().Perm() != 0o600 {
		t.Errorf("izin berkas cadangan = %o, mau 0600", infoCadangan.Mode().Perm())
	}

	// Akumulasi anggaran dinolkan (barisnya sendiri bertahan) dan
	// cuplikan health/delivery terakhir dibersihkan.
	var spentNol, terjaga, terlampaui bool
	if err := env.pool.QueryRow(context.Background(),
		`SELECT spent_usd = 0, alerted_at IS NOT NULL, exceeded_alerted_at IS NOT NULL FROM budgets WHERE name = 'Anggaran Uji Reset'`).
		Scan(&spentNol, &terjaga, &terlampaui); err != nil {
		t.Fatalf("baca anggaran sesudah reset: %v", err)
	}
	if !spentNol || terjaga || terlampaui {
		t.Errorf("anggaran sesudah reset operasional: spentNol=%v alerted=%v exceeded=%v, mau spent 0 + kedua penanda NULL", spentNol, terjaga, terlampaui)
	}
	var statusHealth *string
	var gagalProvider int
	if err := env.pool.QueryRow(context.Background(),
		`SELECT last_health_status, consecutive_failures FROM providers WHERE name = 'penyedia-uji-reset'`).
		Scan(&statusHealth, &gagalProvider); err != nil {
		t.Fatalf("baca provider sesudah reset: %v", err)
	}
	if statusHealth != nil || gagalProvider != 0 {
		t.Errorf("cuplikan health provider sesudah reset: status=%v failures=%d, mau NULL + 0", statusHealth, gagalProvider)
	}
	var statusDelivery *string
	var gagalWebhook int
	if err := env.pool.QueryRow(context.Background(),
		`SELECT last_delivery_status, consecutive_failures FROM webhooks WHERE name = 'Webhook Uji Reset'`).
		Scan(&statusDelivery, &gagalWebhook); err != nil {
		t.Fatalf("baca webhook sesudah reset: %v", err)
	}
	if statusDelivery != nil || gagalWebhook != 0 {
		t.Errorf("cuplikan delivery webhook sesudah reset: status=%v failures=%d, mau NULL + 0", statusDelivery, gagalWebhook)
	}

	// Jejak turunan tabel konfigurasi lain ikut dinolkan, barisnya
	// bertahan (temuan tinjauan PR #23 putaran 6).
	var statusPool *string
	if err := env.pool.QueryRow(context.Background(),
		`SELECT last_health_status FROM egress_pool WHERE name = 'pool-uji-reset'`).Scan(&statusPool); err != nil {
		t.Fatalf("baca pool egress sesudah reset: %v", err)
	}
	if statusPool != nil {
		t.Errorf("cuplikan health pool egress sesudah reset = %q, mau NULL", *statusPool)
	}
	var jejakKunciAt, jejakKunciIP bool
	if err := env.pool.QueryRow(context.Background(),
		`SELECT last_used_at IS NOT NULL, last_used_ip IS NOT NULL FROM api_keys WHERE name = 'Kunci Uji Reset'`).Scan(&jejakKunciAt, &jejakKunciIP); err != nil {
		t.Fatalf("baca kunci api sesudah reset: %v", err)
	}
	if jejakKunciAt || jejakKunciIP {
		t.Errorf("jejak pemakaian kunci api sesudah reset: at=%v ip=%v, mau keduanya NULL", jejakKunciAt, jejakKunciIP)
	}
	var gagalAuth int
	var jejakKred bool
	if err := env.pool.QueryRow(context.Background(),
		`SELECT auth_failures, last_used_at IS NOT NULL FROM provider_credentials`).Scan(&gagalAuth, &jejakKred); err != nil {
		t.Fatalf("baca kredensial sesudah reset: %v", err)
	}
	if gagalAuth != 0 || jejakKred {
		t.Errorf("kredensial sesudah reset: auth_failures=%d last_used_terisi=%v, mau 0 + NULL", gagalAuth, jejakKred)
	}
	var timeoutFilter int64
	if err := env.pool.QueryRow(context.Background(),
		`SELECT eval_timeout_count FROM content_filters WHERE name = 'Filter Uji Reset'`).Scan(&timeoutFilter); err != nil {
		t.Fatalf("baca filter konten sesudah reset: %v", err)
	}
	if timeoutFilter != 0 {
		t.Errorf("eval_timeout_count sesudah reset = %d, mau 0", timeoutFilter)
	}

	// Aksi tercatat di log audit.
	var aksi int64
	if err := env.pool.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_logs WHERE action = 'reset_data'`).Scan(&aksi); err != nil {
		t.Fatalf("hitung audit reset: %v", err)
	}
	if aksi != 1 {
		t.Errorf("baris audit reset_data = %d, mau 1", aksi)
	}

	// Status cadangan server mengenali berkas pra-reset ini sebagai
	// cadangan terakhir (temuan tinjauan PR #23 putaran 9): operator
	// bisa memulihkannya lewat jalur restore biasa tanpa SSH.
	resStatus, mentahStatus := klien.do(http.MethodGet, "/api/admin/system/backup/status", nil, false)
	if resStatus.StatusCode != http.StatusOK {
		t.Fatalf("status backup = %d, mau 200 (body: %s)", resStatus.StatusCode, mentahStatus)
	}
	var statusCadangan BackupStatusDTO
	if err := json.Unmarshal(mentahStatus, &statusCadangan); err != nil {
		t.Fatalf("urai status backup: %v (body: %s)", err, mentahStatus)
	}
	if statusCadangan.LastServerBackup == nil || statusCadangan.LastServerBackup.FileName != dto.BackupFile {
		t.Errorf("cadangan terakhir = %+v, mau berkas %s", statusCadangan.LastServerBackup, dto.BackupFile)
	}
}

func TestResetDataPabrik(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)
	ctx := context.Background()

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	// Sesi kedua milik admin (perangkat lain) — harus ikut terhapus;
	// hanya sesi berjalan milik aktor yang dipertahankan.
	if _, err := env.pool.Exec(ctx, `
		INSERT INTO sessions (user_id, token_hash, expires_at)
		VALUES ($1, 'hash-sesi-kedua-uji', now() + interval '1 day')`, env.adminUser.ID); err != nil {
		t.Fatalf("tanam sesi kedua: %v", err)
	}
	setelanSebelum := hitungBaris(t, env, "settings")

	res, dto, mentah := kirimReset(t, klien, "pabrik", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset pabrik = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if dto.Counts["providers"] != 1 || dto.Counts["users_non_admin"] < 1 || dto.Counts["sessions"] != 1 {
		t.Errorf("hitungan pra-reset pabrik = %v, mau providers=1, users_non_admin>=1, sessions=1", dto.Counts)
	}

	// Entitas hilang; admin, settings, dan referensi peran bertahan.
	if n := hitungBaris(t, env, "providers"); n != 0 {
		t.Errorf("providers sesudah reset pabrik = %d, mau 0", n)
	}
	// Pasangan FK yang ditanam fixture (integrasi↔filter konten
	// RESTRICT, aturan↔kandidat) membuktikan graf FK pabrik
	// tertutup: semuanya 0 tanpa galat FK (temuan tinjauan PR #23
	// putaran 6).
	for _, tabel := range []string{"integrations", "content_filters", "routing_rules", "routing_rule_providers", "egress_pool", "provider_credentials"} {
		if n := hitungBaris(t, env, tabel); n != 0 {
			t.Errorf("%s sesudah reset pabrik = %d, mau 0", tabel, n)
		}
	}
	if n := hitungBaris(t, env, "api_keys"); n != 0 {
		t.Errorf("api_keys sesudah reset pabrik = %d, mau 0", n)
	}
	if n := hitungBaris(t, env, "requests"); n != 0 {
		t.Errorf("requests sesudah reset pabrik = %d, mau 0", n)
	}
	var sisaPengguna int64
	if err := env.pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE NOT is_admin`).Scan(&sisaPengguna); err != nil {
		t.Fatalf("hitung pengguna non-admin: %v", err)
	}
	if sisaPengguna != 0 {
		t.Errorf("pengguna non-admin sesudah reset pabrik = %d, mau 0", sisaPengguna)
	}
	var adminAda bool
	if err := env.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE id = $1 AND is_admin)`, env.adminUser.ID).Scan(&adminAda); err != nil {
		t.Fatalf("periksa admin: %v", err)
	}
	if !adminAda {
		t.Errorf("akun admin ikut terhapus pada reset pabrik")
	}
	if n := hitungBaris(t, env, "sessions"); n != 1 {
		t.Errorf("sesi sesudah reset pabrik = %d, mau 1 (hanya sesi aktor)", n)
	}
	if n := hitungBaris(t, env, "settings"); n != setelanSebelum {
		t.Errorf("settings berubah: sebelum %d, sesudah %d — reset pabrik tidak menyentuh settings", setelanSebelum, n)
	}

	// Audit dimulai dari catatan reset itu sendiri.
	var aksi int64
	if err := env.pool.QueryRow(ctx,
		`SELECT count(*) FROM audit_logs WHERE action = 'reset_data'`).Scan(&aksi); err != nil {
		t.Fatalf("hitung audit reset pabrik: %v", err)
	}
	if aksi != 1 {
		t.Errorf("baris audit reset_data sesudah reset pabrik = %d, mau 1", aksi)
	}
}

func TestResetDataKonfirmasiDanLingkupTidakSah(t *testing.T) {
	env := setupTestEnv(t)
	dir := arahkanDirCadangan(t)
	tanamDataReset(t, env)

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	// Konfirmasi salah ketik (huruf kecil) → 400, tidak ada yang
	// terhapus dan tidak ada berkas cadangan yang ditulis.
	res, _, mentah := kirimReset(t, klien, "operasional", "reset")
	if res.StatusCode != http.StatusBadRequest {
		t.Fatalf("status konfirmasi salah = %d, mau 400 (body: %s)", res.StatusCode, mentah)
	}
	if !strings.Contains(string(mentah), "invalid_confirmation") {
		t.Errorf("kode galat konfirmasi salah tidak bernama invalid_confirmation: %s", mentah)
	}
	if n := hitungBaris(t, env, "requests"); n != 1 {
		t.Errorf("requests berubah sesudah konfirmasi salah: %d, mau 1", n)
	}
	isi, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("baca direktori cadangan: %v", err)
	}
	if len(isi) != 0 {
		t.Errorf("cadangan tertulis %d berkas sesudah permintaan tidak sah, mau 0", len(isi))
	}

	// Lingkup tidak dikenal → 400 invalid_scope.
	res, _, mentah = kirimReset(t, klien, "semua", "RESET")
	if res.StatusCode != http.StatusBadRequest || !strings.Contains(string(mentah), "invalid_scope") {
		t.Errorf("lingkup tidak sah: status %d body %s, mau 400 invalid_scope", res.StatusCode, mentah)
	}
	if n := hitungBaris(t, env, "requests"); n != 1 {
		t.Errorf("requests berubah sesudah lingkup tidak sah: %d, mau 1", n)
	}
}

func TestResetDataDitolakNonAdmin(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	klien := env.newClient(t)
	klien.login(env.viewerUser.Email, testPassword)

	res, _, mentah := kirimReset(t, klien, "pabrik", "RESET")
	if res.StatusCode != http.StatusForbidden {
		t.Fatalf("status reset oleh non-admin = %d, mau 403 (body: %s)", res.StatusCode, mentah)
	}
	if n := hitungBaris(t, env, "providers"); n != 1 {
		t.Errorf("providers berubah sesudah penolakan non-admin: %d, mau 1", n)
	}
}

// TestResetDataKonkurensiDitolak mengunci kunci bersama
// kunciMutasiDatabase: selama mutasi basis data lain berjalan
// (disimulasikan dengan memegang kuncinya langsung), reset menjawab
// 409 database_mutation_in_progress dan tidak menghapus apa pun.
func TestResetDataKonkurensiDitolak(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	kunciMutasiDatabase.Lock()
	res, _, mentah := kirimReset(t, klien, "operasional", "RESET")
	kunciMutasiDatabase.Unlock()
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("status reset saat mutasi lain berjalan = %d, mau 409 (body: %s)", res.StatusCode, mentah)
	}
	if !strings.Contains(string(mentah), "database_mutation_in_progress") {
		t.Errorf("kode galat konkurensi tidak bernama database_mutation_in_progress: %s", mentah)
	}
	if n := hitungBaris(t, env, "requests"); n != 1 {
		t.Errorf("requests berubah sesudah penolakan konkurensi: %d, mau 1", n)
	}
}

// TestResetDataCadanganGagalMembatalkan mengunci pengaman utama:
// bila cadangan pra-reset tidak bisa ditulis, reset batal total —
// nol baris terhapus dan tidak ada berkas setengah jadi tertinggal.
func TestResetDataCadanganGagalMembatalkan(t *testing.T) {
	env := setupTestEnv(t)
	tanamDataReset(t, env)

	// Direktori cadangan diarahkan ke jalur yang tidak akan pernah
	// bisa dibuat: di bawah sebuah berkas biasa (ENOTDIR).
	jangkar := filepath.Join(t.TempDir(), "berkas-biasa")
	if err := os.WriteFile(jangkar, []byte("x"), 0o600); err != nil {
		t.Fatalf("tulis berkas jangkar: %v", err)
	}
	asli := dirCadanganServer
	dirCadanganServer = []string{filepath.Join(jangkar, "cadangan")}
	t.Cleanup(func() { dirCadanganServer = asli })

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, _, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusInternalServerError {
		t.Fatalf("status reset dengan cadangan gagal = %d, mau 500 (body: %s)", res.StatusCode, mentah)
	}
	if n := hitungBaris(t, env, "requests"); n != 1 {
		t.Errorf("requests terhapus padahal cadangan gagal: %d, mau 1", n)
	}
	if n := hitungBaris(t, env, "providers"); n != 1 {
		t.Errorf("providers berubah padahal cadangan gagal: %d, mau 1", n)
	}
}

// TestResetDataPeringatanSiramanGagal mengunci pola B-475 pada reset:
// reset berhasil tetapi siraman cache respons gagal → respons tetap
// 200 dengan field peringatan bernama + metadata audit
// cache_flush_failed, dan datanya sungguh terhapus.
func TestResetDataPeringatanSiramanGagal(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	mesin, mr := mesinCacheDenganRedis(t)
	env.handlers.responseCache = mesin
	mr.SetError("ERR redis tidak tersedia (suntikan uji B-1676)")

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, dto, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset dengan siraman gagal = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if !strings.Contains(dto.Peringatan, "cache respons gagal dikosongkan") {
		t.Errorf("peringatan reset tidak menamai kegagalan siraman: %q", dto.Peringatan)
	}
	if n := hitungBaris(t, env, "requests"); n != 0 {
		t.Errorf("requests sesudah reset ber-peringatan = %d, mau 0 (resetnya sendiri berhasil)", n)
	}
	var metadata string
	if err := env.pool.QueryRow(context.Background(),
		`SELECT metadata::text FROM audit_logs WHERE action = 'reset_data' ORDER BY id DESC LIMIT 1`).Scan(&metadata); err != nil {
		t.Fatalf("baca metadata audit reset: %v", err)
	}
	if !strings.Contains(metadata, `"cache_flush_failed": true`) {
		t.Errorf("metadata audit reset tidak mencatat cache_flush_failed. metadata: %s", metadata)
	}
}

// stubCacheInvalidasi menghitung panggilan Invalidate — memenuhi
// PriceCache maupun PolicyCache (keduanya satu method yang sama).
type stubCacheInvalidasi struct{ dipanggil int }

func (s *stubCacheInvalidasi) Invalidate() { s.dipanggil++ }

// breakerUjiReset membangun circuit breaker sungguhan di atas
// miniredis untuk uji invalidasi reset data.
func breakerUjiReset(t *testing.T) (*gateway.Breaker, *miniredis.Miniredis) {
	t.Helper()
	mr := miniredis.RunT(t)
	rdb, err := cache.Connect(context.Background(), &config.Config{
		AppEnv:   config.EnvDevelopment,
		RedisURL: security.Secret("redis://" + mr.Addr()),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatalf("cache.Connect: %v", err)
	}
	t.Cleanup(func() { _ = rdb.Close() })
	return gateway.NewBreaker(rdb, gateway.BreakerConfig{}, slog.New(slog.DiscardHandler)), mr
}

// pasangSasaranInvalidasi memasang stub cache kebijakan + satu entri
// kuota + satu kunci breaker mentah pada handlers env, dan
// mengembalikan stub serta miniredis breaker untuk diperiksa
// sesudah reset.
// sumberKredensialUjiReset adalah CredentialSource tiruan untuk
// membangun Factory uji: satu kredensial aktif tetap untuk semua
// provider.
type sumberKredensialUjiReset struct{}

func (sumberKredensialUjiReset) Active(context.Context, string) (*upstream.ActiveCredential, error) {
	return &upstream.ActiveCredential{ID: "kred-uji-reset", Secret: security.Secret("rahasia-uji-reset")}, nil
}

func (sumberKredensialUjiReset) HasCredentials(context.Context, string) (bool, error) {
	return true, nil
}

// sasaranFactoryUji adalah target provider tetap Factory uji
// invalidasi; adapter untuk target ini dibangun sekali lalu
// dibaca dari cache Factory.
var sasaranFactoryUji = gateway.ProviderTarget{
	ID: "penyedia-uji-invalidasi", Name: "Penyedia Uji Invalidasi",
	Kind: "openai", BaseURL: "https://example.invalid/v1",
}

func pasangSasaranInvalidasi(t *testing.T, env *testEnv) (anggaran, harga, batasLaju, filter *stubCacheInvalidasi, mr *miniredis.Miniredis, pabrik *gateway.Factory, adapterAwal providers.Provider) {
	t.Helper()
	anggaran = &stubCacheInvalidasi{}
	harga = &stubCacheInvalidasi{}
	batasLaju = &stubCacheInvalidasi{}
	filter = &stubCacheInvalidasi{}
	env.handlers.budgetCache = anggaran
	env.handlers.priceCache = harga
	env.handlers.rateLimits = batasLaju
	env.handlers.contentFilters = filter

	kc := env.handlers.cacheKuota()
	kc.mu.Lock()
	kc.entri["sesi-uji-invalidasi"] = &entriKuota{}
	kc.mu.Unlock()

	breaker, mr2 := breakerUjiReset(t)
	env.handlers.breaker = breaker
	mr2.Set("routex:cb:penyedia-uji:model-uji", "keadaan-breaker-uji")

	// Factory dengan satu adapter tercache: pengosongannya oleh
	// reset lingkup pabrik (dan bertahannya pada lingkup
	// operasional) diamati dari identitas adapter yang
	// dikembalikan ProviderForTarget (tinjauan PR #23 putaran 7).
	pabrik = gateway.NewFactory(sumberKredensialUjiReset{}, nil,
		security.DefaultSSRFPolicy(), slog.New(slog.DiscardHandler))
	env.handlers.factory = pabrik
	var err error
	adapterAwal, err = pabrik.ProviderForTarget(context.Background(), sasaranFactoryUji)
	if err != nil {
		t.Fatalf("bangun adapter awal Factory uji: %v", err)
	}
	adapterKedua, err := pabrik.ProviderForTarget(context.Background(), sasaranFactoryUji)
	if err != nil {
		t.Fatalf("baca adapter kedua Factory uji: %v", err)
	}
	if adapterKedua != adapterAwal {
		t.Fatalf("adapter kedua berbeda dari adapter awal — cache Factory uji tidak terbentuk")
	}
	return anggaran, harga, batasLaju, filter, mr2, pabrik, adapterAwal
}

func kunciBreakerTersisa(mr *miniredis.Miniredis) int {
	sisa := 0
	for _, k := range mr.Keys() {
		if strings.HasPrefix(k, "routex:cb:") {
			sisa++
		}
	}
	return sisa
}

func jumlahEntriKuota(env *testEnv) int {
	kc := env.handlers.cacheKuota()
	kc.mu.Lock()
	defer kc.mu.Unlock()
	return len(kc.entri)
}

// TestResetDataInvalidasiCachePerLingkup mengunci langkah 3 reset:
// lingkup operasional hanya membatalkan anggaran + state breaker,
// sedangkan lingkup pabrik membatalkan seluruh salinan kebijakan
// (aturan diperiksa lewat stub sejawatnya: batas laju, filter
// konten, harga) dan mengosongkan cache kuota (temuan tinjauan
// PR #23 — sebelumnya perilaku ini tidak teruji sama sekali).
func TestResetDataInvalidasiCachePerLingkup(t *testing.T) {
	// Lingkup operasional.
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)
	anggaran, harga, batasLaju, filter, mr, pabrik, adapterAwal := pasangSasaranInvalidasi(t, env)

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)
	res, _, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset operasional = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if adapterSesudah, err := pabrik.ProviderForTarget(context.Background(), sasaranFactoryUji); err != nil {
		t.Fatalf("operasional: baca adapter sesudah reset: %v", err)
	} else if adapterSesudah != adapterAwal {
		t.Errorf("operasional: adapter Factory berganti — cache Factory khusus lingkup pabrik, tidak boleh dikosongkan operasional")
	}
	if anggaran.dipanggil == 0 {
		t.Errorf("operasional: invalidateBudgets tidak terpanggil")
	}
	if harga.dipanggil != 0 || batasLaju.dipanggil != 0 || filter.dipanggil != 0 {
		t.Errorf("operasional: cache khusus pabrik ikut dibatalkan (harga=%d batasLaju=%d filter=%d, mau semua 0)",
			harga.dipanggil, batasLaju.dipanggil, filter.dipanggil)
	}
	if n := jumlahEntriKuota(env); n != 1 {
		t.Errorf("operasional: entri kuota = %d, mau 1 (pengosongan kuota khusus pabrik)", n)
	}
	if n := kunciBreakerTersisa(mr); n != 0 {
		t.Errorf("operasional: kunci breaker tersisa = %d, mau 0", n)
	}

	// Lingkup pabrik.
	env2 := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env2)
	anggaran2, harga2, batasLaju2, filter2, mr2, pabrik2, adapterAwal2 := pasangSasaranInvalidasi(t, env2)

	klien2 := env2.newClient(t)
	klien2.login(env2.adminUser.Email, testPassword)
	res, _, mentah = kirimReset(t, klien2, "pabrik", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset pabrik = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if adapterSesudah, err := pabrik2.ProviderForTarget(context.Background(), sasaranFactoryUji); err != nil {
		t.Fatalf("pabrik: baca adapter sesudah reset: %v", err)
	} else if adapterSesudah == adapterAwal2 {
		t.Errorf("pabrik: adapter Factory tetap instance lama — LupakanCache tidak terpanggil pada lingkup pabrik")
	}
	if anggaran2.dipanggil == 0 || harga2.dipanggil == 0 || batasLaju2.dipanggil == 0 || filter2.dipanggil == 0 {
		t.Errorf("pabrik: invalidasi tidak lengkap (anggaran=%d harga=%d batasLaju=%d filter=%d, mau semua >= 1)",
			anggaran2.dipanggil, harga2.dipanggil, batasLaju2.dipanggil, filter2.dipanggil)
	}
	if n := jumlahEntriKuota(env2); n != 0 {
		t.Errorf("pabrik: entri kuota tersisa = %d, mau 0", n)
	}
	if n := kunciBreakerTersisa(mr2); n != 0 {
		t.Errorf("pabrik: kunci breaker tersisa = %d, mau 0", n)
	}
}

// TestResetDataPeringatanBreakerGagal mengunci jalur bernama
// kegagalan reset circuit breaker (pola B-475): Redis breaker mati
// di tengah reset → respons tetap 200, peringatan menamai circuit
// breaker, metadata audit mencatat breaker_reset_failed, dan
// datanya sungguh terhapus.
func TestResetDataPeringatanBreakerGagal(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	breaker, mr := breakerUjiReset(t)
	env.handlers.breaker = breaker
	mr.Close()

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, dto, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset dengan breaker gagal = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if !strings.Contains(dto.Peringatan, "pemutus sirkuit") {
		t.Errorf("peringatan reset tidak menamai kegagalan pemutus sirkuit: %q", dto.Peringatan)
	}
	if n := hitungBaris(t, env, "requests"); n != 0 {
		t.Errorf("requests sesudah reset ber-peringatan = %d, mau 0 (resetnya sendiri berhasil)", n)
	}
	var metadata string
	if err := env.pool.QueryRow(context.Background(),
		`SELECT metadata::text FROM audit_logs WHERE action = 'reset_data' ORDER BY id DESC LIMIT 1`).Scan(&metadata); err != nil {
		t.Fatalf("baca metadata audit reset: %v", err)
	}
	if !strings.Contains(metadata, `"breaker_reset_failed": true`) {
		t.Errorf("metadata audit reset tidak mencatat breaker_reset_failed. metadata: %s", metadata)
	}
}

// redisUjiReset membangun klien cache di atas miniredis untuk uji
// pembersihan state Redis oleh reset data.
func redisUjiReset(t *testing.T) (*cache.Redis, *miniredis.Miniredis) {
	t.Helper()
	mr := miniredis.RunT(t)
	rdb, err := cache.Connect(context.Background(), &config.Config{
		AppEnv:   config.EnvDevelopment,
		RedisURL: security.Secret("redis://" + mr.Addr()),
	}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatalf("cache.Connect: %v", err)
	}
	t.Cleanup(func() { _ = rdb.Close() })
	return rdb, mr
}

// TestResetDataCounterRateLimitBersih mengunci pembersihan
// penghitung batas laju inferensi: keenam cakupan inferensi
// (apikey/ip/global/user/provider/model) kosong sesudah reset,
// sementara penghitung pembatas login (login_ip/login_email) di
// namespace yang sama TIDAK ikut tersapu (temuan tinjauan PR #23).
func TestResetDataCounterRateLimitBersih(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	rdb, mr := redisUjiReset(t)
	env.handlers.redis = rdb.Client()
	env.handlers.breaker = gateway.NewBreaker(rdb, gateway.BreakerConfig{}, slog.New(slog.DiscardHandler))

	mr.Set("routex:rl:apikey:kunci-uji:daily:20261126", "17")
	mr.Set("routex:rl:global:all:monthly:202611", "99")
	mr.Set("routex:rl:user:admin-uji:rpm:2026112601", "5")
	mr.Set("routex:rl:login_ip:203.0.113.7:2026112601", "3")
	mr.Set("routex:rl:login_email:abcd1234:2026112601", "2")

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, _, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset operasional = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	for _, k := range mr.Keys() {
		if strings.HasPrefix(k, "routex:rl:") && !strings.HasPrefix(k, "routex:rl:login_") {
			t.Errorf("penghitung inferensi tersisa sesudah reset: %s", k)
		}
	}
	if !mr.Exists("routex:rl:login_ip:203.0.113.7:2026112601") || !mr.Exists("routex:rl:login_email:abcd1234:2026112601") {
		t.Errorf("penghitung pembatas login ikut tersapu reset — kunci pengaman login tidak boleh disentuh")
	}
}

// TestResetDataKunciKuotaPabrik mengunci nasib kunci kuota
// upstream di Redis (temuan tinjauan PR #23 putaran 6): lingkup
// pabrik menghapusnya (provider pemiliknya sudah tidak ada),
// lingkup operasional mempertahankannya (keadaan upstream yang
// ber-TTL — menghapusnya membuka tabrakan ke masa tenang yang
// diminta provider).
func TestResetDataKunciKuotaPabrik(t *testing.T) {
	for _, tc := range []struct {
		nama      string
		lingkup   string
		mauHilang bool
	}{
		{"pabrik menghapus kunci kuota yatim", "pabrik", true},
		{"operasional mempertahankan kunci kuota upstream", "operasional", false},
	} {
		t.Run(tc.nama, func(t *testing.T) {
			env := setupTestEnv(t)
			arahkanDirCadangan(t)
			tanamDataReset(t, env)

			rdb, mr := redisUjiReset(t)
			env.handlers.redis = rdb.Client()
			mr.Set("routex:kuota:penyedia-uji:model-uji", "terkunci")

			klien := env.newClient(t)
			klien.login(env.adminUser.Email, testPassword)

			res, _, mentah := kirimReset(t, klien, tc.lingkup, "RESET")
			if res.StatusCode != http.StatusOK {
				t.Fatalf("status reset %s = %d, mau 200 (body: %s)", tc.lingkup, res.StatusCode, mentah)
			}
			if hilang := !mr.Exists("routex:kuota:penyedia-uji:model-uji"); hilang != tc.mauHilang {
				t.Errorf("kunci kuota sesudah reset %s: hilang=%v, mau %v", tc.lingkup, hilang, tc.mauHilang)
			}
		})
	}
}

// TestResetDataPeringatanRateLimitGagal mengunci jalur bernama
// kegagalan pembersihan penghitung batas laju (pola B-475): Redis
// mati di tengah reset → respons tetap 200, peringatan menamai
// batas laju, metadata audit mencatat rate_limit_reset_failed.
func TestResetDataPeringatanRateLimitGagal(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	rdb, mr := redisUjiReset(t)
	env.handlers.redis = rdb.Client()
	mr.Close()

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, dto, mentah := kirimReset(t, klien, "operasional", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset dengan redis mati = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if !strings.Contains(dto.Peringatan, "batas laju") {
		t.Errorf("peringatan reset tidak menamai kegagalan batas laju: %q", dto.Peringatan)
	}
	if n := hitungBaris(t, env, "requests"); n != 0 {
		t.Errorf("requests sesudah reset ber-peringatan = %d, mau 0 (resetnya sendiri berhasil)", n)
	}
	var metadata string
	if err := env.pool.QueryRow(context.Background(),
		`SELECT metadata::text FROM audit_logs WHERE action = 'reset_data' ORDER BY id DESC LIMIT 1`).Scan(&metadata); err != nil {
		t.Fatalf("baca metadata audit reset: %v", err)
	}
	if !strings.Contains(metadata, `"rate_limit_reset_failed": true`) {
		t.Errorf("metadata audit reset tidak mencatat rate_limit_reset_failed. metadata: %s", metadata)
	}
}

// TestResetDataPeringatanKuotaGagal mengunci jalur bernama
// kegagalan pembersihan kunci kuota pada lingkup pabrik (pola
// B-475, tinjauan PR #23 putaran 7): Redis mati di tengah reset →
// respons tetap 200, peringatan menamai kunci kuota, metadata
// audit mencatat kuota_reset_failed, dan datanya sungguh terhapus.
func TestResetDataPeringatanKuotaGagal(t *testing.T) {
	env := setupTestEnv(t)
	arahkanDirCadangan(t)
	tanamDataReset(t, env)

	rdb, mr := redisUjiReset(t)
	env.handlers.redis = rdb.Client()
	mr.Close()

	klien := env.newClient(t)
	klien.login(env.adminUser.Email, testPassword)

	res, dto, mentah := kirimReset(t, klien, "pabrik", "RESET")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status reset pabrik dengan redis mati = %d, mau 200 (body: %s)", res.StatusCode, mentah)
	}
	if !strings.Contains(dto.Peringatan, "kuota") {
		t.Errorf("peringatan reset tidak menamai kegagalan kunci kuota: %q", dto.Peringatan)
	}
	if n := hitungBaris(t, env, "providers"); n != 0 {
		t.Errorf("providers sesudah reset pabrik ber-peringatan = %d, mau 0 (resetnya sendiri berhasil)", n)
	}
	var metadata string
	if err := env.pool.QueryRow(context.Background(),
		`SELECT metadata::text FROM audit_logs WHERE action = 'reset_data' ORDER BY id DESC LIMIT 1`).Scan(&metadata); err != nil {
		t.Fatalf("baca metadata audit reset: %v", err)
	}
	if !strings.Contains(metadata, `"kuota_reset_failed": true`) {
		t.Errorf("metadata audit reset tidak mencatat kuota_reset_failed. metadata: %s", metadata)
	}
}

// TestRestoreDitolakSaatMutasiBerjalan mengunci arah sebaliknya
// dari kunci bersama kunciMutasiDatabase: endpoint restore menjawab
// 409 database_mutation_in_progress selama kunci dipegang (oleh
// reset yang sedang berjalan), sebelum menyentuh body sama sekali.
func TestRestoreDitolakSaatMutasiBerjalan(t *testing.T) {
	env := setupTestEnv(t)
	tanamDataReset(t, env)

	// Unggahan multipart SAH yang lolos tahap baca/spool/pindai:
	// sejak putaran 6 kunci mutasi diambil sesudah tahap-tahap itu,
	// jadi penolakan 409 hanya terjangkau oleh unggahan yang memang
	// akan diproses (pola pemanggilan handler langsung B-1547).
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, err := mw.CreateFormFile("file", "uji.sql")
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	if _, err := fw.Write([]byte("CREATE TABLE uji_restore_kunci (x int);\n")); err != nil {
		t.Fatalf("tulis dump: %v", err)
	}
	if err := mw.Close(); err != nil {
		t.Fatalf("tutup multipart: %v", err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/admin/system/backup/restore", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())

	kunciMutasiDatabase.Lock()
	rec := httptest.NewRecorder()
	env.handlers.restoreDatabaseSQL(rec, req)
	kunciMutasiDatabase.Unlock()
	if rec.Code != http.StatusConflict {
		t.Fatalf("status restore saat mutasi lain berjalan = %d, mau 409 (body: %s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "database_mutation_in_progress") {
		t.Errorf("kode galat restore tidak bernama database_mutation_in_progress: %s", rec.Body.String())
	}
}

// TestBatasWaktuAdminMengecualikanResetData mengunci pengecualian
// tenggat untuk reset data (ia menulis cadangan pg_dump lebih dulu,
// sama seperti ekspor/restore): handler lambat yang menghormati
// konteks tidak boleh dipotong 504 pada path ini.
func TestBatasWaktuAdminMengecualikanResetData(t *testing.T) {
	lambat := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
			return
		case <-time.After(150 * time.Millisecond):
			w.WriteHeader(http.StatusOK)
		}
	})
	handler := batasWaktuAdmin(50 * time.Millisecond)(lambat)

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/admin/system/reset-data", nil))
	if rec.Code != http.StatusOK {
		t.Errorf("path reset-data status = %d, mau 200 (dikecualikan dari tenggat)", rec.Code)
	}
}

// TestDaftarKunciResetUrutanIndukDulu mengunci perbaikan deadlock
// tinjauan PR #23 putaran 9: LOCK TABLE reset wajib mengunci tabel
// induk dulu baru anak, mengikuti urutan penulis latar belakang
// (RecordSuccess/RecordFailure: webhooks → webhook_deliveries;
// RecordHealth: providers → health_checks). Urutan sebaliknya
// adalah inversi AB–BA yang bisa dibatalkan PostgreSQL (40P01).
func TestDaftarKunciResetUrutanIndukDulu(t *testing.T) {
	for _, lingkup := range []string{"operasional", "pabrik"} {
		daftar := daftarKunciReset(lingkup)
		posisi := make(map[string]int, len(daftar))
		for i, nama := range daftar {
			if _, duplikat := posisi[nama]; duplikat {
				t.Errorf("lingkup %s: tabel %s duplikat dalam daftar kunci", lingkup, nama)
			}
			posisi[nama] = i
		}
		for _, pasangan := range [][2]string{
			{"providers", "health_checks"},
			{"webhooks", "webhook_deliveries"},
			{"providers", "requests"},
			{"webhooks", "requests"},
		} {
			induk, anak := pasangan[0], pasangan[1]
			if posisi[induk] >= posisi[anak] {
				t.Errorf("lingkup %s: %s (posisi %d) tidak sebelum %s (posisi %d)",
					lingkup, induk, posisi[induk], anak, posisi[anak])
			}
		}
		tabel := tabelResetOperasional
		if lingkup == "pabrik" {
			tabel = tabelResetPabrik
		}
		for _, nama := range tabel {
			if _, ada := posisi[nama]; !ada {
				t.Errorf("lingkup %s: tabel %s hilang dari daftar kunci", lingkup, nama)
			}
		}
	}
}

// TestResetDataCadanganGagalMembersihkanBerkasSementara mengunci
// jaminan buatCadanganPraReset: bila pg_dump gagal, tidak ada berkas
// sementara .routex_reset_*.tmp maupun nama final setengah jadi yang
// tertinggal dan terbaca sebagai cadangan sah (temuan tinjauan
// PR #23 putaran 9 — perilaku sudah ada lewat defer, uji ini
// menguncinya). pg_dump diganti tiruan yang selalu gagal lewat PATH.
func TestResetDataCadanganGagalMembersihkanBerkasSementara(t *testing.T) {
	env := setupTestEnv(t)
	dir := arahkanDirCadangan(t)

	tiruan := t.TempDir()
	if err := os.WriteFile(filepath.Join(tiruan, "pg_dump"), []byte("#!/bin/sh\nexit 1\n"), 0o700); err != nil {
		t.Fatalf("tulis pg_dump tiruan: %v", err)
	}
	t.Setenv("PATH", tiruan+string(os.PathListSeparator)+os.Getenv("PATH"))

	if _, _, err := env.handlers.buatCadanganPraReset(context.Background(), "operasional"); err == nil {
		t.Fatalf("buatCadanganPraReset dengan pg_dump gagal tidak mengembalikan galat")
	}
	entri, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("baca direktori cadangan: %v", err)
	}
	for _, e := range entri {
		t.Errorf("berkas tertinggal sesudah pg_dump gagal: %s", e.Name())
	}
}

// TestResetDataCadanganKosongDitolak mengunci perbaikan tinjauan
// PR #23 putaran 10: pg_dump yang keluar 0 tanpa menulis keluaran
// SQL apa pun harus menggagalkan reset — pemeriksaan ukuran berkas
// .sql.gz sesudah kompresi tidak bisa mendeteksinya karena gzip
// selalu menulis header+trailer (±20 byte). pg_dump diganti tiruan
// yang keluar 0 tanpa output lewat PATH.
func TestResetDataCadanganKosongDitolak(t *testing.T) {
	env := setupTestEnv(t)
	dir := arahkanDirCadangan(t)

	tiruan := t.TempDir()
	if err := os.WriteFile(filepath.Join(tiruan, "pg_dump"), []byte("#!/bin/sh\nexit 0\n"), 0o700); err != nil {
		t.Fatalf("tulis pg_dump tiruan: %v", err)
	}
	t.Setenv("PATH", tiruan+string(os.PathListSeparator)+os.Getenv("PATH"))

	if _, _, err := env.handlers.buatCadanganPraReset(context.Background(), "operasional"); err == nil {
		t.Fatalf("buatCadanganPraReset dengan pg_dump tanpa keluaran tidak mengembalikan galat")
	}
	entri, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("baca direktori cadangan: %v", err)
	}
	for _, e := range entri {
		t.Errorf("berkas tertinggal sesudah pg_dump tanpa keluaran: %s", e.Name())
	}
}

// stubIndeksPemakaian menghitung panggilan Refresh — memenuhi
// admin.UsageIndex untuk uji penyegaran sesudah reset.
type stubIndeksPemakaian struct {
	dipanggil int
	galat     error
}

func (s *stubIndeksPemakaian) Refresh(ctx context.Context) error { s.dipanggil++; return s.galat }

// TestResetDataSegarkanIndeksPemakaian mengunci perbaikan tinjauan
// PR #23 putaran 9: cuplikan latensi/ketersediaan usage.Index ikut
// disegarkan sesudah reset pada kedua lingkup, supaya strategi
// lowest_latency dan gauge ketersediaan tidak membaca angka
// pra-reset sampai penyegar berkala berjalan.
func TestResetDataSegarkanIndeksPemakaian(t *testing.T) {
	for _, lingkup := range []string{"operasional", "pabrik"} {
		env := setupTestEnv(t)
		arahkanDirCadangan(t)
		tanamDataReset(t, env)
		indeks := &stubIndeksPemakaian{}
		env.handlers.usageIndex = indeks

		klien := env.newClient(t)
		klien.login(env.adminUser.Email, testPassword)
		res, _, mentah := kirimReset(t, klien, lingkup, "RESET")
		if res.StatusCode != http.StatusOK {
			t.Fatalf("lingkup %s: status reset = %d, mau 200 (body: %s)", lingkup, res.StatusCode, mentah)
		}
		if indeks.dipanggil != 1 {
			t.Errorf("lingkup %s: Refresh indeks pemakaian dipanggil %d kali, mau 1", lingkup, indeks.dipanggil)
		}
	}
}

// TestResetDataRefreshIndeksGagalTidakMembatalkanReset mengunci
// perbaikan tinjauan PR #23 putaran 10: Refresh indeks pemakaian
// yang gagal sesudah commit tetap best-effort — reset yang sudah
// berhasil tidak dibatalkan olehnya, dan kegagalannya dicatat
// sebagai peringatan (bukan dibuang diam-diam).
func TestResetDataRefreshIndeksGagalTidakMembatalkanReset(t *testing.T) {
	for _, lingkup := range []string{"operasional", "pabrik"} {
		env := setupTestEnv(t)
		arahkanDirCadangan(t)
		tanamDataReset(t, env)
		indeks := &stubIndeksPemakaian{galat: errors.New("indeks pemakaian tiruan gagal")}
		env.handlers.usageIndex = indeks

		klien := env.newClient(t)
		klien.login(env.adminUser.Email, testPassword)
		res, _, mentah := kirimReset(t, klien, lingkup, "RESET")
		if res.StatusCode != http.StatusOK {
			t.Fatalf("lingkup %s: status reset = %d, mau 200 (body: %s)", lingkup, res.StatusCode, mentah)
		}
		if indeks.dipanggil != 1 {
			t.Errorf("lingkup %s: Refresh indeks pemakaian dipanggil %d kali, mau 1", lingkup, indeks.dipanggil)
		}
	}
}
