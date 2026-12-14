package admin

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/NexGen-X/Route-X/internal/auth"
	"github.com/NexGen-X/Route-X/internal/cache"
	"github.com/NexGen-X/Route-X/internal/httpx"
	"github.com/NexGen-X/Route-X/internal/observability"
)

// Fitur Reset Data (B-1676): penghapusan data terarah dari zona bahaya
// tab Cadangan & Pemulihan. Dua lingkup:
//
//   - "operasional": hanya data lalu lintas & pemakaian (permintaan,
//     event, payload, agregat usage, riwayat health check, dan riwayat
//     pengiriman webhook), plus penolkan akumulasi yang merujuk
//     riwayat itu (spent anggaran berjalan dan cuplikan health/
//     delivery terakhir pada providers/webhooks). Konfigurasi,
//     entitas, pengguna, dan log audit TIDAK dihapus.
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
//     menjadi baris pertama audit yang baru) dan cache respons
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
// credentials, integrations ← content_filters, providers ←
// provider_oauth_sessions) menutup tepat di dalam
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

// tabelKunciReset adalah tabel induk yang reset UPDATE (lingkup
// operasional) atau TRUNCATE (lingkup pabrik) tetapi TIDAK selalu
// masuk daftar TRUNCATE: providers, webhooks, budgets, egress_pool,
// api_keys, provider_credentials, content_filters. Penulis latar
// belakang menyentuh tabel-tabel ini LEBIH DULU dalam transaksinya
// sendiri — webhooks.Repo.RecordSuccess/RecordFailure mengunci baris
// webhooks dulu baru webhook_deliveries, dan
// upstream.ProviderRepo.RecordHealth mengunci providers dulu baru
// menyisipkan health_checks — jadi jalankanReset WAJIB mengunci
// induk dulu baru anak (temuan tinjauan PR #23 putaran 9): urutan
// sebaliknya adalah inversi AB–BA dan PostgreSQL dapat membatalkan
// reset dengan 40P01 tepat saat worker memegang kunci baris induk.
//
// Satu pernyataan LOCK TABLE mengambil kunci satu per satu mengikuti
// urutan daftarnya (bukan serentak atomik), jadi urutan daftar
// inilah yang menentukan aman-tidaknya dari deadlock — bukan jumlah
// pernyataannya. Penulis lain yang hanya menyentuh satu tabel
// (ClaimDue hanya webhook_deliveries; pencatat lalu lintas menulis
// requests → request_events → request_payloads sebagai pernyataan
// terpisah) tidak membentuk siklus dengan urutan ini: reset menunggu
// paling lama sampai pernyataan tunggal mereka commit.
var tabelKunciReset = []string{
	"providers",
	"webhooks",
	"budgets",
	"egress_pool",
	"api_keys",
	"provider_credentials",
	"content_filters",
}

// daftarKunciReset menyusun daftar LOCK TABLE jalankanReset: tabel
// induk dulu, lalu tabel lingkupnya, tanpa duplikat. Pada lingkup
// pabrik induknya sudah ada di tabelResetPabrik sehingga daftar
// kuncinya sama dengan daftar TRUNCATE yang disusun ulang
// induk-dulu; pada lingkup operasional induknya ditambahkan (mereka
// hanya di-UPDATE, bukan di-TRUNCATE).
func daftarKunciReset(lingkup string) []string {
	tabel := tabelResetOperasional
	if lingkup == lingkupResetPabrik {
		tabel = tabelResetPabrik
	}
	terlihat := make(map[string]bool, len(tabelKunciReset)+len(tabel))
	daftar := make([]string, 0, len(tabelKunciReset)+len(tabel))
	for _, nama := range tabelKunciReset {
		if !terlihat[nama] {
			terlihat[nama] = true
			daftar = append(daftar, nama)
		}
	}
	for _, nama := range tabel {
		if !terlihat[nama] {
			terlihat[nama] = true
			daftar = append(daftar, nama)
		}
	}
	return daftar
}

// kunciMutasiDatabase mengunci mutasi tingkat basis data (Reset Data
// dan Restore Database) di tingkat proses: keduanya tidak boleh
// berjalan bersamaan — restore menukar isi basis data sementara reset
// menulis dump dan mengosongkan tabel, jadi tumpang tindih keduanya
// bisa mengosongkan basis data yang baru saja dipulihkan (temuan
// tinjauan PR #23). Kuncinya dibagi semua instans Handlers (bukan
// per-instans) dan berupa variabel paket, bukan field struct, supaya
// Handlers tetap bebas disalin (metode String/LogValue-nya bereceiver
// nilai; field sync.Mutex akan ditolak go vet sebagai copylocks —
// pola yang sama dengan kuotaCacheInitMu di kuota.go).
var kunciMutasiDatabase sync.Mutex

// dirCadanganServer adalah direktori berkas cadangan sisi server, urut
// prioritas. Dipakai bersama oleh getBackupStatus (membaca cadangan
// terakhir) dan reset data (menulis cadangan pra-reset). Variabel
// paket — bukan konstanta — supaya test bisa mengarahkannya ke
// direktori sementara.
//
// Kandidat pertama adalah subdirektori direktori state aplikasi
// (/var/lib/route-x): itulah satu-satunya lokasi yang DIJAMIN bisa
// ditulis proses layanan pada kedua jalur pemasangan terdokumentasi —
// unit systemd native (ReadWritePaths memuat /var/lib/route-x di bawah
// ProtectSystem=strict, installer membuatnya dimiliki routex) dan
// image Docker (direktori dibuat dimiliki uid layanan + volume
// compose routex_state). /var/backups* dipertahankan sesudahnya demi
// cadangan operator lama (scripts/ops/backup-db.sh menulis ke
// /var/backups/routex sebagai root; unit systemd kini juga membuka
// -/var/backups/routex untuk proses layanan).
var dirCadanganServer = []string{"/var/lib/route-x/backups", "/var/backups/routex", "/var/backups"}

// resetData menangani POST /api/admin/system/reset-data.
func (h *Handlers) resetData(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	var req ResetDataRequest
	if err := decodeJSON(r, &req); err != nil {
		if errors.Is(err, errBodyTerlaluBesar) {
			tolakDecodeJSON(w, r, err)
			return
		}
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

	// Kunci mutasi diambil SESUDAH validasi masukan dan pemeriksaan
	// sesi di atas (temuan tinjauan PR #23): permintaan yang tidak
	// sah menjawab 400 tanpa pernah menahan kunci global, dan kunci
	// hanya dipegang selama fase mutasi yang sebenarnya. Reset tetap
	// tidak boleh berjalan tumpang tindih dengan mutasi basis data
	// lain (reset lain atau restore) — yang kalah menerima 409
	// bernama, bukan menunggu diam-diam.
	if !kunciMutasiDatabase.TryLock() {
		httpx.WriteError(w, r, http.StatusConflict, httpx.ErrTypeInvalidRequest,
			"database_mutation_in_progress", "mutasi basis data lain (reset atau restore) sedang berjalan; tunggu sampai selesai")
		return
	}
	defer kunciMutasiDatabase.Unlock()

	// Langkah 1: cadangan pra-reset. Gagal di sini = berhenti total,
	// belum ada satu baris pun yang terhapus.
	namaCadangan, ukuranCadangan, err := h.buatCadanganPraReset(ctx, req.Scope)
	if err != nil {
		h.logger.ErrorContext(ctx, "reset data dibatalkan: cadangan pra-reset gagal",
			slog.String("scope", req.Scope), slog.Any("err", err))
		httpx.InternalError(w, r)
		return
	}

	// Langkah 2: penghapusan atomik. Hitungan dampak dihitung DI
	// DALAM transaksi yang sama, tepat sebelum penghapusan, jadi
	// angka yang dilaporkan ke klien dan dicatat di audit adalah
	// angka baris yang benar-benar terhapus/dinolkan oleh transaksi
	// ini — bukan perkiraan dari keadaan sesaat sebelumnya (temuan
	// tinjauan PR #23).
	hitungan, err := h.jalankanReset(ctx, req.Scope, principal.SessionID)
	if err != nil {
		h.logger.ErrorContext(ctx, "reset data gagal; transaksi dibatalkan",
			slog.String("scope", req.Scope), slog.Any("err", err))
		httpx.InternalError(w, r)
		return
	}

	// Pasca-commit, langkah pendamping (pembersihan Redis + audit)
	// tidak boleh lagi digagalkan oleh pemutusan klien: transaksi
	// sudah commit, dan baris audit reset_data — pada lingkup pabrik
	// menjadi baris pertama log audit yang baru — wajib tercatat.
	// postCtx terlepas dari pembatalan r.Context() tetapi tetap
	// bertenggat, mengikuti pola billing/contentfilter; nilai
	// principal di konteks dipertahankan untuk pencatatan audit
	// (temuan tinjauan PR #23).
	postCtx, batalPost := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer batalPost()

	// Langkah 3: batalkan cache kebijakan di memori. Tabel yang baru
	// dikosongkan/dinolkan juga hidup sebagai salinan di memori
	// gateway (aturan perutean, batas laju, filter konten, anggaran,
	// harga, kuota OAuth) dengan TTL sampai 180 detik — tanpa
	// invalidasi, instance tetap menyajikan keadaan pra-reset
	// selama sisa TTL itu (temuan tinjauan PR #23). State Redis di
	// luar transaksi ikut dibersihkan di sini: circuit breaker dan
	// penghitung batas laju inferensi. Kegagalan keduanya bernama —
	// digabung ke field peringatan + metadata audit di langkah 5,
	// pola B-475 yang sama dengan kegagalan siraman.
	// Kunci kuota upstream di Redis hanya dibersihkan pada lingkup
	// pabrik (provider pemiliknya sudah tidak ada); lingkup
	// operasional mempertahankannya sebagai keadaan upstream —
	// lihat bersihkanKunciKuotaSesudahReset.
	inv := h.invalidasiSesudahTukarData(postCtx, req.Scope, req.Scope == lingkupResetPabrik)
	errBreaker := inv.ErrBreaker
	if errBreaker != nil {
		h.logger.ErrorContext(ctx, "reset data berhasil tetapi circuit breaker gagal direset",
			slog.String("scope", req.Scope), slog.Any("err", errBreaker))
	}
	errRateLimit := inv.ErrRateLimit
	if errRateLimit != nil {
		h.logger.ErrorContext(ctx, "reset data berhasil tetapi penghitung batas laju gagal dibersihkan",
			slog.String("scope", req.Scope), slog.Any("err", errRateLimit))
	}
	errKuota := inv.ErrKuota
	if errKuota != nil {
		h.logger.ErrorContext(ctx, "reset data berhasil tetapi kunci kuota gagal dibersihkan",
			slog.String("scope", req.Scope), slog.Any("err", errKuota))
	}

	// Langkah 4: siram cache respons. Data yang dirujuk jawaban
	// tersimpan baru saja hilang; menyajikannya lagi sampai TTL habis
	// adalah kebohongan yang sama dengan yang ditutup B-437/B-475
	// pada restore. Kegagalan siraman bernama, bukan menggagalkan
	// reset yang sudah berhasil.
	peringatanSiram := ""
	if err := h.siramanCacheRespons(postCtx); err != nil {
		h.logger.ErrorContext(ctx, "reset data berhasil tetapi cache respons gagal disiram",
			slog.String("scope", req.Scope), slog.Any("err", err))
		peringatanSiram = "Data berhasil direset, tetapi cache respons gagal dikosongkan. " +
			"Jawaban tersimpan dari keadaan sebelum reset mungkin masih tersaji sampai masa simpannya berakhir; " +
			"kosongkan cache respons secara manual dari panel sistem."
	}

	// Langkah 5: gabung peringatan pendamping. Reset-nya sendiri
	// sudah berhasil; yang dilaporkan di sini adalah langkah
	// pendamping yang gagal (siraman cache respons, reset circuit
	// breaker, dan/atau pembersihan penghitung batas laju),
	// masing-masing bernama di metadata audit.
	var bagianPeringatan []string
	if peringatanSiram != "" {
		bagianPeringatan = append(bagianPeringatan, peringatanSiram)
	}
	if errBreaker != nil {
		bagianPeringatan = append(bagianPeringatan, "Status pemutus sirkuit gagal direset; episode pemutus sirkuit yang sedang terbuka tetap berlaku sampai masa terbukanya berakhir.")
	}
	if errRateLimit != nil {
		bagianPeringatan = append(bagianPeringatan, "Penghitung batas laju gagal dibersihkan; batas harian dan bulanan pra-reset tetap berlaku sampai jendelanya berakhir.")
	}
	if errKuota != nil {
		bagianPeringatan = append(bagianPeringatan, "Kunci kuota upstream gagal dibersihkan; kunci kuota yatim tetap berlaku sampai masa berlakunya berakhir.")
	}
	peringatan := strings.Join(bagianPeringatan, " ")

	metadata := map[string]any{
		"scope":                   req.Scope,
		"backup_file":             namaCadangan,
		"backup_size":             ukuranCadangan,
		"counts":                  hitungan,
		"cache_flush_failed":      peringatanSiram != "",
		"breaker_reset_failed":    errBreaker != nil,
		"rate_limit_reset_failed": errRateLimit != nil,
		"kuota_reset_failed":      errKuota != nil,
	}
	h.writeAudit(postCtx, r, "reset_data", "database", "all", metadata)

	_ = h.respond(w, r, http.StatusOK, ResetDataResponse{
		Status:          "success",
		Scope:           req.Scope,
		BackupFile:      namaCadangan,
		BackupSizeBytes: ukuranCadangan,
		Counts:          hitungan,
		Peringatan:      peringatan,
	})
}

// pencacahPenulis menghitung byte yang lewat sebelum diteruskan ke
// penulis tujuan — dipakai buatCadanganPraReset untuk mengukur
// keluaran SQL mentah pg_dump sebelum kompresi gzip.
type pencacahPenulis struct {
	ke       io.Writer
	tertulis int64
}

func (p *pencacahPenulis) Write(b []byte) (int, error) {
	n, err := p.ke.Write(b)
	p.tertulis += int64(n)
	return n, err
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

	// Nama berkas membawa sufiks acak (suffixAcak, pola backup.go):
	// resolusi detik saja bisa bertabrakan antara dua reset berurutan,
	// dan tabrakan tidak boleh diam-diam mengalihkan berkas ke
	// direktori prioritas berikutnya (temuan tinjauan PR #23).
	stempel := time.Now().UTC().Format("20060102_150405")

	var berkas *os.File
	var path, pathTmp, nama string
	var errBuat error
buat:
	for _, dir := range dirCadanganServer {
		if errBuat = os.MkdirAll(dir, 0o700); errBuat != nil {
			continue
		}
		for percobaan := 0; percobaan < 3; percobaan++ {
			nama = fmt.Sprintf("routex_reset_%s_%s_%s.sql.gz", lingkup, stempel, suffixAcak())
			path = filepath.Join(dir, nama)
			if _, err := os.Stat(path); err == nil {
				continue // nama final sudah terpakai; coba sufiks baru di direktori ini
			}
			// Penulisan berjalan ke berkas SEMENTARA di direktori
			// yang sama (temuan tinjauan PR #23): nama berawalan
			// titik + berakhiran .tmp tidak cocok dengan saringan
			// getBackupStatus (awalan "routex" + akhiran .sql.gz /
			// .sql / .dump), jadi cadangan yang sedang ditulis
			// tidak pernah terbaca sebagai cadangan terakhir, dan
			// proses yang mati mendadak tidak meninggalkan berkas
			// .sql.gz korup. Penerbitan ke nama final berjalan
			// atomik lewat hard link sesudah isi utuh tersimpan.
			// Izin 0600 mengikuti standar berkas cadangan proyek
			// (scripts/ops/backup-db.sh, DISASTER_RECOVERY): dump
			// memuat seluruh isi basis data.
			pathTmp = filepath.Join(dir, "."+nama+".tmp")
			berkas, errBuat = os.OpenFile(pathTmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
			if errBuat == nil {
				break buat
			}
			if !os.IsExist(errBuat) {
				break // direktori ini tidak bisa dipakai; coba berikutnya
			}
			// Tabrakan nama di direktori yang sama: buat nama baru
			// dan tetap di direktori ini, jangan berpindah diam-diam.
		}
	}
	if berkas == nil {
		return "", 0, fmt.Errorf("tidak ada direktori cadangan yang bisa ditulis: %w", errBuat)
	}
	// Kegagalan sesudah titik ini tidak boleh meninggalkan berkas
	// setengah jadi yang terbaca sebagai cadangan sah oleh
	// getBackupStatus / jalur restore: berkas sementara selalu
	// dibuang, dan nama final hanya ada bila penerbitan atomik di
	// bawah sudah terjadi.
	berhasil := false
	defer func() {
		_ = berkas.Close()
		_ = os.Remove(pathTmp)
		if !berhasil {
			_ = os.Remove(path)
		}
	}()

	cmd := exec.CommandContext(ctx, "pg_dump", args...)
	cmd.Env = env
	gz := gzip.NewWriter(berkas)
	// gzip selalu menulis header+trailer (±20 byte) walau pg_dump
	// tidak menulis apa pun, jadi ukuran berkas terkompresi tidak
	// bisa mendeteksi pg_dump yang keluar 0 tanpa keluaran SQL
	// (temuan tinjauan PR #23 putaran 10): hitung byte SQL mentah
	// sebelum kompresi dan tolak bila nol.
	penghitung := &pencacahPenulis{ke: gz}
	cmd.Stdout = penghitung
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		// stderr pg_dump disanitasi sebelum masuk log (audit3 V-EM-34).
		return "", 0, fmt.Errorf("pg_dump pra-reset gagal: %w (stderr: %s)", err, observability.ScrubLogText(strings.TrimSpace(stderr.String())))
	}
	if err := gz.Close(); err != nil {
		return "", 0, fmt.Errorf("menutup gzip cadangan pra-reset: %w", err)
	}
	if penghitung.tertulis == 0 {
		return "", 0, fmt.Errorf("cadangan pra-reset kosong: pg_dump tidak menulis keluaran SQL")
	}
	if err := berkas.Sync(); err != nil {
		return "", 0, fmt.Errorf("menyinkronkan cadangan pra-reset: %w", err)
	}
	if err := berkas.Close(); err != nil {
		return "", 0, fmt.Errorf("menutup berkas cadangan pra-reset: %w", err)
	}
	// Terbitkan secara atomik: hard link gagal bila nama final
	// sudah ada, jadi cadangan lain tidak pernah tertimpa; berkas
	// sementara dibuang oleh defer.
	if err := os.Link(pathTmp, path); err != nil {
		return "", 0, fmt.Errorf("menerbitkan cadangan pra-reset: %w", err)
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", 0, fmt.Errorf("membaca ukuran cadangan pra-reset: %w", err)
	}
	berhasil = true
	return nama, info.Size(), nil
}

// jalankanReset mengeksekusi penghapusan lingkup yang diminta dalam
// satu transaksi dan mengembalikan hitungan dampaknya. Seluruh tabel
// yang akan di-TRUNCATE dikunci ACCESS EXCLUSIVE di kepala transaksi:
// pada isolasi bawaan READ COMMITTED, tulisan yang commit di celah
// antara SELECT count(*) dan TRUNCATE akan ikut terhapus tanpa
// tercatat — kunci menutup celah itu, jadi angka yang dilaporkan
// adalah angka yang benar-benar dieksekusi transaksi ini. Untuk
// DELETE (sesi dan pengguna non-admin lingkup pabrik) hitungan
// diambil langsung dari RowsAffected pernyataannya. sesiBerjalan
// adalah ID sesi aktor — pada lingkup pabrik sesi itu satu-satunya
// yang dipertahankan supaya operator tidak mengeluarkan dirinya
// sendiri di tengah aksi.
//
// Pada lingkup operasional, transaksi yang sama juga MENOLKAN
// akumulasi yang merujuk riwayat yang baru dihapus (temuan tinjauan
// PR #23): spent anggaran berjalan (anggaran period='total'
// ber-action_on_exceed='block' akan terus memblokir dari pemakaian
// yang riwayatnya sudah tidak ada), cuplikan health/delivery
// terakhir pada providers/webhooks/egress_pool, jejak pemakaian
// terakhir pada api_keys/provider_credentials, serta penghitung
// timeout filter konten. Untuk tabel-tabel itu, hitungan melaporkan
// baris yang akumulasinya dinolkan (bukan dihapus).
func (h *Handlers) jalankanReset(ctx context.Context, lingkup, sesiBerjalan string) (map[string]int64, error) {
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("membuka transaksi reset: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tabel := tabelResetOperasional
	if lingkup == lingkupResetPabrik {
		tabel = tabelResetPabrik
	}
	// Kunci seluruh tabel sasaran TRUNCATE/UPDATE sebelum menghitung
	// apa pun (lihat doc comment fungsi ini). Satu pernyataan untuk
	// semua tabel, dengan tabel induk dikunci dulu (daftarKunciReset):
	// urutan daftar inilah yang mencegah deadlock dengan penulis
	// latar belakang (RecordSuccess/RecordFailure,
	// RecordHealth) — LOCK TABLE mengambil kunci satu per satu
	// mengikuti urutan daftarnya.
	if _, err := tx.Exec(ctx, "LOCK TABLE "+strings.Join(daftarKunciReset(lingkup), ", ")+" IN ACCESS EXCLUSIVE MODE"); err != nil {
		return nil, fmt.Errorf("mengunci tabel reset: %w", err)
	}
	hitungan := make(map[string]int64, len(tabel)+2)
	for _, nama := range tabel {
		var n int64
		// Nama tabel berasal dari daftar tetap di atas — tidak pernah
		// dari masukan pengguna — jadi interpolasi di sini aman.
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM "+nama).Scan(&n); err != nil {
			return nil, fmt.Errorf("menghitung %s: %w", nama, err)
		}
		hitungan[nama] = n
	}

	if lingkup == lingkupResetPabrik {
		if _, err := tx.Exec(ctx, "TRUNCATE "+strings.Join(tabelResetPabrik, ", ")+" RESTART IDENTITY CASCADE"); err != nil {
			return nil, fmt.Errorf("truncate lingkup pabrik: %w", err)
		}
		// Keluarkan semua sesi lain (termasuk admin lain): reset
		// pabrik adalah awal baru, tidak ada yang tetap masuk kecuali
		// operator yang mengeksekusinya. Hitungannya adalah
		// RowsAffected pernyataan ini sendiri — angka persis baris
		// yang terhapus, tanpa kueri hitung terpisah yang bisa
		// menyimpang dari eksekusinya.
		tagSesi, err := tx.Exec(ctx, `DELETE FROM sessions WHERE id <> $1`, sesiBerjalan)
		if err != nil {
			return nil, fmt.Errorf("menghapus sesi lain: %w", err)
		}
		hitungan["sessions"] = tagSesi.RowsAffected()
		// CASCADE skema (sessions.user_id) membersihkan sesi milik
		// pengguna yang terhapus; akun admin tidak disentuh.
		tagPengguna, err := tx.Exec(ctx, `DELETE FROM users WHERE NOT is_admin`)
		if err != nil {
			return nil, fmt.Errorf("menghapus pengguna non-admin: %w", err)
		}
		hitungan["users_non_admin"] = tagPengguna.RowsAffected()
	} else {
		if _, err := tx.Exec(ctx, "TRUNCATE "+strings.Join(tabelResetOperasional, ", ")+" RESTART IDENTITY"); err != nil {
			return nil, fmt.Errorf("truncate lingkup operasional: %w", err)
		}
		// Nolkan akumulasi yang merujuk riwayat terhapus. Predikat
		// WHERE membatasi pada baris yang sungguh berubah, jadi
		// RowsAffected adalah hitungan jujur baris yang dinolkan.
		tag, err := tx.Exec(ctx, `UPDATE budgets
			SET spent_usd = 0, alerted_at = NULL, exceeded_alerted_at = NULL
			WHERE spent_usd <> 0 OR alerted_at IS NOT NULL OR exceeded_alerted_at IS NOT NULL`)
		if err != nil {
			return nil, fmt.Errorf("menolkan akumulasi anggaran: %w", err)
		}
		hitungan["budgets"] = tag.RowsAffected()
		tag, err = tx.Exec(ctx, `UPDATE providers
			SET last_health_status = NULL, last_health_at = NULL, last_latency_ms = NULL, consecutive_failures = 0
			WHERE last_health_status IS NOT NULL OR last_health_at IS NOT NULL OR last_latency_ms IS NOT NULL OR consecutive_failures <> 0`)
		if err != nil {
			return nil, fmt.Errorf("menolkan cuplikan health provider: %w", err)
		}
		hitungan["providers"] = tag.RowsAffected()
		tag, err = tx.Exec(ctx, `UPDATE webhooks
			SET last_delivery_at = NULL, last_delivery_status = NULL, consecutive_failures = 0
			WHERE last_delivery_at IS NOT NULL OR last_delivery_status IS NOT NULL OR consecutive_failures <> 0`)
		if err != nil {
			return nil, fmt.Errorf("menolkan cuplikan delivery webhook: %w", err)
		}
		hitungan["webhooks"] = tag.RowsAffected()
		// Jejak operasional turunan lalu lintas/pemeriksaan pada
		// tabel konfigurasi lain ikut dinolkan (temuan tinjauan
		// PR #23): cuplikan health pool egress, jejak pemakaian
		// terakhir kunci API dan kredensial (auth_failures ikut
		// memengaruhi urutan pemilihan kredensial), serta
		// penghitung timeout evaluasi filter konten. Baris
		// konfigurasinya sendiri tidak disentuh.
		tag, err = tx.Exec(ctx, `UPDATE egress_pool
			SET last_health_status = NULL, last_health_at = NULL, last_latency_ms = NULL
			WHERE last_health_status IS NOT NULL OR last_health_at IS NOT NULL OR last_latency_ms IS NOT NULL`)
		if err != nil {
			return nil, fmt.Errorf("menolkan cuplikan health pool egress: %w", err)
		}
		hitungan["egress_pool"] = tag.RowsAffected()
		tag, err = tx.Exec(ctx, `UPDATE api_keys
			SET last_used_at = NULL, last_used_ip = NULL
			WHERE last_used_at IS NOT NULL OR last_used_ip IS NOT NULL`)
		if err != nil {
			return nil, fmt.Errorf("menolkan jejak pemakaian kunci api: %w", err)
		}
		hitungan["api_keys"] = tag.RowsAffected()
		tag, err = tx.Exec(ctx, `UPDATE provider_credentials
			SET last_used_at = NULL, auth_failures = 0
			WHERE last_used_at IS NOT NULL OR auth_failures <> 0`)
		if err != nil {
			return nil, fmt.Errorf("menolkan jejak kredensial provider: %w", err)
		}
		hitungan["provider_credentials"] = tag.RowsAffected()
		tag, err = tx.Exec(ctx, `UPDATE content_filters
			SET eval_timeout_count = 0, last_timeout_at = NULL
			WHERE eval_timeout_count <> 0 OR last_timeout_at IS NOT NULL`)
		if err != nil {
			return nil, fmt.Errorf("menolkan penghitung timeout filter konten: %w", err)
		}
		hitungan["content_filters"] = tag.RowsAffected()
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit transaksi reset: %w", err)
	}
	return hitungan, nil
}

// hasilInvalidasiTukarData menampung kegagalan bernama dari langkah
// invalidasi sesudah basis data ditukar (reset data / restore).
type hasilInvalidasiTukarData struct {
	ErrBreaker   error
	ErrRateLimit error
	ErrKuota     error
}

// invalidasiSesudahTukarData menjalankan langkah invalidasi pendamping
// penukaran basis data: cache kebijakan di memori + circuit breaker
// (batalkanCacheSesudahReset), penghitung batas laju di Redis, dan —
// bila denganKuota — kunci kuota upstream di Redis. Dipakai bersama
// resetData dan restoreDatabaseSQL (BE-04, issue #49): sebelumnya
// restore hanya menyiram cache respons, jadi salinan pra-restore
// tetap disajikan dari ketiga tempat lain ini sampai TTL atau
// jendelanya berakhir, persis celah yang ditutup reset pada PR #23.
func (h *Handlers) invalidasiSesudahTukarData(ctx context.Context, lingkup string, denganKuota bool) hasilInvalidasiTukarData {
	hasil := hasilInvalidasiTukarData{
		ErrBreaker: h.batalkanCacheSesudahReset(ctx, lingkup),
	}
	hasil.ErrRateLimit = h.bersihkanCounterRateLimitSesudahReset(ctx)
	if denganKuota {
		hasil.ErrKuota = h.bersihkanKunciKuotaSesudahReset(ctx)
	}
	return hasil
}

// batalkanCacheSesudahReset membatalkan salinan kebijakan di memori
// gateway yang sumbernya baru dikosongkan/dinolkan oleh reset.
// Seluruhnya best-effort mengikuti pola invalidate* yang ada:
// kegagalan invalidasi tidak membatalkan reset yang sudah COMMIT —
// instance ini menyegarkan salinannya lewat TTL. Satu-satunya
// kegagalan yang dikembalikan adalah reset circuit breaker: episode
// open yang bertahan akan membantah cuplikan health yang baru
// dinolkan, jadi pemanggil menamainya di peringatan + metadata
// audit (pola B-475, temuan tinjauan PR #23).
func (h *Handlers) batalkanCacheSesudahReset(ctx context.Context, lingkup string) error {
	// Anggaran berubah pada kedua lingkup (terhapus pada pabrik,
	// spent-nya dinolkan pada operasional).
	h.invalidateBudgets()
	// State circuit breaker hidup di Redis, di luar jangkauan
	// transaksi: pada lingkup pabrik provider pemiliknya sudah tidak
	// ada, dan pada lingkup operasional cuplikan health provider baru
	// saja dinolkan — episode open yang bertahan (sampai
	// open_duration-nya habis, maks 1 jam) akan membantah keadaan
	// sesudah-reset itu di jalur inferensi. ResetSemua menghapusnya
	// secara senyap (tanpa event webhook/gauge dari listener).
	var errBreaker error
	if h.breaker != nil {
		errBreaker = h.breaker.ResetSemua(ctx)
	}
	// Cuplikan latensi/ketersediaan di memori (strategi
	// lowest_latency + gauge ketersediaan) diturunkan dari tabel
	// requests yang baru saja dikosongkan: segarkan seketika pada
	// kedua lingkup supaya rute dan metrik tidak membaca angka
	// pra-reset sampai penyegar berkala (1 menit) berjalan (temuan
	// tinjauan PR #23 putaran 9). Best-effort seperti invalidasi
	// lain di fungsi ini: Refresh yang gagal mempertahankan
	// cuplikan lama, dan reset yang sudah commit tidak dibatalkan
	// olehnya — kegagalannya dicatat sebagai peringatan supaya
	// operator punya jejak diagnostik (temuan tinjauan PR #23
	// putaran 10: sebelumnya error Refresh dibuang diam-diam).
	if h.usageIndex != nil {
		if err := h.usageIndex.Refresh(ctx); err != nil {
			h.logger.WarnContext(ctx, "gagal menyegarkan indeks pemakaian sesudah reset data",
				slog.String("scope", lingkup), slog.Any("err", err))
		}
	}
	if lingkup != lingkupResetPabrik {
		return errBreaker
	}
	h.invalidateRules(ctx)
	h.invalidateRateLimits()
	h.invalidateContentFilters()
	if h.priceCache != nil {
		h.priceCache.Invalidate()
	}
	// Peta entri kuota per sesi OAuth: sesi-sesinya baru saja
	// terhapus, jadi seluruh entri dibuang (pola pengambilan kuota
	// membangunnya lagi dari keadaan baru). Pointer state dibaca di
	// bawah kuotaCacheInitMu — membacanya telanjang berlomba dengan
	// inisialisasi malas cacheKuota() di jalur lain (temuan tinjauan
	// PR #23); state yang belum terinisialisasi memang kosong, jadi
	// tidak ada yang perlu dibuang dan tidak dibuat hanya untuk
	// dikosongkan.
	kuotaCacheInitMu.Lock()
	kc := h.kuotaCache
	kuotaCacheInitMu.Unlock()
	if kc != nil {
		kc.kosongkan()
	}
	// Cache adapter Factory menahan transport, pool koneksi, dan
	// bahan kredensial provider yang baru saja dihapus — tanpa
	// pengosongan ini adapter lama tetap melayani entitas yang
	// sudah tidak ada sampai tergeser batas cache (temuan
	// tinjauan PR #23).
	if h.factory != nil {
		h.factory.LupakanCache()
	}
	return errBreaker
}

// bersihkanKunciKuotaSesudahReset menghapus kunci kuota upstream
// di Redis (namespace routex:kuota:*, lihat segmenKunciKuota di
// internal/gateway/kunci_kuota.go) pada lingkup PABRIK: seluruh
// provider pemilik kunci itu baru saja dihapus, jadi kuncinya
// yatim dan hanya menunggu TTL Retry-After-nya sebagai sampah.
//
// Lingkup OPERASIONAL sengaja TIDAK membersihkannya — keputusan
// eksplisit: kunci kuota adalah keadaan upstream (tenggat
// Retry-After yang diberikan provider), bukan riwayat lalu lintas
// milik Route-X; menghapusnya akan membuka jalan bagi lalu lintas
// menabrak masa tenang yang diminta upstream. Kunci itu ber-TTL
// dan pulih sendiri. Redis nil adalah keadaan sah tanpa kunci
// persisten. Kegagalan dikembalikan supaya pemanggil menamainya
// (pola B-475).
func (h *Handlers) bersihkanKunciKuotaSesudahReset(ctx context.Context) error {
	if h.redis == nil {
		return nil
	}
	pola := cache.Key("kuota") + ":*"
	var cursor uint64
	for {
		kunci, berikut, err := h.redis.Scan(ctx, cursor, pola, 100).Result()
		if err != nil {
			return fmt.Errorf("memindai kunci kuota: %w", err)
		}
		if len(kunci) > 0 {
			if err := h.redis.Del(ctx, kunci...).Err(); err != nil {
				return fmt.Errorf("menghapus kunci kuota: %w", err)
			}
		}
		cursor = berikut
		if cursor == 0 {
			return nil
		}
	}
}

// cakupanRateLimitInferensi adalah keenam cakupan pembatas laju
// inferensi (konstanta Scope* di internal/apikey/limiter.go) yang
// penghitung Redis-nya dibersihkan Reset Data.
var cakupanRateLimitInferensi = []string{"apikey", "ip", "global", "user", "provider", "model"}

// bersihkanCounterRateLimitSesudahReset menghapus penghitung batas
// laju inferensi di Redis (namespace routex:rl:*) untuk keenam
// cakupan inferensi, mengikuti pola SCAN+DEL
// bersihkanCounterRateLimitKey. Tanpa ini, reset menyisakan
// penghitung yang membantah hasil resetnya sendiri: pada lingkup
// operasional klien yang sudah mencapai batas harian/bulanan tetap
// menerima 429 sampai jendelanya berakhir (paling lama satu bulan)
// walau riwayat requests-nya sudah dihapus dan spent anggaran
// dinolkan; pada lingkup pabrik penghitung yatim cakupan
// global/ip/user langsung berlaku lagi begitu aturan baru dibuat
// pada cakupan itu (temuan tinjauan PR #23).
//
// Namespace rl dipakai bersama pembatas login (cakupan login_ip
// dan login_email di internal/auth) — keduanya SENGAJA tidak
// disapu: mengosongkannya akan melepas kunci pengaman percobaan
// login yang sedang berjalan. Redis nil adalah keadaan sah tanpa
// penghitung persisten: tidak ada yang dibersihkan, bukan
// kesalahan. Kegagalan dikembalikan supaya pemanggil menamainya
// (pola B-475), bukan hanya mencatatnya di log.
func (h *Handlers) bersihkanCounterRateLimitSesudahReset(ctx context.Context) error {
	if h.redis == nil {
		return nil
	}
	for _, cakupan := range cakupanRateLimitInferensi {
		pola := cache.Key(cache.NamespaceRateLimit, cakupan) + ":*"
		var cursor uint64
		for {
			kunci, berikut, err := h.redis.Scan(ctx, cursor, pola, 100).Result()
			if err != nil {
				return fmt.Errorf("memindai penghitung batas laju %s: %w", cakupan, err)
			}
			if len(kunci) > 0 {
				if err := h.redis.Del(ctx, kunci...).Err(); err != nil {
					return fmt.Errorf("menghapus penghitung batas laju %s: %w", cakupan, err)
				}
			}
			cursor = berikut
			if cursor == 0 {
				break
			}
		}
	}
	return nil
}
