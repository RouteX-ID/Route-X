import type {
  BackgroundJob,
  CircuitBreakerStatus,
  Diagnostics,
  ResponseCacheStats,
} from '../../types';
import type { NilaiInterpolasi } from '../../lib/bahasa/inti';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { APP_VERSION } from '../../lib/version';

// Logika murni daftar periksa Uji Langsung (Refaktor UI/UX Des 2026):
// dulu tertanam di SystemHealthSection 748 baris bersama render,
// muat data, dan picu pekerja. Dipisah ke modul tanpa React agar
// halaman Kesehatan Sistem, strip KPI-nya, dan panel Pemeriksaan
// membaca SATU penilaian yang sama — strip ringkasan tidak boleh
// menghitung ulang kesehatan dengan aturan yang berbeda dari baris
// yang dirender di bawahnya (pelajaran B-226).

export type StatusPemeriksaan = 'healthy' | 'degraded' | 'offline' | 'unknown';

type IdPemeriksaan =
  | 'core-engine'
  | 'response-cache'
  | 'db-pool'
  | 'circuit-breakers'
  | 'supervisor-workers';

// PR-I2: nama/kategori/detail disimpan sebagai kunci kamus (+nilai
// interpolasi) agar saklar bahasa mengubah daftar periksa yang sudah
// terisi hasil uji, bukan hanya render berikutnya.
export interface ItemPemeriksaan {
  id: IdPemeriksaan;
  nameKunci: KunciBahasa;
  categoryKunci: KunciBahasa;
  status: StatusPemeriksaan;
  latencyMs?: number;
  detailsKunci: KunciBahasa;
  detailsNilai?: NilaiInterpolasi;
  detailsJamak?: { satu: KunciBahasa; lain: KunciBahasa; jumlah: number };
}

// Keadaan awal: kelima pemeriksaan BELUM DIUJI. Versi lama pernah
// menginisialisasi semuanya 'healthy' dengan latensi karangan —
// halaman diagnostik yang menampilkan kesehatan karangan lebih buruk
// daripada halaman kosong.
export const PEMERIKSAAN_AWAL: ItemPemeriksaan[] = [
  { id: 'core-engine', nameKunci: 'observabilitas.cekIntiNama', categoryKunci: 'observabilitas.cekIntiKategori', status: 'unknown', detailsKunci: 'observabilitas.belumDiujiDetail' },
  { id: 'response-cache', nameKunci: 'observabilitas.cekCacheNama', categoryKunci: 'observabilitas.cekCacheKategori', status: 'unknown', detailsKunci: 'observabilitas.belumDiujiDetail' },
  { id: 'db-pool', nameKunci: 'observabilitas.cekDbNama', categoryKunci: 'observabilitas.cekDbKategori', status: 'unknown', detailsKunci: 'observabilitas.belumDiujiDetail' },
  { id: 'circuit-breakers', nameKunci: 'observabilitas.cekBreakerNama', categoryKunci: 'observabilitas.cekBreakerKategori', status: 'unknown', detailsKunci: 'observabilitas.belumDiujiDetail' },
  { id: 'supervisor-workers', nameKunci: 'observabilitas.cekSupervisorNama', categoryKunci: 'observabilitas.cekSupervisorKategori', status: 'unknown', detailsKunci: 'observabilitas.belumDiujiDetail' },
];

export interface MasukanPemeriksaan {
  // Round-trip uji yang terukur (ms) — satu-satunya angka latensi
  // nyata; latensi per komponen TIDAK dikarang dari pecahan durasi.
  durasiMs: number;
  diag: Diagnostics;
  // null = sumber segar gagal (ditangkap ke null oleh pemanggil).
  health: { providers?: Array<{ status?: string }> } | null;
  cache: ResponseCacheStats | null;
  jobs: BackgroundJob[] | null;
  breakers: CircuitBreakerStatus[] | null;
}

// Penilaian hasil riil (audit F7, B-226, B-613, B-614, FE-15):
// - DB sehat hanya bila blok db_pool benar-benar ada dan pool
//   terkonfigurasi (versi lama memakai `total_conns >= 0` yang selalu
//   benar).
// - Statistik cache yang gagal dimuat = tidak diketahui, bukan sehat.
// - Status supervisor diturunkan dari status job nyata.
export function nilaiPemeriksaan(m: MasukanPemeriksaan): ItemPemeriksaan[] {
  const { durasiMs, diag, health, cache, jobs } = m;
  const isDbOk = !!diag.db_pool && (diag.db_pool.max_conns ?? 0) > 0;
  const cacheTersedia = cache !== null;
  const isCacheOk = cache?.enabled ?? false;
  const healthTersedia = health !== null && Array.isArray(health?.providers);
  // FE-15 (issue #49): provider degraded/unknown ikut dihitung tidak
  // siap (daftar health hanya memuat provider aktif); versi lama
  // hanya menangkap 'unhealthy' sehingga baris pemutus sirkuit
  // melapor SEHAT di tengah degradasi.
  const hasUnhealthyProviders = healthTersedia
    ? (health?.providers ?? []).some((p) => p.status !== 'healthy')
    : false;
  // FE-15 (temuan Neon ronde 2 PR #53): respons berbentuk tak
  // terduga (items null / bukan array) menurunkan baris ke unknown,
  // bukan melempar TypeError yang menjatuhkan seluruh checklist.
  const daftarBreaker = Array.isArray(m.breakers) ? m.breakers : null;
  const breakerTerbuka = daftarBreaker ? daftarBreaker.filter((b) => b.state === 'open').length : 0;
  // Temuan Codex: state 'unknown' (Redis gagal dibaca) bukan bukti sehat.
  const breakerTakDiketahui = daftarBreaker
    ? daftarBreaker.filter((b) => b.state === 'unknown').length
    : 0;
  // Ronde 1 Neon PR #53: half_open adalah keadaan abnormal (sejajar
  // CircuitBreakersPanel), bukan bukti sehat.
  const breakerSetengahTerbuka = daftarBreaker
    ? daftarBreaker.filter((b) => b.state === 'half_open').length
    : 0;
  const breakerTersedia = daftarBreaker !== null;
  const jobGagal = jobs ? jobs.filter((j) => j.last_status === 'failed').length : 0;
  // B-613: sehat hanya bila ≥1 job PERNAH berjalan dan tidak ada yang
  // gagal. B-614: daftar kosong yang sukses berarti "tidak ada worker
  // terdaftar", bukan "data tidak tersedia" (yang hanya sah bila
  // fetch jobs gagal → null).
  const adaJobPernahJalan = jobs ? jobs.some((j) => !!j.last_run_at) : false;

  return [
    {
      id: 'core-engine',
      nameKunci: 'observabilitas.cekIntiNama',
      categoryKunci: 'observabilitas.cekIntiKategori',
      // Sehat karena endpoint diagnostik benar-benar menjawab.
      status: 'healthy',
      latencyMs: durasiMs,
      detailsKunci: 'observabilitas.gatewayAktifDetail',
      detailsNilai: { versi: diag.version || APP_VERSION, jumlah: diag.num_goroutine },
    },
    {
      id: 'response-cache',
      nameKunci: 'observabilitas.cekCacheNama',
      categoryKunci: 'observabilitas.cekCacheKategori',
      status: !cacheTersedia ? 'unknown' : isCacheOk ? 'healthy' : 'degraded',
      detailsKunci: !cacheTersedia
        ? 'observabilitas.statistikCacheTidakTersediaBesar'
        : isCacheOk
          ? 'observabilitas.entriAktifLain'
          : 'observabilitas.cacheDinonaktifkan',
      detailsJamak:
        cacheTersedia && isCacheOk
          ? { satu: 'observabilitas.entriAktifSatu', lain: 'observabilitas.entriAktifLain', jumlah: cache?.total_entries ?? 0 }
          : undefined,
    },
    {
      id: 'db-pool',
      nameKunci: 'observabilitas.cekDbNama',
      categoryKunci: 'observabilitas.cekDbKategori',
      status: isDbOk ? 'healthy' : 'offline',
      detailsKunci: isDbOk ? 'observabilitas.koneksiAktif' : 'observabilitas.blokDbPool',
      detailsNilai: isDbOk
        ? { terpakai: diag.db_pool?.acquired_conns ?? 0, maks: diag.db_pool?.max_conns ?? 0 }
        : undefined,
    },
    {
      id: 'circuit-breakers',
      nameKunci: 'observabilitas.cekBreakerNama',
      categoryKunci: 'observabilitas.cekBreakerKategori',
      // FE-15 + ronde 1 Neon PR #53: (1) bukti masalah terukur selalu
      // menang → degraded; (2) data hilang dari SALAH SATU sumber saja
      // sudah cukup untuk unknown; (3) baru healthy.
      status:
        breakerTerbuka > 0 || breakerSetengahTerbuka > 0 || hasUnhealthyProviders
          ? 'degraded'
          : !healthTersedia || !breakerTersedia || breakerTakDiketahui > 0
            ? 'unknown'
            : 'healthy',
      detailsKunci:
        breakerTerbuka > 0
          ? 'observabilitas.breakerTerbukaLain'
          : breakerSetengahTerbuka > 0
            ? 'observabilitas.breakerSetengahLain'
            : hasUnhealthyProviders
              ? 'observabilitas.penyediaTidakSehat'
              : !breakerTersedia
                ? 'observabilitas.dataBreakerTidakTersedia'
                : !healthTersedia
                  ? 'observabilitas.dataKesehatanTidakTersedia'
                  : breakerTakDiketahui > 0
                    ? 'observabilitas.breakerTakDiketahuiLain'
                    : 'observabilitas.semuaPenyediaSiaga',
      detailsJamak:
        breakerTerbuka > 0
          ? { satu: 'observabilitas.breakerTerbukaSatu', lain: 'observabilitas.breakerTerbukaLain', jumlah: breakerTerbuka }
          : breakerSetengahTerbuka > 0
            ? { satu: 'observabilitas.breakerSetengahSatu', lain: 'observabilitas.breakerSetengahLain', jumlah: breakerSetengahTerbuka }
            : !hasUnhealthyProviders && breakerTersedia && healthTersedia && breakerTakDiketahui > 0
              ? { satu: 'observabilitas.breakerTakDiketahuiSatu', lain: 'observabilitas.breakerTakDiketahuiLain', jumlah: breakerTakDiketahui }
              : undefined,
    },
    {
      id: 'supervisor-workers',
      nameKunci: 'observabilitas.cekSupervisorNama',
      categoryKunci: 'observabilitas.cekSupervisorKategori',
      status:
        !jobs || jobs.length === 0
          ? 'unknown'
          : jobGagal > 0
            ? 'degraded'
            : !adaJobPernahJalan
              ? 'unknown'
              : 'healthy',
      detailsKunci: !jobs
        ? 'observabilitas.dataWorkerTidakTersedia'
        : jobs.length === 0
          ? 'observabilitas.tidakAdaWorker'
          : jobGagal > 0
            ? 'observabilitas.workerGagal'
            : !adaJobPernahJalan
              ? 'observabilitas.workerBelumJalanLain'
              : 'observabilitas.workerAktifLain',
      detailsNilai: jobs && jobGagal > 0 ? { gagal: jobGagal, total: jobs.length } : undefined,
      detailsJamak:
        jobs && jobs.length > 0 && jobGagal === 0
          ? !adaJobPernahJalan
            ? { satu: 'observabilitas.workerBelumJalanSatu', lain: 'observabilitas.workerBelumJalanLain', jumlah: jobs.length }
            : { satu: 'observabilitas.workerAktifSatu', lain: 'observabilitas.workerAktifLain', jumlah: jobs.length }
          : undefined,
    },
  ];
}

// B-637: uji yang GAGAL (diagnostics reject) menurunkan seluruh baris
// ke unknown — hasil uji sebelumnya tidak lagi disajikan sebagai
// keadaan kini.
export function pemeriksaanSesudahUjiGagal(sebelumnya: ItemPemeriksaan[]): ItemPemeriksaan[] {
  return sebelumnya.map((c) => ({
    ...c,
    status: 'unknown' as const,
    latencyMs: undefined,
    detailsKunci: 'observabilitas.ujiGagalDetail' as const,
    detailsNilai: undefined,
    detailsJamak: undefined,
  }));
}

// Ringkasan satu kata untuk lencana panel dan sel KPI "Status
// Keseluruhan". Urutan prioritas B-637/B-1630: uji terakhir gagal >
// ada luring > ada degradasi > semua sehat; sisanya dibedakan jujur
// antara BELUM DIUJI (belum ada uji sama sekali) dan SEBAGIAN tak
// diketahui (uji berjalan tetapi sebagian sumber tidak terukur) —
// versi lama menyebut keduanya "BELUM DIUJI" padahal uji sudah lewat.
export type RingkasanPemeriksaan =
  | 'ujiGagal'
  | 'luring'
  | 'terdegradasi'
  | 'sehat'
  | 'sebagian'
  | 'belumDiuji';

export function ringkasanPemeriksaan(
  checks: ItemPemeriksaan[],
  opsi: { ujiGagal: boolean; sudahDiuji: boolean },
): RingkasanPemeriksaan {
  if (opsi.ujiGagal) return 'ujiGagal';
  if (checks.some((c) => c.status === 'offline')) return 'luring';
  if (checks.some((c) => c.status === 'degraded')) return 'terdegradasi';
  if (checks.length > 0 && checks.every((c) => c.status === 'healthy')) return 'sehat';
  return opsi.sudahDiuji ? 'sebagian' : 'belumDiuji';
}
