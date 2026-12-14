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
const PETA_AKSI_ANGGARAN: Record<string, KunciBahasa> = {
  block: 'umum.aksiAnggaranBlokir',
  warn: 'umum.aksiAnggaranPeringatan',
};

// B-996: label peran — nilai mentah API dibuktikan dari Users.tsx
// ('Admin'/'User', peran bawaan 'user').
// 'User' ditangani labelPeran lewat kamus (umum.peranPengguna).
const PETA_PERAN: PetaLabel = {
  Admin: 'Admin',
};

const PETA_STATUS_PENGGUNA: Record<string, KunciBahasa> = {
  active: 'umum.statusPenggunaAktif',
  disabled: 'umum.statusPenggunaNonaktif',
  locked: 'umum.statusPenggunaTerkunci',
};

// Nilai yang benar-benar dikirim API dibuktikan dari konstanta
// backend internal/webhooks/webhooks.go (StatusPending/Delivering/
// Delivered/Failed/Abandoned). 'success' TIDAK termasuk: API tidak
// pernah mengirimnya untuk pengiriman, jadi ia tampil mentah.
const PETA_STATUS_PENGIRIMAN: Record<string, KunciBahasa> = {
  pending: 'umum.statusPengirimanMenunggu',
  delivering: 'umum.statusPengirimanSedangDikirim',
  delivered: 'umum.statusPengirimanTerkirim',
  failed: 'umum.statusPengirimanGagal',
  abandoned: 'umum.statusPengirimanDitinggalkan',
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
  return petakanKunci(PETA_STATUS_PENGGUNA, status);
}

/** Label status pengiriman webhook (enum: pending/delivering/delivered/failed/abandoned). */
export function labelStatusPengiriman(status: string | null | undefined): string {
  return petakanKunci(PETA_STATUS_PENGIRIMAN, status);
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
  return petakanKunci(PETA_AKSI_ANGGARAN, aksi);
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
const PETA_AKSI_AUDIT: Record<string, KunciBahasa> = {
  'auth.login': 'umum.aksiAuditMasuk',
  'auth.logout': 'umum.aksiAuditKeluar',
  'auth.login_failed': 'umum.aksiAuditMasukGagal',
  'auth.password_change': 'umum.aksiAuditGantiKataSandi',
  'auth.password_change_failed': 'umum.aksiAuditGantiKataSandiGagal',
  'provider.create': 'umum.aksiAuditBuatPenyedia',
  'provider.update': 'umum.aksiAuditUbahPenyedia',
  'provider.delete': 'umum.aksiAuditHapusPenyedia',
  'api_key.create': 'umum.aksiAuditBuatKunciApi',
  'api_key.rotate': 'umum.aksiAuditRotasiKunciApi',
  'api_key.revoke': 'umum.aksiAuditCabutKunciApi',
  'routing.update': 'umum.aksiAuditUbahPerutean',
  'setting.update': 'umum.aksiAuditUbahSetelan',
  create: 'umum.aksiAuditBuat',
  update: 'umum.aksiAuditUbah',
  delete: 'umum.aksiAuditHapus',
  put: 'umum.aksiAuditSimpan',
  toggle: 'umum.aksiAuditAlihkanStatus',
  reset: 'umum.aksiAuditSetelUlang',
  rotate: 'umum.aksiAuditRotasi',
  revoke: 'umum.aksiAuditCabut',
  revoke_all_sessions: 'umum.aksiAuditCabutSemuaSesi',
  revoke_sessions: 'umum.aksiAuditCabutSesi',
  export: 'umum.aksiAuditEkspor',
  restore: 'umum.aksiAuditPulihkan',
  reset_data: 'umum.aksiAuditResetData',
  flush: 'umum.aksiAuditBersihkan',
  lift: 'umum.aksiAuditCabutLarangan',
  unlock: 'umum.aksiAuditBukaKunci',
  probe: 'umum.aksiAuditUjiProbe',
  test: 'umum.aksiAuditUji',
  test_ping: 'umum.aksiAuditUjiPing',
  // B-1702: uji kirim dari draf preset tujuan webhook (PR #27,
  // writeAudit "test_draft" di internal/admin/automation.go) —
  // satu-satunya aksi audit backend yang belum terpetakan (sensus
  // 29 Nov 2026, dikoreksi ronde 1 Neon PR #33: 52 aksi Go — 39
  // literal writeAudit* di internal/ + 13 konstanta Action* di
  // identity/audit.go — vs 51 entri peta sebelum penambahan ini).
  // Pola korpus: test → 'Uji', test_ping → 'Uji Ping'.
  test_draft: 'umum.aksiAuditUjiDraf',
  trigger_job: 'umum.aksiAuditJalankanPekerjaan',
  force_reset_password: 'umum.aksiAuditPaksaSetelUlangKataSandi',
  set_allowed: 'umum.aksiAuditAturIzinModel',
  set_pricing: 'umum.aksiAuditAturHarga',
  set_providers: 'umum.aksiAuditAturPenyedia',
  add_alias: 'umum.aksiAuditTambahAlias',
  remove_alias: 'umum.aksiAuditHapusAlias',
  attach_provider: 'umum.aksiAuditPasangPenyedia',
  detach_provider: 'umum.aksiAuditLepasPenyedia',
  add_provider_model: 'umum.aksiAuditTambahModelPenyedia',
  configure: 'umum.aksiAuditKonfigurasi',
  connect_oauth: 'umum.aksiAuditHubungkanOauth',
  delete_oauth_session: 'umum.aksiAuditHapusSesiOauth',
  refresh_oauth_session: 'umum.aksiAuditSegarkanSesiOauth',
  toggle_oauth_session: 'umum.aksiAuditAlihkanSesiOauth',
  provision: 'umum.aksiAuditProvisi',
  sync_models: 'umum.aksiAuditSinkronkanModel',
  update_credential_strategy: 'umum.aksiAuditUbahStrategiKredensial',
  update_egress_pool: 'umum.aksiAuditUbahPoolEgress',
};

// Q-10: jenis sumber daya audit dibuktikan dari pasangan writeAudit
// yang sama + konstanta Resource* di identity/audit.go.
const PETA_SUMBER_DAYA_AUDIT: Record<string, KunciBahasa> = {
  user: 'umum.sumberDayaAuditPengguna',
  role: 'umum.sumberDayaAuditPeran',
  session: 'umum.sumberDayaAuditSesi',
  provider: 'umum.sumberDayaAuditPenyedia',
  provider_model: 'umum.sumberDayaAuditModelPenyedia',
  model: 'umum.sumberDayaAuditModel',
  credential: 'umum.sumberDayaAuditKredensial',
  api_key: 'umum.sumberDayaAuditKunciApi',
  routing: 'umum.sumberDayaAuditPerutean',
  routing_rule: 'umum.sumberDayaAuditAturanPerutean',
  setting: 'umum.sumberDayaAuditSetelan',
  egress_pool: 'umum.sumberDayaAuditPoolEgress',
  egress_pool_cloudflare: 'umum.sumberDayaAuditPoolEgressCloudflare',
  egress_pool_deno: 'umum.sumberDayaAuditPoolEgressDeno',
  budget: 'umum.sumberDayaAuditAnggaran',
  rate_limit: 'umum.sumberDayaAuditBatasLaju',
  webhook: 'umum.sumberDayaAuditWebhook',
  ban: 'umum.sumberDayaAuditLarangan',
  content_filter: 'umum.sumberDayaAuditFilterKonten',
  cli_tool: 'umum.sumberDayaAuditPeralatanCli',
  system_domain: 'umum.sumberDayaAuditDomainSistem',
  system_job: 'umum.sumberDayaAuditPekerjaanSistem',
  database: 'umum.sumberDayaAuditBasisData',
  database_backup: 'umum.sumberDayaAuditCadanganBasisData',
  response_cache: 'umum.sumberDayaAuditCacheRespons',
  circuit_breaker: 'umum.sumberDayaAuditPemutusSirkuit',
};

/** Label tampil nama pekerjaan latar (Q-07; nama tak dikenal tampil mentah). */
export function labelNamaPekerjaan(nama: string | null | undefined): string {
  return petakanKunci(PETA_NAMA_PEKERJAAN, nama);
}

/** Label tampil aksi Log Audit (Q-10; aksi tak dikenal tampil mentah). */
export function labelAksiAudit(aksi: string | null | undefined): string {
  return petakanKunci(PETA_AKSI_AUDIT, aksi);
}

/** Label tampil jenis sumber daya Log Audit (Q-10; jenis tak dikenal tampil mentah). */
export function labelSumberDayaAudit(jenis: string | null | undefined): string {
  return petakanKunci(PETA_SUMBER_DAYA_AUDIT, jenis);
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
