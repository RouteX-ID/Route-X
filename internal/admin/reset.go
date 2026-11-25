package admin

import (
	"bytes"
	"compress/gzip"
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
)

// Fitur Reset Data (B-1676): penghapusan data terarah dari zona bahaya
// tab Cadangan & Pemulihan. Dua lingkup:
//
//   - "operasional": hanya data lalu lintas & pemakaian (permintaan,
//     event, payload, agregat usage, riwayat health check, dan riwayat
//     pengiriman webhook). Konfigurasi, entitas, pengguna, dan log
//     audit TIDAK disentuh.
//   - "pabrik": seluruh entitas bisnis ikut dihapus (penyedia, model,
//     kunci API, anggaran, aturan, webhook, pool egress, integrasi,
//     larangan, sesi, dan log audit); yang dipertahankan hanya akun
//     admin, tabel settings, dan sesi berjalan milik aktor yang
//     mengeksekusi reset.
//
// Pengaman berlapis, meniru disiplin restore (backup.go):
//  1. Konfirmasi ketik-ulang harfiah "RESET" pada body — tombol yang
//     tidak sengaja terpencet tidak bisa memicu apa pun.
//  2. Cadangan server (pg_dump .sql.gz) WAJIB berhasil ditulis lebih
//     dulu; tanpa cadangan, tidak ada penghapusan. Berkasnya tinggal
//     di direktori cadangan server yang sama dengan yang dibaca
//     getBackupStatus, jadi bisa dipulihkan lewat jalur restore biasa.
//  3. Penghapusan berjalan dalam SATU transaksi: kegagalan di tengah
//     membatalkan seluruhnya, tidak ada keadaan setengah terhapus.
//  4. Aksi tercatat di log audit (pada lingkup pabrik, catatan reset
//     menjadi baris pertama audit yang baru) dan response cache
//     disiram — kegagalan siraman bernama di field peringatan
//     (pola B-475), bukan disembunyikan.

// lingkupResetOperasional dan lingkupResetPabrik adalah dua nilai
// lingkup yang sah pada ResetDataRequest.
const (
	lingkupResetOperasional = "operasional"
	lingkupResetPabrik      = "pabrik"
)

// kataKonfirmasiReset adalah teks yang wajib diketik ulang persis oleh
// operator pada body permintaan.
const kataKonfirmasiReset = "RESET"

// tabelResetOperasional adalah daftar tabel lingkup operasional.
// Seluruhnya tabel anak/agregat: tidak ada tabel di luar daftar ini
// yang berforeign-key KE tabel-tabel ini (yang ada hanya FK keluar ke
// providers/webhooks, sisi anak aman untuk TRUNCATE), dan relasi di
// antara mereka sendiri (request_events/request_payloads → requests)
// tercakup dalam satu pernyataan TRUNCATE yang sama.
var tabelResetOperasional = []string{
	"requests",
	"request_events",
	"request_payloads",
	"usage_daily",
	"usage_hourly",
	"health_checks",
	"webhook_deliveries",
}

// tabelResetPabrik adalah daftar tabel lingkup pabrik: seluruh tabel
// operasional ditambah seluruh entitas bisnis. CASCADE dipakai karena
// jaringan FK di antara entitas (providers ← credentials/models,
// models ← pricing/aliases, api_keys ← allowed_*, routing_rules ←
// routing_rule_providers, webhooks ← deliveries, egress_pool ←
// credentials, integrations ← oauth sessions) menutup tepat di dalam
// daftar ini; tabel yang dipertahankan (users, settings) tidak
// direferensikan oleh satu pun tabel di daftar ini selain
// audit_logs → users yang arahnya keluar dari daftar.
// users sendiri TIDAK di-TRUNCATE: akun admin harus bertahan, jadi
// pengguna non-admin dihapus dengan DELETE (CASCADE skema pada
// sessions.user_id membersihkan sesi milik mereka).
var tabelResetPabrik = []string{
	"requests",
	"request_events",
	"request_payloads",
	"usage_daily",
	"usage_hourly",
	"health_checks",
	"webhook_deliveries",
	"webhooks",
	"providers",
	"provider_credentials",
	"provider_models",
	"models",
	"model_aliases",
	"model_pricing",
	"provider_oauth_sessions",
	"egress_pool",
	"integrations",
	"api_keys",
	"api_key_allowed_models",
	"api_key_allowed_providers",
	"budgets",
	"rate_limits",
	"routing_rules",
	"routing_rule_providers",
	"content_filters",
	"bans",
	"audit_logs",
}

// kunciResetData mengunci fitur Reset Data di tingkat proses: reset
// adalah operasi global terhadap satu basis data, jadi kuncinya
// dibagi semua instans Handlers (bukan per-instans) — dan berupa
// variabel paket, bukan field struct, supaya Handlers tetap bebas
// disalin (metode String/LogValue-nya bereceiver nilai; field
// sync.Mutex akan ditolak go vet sebagai copylocks).
var kunciResetData sync.Mutex

// dirCadanganServer adalah direktori berkas cadangan sisi server, urut
// prioritas. Dipakai bersama oleh getBackupStatus (membaca cadangan
// terakhir) dan reset data (menulis cadangan pra-reset). Variabel
// paket — bukan konstanta — supaya test bisa mengarahkannya ke
// direktori sementara.
var dirCadanganServer = []string{"/var/backups/routex", "/var/backups"}

// resetData menangani POST /api/admin/system/reset-data.
func (h *Handlers) resetData(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	// Reset tidak boleh berjalan tumpang tindih — dua reset bersamaan
	// (atau klik ganda yang lolos dari UI) berlomba pada cadangan dan
	// transaksi yang sama. TryLock: yang kalah menerima 409 bernama,
	// bukan menunggu diam-diam.
	if !kunciResetData.TryLock() {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest,
			"reset_in_progress", "reset data lain sedang berjalan; tunggu sampai selesai")
		return
	}
	defer kunciResetData.Unlock()

	var req ResetDataRequest
	if err := decodeJSON(r, &req); err != nil {
		httpx.BadRequest(w, r, "invalid_body", "body permintaan reset tidak sah")
		return
	}
	if req.Scope != lingkupResetOperasional && req.Scope != lingkupResetPabrik {
		httpx.BadRequest(w, r, "invalid_scope", "lingkup reset harus 'operasional' atau 'pabrik'")
		return
	}
	if req.Confirmation != kataKonfirmasiReset {
		httpx.BadRequest(w, r, "invalid_confirmation", "konfirmasi reset harus berupa teks 'RESET' yang diketik ulang persis")
		return
	}

	principal, ok := auth.PrincipalFrom(ctx)
	if !ok || principal == nil || principal.SessionID == "" {
		// Di belakang RequireSession keadaan ini tidak terjangkau;
		// gagal-tertutup tetap lebih aman daripada menebak sesi aktor.
		h.logger.ErrorContext(ctx, "reset data tanpa principal/sesi yang sah")
		httpx.InternalError(w, r)
		return
	}

	// Langkah 1: cadangan pra-reset. Gagal di sini = berhenti total,
	// belum ada satu baris pun yang terhapus.
	namaCadangan, ukuranCadangan, err := h.buatCadanganPraReset(ctx, req.Scope)
	if err != nil {
		h.logger.ErrorContext(ctx, "reset data dibatalkan: cadangan pra-reset gagal",
			slog.String("scope", req.Scope), slog.Any("err", err))
		httpx.InternalError(w, r)
		return
	}

	// Langkah 2: hitung dampak SEBELUM penghapusan (angka yang sama
	// dilaporkan ke klien dan dicatat di audit — dihitung dari keadaan
	// pra-reset, bukan sesudahnya).
	hitungan, err := h.hitungDampakReset(ctx, req.Scope)
	if err != nil {
		h.logger.ErrorContext(ctx, "reset data dibatalkan: gagal menghitung dampak",
			slog.String("scope", req.Scope), slog.Any("err", err))
		httpx.InternalError(w, r)
		return
	}

	// Langkah 3: penghapusan atomik.
	if err := h.jalankanReset(ctx, req.Scope, principal.SessionID); err != nil {
		h.logger.ErrorContext(ctx, "reset data gagal; transaksi dibatalkan",
			slog.String("scope", req.Scope), slog.Any("err", err))
		httpx.InternalError(w, r)
		return
	}

	// Langkah 4: siram response cache. Data yang dirujuk jawaban
	// tersimpan baru saja hilang; menyajikannya lagi sampai TTL habis
	// adalah kebohongan yang sama dengan yang ditutup B-437/B-475
	// pada restore. Kegagalan siraman bernama, bukan menggagalkan
	// reset yang sudah berhasil.
	peringatanSiram := ""
	if err := h.siramanCacheRespons(ctx); err != nil {
		h.logger.ErrorContext(ctx, "reset data berhasil tetapi response cache gagal disiram",
			slog.String("scope", req.Scope), slog.Any("err", err))
		peringatanSiram = "Data berhasil direset, tetapi response cache gagal dikosongkan. " +
			"Jawaban tersimpan dari keadaan sebelum reset mungkin masih tersaji sampai masa simpannya berakhir; " +
			"kosongkan cache respons secara manual dari panel sistem."
	}

	metadata := map[string]any{
		"scope":           req.Scope,
		"backup_file":     namaCadangan,
		"backup_size":     ukuranCadangan,
		"counts":          hitungan,
		"cache_flush_err": peringatanSiram != "",
	}
	h.writeAudit(ctx, r, "reset_data", "database", "all", metadata)

	_ = h.respond(w, r, http.StatusOK, ResetDataResponse{
		Status:          "success",
		Scope:           req.Scope,
		BackupFile:      namaCadangan,
		BackupSizeBytes: ukuranCadangan,
		Counts:          hitungan,
		Peringatan:      peringatanSiram,
	})
}

// buatCadanganPraReset menulis dump SQL terkompresi dari database saat
// ini ke direktori cadangan server dan mengembalikan nama berkas +
// ukurannya. Mekanisme pg_dump-nya sama persis dengan ekspor
// (exportDatabaseSQL): argumen --clean --if-exists dan kredensial lewat
// environment, bukan argv. Perbedaannya hanya tujuan: berkas tinggal
// di server (bukan diunduh) supaya tetap ada sesudah data terhapus.
func (h *Handlers) buatCadanganPraReset(ctx context.Context, lingkup string) (string, int64, error) {
	connStr, schema := cleanConnStringAndSchema(h.pool.Config().ConnString())
	env, dbName, err := pgToolEnv(connStr)
	if err != nil {
		return "", 0, fmt.Errorf("menyiapkan environment pg_dump: %w", err)
	}
	args := []string{"--clean", "--if-exists", "--no-owner", "--no-privileges"}
	if schema != "" {
		args = append(args, "-n", schema)
	}
	args = append(args, dbName)

	nama := fmt.Sprintf("routex_reset_%s_%s.sql.gz", lingkup, time.Now().UTC().Format("20060102_150405"))

	var berkas *os.File
	var path string
	var errBuat error
	for _, dir := range dirCadanganServer {
		if errBuat = os.MkdirAll(dir, 0o750); errBuat != nil {
			continue
		}
		path = filepath.Join(dir, nama)
		berkas, errBuat = os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o640)
		if errBuat == nil {
			break
		}
	}
	if berkas == nil {
		return "", 0, fmt.Errorf("tidak ada direktori cadangan yang bisa ditulis: %w", errBuat)
	}
	// Kegagalan sesudah titik ini tidak boleh meninggalkan berkas
	// setengah jadi yang terbaca sebagai cadangan sah oleh
	// getBackupStatus / jalur restore.
	berhasil := false
	defer func() {
		_ = berkas.Close()
		if !berhasil {
			_ = os.Remove(path)
		}
	}()

	cmd := exec.CommandContext(ctx, "pg_dump", args...)
	cmd.Env = env
	gz := gzip.NewWriter(berkas)
	cmd.Stdout = gz
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		// stderr pg_dump disanitasi sebelum masuk log (audit3 V-EM-34).
		return "", 0, fmt.Errorf("pg_dump pra-reset gagal: %w (stderr: %s)", err, observability.ScrubLogText(strings.TrimSpace(stderr.String())))
	}
	if err := gz.Close(); err != nil {
		return "", 0, fmt.Errorf("menutup gzip cadangan pra-reset: %w", err)
	}
	if err := berkas.Close(); err != nil {
		return "", 0, fmt.Errorf("menutup berkas cadangan pra-reset: %w", err)
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", 0, fmt.Errorf("membaca ukuran cadangan pra-reset: %w", err)
	}
	if info.Size() == 0 {
		return "", 0, fmt.Errorf("cadangan pra-reset kosong")
	}
	berhasil = true
	return nama, info.Size(), nil
}

// hitungDampakReset menghitung baris yang akan dihapus per tabel pada
// lingkup yang diminta, dari keadaan saat ini.
func (h *Handlers) hitungDampakReset(ctx context.Context, lingkup string) (map[string]int64, error) {
	tabel := tabelResetOperasional
	if lingkup == lingkupResetPabrik {
		tabel = tabelResetPabrik
	}
	hitungan := make(map[string]int64, len(tabel)+2)
	for _, nama := range tabel {
		var n int64
		// Nama tabel berasal dari daftar tetap di atas — tidak pernah
		// dari masukan pengguna — jadi interpolasi di sini aman.
		if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM "+nama).Scan(&n); err != nil {
			return nil, fmt.Errorf("menghitung %s: %w", nama, err)
		}
		hitungan[nama] = n
	}
	if lingkup == lingkupResetPabrik {
		var pengguna, sesi int64
		if err := h.pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE NOT is_admin`).Scan(&pengguna); err != nil {
			return nil, fmt.Errorf("menghitung pengguna non-admin: %w", err)
		}
		hitungan["users_non_admin"] = pengguna
		if err := h.pool.QueryRow(ctx, `SELECT count(*) FROM sessions`).Scan(&sesi); err != nil {
			return nil, fmt.Errorf("menghitung sesi: %w", err)
		}
		// Satu sesi dipertahankan (milik aktor); sisanya ikut terhapus.
		if sesi > 0 {
			sesi--
		}
		hitungan["sessions"] = sesi
	}
	return hitungan, nil
}

// jalankanReset mengeksekusi penghapusan lingkup yang diminta dalam
// satu transaksi. sesiBerjalan adalah ID sesi aktor — pada lingkup
// pabrik sesi itu satu-satunya yang dipertahankan supaya operator
// tidak mengeluarkan dirinya sendiri di tengah aksi.
func (h *Handlers) jalankanReset(ctx context.Context, lingkup, sesiBerjalan string) error {
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("membuka transaksi reset: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if lingkup == lingkupResetPabrik {
		if _, err := tx.Exec(ctx, "TRUNCATE "+strings.Join(tabelResetPabrik, ", ")+" RESTART IDENTITY CASCADE"); err != nil {
			return fmt.Errorf("truncate lingkup pabrik: %w", err)
		}
		// Keluarkan semua sesi lain (termasuk admin lain): reset
		// pabrik adalah awal baru, tidak ada yang tetap masuk kecuali
		// operator yang mengeksekusinya.
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE id <> $1`, sesiBerjalan); err != nil {
			return fmt.Errorf("menghapus sesi lain: %w", err)
		}
		// CASCADE skema (sessions.user_id) membersihkan sesi milik
		// pengguna yang terhapus; akun admin tidak disentuh.
		if _, err := tx.Exec(ctx, `DELETE FROM users WHERE NOT is_admin`); err != nil {
			return fmt.Errorf("menghapus pengguna non-admin: %w", err)
		}
	} else {
		if _, err := tx.Exec(ctx, "TRUNCATE "+strings.Join(tabelResetOperasional, ", ")+" RESTART IDENTITY"); err != nil {
			return fmt.Errorf("truncate lingkup operasional: %w", err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit transaksi reset: %w", err)
	}
	return nil
}
