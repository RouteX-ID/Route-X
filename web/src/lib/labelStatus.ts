import { t } from './bahasa/inti';
import type { KunciBahasa } from './bahasa/kamus-id';
// Pemetaan label status bersama (B-955..B-960, Putaran Bersih UI/UX #16;
// diperluas B-988..B-996, Putaran Bersih UI/UX #17).
//
// Satu-satunya sumber terjemahan nilai enum API menjadi label Bahasa
// Indonesia untuk permukaan status: kesehatan provider, status
// pengguna, status pengiriman webhook, status egress, keadaan
// biaya, status pekerjaan latar, aksi anggaran, fallback model, dan
// label peran. Kosakata kesehatan mengikuti label bawaan StatusDot
// (Sehat/Terdegradasi/Terganggu/Nonaktif) agar seluruh permukaan
// menyebut keadaan yang sama dengan kata yang sama.
//
// ATURAN KEJUJURAN (keras): nilai enum yang TIDAK dikenal helper
// dikembalikan apa adanya (nilai mentah). Helper tidak pernah
// mengarang terjemahan dan tidak pernah mengganti nilai tak dikenal
// dengan label umum yang menyembunyikan nilai aslinya — nilai mentah
// yang tampil adalah sinyal jujur bahwa enum itu belum terpetakan.
// Nilai null/undefined/kosong menjadi string kosong (keadaan "tidak
// ada nilai" adalah urusan gerbang tampilan pemanggil, bukan label).
// Satu pengecualian terdokumentasi: labelPeran mengembalikan
// 'Pengguna' untuk peran kosong — fallback kanonis B-996, bukan
// nilai tak dikenal (lihat komentar fungsi itu).

type PetaLabel = Record<string, string>;

// B-988: enum lengkap SystemHealthSection
// ('healthy'|'degraded'|'offline'|'unknown'). 'offline' → 'Luring'
// (padanan baku bahasa Indonesia); 'unknown' → 'Belum Diuji' (label
// yang sudah dipakai UI itu sendiri untuk keadaan belum diuji).
// PR-I2: label kesehatan/pekerjaan/nama pekerjaan/model ikut
// bahasa aktif lewat kamus; peta kini enum -> kunci kamus.
const PETA_KESEHATAN: Record<string, KunciBahasa> = {
  healthy: 'umum.statusSehat',
  degraded: 'umum.statusTerdegradasi',
  unhealthy: 'umum.statusTerganggu',
  disabled: 'umum.statusNonaktif',
  active: 'umum.statusAktif',
  offline: 'umum.statusLuring',
  unknown: 'umum.statusBelumDiuji',
};

// B-988: enum status pekerjaan latar dibuktikan dari backend
// internal/worker/worker.go:179 — "ok", "failed", "running", "idle".
const PETA_STATUS_PEKERJAAN: Record<string, KunciBahasa> = {
  ok: 'umum.pekerjaanBerhasil',
  running: 'umum.pekerjaanBerjalan',
  failed: 'umum.pekerjaanGagal',
  idle: 'umum.pekerjaanSiaga',
};

// B-993: aksi anggaran — kepala label yang sama dengan opsi di
// CreateBudgetDrawer ('Blokir Permintaan (429 …)' /
// 'Peringatan Saja (Catat Log)').
const PETA_AKSI_ANGGARAN: PetaLabel = {
  block: 'Blokir Permintaan',
  warn: 'Peringatan Saja',
};

// B-996: label peran — nilai mentah API dibuktikan dari Users.tsx
// ('Admin'/'User', peran bawaan 'user').
// 'User' ditangani labelPeran lewat kamus (umum.peranPengguna).
const PETA_PERAN: PetaLabel = {
  Admin: 'Admin',
};

const PETA_STATUS_PENGGUNA: PetaLabel = {
  active: 'Aktif',
  disabled: 'Nonaktif',
  locked: 'Terkunci',
};

// Nilai yang benar-benar dikirim API dibuktikan dari konstanta
// backend internal/webhooks/webhooks.go (StatusPending/Delivering/
// Delivered/Failed/Abandoned). 'success' TIDAK termasuk: API tidak
// pernah mengirimnya untuk pengiriman, jadi ia tampil mentah.
const PETA_STATUS_PENGIRIMAN: PetaLabel = {
  pending: 'Menunggu',
  delivering: 'Sedang Dikirim',
  delivered: 'Terkirim',
  failed: 'Gagal',
  abandoned: 'Ditinggalkan',
};

// PR-I4: status egress + keadaan biaya ikut bahasa aktif
// (permukaan egress/permintaan); peta enum -> kunci kamus.
const PETA_STATUS_EGRESS: Record<string, KunciBahasa> = {
  active: 'umum.statusEgressAktif',
  disabled: 'umum.statusEgressNonaktif',
};

const PETA_STATUS_BIAYA: Record<string, KunciBahasa> = {
  UNPRICED: 'umum.statusBiayaBelumAdaHarga',
};

function petakan(peta: PetaLabel, status: string | null | undefined): string {
  if (status == null || status === '') return '';
  return Object.prototype.hasOwnProperty.call(peta, status) ? peta[status] : status;
}

// PR-I2 (tinjauan Blacksmith ronde 1): satu helper kunci kamus;
// hasOwnProperty menjaga nilai seperti "constructor" tampil mentah.
function petakanKunci(peta: Record<string, KunciBahasa>, nilai: string | null | undefined): string {
  if (nilai == null || nilai === '') return '';
  return Object.prototype.hasOwnProperty.call(peta, nilai) ? t(peta[nilai]) : nilai;
}

/** Label kesehatan provider/egress (enum: healthy/degraded/unhealthy/disabled/active/offline/unknown). */
export function labelKesehatan(status: string | null | undefined): string {
  return petakanKunci(PETA_KESEHATAN, status);
}

/** Label status pengguna (enum: active/disabled/locked). */
export function labelStatusPengguna(status: string | null | undefined): string {
  return petakan(PETA_STATUS_PENGGUNA, status);
}

/** Label status pengiriman webhook (enum: pending/delivering/delivered/failed/abandoned). */
export function labelStatusPengiriman(status: string | null | undefined): string {
  return petakan(PETA_STATUS_PENGIRIMAN, status);
}

/** Label status aktif pool egress (enum: active/disabled). */
export function labelStatusEgress(status: string | null | undefined): string {
  return petakanKunci(PETA_STATUS_EGRESS, status);
}

/** Label keadaan biaya (enum: UNPRICED = belum ada harga berlaku). */
export function labelStatusBiaya(status: string | null | undefined): string {
  return petakanKunci(PETA_STATUS_BIAYA, status);
}

/** Label status pekerjaan latar (enum backend: ok/running/failed/idle). */
export function labelStatusPekerjaan(status: string | null | undefined): string {
  return petakanKunci(PETA_STATUS_PEKERJAAN, status);
}

/** Label aksi anggaran (enum: block/warn). */
export function labelAksiAnggaran(aksi: string | null | undefined): string {
  return petakan(PETA_AKSI_ANGGARAN, aksi);
}

/** Fallback model tak tercatat (B-990): nama model apa adanya bila
 *  ada, 'Tidak diketahui' bila kosong — satu fallback kanonis untuk
 *  keempat permukaan kembar (LiveRequestsFeed, RequestCardMobile,
 *  RequestTableRow). */
export function labelModel(model: string | null | undefined): string {
  return model || t('umum.modelTidakDiketahui');
}

// Q-07 (Putaran Polesan #2): nama pekerjaan latar dibuktikan dari
// backend — Name() tiap job di internal/worker/*.go (9) + JobName di
// cmd/ai-gateway/main.go (2) = 11 job terdaftar workerSup.Register.
// Nama internal/API TIDAK berubah; peta ini hanya label tampil kartu
// pekerja Observabilitas. B-1612: tiga nama terakhir
// (provider_health_checker, usage_rollup_scheduler, retention_cleaner)
// terlewat dari sensus awal yang mengklaim "(6) Name()" — kini lengkap
// 11 dan dikunci uji sensus polesan-batch-b1612.spec.tsx.
const PETA_NAMA_PEKERJAAN: Record<string, KunciBahasa> = {
  partition_maintainer: 'umum.namaPekerjaanPartisi',
  budget_period_resetter: 'umum.namaPekerjaanResetAnggaran',
  budget_announcer: 'umum.namaPekerjaanPengumumAnggaran',
  webhook_delivery_worker: 'umum.namaPekerjaanPengirimanWebhook',
  oauth_token_refresher: 'umum.namaPekerjaanPenyegarOauth',
  session_cleanup: 'umum.namaPekerjaanPembersihSesi',
  ban_expired_purge: 'umum.namaPekerjaanPembersihLarangan',
  response_cache_rekonsiliasi: 'umum.namaPekerjaanRekonsiliasiCache',
  provider_health_checker: 'umum.namaPekerjaanKesehatanPenyedia',
  usage_rollup_scheduler: 'umum.namaPekerjaanRekapPenggunaan',
  retention_cleaner: 'umum.namaPekerjaanPembersihRetensi',
};

// Q-10 (Putaran Polesan #2): kosakata aksi audit dibuktikan dari
// konstanta internal/database/repo/identity/audit.go (aksi bertitik)
// + pasangan (aksi, sumber daya) seluruh pemanggilan writeAudit di
// internal/admin (kata kerja polos). Nilai mentah adalah kunci
// filter persis halaman Log Audit — peta ini HANYA label tampil,
// filter/API tidak berubah.
const PETA_AKSI_AUDIT: PetaLabel = {
  'auth.login': 'Masuk',
  'auth.logout': 'Keluar',
  'auth.login_failed': 'Masuk Gagal',
  'auth.password_change': 'Ganti Kata Sandi',
  'auth.password_change_failed': 'Ganti Kata Sandi Gagal',
  'provider.create': 'Buat Penyedia',
  'provider.update': 'Ubah Penyedia',
  'provider.delete': 'Hapus Penyedia',
  'api_key.create': 'Buat Kunci API',
  'api_key.rotate': 'Rotasi Kunci API',
  'api_key.revoke': 'Cabut Kunci API',
  'routing.update': 'Ubah Perutean',
  'setting.update': 'Ubah Setelan',
  create: 'Buat',
  update: 'Ubah',
  delete: 'Hapus',
  put: 'Simpan',
  toggle: 'Alihkan Status',
  reset: 'Setel Ulang',
  rotate: 'Rotasi',
  revoke: 'Cabut',
  revoke_all_sessions: 'Cabut Semua Sesi',
  revoke_sessions: 'Cabut Sesi',
  export: 'Ekspor',
  restore: 'Pulihkan',
  reset_data: 'Reset Data',
  flush: 'Bersihkan',
  lift: 'Cabut Larangan',
  unlock: 'Buka Kunci',
  probe: 'Uji',
  test: 'Uji',
  test_ping: 'Uji Ping',
  // B-1702: uji kirim dari draf preset tujuan webhook (PR #27,
  // writeAudit "test_draft" di internal/admin/automation.go) —
  // satu-satunya aksi audit backend yang belum terpetakan (sensus
  // 29 Nov 2026, dikoreksi ronde 1 Neon PR #33: 52 aksi Go — 39
  // literal writeAudit* di internal/ + 13 konstanta Action* di
  // identity/audit.go — vs 51 entri peta sebelum penambahan ini).
  // Pola korpus: test → 'Uji', test_ping → 'Uji Ping'.
  test_draft: 'Uji Draf',
  trigger_job: 'Jalankan Pekerjaan',
  force_reset_password: 'Paksa Setel Ulang Kata Sandi',
  set_allowed: 'Atur Izin Model',
  set_pricing: 'Atur Harga',
  set_providers: 'Atur Penyedia',
  add_alias: 'Tambah Alias',
  remove_alias: 'Hapus Alias',
  attach_provider: 'Pasang Penyedia',
  detach_provider: 'Lepas Penyedia',
  add_provider_model: 'Tambah Model Penyedia',
  configure: 'Konfigurasi',
  connect_oauth: 'Hubungkan OAuth',
  delete_oauth_session: 'Hapus Sesi OAuth',
  refresh_oauth_session: 'Segarkan Sesi OAuth',
  toggle_oauth_session: 'Alihkan Sesi OAuth',
  provision: 'Provisi',
  sync_models: 'Sinkronkan Model',
  update_credential_strategy: 'Ubah Strategi Kredensial',
  update_egress_pool: 'Ubah Pool Egress',
};

// Q-10: jenis sumber daya audit dibuktikan dari pasangan writeAudit
// yang sama + konstanta Resource* di identity/audit.go.
const PETA_SUMBER_DAYA_AUDIT: PetaLabel = {
  user: 'Pengguna',
  role: 'Peran',
  session: 'Sesi',
  provider: 'Penyedia',
  provider_model: 'Model Penyedia',
  model: 'Model',
  credential: 'Kredensial',
  api_key: 'Kunci API',
  routing: 'Perutean',
  routing_rule: 'Aturan Perutean',
  setting: 'Setelan',
  egress_pool: 'Pool Egress',
  egress_pool_cloudflare: 'Pool Egress Cloudflare',
  egress_pool_deno: 'Pool Egress Deno',
  budget: 'Anggaran',
  rate_limit: 'Batas Laju',
  webhook: 'Webhook',
  ban: 'Larangan',
  content_filter: 'Filter Konten',
  cli_tool: 'Peralatan CLI',
  system_domain: 'Domain Sistem',
  system_job: 'Pekerjaan Sistem',
  database: 'Basis Data',
  database_backup: 'Cadangan Basis Data',
  response_cache: 'Cache Respons',
  circuit_breaker: 'Pemutus Sirkuit',
};

/** Label tampil nama pekerjaan latar (Q-07; nama tak dikenal tampil mentah). */
export function labelNamaPekerjaan(nama: string | null | undefined): string {
  return petakanKunci(PETA_NAMA_PEKERJAAN, nama);
}

/** Label tampil aksi Log Audit (Q-10; aksi tak dikenal tampil mentah). */
export function labelAksiAudit(aksi: string | null | undefined): string {
  return petakan(PETA_AKSI_AUDIT, aksi);
}

/** Label tampil jenis sumber daya Log Audit (Q-10; jenis tak dikenal tampil mentah). */
export function labelSumberDayaAudit(jenis: string | null | undefined): string {
  return petakan(PETA_SUMBER_DAYA_AUDIT, jenis);
}

/** Label peran pengguna (B-996: nilai API 'Admin'/'User').
// Fallback kanonis saat roles kosong adalah 'Pengguna': peran
// bawaan pembuatan pengguna adalah 'user' (Users.tsx:60) dan
// is_admin=false berarti pengguna biasa — fallback 'Admin' lama di
// Header adalah klaim hak yang salah. Pengecualian terdokumentasi
// atas aturan kejujuran (kosong → ''): kekosongan di sini BUKAN
// nilai tak dikenal, melainkan keadaan "tanpa peran tercatat" yang
// sudah diputuskan kanonisnya. Nilai peran tak dikenal tetap tampil
// mentah apa adanya. */
export function labelPeran(peran: string | null | undefined): string {
  // PR-I1: lencana peran di kerangka ikut bahasa aktif.
  if (peran == null || peran === '' || peran === 'User')
    return t('umum.peranPengguna');
  return PETA_PERAN[peran] ?? peran;
}
