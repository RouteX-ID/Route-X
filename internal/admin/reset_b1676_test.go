package admin

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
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

	// Aksi tercatat di log audit.
	var aksi int64
	if err := env.pool.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_logs WHERE action = 'reset_data'`).Scan(&aksi); err != nil {
		t.Fatalf("hitung audit reset: %v", err)
	}
	if aksi != 1 {
		t.Errorf("baris audit reset_data = %d, mau 1", aksi)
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
// reset berhasil tetapi siraman response cache gagal → respons tetap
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
	if !strings.Contains(dto.Peringatan, "response cache gagal dikosongkan") {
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
