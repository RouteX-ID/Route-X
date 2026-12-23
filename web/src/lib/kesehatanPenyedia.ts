import { useSyncExternalStore } from 'react';
import type { Provider } from '../types';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
} from './identitasSesi';
import { urutanPermintaanPoolBerikutnya } from './daftarPool';

// Ronde 13 temuan 5: penanda kesehatan belum
// terverifikasi per sesi login + penyedia, tingkat
// MODUL (bukan state instance halaman — remount tidak
// menghilangkannya). Probe konfigurasi lama yang
// selesai sesudah URL/jenis berubah menulis status +
// latensi konfigurasi lama ke server; refetch lalu
// mengembalikan URL baru bersama status lama itu.
// Selama penanda aktif, semua konsumen (kartu, drawer,
// KPI Penyedia, Dasbor, matriks kesehatan) menampilkan
// unknown tanpa latensi, bukan sehat konfigurasi baru.
// Penanda bersih hanya oleh probe baru yang selesai di
// instance terpasang dengan generasi konfigurasi tak
// berubah (pengukuran yang cocok konfigurasi kini),
// atau saat penyedia dihapus.
const penandaPerKunci = new Set<string>();
const pendengar = new Set<() => void>();
let versiPenanda = 0;
let versiPengukuran = 0;

const kunciPenanda = (sesi: string | null, providerId: string) =>
  JSON.stringify([sesi, providerId]);

let kedalamanBatch = 0;
let batchPenanda = false;
let batchPengukuran = false;
const umumkan = (penanda = true, pengukuran = false) => {
  if (kedalamanBatch > 0) {
    batchPenanda ||= penanda;
    batchPengukuran ||= pengukuran;
    return;
  }
  if (penanda) versiPenanda += 1;
  if (pengukuran) versiPengukuran += 1;
  for (const fn of [...pendengar]) fn();
};
// Ronde 19 temuan 11: satu daftar = satu publikasi.
export function denganBatchKesehatan(fn: () => void): void {
  kedalamanBatch += 1;
  try {
    fn();
  } finally {
    kedalamanBatch -= 1;
    if (kedalamanBatch === 0 && (batchPenanda || batchPengukuran)) {
      const p = batchPenanda;
      const u = batchPengukuran;
      batchPenanda = false;
      batchPengukuran = false;
      umumkan(p, u);
    }
  }
}
const umumkanPengukuran = () => umumkan(false, true);

export function tandaiKesehatanBelumTerverifikasi(
  sesi: string | null,
  providerId: string,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  if (penandaPerKunci.has(kunci)) return;
  penandaPerKunci.add(kunci);
  umumkan();
}

// Ronde 14 temuan 3+4: generasi konfigurasi kesehatan
// tingkat modul per sesi+penyedia. Mutasi terkonfirmasi/
// ambigu yang memengaruhi pengukuran menaikkannya dan
// memasang penanda unknown — termasuk saat tidak ada
// halaman Penyedia terpasang (penerbit mutasi yang
// mencatat, bukan instance halaman) dan termasuk
// perubahan yang tiba sesudah probe lama selesai.
const generasiPerKunci = new Map<string, number>();
const epochResetPerSesi = new Map<string, number>();

export function generasiKesehatan(
  sesi: string | null,
  providerId: string,
): number {
  return (
    (epochResetPerSesi.get(JSON.stringify(sesi)) ?? 0) * 1_000_000 +
    (generasiPerKunci.get(kunciPenanda(sesi, providerId)) ?? 0)
  );
}

export function epochResetKesehatan(sesi: string | null): number {
  return epochResetPerSesi.get(JSON.stringify(sesi)) ?? 0;
}

export function catatPerubahanKonfigurasiKesehatan(
  sesi: string | null,
  providerId: string,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  generasiPerKunci.set(kunci, (generasiPerKunci.get(kunci) ?? 0) + 1);
  pengukuranPerKunci.delete(kunci);
  penandaPerKunci.add(kunci);
  umumkan(true, true);
}

// Ronde 15 temuan 4: sidik field pengukuran per
// sesi+penyedia — payload lengkap bernilai sama tidak
// menaikkan generasi; pelepasan pool ke Direct
// (egress_pool_id hadir bernilai kosong) terdeteksi.
export interface FieldPengukuranKesehatan {
  base_url?: string;
  kind?: string;
  egress_pool_id?: string | null;
  credential_strategy?: string;
  system_as_user?: boolean;
  dialek?: string;
}
const sidikPerKunci = new Map<string, Record<string, string>>();
const FIELD_PENGUKURAN = [
  'base_url', 'kind', 'egress_pool_id',
  'credential_strategy', 'system_as_user', 'dialek',
] as const;

// Versi definisi pool + versi yang sudah diterapkan ke
// tiap penyedia. Catatan diterapkan mencegah invalidasi
// ganda, tetapi perubahan pool yang terjadi sebelum
// dependensi penyedia diketahui tetap diterapkan saat
// dependensi itu pertama terbaca.
const versiPoolPerKunci = new Map<string, number>();
const versiPoolDiterapkan = new Map<string, number>();
const versiSidikSnapshot = new Map<string, number>();

function versiPoolKesehatan(
  sesi: string | null,
  poolId: string | null | undefined,
): number {
  if (!poolId) return 0;
  return versiPoolPerKunci.get(kunciPenanda(sesi, poolId)) ?? 0;
}

const kunciPoolPenyedia = (
  sesi: string | null,
  providerId: string,
  poolId: string,
) => JSON.stringify([sesi, providerId, poolId]);

// Ronde 21 temuan 7: pool utama adalah observasi
// berwatermark (versi baris daftar + batas mutasi),
// bukan closure ringkasan/drawer tanpa urutan. Hanya
// mutasi terkonfirmasi dan observasi daftar yang
// menulisnya; ringkasan lama tidak memundurkannya.
interface ObservasiPoolUtama {
  poolId: string | null;
  versiBaris: number;
  batasMutasi: number;
}
const observasiPoolUtamaPerKunci = new Map<string, ObservasiPoolUtama>();

function catatObservasiPoolUtama(
  sesi: string | null,
  providerId: string,
  poolId: string | null,
  versiBaris: number,
): boolean {
  const kunci = kunciPenanda(sesi, providerId);
  const t = observasiPoolUtamaPerKunci.get(kunci);
  if (!t) {
    observasiPoolUtamaPerKunci.set(kunci, {
      poolId,
      versiBaris,
      batasMutasi: 0,
    });
    return true;
  }
  if (versiBaris < t.versiBaris) return false;
  if (versiBaris <= t.batasMutasi && poolId !== t.poolId) return false;
  observasiPoolUtamaPerKunci.set(kunci, {
    poolId,
    versiBaris: Math.max(versiBaris, t.versiBaris),
    batasMutasi: versiBaris > t.batasMutasi ? 0 : t.batasMutasi,
  });
  return true;
}

function catatMutasiPoolUtama(
  sesi: string | null,
  providerId: string,
  poolId: string | null,
  batasMutasi: number,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const t = observasiPoolUtamaPerKunci.get(kunci);
  observasiPoolUtamaPerKunci.set(kunci, {
    poolId,
    versiBaris: Math.max(t?.versiBaris ?? 0, batasMutasi),
    batasMutasi,
  });
}

// Galat ambigu jalur egress: hanya batas mutasi yang
// naik (nilai tidak diklaim berubah); tanpa catatan
// observasi tidak dibuat klaim Direct.
export function tandaiBatasMutasiPoolUtamaAmbigu(
  sesi: string | null,
  providerId: string,
  batasMutasi: number,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const t = observasiPoolUtamaPerKunci.get(kunci);
  if (!t) return;
  observasiPoolUtamaPerKunci.set(kunci, {
    ...t,
    batasMutasi: Math.max(t.batasMutasi, batasMutasi),
  });
}

export function catatSidikKesehatanAwal(
  sesi: string | null,
  providerId: string,
  field: FieldPengukuranKesehatan,
  versiSnapshot?: string | null,
  opsi?: { versiBaris?: number },
): void {
  const kunci = kunciPenanda(sesi, providerId);
  // Ronde 17 temuan 5: bacaan snapshot lebih tua dari
  // yang sudah diterima tidak boleh memundurkan sidik.
  if (versiSnapshot) {
    const versi = Date.parse(versiSnapshot);
    if (Number.isFinite(versi)) {
      const tersimpan = versiSidikSnapshot.get(kunci);
      if (tersimpan !== undefined && versi < tersimpan) return;
      versiSidikSnapshot.set(kunci, versi);
    }
  }
  const lama = sidikPerKunci.get(kunci);
  const baru = { ...(lama ?? {}) };
  let berubah = false;
  // Ronde 21 temuan 7: observasi egress yang ditolak
  // watermark tidak menimpa sidik dan tidak dihitung
  // perubahan.
  let egressDitolak = false;
  if (
    opsi?.versiBaris !== undefined &&
    Object.prototype.hasOwnProperty.call(field, 'egress_pool_id')
  ) {
    egressDitolak = !catatObservasiPoolUtama(
      sesi,
      providerId,
      field.egress_pool_id || null,
      opsi.versiBaris,
    );
  }
  for (const k of FIELD_PENGUKURAN) {
    if (!Object.prototype.hasOwnProperty.call(field, k)) continue;
    if (k === 'egress_pool_id' && egressDitolak) continue;
    const nilai = String(field[k] ?? '');
    if (lama && lama[k] !== undefined && lama[k] !== nilai) berubah = true;
    baru[k] = nilai;
  }
  const poolUtama = egressDitolak
    ? observasiPoolUtamaPerKunci.get(kunci)?.poolId
    : baru.egress_pool_id;
  if (poolUtama) {
    const kunciPool = kunciPoolPenyedia(sesi, providerId, poolUtama);
    const versiPool = versiPoolKesehatan(sesi, poolUtama);
    if (versiPoolDiterapkan.get(kunciPool) !== versiPool) {
      versiPoolDiterapkan.set(kunciPool, versiPool);
      if (versiPool > 0) berubah = true;
    }
  }
  sidikPerKunci.set(kunci, baru);
  if (!egressDitolak && opsi?.versiBaris !== undefined) {
    bangunUlangDependensi(kunci);
  }
  if (berubah) catatPerubahanKonfigurasiKesehatan(sesi, providerId);
}

// Kembalikan true bila perubahan nyata (generasi naik +
// penanda). Tanpa baseline field itu: catat saja bila
// belum ada sidik sama sekali untuk penyedia ini.
export function umumkanFieldPengukuranKesehatan(
  sesi: string | null,
  providerId: string,
  field: FieldPengukuranKesehatan,
  opsi?: { batasMutasi?: number },
): boolean {
  const kunci = kunciPenanda(sesi, providerId);
  const lama = sidikPerKunci.get(kunci);
  let berubah = false;
  const baru = { ...(lama ?? {}) };
  for (const k of FIELD_PENGUKURAN) {
    if (!Object.prototype.hasOwnProperty.call(field, k)) continue;
    const nilai = String(field[k] ?? '');
    if (lama && lama[k] !== undefined && lama[k] !== nilai) berubah = true;
    if (lama && lama[k] === undefined && nilai !== '') berubah = true;
    baru[k] = nilai;
  }
  sidikPerKunci.set(kunci, baru);
  if (Object.prototype.hasOwnProperty.call(field, 'egress_pool_id')) {
    catatMutasiPoolUtama(
      sesi,
      providerId,
      field.egress_pool_id || null,
      opsi?.batasMutasi ?? 0,
    );
    bangunUlangDependensi(kunci);
    if (field.egress_pool_id) {
      versiPoolDiterapkan.set(
        kunciPoolPenyedia(sesi, providerId, field.egress_pool_id),
        versiPoolKesehatan(sesi, field.egress_pool_id),
      );
    }
  }
  if (berubah) catatPerubahanKonfigurasiKesehatan(sesi, providerId);
  return berubah;
}

// Ronde 15 temuan 1: overlay pengukuran probe sah —
// konsumen menampilkan hasil ini walau GET rekonsiliasi
// gagal/masih lama; dibuang saat konfigurasi berubah.
export interface PengukuranKesehatan {
  status: 'healthy' | 'degraded' | 'unhealthy';
  latencyMs: number | null;
  waktuCatat: number;
  waktuServerAwal?: string | null;
  // Stempel server pengukuran ini sendiri bila berasal
  // dari snapshot server yang diterima registri.
  waktuServer?: string | null;
}
const pengukuranPerKunci = new Map<string, PengukuranKesehatan>();

const parseWaktuServer = (nilai: string | null | undefined): number =>
  nilai ? Date.parse(nilai) : NaN;

// Ronde 17 temuan 4+5: snapshot kesehatan server yang
// diterima (Dasbor/Penyedia) diingat registri. Snapshot
// berstempel server lebih baru menggantikan overlay
// manual atomik; snapshot lama tidak memundurkan.
// Penanda konfigurasi tidak dibersihkan di sini.
const catatSnapshotInternal = (
  sesi: string | null,
  provider: Pick<
    Provider,
    'id' | 'last_health_status' | 'last_health_at' | 'last_latency_ms'
  >,
): boolean => {
  const status = provider.last_health_status;
  if (status !== 'healthy' && status !== 'degraded' && status !== 'unhealthy') {
    return false;
  }
  const waktu = parseWaktuServer(provider.last_health_at);
  if (!Number.isFinite(waktu)) return false;
  const kunci = kunciPenanda(sesi, provider.id);
  const lama = pengukuranPerKunci.get(kunci);
  const waktuLama = parseWaktuServer(lama?.waktuServer);
  if (Number.isFinite(waktuLama) && waktu <= waktuLama) return false;
  const waktuAwalOverlay = parseWaktuServer(lama?.waktuServerAwal);
  if (lama && !lama.waktuServer && Number.isFinite(waktuAwalOverlay) && waktu <= waktuAwalOverlay) {
    return false;
  }
  pengukuranPerKunci.set(kunci, {
    status,
    latencyMs: provider.last_latency_ms ?? null,
    waktuCatat: Date.now(),
    waktuServerAwal: provider.last_health_at ?? null,
    waktuServer: provider.last_health_at ?? null,
  });
  return true;
};

export function catatSnapshotKesehatanServer(
  sesi: string | null,
  provider: Pick<
    Provider,
    'id' | 'last_health_status' | 'last_health_at' | 'last_latency_ms'
  >,
): void {
  if (catatSnapshotInternal(sesi, provider)) umumkanPengukuran();
}

// Ronde 18 temuan 11: satu daftar = satu publikasi.
export function catatSnapshotKesehatanServerBatch(
  sesi: string | null,
  providers: Array<
    Pick<Provider, 'id' | 'last_health_status' | 'last_health_at' | 'last_latency_ms'>
  >,
): void {
  let berubah = false;
  for (const provider of providers) {
    if (catatSnapshotInternal(sesi, provider)) berubah = true;
  }
  if (berubah) umumkanPengukuran();
}

// Ronde 18 temuan 4: stempel server maksimum yang sudah
// diketahui registri sebelum probe dimulai.
export function stempelKesehatanTerbaru(
  sesi: string | null,
  providerId: string,
): string | null {
  const lama = pengukuranPerKunci.get(kunciPenanda(sesi, providerId));
  const kandidat = [lama?.waktuServer, lama?.waktuServerAwal]
    .filter((x): x is string => Boolean(x))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  return kandidat[0] ?? null;
}

export function catatPengukuranKesehatan(
  sesi: string | null,
  providerId: string,
  pengukuran: Omit<PengukuranKesehatan, 'waktuCatat'> & { waktuCatat?: number },
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const lama = pengukuranPerKunci.get(kunci);
  const waktuSnapshot = parseWaktuServer(lama?.waktuServer);
  const waktuAwal = parseWaktuServer(pengukuran.waktuServerAwal);
  // Worker menulis snapshot lebih baru selama probe/
  // rekonsiliasi berjalan: overlay manual probe lama
  // tidak boleh menimpanya. Jam klien tidak dipakai
  // mengurutkan pengukuran server.
  if (
    Number.isFinite(waktuSnapshot) &&
    (!Number.isFinite(waktuAwal) || waktuSnapshot > waktuAwal)
  ) {
    penandaPerKunci.delete(kunci);
    umumkan(true, true);
    return;
  }
  pengukuranPerKunci.set(kunci, {
    ...pengukuran,
    waktuCatat: pengukuran.waktuCatat ?? Date.now(),
  });
  penandaPerKunci.delete(kunci);
  umumkan(true, true);
}

let snapshotPengukuranCache: {
  sesi: string | null;
  versi: number;
  map: ReadonlyMap<string, PengukuranKesehatan>;
} | null = null;

function snapshotPengukuran(): ReadonlyMap<string, PengukuranKesehatan> {
  const sesi = identitasSesiKini();
  if (
    snapshotPengukuranCache &&
    snapshotPengukuranCache.sesi === sesi &&
    snapshotPengukuranCache.versi === versiPengukuran
  ) {
    return snapshotPengukuranCache.map;
  }
  const map = new Map<string, PengukuranKesehatan>();
  for (const [kunci, nilai] of pengukuranPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi) map.set(providerId, nilai);
  }
  snapshotPengukuranCache = { sesi, versi: versiPengukuran, map };
  return map;
}

export function usePengukuranKesehatan(): ReadonlyMap<
  string,
  PengukuranKesehatan
> {
  return useSyncExternalStore(
    (fn) => {
      pendengar.add(fn);
      const lepasSesi = dengarkanPerubahanIdentitasSesi(fn);
      return () => {
        pendengar.delete(fn);
        lepasSesi();
      };
    },
    snapshotPengukuran,
    snapshotPengukuran,
  );
}

// Ronde 15 temuan 5: versi definisi pool egress —
// edit pool ID sama menginvalidasi kesehatan penyedia
// yang sidiknya memakai pool itu + probe berjalan yang
// menangkap versi poolnya.
const dependensiPoolPerKunci = new Map<string, Set<string>>();
const pemetaanEntitasPoolPerKunci = new Map<string, Map<string, string>>();
const sumberDependensiPerKunci = new Map<string, Map<string, Map<string, string>>>();
const urutanSidikPoolPerSesi = new Map<string, number>();
const urutanDependensiPerKunci = new Map<string, number>();
const ekspektasiBaselinePerKunci = new Map<string, Map<string, string>>();
let penghitungUrutanDependensi = 0;
// Ronde 20 temuan 10: penanda mutasi pool dibedakan —
// hanya delete-confirmed yang boleh melewati invalidasi
// saat ID absen dari daftar lengkap berikutnya.
export type JenisPenandaMutasiPool =
  | 'edit'
  | 'delete-confirmed'
  | 'ambiguous';
export interface HasilMutasiPool {
  baseline?: {
    kind?: string;
    enabled?: boolean;
    masked_hint?: string | null;
  };
  ekspektasi?: {
    kind: string;
    enabled: boolean;
    masked_hint: string | null;
  };
}
const sidikDefinisiPoolPerKunci = new Map<
  string,
  {
    sidik: string | null;
    penanda?: JenisPenandaMutasiPool;
    ekspektasi?: string;
    urutanMinimum?: number;
  }
>();
const sidikDariDefinisiPool = (d: {
  kind?: string;
  enabled?: boolean;
  masked_hint?: string | null;
}): string =>
  JSON.stringify([d.kind ?? '', d.enabled ?? true, d.masked_hint ?? '']);

// Ronde 18 temuan 5: nomor permintaan bersama per
// sesi+penyedia — hasil bacaan lama tidak memundurkan
// dependensi yang sudah diterima dari bacaan baru.
export function urutanDependensiBerikutnya(
  sesi: string | null,
  providerId: string,
): number {
  penghitungUrutanDependensi += 1;
  return penghitungUrutanDependensi;
}

export interface OpsiDependensiPool {
  pemetaanEntitas?: Record<string, string | null | undefined>;
  parsial?: boolean;
  urutan?: number;
  // Ronde 20 temuan 6: watermark terpisah per sumber,
  // dialokasikan tepat sebelum GET sumber itu dimulai.
  urutanPerSumber?: Partial<Record<'cred:' | 'oauth:', number>>;
  // Ronde 21 temuan 7: pool utama bukan lagi masukan
  // dependensi — observasi berwatermark pemiliknya.
  // Awalan entitas yang sumbernya terbaca lengkap
  // ('cred:'/'oauth:') — entitas hilang dari sumber
  // lengkap adalah penghapusan nyata (temuan 6).
  awalanLengkap?: string[];
}

// Gabungan pemetaan + Set dependensi dibangun ulang
// dari baseline per sumber (+ pool utama tercatat).
function bangunUlangDependensi(kunci: string): Set<string> {
  const gabungan = new Map<string, string>();
  for (const peta of sumberDependensiPerKunci.get(kunci)?.values() ?? []) {
    for (const [e, v] of peta) gabungan.set(e, v);
  }
  pemetaanEntitasPoolPerKunci.set(kunci, gabungan);
  const set = new Set<string>();
  const utama = observasiPoolUtamaPerKunci.get(kunci)?.poolId;
  if (utama) set.add(utama);
  for (const nilai of [
    ...gabungan.values(),
    ...(ekspektasiBaselinePerKunci.get(kunci)?.values() ?? []),
  ]) {
    const poolId = nilai.split('|')[0];
    // '?' = pool entitas belum diketahui baseline
    // mutasi lokal, bukan ID pool nyata.
    if (poolId && poolId !== '?') set.add(poolId);
  }
  dependensiPoolPerKunci.set(kunci, set);
  return set;
}

export function catatDependensiPoolPenyedia(
  sesi: string | null,
  providerId: string,
  poolIds: Array<string | null | undefined>,
  opsi: OpsiDependensiPool = {},
): void {
  const kunci = kunciPenanda(sesi, providerId);
  let berubah = false;
  // Ronde 19 temuan 7: baseline per sumber. Sumber
  // lengkap kosong adalah baseline sah; sumber yang
  // belum pernah terbaca tidak dianggap kosong.
  const sumberPerKunci =
    sumberDependensiPerKunci.get(kunci) ??
    new Map<string, Map<string, string>>();
  const pemetaan = opsi.pemetaanEntitas ?? {};
  for (const awalan of ['cred:', 'oauth:'] as const) {
    const lengkap = opsi.awalanLengkap?.includes(awalan) ?? false;
    const entri = Object.entries(pemetaan).filter(([e]) =>
      e.startsWith(awalan),
    );
    if (!lengkap && entri.length === 0) continue;
    // Ronde 20 temuan 6: sumber gagal/belum diminta tidak
    // memajukan watermark-nya; sumber basi dilewati tanpa
    // menolak sumber lain dalam panggilan yang sama.
    const urutanSumber = opsi.urutanPerSumber?.[awalan] ?? opsi.urutan;
    if (urutanSumber !== undefined) {
      const kunciSumber = `${kunci}|${awalan}`;
      const tersimpan = urutanDependensiPerKunci.get(kunciSumber) ?? 0;
      if (urutanSumber < tersimpan) continue;
      urutanDependensiPerKunci.set(kunciSumber, urutanSumber);
    }
    // Baseline mutasi lokal berpool '?' cocok bila
    // segmen enabled (+ credential_id OAuth) sama;
    // pool nyata dari GET konfirmasi menjadi baseline.
    const cocokBaseline = (lama: string, baru: string): boolean => {
      const a = lama.split('|');
      const b = baru.split('|');
      if (a.length === b.length && a.some((x) => x === '?')) {
        return a.every((x, i) => x === '?' || x === b[i]);
      }
      return cocokBaselineKetat(lama, baru);
    };
    const cocokBaselineKetat = (lama: string, baru: string): boolean =>
      lama === baru ||
      (lama.startsWith('?|') &&
        lama.split('|').slice(1).join('|') ===
          baru.split('|').slice(1).join('|'));
    const lamaSumber = sumberPerKunci.get(awalan);
    if (!lamaSumber) {
      if (!lengkap) {
        sumberPerKunci.set(
          awalan,
          new Map(entri.map(([e, v]) => [e, v ?? ''])),
        );
        continue;
      }
      const baruSumber = new Map(entri.map(([e, v]) => [e, v ?? '']));
      // Ronde 21 temuan 8: ekspektasi mutasi DTO dinilai
      // pada bacaan lengkap pertama; entitas lain menjadi
      // baseline senyap.
      const ekspektasi = ekspektasiBaselinePerKunci.get(kunci);
      if (ekspektasi) {
        for (const [e, nilai] of [...ekspektasi]) {
          if (!e.startsWith(awalan)) continue;
          const terbaca = baruSumber.get(e);
          if (terbaca === undefined || !cocokBaseline(nilai, terbaca)) {
            berubah = true;
          }
          ekspektasi.delete(e);
        }
        if (ekspektasi.size === 0) ekspektasiBaselinePerKunci.delete(kunci);
      }
      sumberPerKunci.set(awalan, baruSumber);
      continue;
    }
    if (lengkap) {
      const ekspektasi = ekspektasiBaselinePerKunci.get(kunci);
      if (ekspektasi) {
        const baruPeta = new Map(entri.map(([e, v]) => [e, v ?? '']));
        for (const [e, nilai] of [...ekspektasi]) {
          if (!e.startsWith(awalan)) continue;
          const terbaca = baruPeta.get(e);
          if (terbaca === undefined || !cocokBaseline(nilai, terbaca)) {
            berubah = true;
          }
          ekspektasi.delete(e);
        }
        if (ekspektasi.size === 0) ekspektasiBaselinePerKunci.delete(kunci);
      }
    }
    if (lengkap) {
      const baruSumber = new Map(entri.map(([e, v]) => [e, v ?? '']));
      const sama =
        lamaSumber.size === baruSumber.size &&
        [...baruSumber].every(([e, v]) => {
          const lama = lamaSumber.get(e);
          return lama !== undefined && cocokBaseline(lama, v);
        });
      if (!sama) berubah = true;
      sumberPerKunci.set(awalan, baruSumber);
    } else {
      for (const [e, v] of entri) {
        const nilai = v ?? '';
        const lama = lamaSumber.get(e);
        if (lama !== undefined && !cocokBaseline(lama, nilai)) {
          berubah = true;
        }
        lamaSumber.set(e, nilai);
      }
    }
  }
  sumberDependensiPerKunci.set(kunci, sumberPerKunci);
  const set = bangunUlangDependensi(kunci);
  // Tanpa pemetaan (panggilan lama): pakai poolIds apa adanya.
  if (!opsi.pemetaanEntitas) {
    for (const id of poolIds) if (id) set.add(id);
    dependensiPoolPerKunci.set(kunci, set);
  }
  for (const poolId of set) {
    const versiPool = versiPoolKesehatan(sesi, poolId);
    const kunciPool = kunciPoolPenyedia(sesi, providerId, poolId);
    if (versiPoolDiterapkan.get(kunciPool) !== versiPool) {
      versiPoolDiterapkan.set(kunciPool, versiPool);
      if (versiPool > 0) berubah = true;
    }
  }
  if (berubah) catatPerubahanKonfigurasiKesehatan(sesi, providerId);
}

// Ronde 19 temuan 8: mutasi lokal terkonfirmasi
// memperbarui baseline semantik tanpa generasi kedua.
export function catatBaselineEntitasPool(
  sesi: string | null,
  providerId: string,
  entitas: string,
  nilai: string,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const awalan = entitas.startsWith('oauth:') ? 'oauth:' : 'cred:';
  const sumber = sumberDependensiPerKunci.get(kunci);
  const peta = sumber?.get(awalan);
  if (sumber && peta) {
    peta.set(entitas, nilai);
    ekspektasiBaselinePerKunci.get(kunci)?.delete(entitas);
  } else {
    // Ronde 21 temuan 8: sumber belum pernah terbaca —
    // ekspektasi per entitas, bukan baseline parsial.
    const ekspektasi =
      ekspektasiBaselinePerKunci.get(kunci) ?? new Map<string, string>();
    ekspektasi.set(entitas, nilai);
    ekspektasiBaselinePerKunci.set(kunci, ekspektasi);
  }
  // Ronde 20 temuan 7: baseline, Set dependensi, dan
  // batas urutan mutasi disatukan — GET pra-mutasi yang
  // tiba belakangan ditolak watermark sumber ini, GET
  // konfirmasi pascamutasi membaca nilai yang sama.
  penghitungUrutanDependensi += 1;
  urutanDependensiPerKunci.set(
    `${kunci}|${awalan}`,
    penghitungUrutanDependensi,
  );
  bangunUlangDependensi(kunci);
  // Ronde 22 temuan 6: versi definisi pool tujuan
  // baseline ini sudah tercakup invalidasi mutasi —
  // GET konfirmasi identik tidak menggugurkan lagi.
  const poolTujuan = nilai.split('|')[0];
  if (poolTujuan) {
    versiPoolDiterapkan.set(
      kunciPoolPenyedia(sesi, providerId, poolTujuan),
      versiPoolKesehatan(sesi, poolTujuan),
    );
  }
}

// Ronde 20 temuan 7: DELETE terkonfirmasi menghapus
// entitas baseline-nya agar GET konfirmasi tidak
// menganggap penghapusan yang sama perubahan kedua.
export function hapusBaselineEntitasPool(
  sesi: string | null,
  providerId: string,
  entitas: string,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const awalan = entitas.startsWith('oauth:') ? 'oauth:' : 'cred:';
  sumberDependensiPerKunci.get(kunci)?.get(awalan)?.delete(entitas);
  ekspektasiBaselinePerKunci.get(kunci)?.delete(entitas);
  penghitungUrutanDependensi += 1;
  urutanDependensiPerKunci.set(
    `${kunci}|${awalan}`,
    penghitungUrutanDependensi,
  );
  bangunUlangDependensi(kunci);
}

// Ronde 20 temuan 7 (sapuan): toggle OAuth mengubah
// enabled sesi + kredensial terkait, tetapi DTO tidak
// membawa egress. Pool baseline terakhir dipertahankan
// dan hanya segmen enabled diganti; bila baseline
// belum ada, nilai cadangan pemanggil dipakai (pool
// '?' bila egress entitas terkait tidak diketahui).
export function perbaruiBaselineEnabledEntitasPool(
  sesi: string | null,
  providerId: string,
  entitas: string,
  enabled: boolean,
  nilaiCadangan: string,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const awalan = entitas.startsWith('oauth:') ? 'oauth:' : 'cred:';
  const lama =
    sumberDependensiPerKunci.get(kunci)?.get(awalan)?.get(entitas) ??
    ekspektasiBaselinePerKunci.get(kunci)?.get(entitas);
  if (lama === undefined) {
    catatBaselineEntitasPool(sesi, providerId, entitas, nilaiCadangan);
    return;
  }
  const segmen = lama.split('|');
  segmen[1] = enabled ? '1' : '0';
  catatBaselineEntitasPool(sesi, providerId, entitas, segmen.join('|'));
}

// Ronde 21 temuan 8: baseline DTO mutasi kredensial/
// sesi OAuth + assignment — satu format nilai bersama.
const nilaiBaselineCred = (c: {
  egress_pool_id?: string | null;
  enabled?: boolean;
}): string => `${c.egress_pool_id ?? ''}|${c.enabled ? 1 : 0}`;
const nilaiBaselineOAuth = (s: {
  egress_pool_id?: string | null;
  enabled?: boolean;
  credential_id?: string | null;
}): string =>
  `${s.egress_pool_id ?? ''}|${s.enabled ? 1 : 0}|${s.credential_id ?? ''}`;

export function catatBaselineKredensial(
  sesi: string | null,
  providerId: string,
  cred: { id: string; egress_pool_id?: string | null; enabled?: boolean },
): void {
  catatBaselineEntitasPool(
    sesi,
    providerId,
    `cred:${cred.id}`,
    nilaiBaselineCred(cred),
  );
}

export function catatBaselineSesiOAuth(
  sesi: string | null,
  providerId: string,
  session: {
    id: string;
    egress_pool_id?: string | null;
    enabled?: boolean;
    credential_id?: string | null;
  },
): void {
  catatBaselineEntitasPool(
    sesi,
    providerId,
    `oauth:${session.id}`,
    nilaiBaselineOAuth(session),
  );
  if (session.credential_id) {
    // Ronde 22 temuan 8: enabled sesi != enabled
    // kredensial — hanya segmen pool baseline kredensial
    // yang sudah diketahui diperbarui; belum diketahui
    // dibiarkan untuk bacaan lengkap pertama.
    const kunciCred = kunciPenanda(sesi, providerId);
    const dikenal =
      sumberDependensiPerKunci
        .get(kunciCred)
        ?.get('cred:')
        ?.has(`cred:${session.credential_id}`) ||
      ekspektasiBaselinePerKunci
        .get(kunciCred)
        ?.has(`cred:${session.credential_id}`);
    if (dikenal) {
      perbaruiBaselineEgressEntitasPool(
        sesi,
        providerId,
        `cred:${session.credential_id}`,
        session.egress_pool_id ?? null,
      );
    } else {
      catatBaselineEntitasPool(
        sesi,
        providerId,
        `cred:${session.credential_id}`,
        `${session.egress_pool_id ?? ''}|?`,
      );
    }
  }
}

// Ganti segmen pool baseline yang SUDAH ada; entri absen
// tidak dibuat (bacaan lengkap pertama adalah baseline).
export function perbaruiBaselineEgressEntitasPool(
  sesi: string | null,
  providerId: string,
  entitas: string,
  egressPoolId: string | null,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const awalan = entitas.startsWith('oauth:') ? 'oauth:' : 'cred:';
  const lama =
    sumberDependensiPerKunci.get(kunci)?.get(awalan)?.get(entitas) ??
    ekspektasiBaselinePerKunci.get(kunci)?.get(entitas);
  if (lama === undefined) return;
  const segmen = lama.split('|');
  segmen[0] = egressPoolId ?? '';
  catatBaselineEntitasPool(sesi, providerId, entitas, segmen.join('|'));
}

export function versiDependensiPoolPenyedia(
  sesi: string | null,
  providerId: string,
): string {
  const kunci = kunciPenanda(sesi, providerId);
  const ids = new Set(dependensiPoolPerKunci.get(kunci) ?? []);
  const utama = observasiPoolUtamaPerKunci.get(kunci)?.poolId;
  if (utama) ids.add(utama);
  // Ronde 18 temuan 9: baseline dependensi pertama
  // (versi pool masih 0) bukan perubahan konfigurasi;
  // perubahan assignment semantik menaikkan generasi.
  return [...ids]
    .sort()
    .map((id) => [id, versiPoolKesehatan(sesi, id)] as const)
    .filter(([, versi]) => versi > 0)
    .map(([id, versi]) => `${id}:${versi}`)
    .join(',');
}

const naikkanVersiDefinisiPool = (
  sesi: string | null,
  poolId: string,
  penanda?: JenisPenandaMutasiPool,
  kumpulTerdampak?: Set<string>,
  hasil?: HasilMutasiPool,
): void => {
  const kunciPool = kunciPenanda(sesi, poolId);
  const versiBaru = (versiPoolPerKunci.get(kunciPool) ?? 0) + 1;
  versiPoolPerKunci.set(kunciPool, versiBaru);
  if (penanda) {
    // Ronde 21 temuan 6: penanda membawa baseline DTO
    // edit / ekspektasi ambigu, bukan sidik null penelan.
    const lama = sidikDefinisiPoolPerKunci.get(kunciPool);
    sidikDefinisiPoolPerKunci.set(kunciPool, {
      sidik:
        penanda === 'edit' && hasil?.baseline
          ? sidikDariDefinisiPool(hasil.baseline)
          : (lama?.sidik ?? null),
      penanda,
      ekspektasi:
        penanda === 'ambiguous' && hasil?.ekspektasi
          ? sidikDariDefinisiPool({
              kind: hasil.ekspektasi.kind,
              enabled: hasil.ekspektasi.enabled,
              masked_hint: hasil.ekspektasi.masked_hint ?? '',
            })
          : undefined,
      urutanMinimum: urutanPermintaanPoolBerikutnya(),
    });
  }
  const terdampak = new Set<string>();
  for (const [kunci, sidik] of sidikPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi && sidik.egress_pool_id === poolId) {
      terdampak.add(providerId);
    }
  }
  for (const [kunci, deps] of dependensiPoolPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi && deps.has(poolId)) terdampak.add(providerId);
  }
  for (const [kunci, observasi] of observasiPoolUtamaPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi && observasi.poolId === poolId) {
      terdampak.add(providerId);
    }
  }
  for (const providerId of terdampak) {
    versiPoolDiterapkan.set(
      kunciPoolPenyedia(sesi, providerId, poolId),
      versiBaru,
    );
    // Ronde 20 temuan 11: invalidasi massal dikumpulkan
    // dan dideduplikasi pemanggilnya.
    if (kumpulTerdampak) kumpulTerdampak.add(providerId);
    else catatPerubahanKonfigurasiKesehatan(sesi, providerId);
  }
};

export function catatPerubahanDefinisiPool(
  sesi: string | null,
  poolId: string,
  jenis: JenisPenandaMutasiPool = 'ambiguous',
  hasil?: HasilMutasiPool,
): void {
  naikkanVersiDefinisiPool(sesi, poolId, jenis, undefined, hasil);
}

// Ronde 18 temuan 7: sidik definisi pool terkonfirmasi
// dari pembaca daftar (Egress/Penyedia). Perubahan
// kind/enabled/masked_hint atau penghapusan terbukti
// menginvalidasi tepat sekali; metadata tidak ikut.
export function catatSidikDefinisiPool(
  sesi: string | null,
  pools: Array<{
    id: string;
    kind?: string;
    enabled?: boolean;
    masked_hint?: string | null;
  }>,
  lengkap = true,
  urutan?: number,
): void {
  if (urutan !== undefined) {
    const kunciSesi = JSON.stringify(sesi);
    const tersimpan = urutanSidikPoolPerSesi.get(kunciSesi) ?? 0;
    if (urutan < tersimpan) return;
    urutanSidikPoolPerSesi.set(kunciSesi, urutan);
  }
  // Ronde 20 temuan 11: satu daftar pool = satu batch —
  // himpunan penyedia terdampak seluruh daftar
  // dideduplikasi, invalidasi + publikasi sekali.
  denganBatchKesehatan(() => {
    const terdampak = new Set<string>();
    const terlihat = new Set<string>();
    for (const pool of pools) {
      terlihat.add(pool.id);
      const kunci = kunciPenanda(sesi, pool.id);
      const sidik = sidikDariDefinisiPool(pool);
      if (!sidikDefinisiPoolPerKunci.has(kunci)) {
        sidikDefinisiPoolPerKunci.set(kunci, { sidik });
        continue;
      }
      const lama = sidikDefinisiPoolPerKunci.get(kunci);
      // GET yang dimulai sebelum mutasi lokal tidak
      // menilai baseline DTO-nya.
      if (
        lama?.penanda &&
        urutan !== undefined &&
        lama.urutanMinimum !== undefined &&
        urutan < lama.urutanMinimum
      ) {
        continue;
      }
      if (lama?.penanda === 'edit') {
        // Ronde 21 temuan 6: cocok baseline DTO = dedup;
        // beda = perubahan eksternal berikutnya, sekali.
        sidikDefinisiPoolPerKunci.set(kunci, { sidik });
        if (lama.sidik !== null && lama.sidik !== sidik) {
          naikkanVersiDefinisiPool(sesi, pool.id, undefined, terdampak);
        }
        continue;
      }
      if (lama?.penanda === 'ambiguous') {
        sidikDefinisiPoolPerKunci.set(kunci, { sidik });
        const cocok =
          sidik === lama.sidik ||
          (lama.ekspektasi !== undefined && sidik === lama.ekspektasi);
        if (!cocok) {
          naikkanVersiDefinisiPool(sesi, pool.id, undefined, terdampak);
        }
        continue;
      }
      if (lama?.penanda === 'delete-confirmed') {
        sidikDefinisiPoolPerKunci.set(kunci, { sidik });
        if (lama.sidik !== null && lama.sidik !== sidik) {
          naikkanVersiDefinisiPool(sesi, pool.id, undefined, terdampak);
        }
        continue;
      }
      if (lama?.sidik === null) {
        sidikDefinisiPoolPerKunci.set(kunci, { sidik });
        continue;
      }
      if (lama?.sidik !== sidik) {
        sidikDefinisiPoolPerKunci.set(kunci, { sidik });
        naikkanVersiDefinisiPool(sesi, pool.id, undefined, terdampak);
      }
    }
    if (lengkap) {
      for (const kunci of [...sidikDefinisiPoolPerKunci.keys()]) {
        const [sesiKunci, poolId] = JSON.parse(kunci) as [
          string | null,
          string,
        ];
        if (sesiKunci !== sesi || terlihat.has(poolId)) continue;
        const penanda = sidikDefinisiPoolPerKunci.get(kunci)?.penanda;
        sidikDefinisiPoolPerKunci.delete(kunci);
        // Ronde 20 temuan 10: hanya DELETE lokal
        // terkonfirmasi yang konfirmasi absennya tidak
        // menginvalidasi kedua kali; penanda edit/ambigu
        // + absen = penghapusan eksternal nyata.
        if (penanda !== 'delete-confirmed') {
          naikkanVersiDefinisiPool(sesi, poolId, undefined, terdampak);
        }
      }
    }
    for (const providerId of terdampak) {
      catatPerubahanKonfigurasiKesehatan(sesi, providerId);
    }
  });
}

// Ronde 17 temuan 8: reset/restore operasional sukses
// membersihkan seluruh registri sesi ini dan memajukan
// epoch agar probe pra-reset terlambat tidak memasang
// ulang overlay.
export function bersihkanRegistriKesehatanSesi(sesi: string | null): void {
  const kunciSesi = JSON.stringify(sesi);
  epochResetPerSesi.set(kunciSesi, (epochResetPerSesi.get(kunciSesi) ?? 0) + 1);
  const milikSesi = (kunci: string): boolean => {
    try {
      // Kunci watermark per sumber berawalan kunci JSON
      // + '|' + awalan sumber (ronde 20 temuan 6).
      const dasar = kunci.replace(/\|(cred:|oauth:)$/, '');
      return (JSON.parse(dasar) as unknown[])[0] === sesi;
    } catch {
      return false;
    }
  };
  for (const kunci of [...penandaPerKunci]) {
    if (milikSesi(kunci)) penandaPerKunci.delete(kunci);
  }
  for (const peta of [
    generasiPerKunci,
    sidikPerKunci,
    versiPoolPerKunci,
    versiPoolDiterapkan,
    versiSidikSnapshot,
    pengukuranPerKunci,
    dependensiPoolPerKunci,
    pemetaanEntitasPoolPerKunci,
    urutanDependensiPerKunci,
    sidikDefinisiPoolPerKunci,
    sumberDependensiPerKunci,
    observasiPoolUtamaPerKunci,
    ekspektasiBaselinePerKunci,
  ] as Array<Map<string, unknown>>) {
    for (const kunci of [...peta.keys()]) {
      if (milikSesi(kunci)) peta.delete(kunci);
    }
  }
  umumkan(true, true);
}

export function bersihkanPenandaKesehatan(
  sesi: string | null,
  providerId: string,
): void {
  if (!penandaPerKunci.delete(kunciPenanda(sesi, providerId))) return;
  umumkan();
}

let snapshotCache: { sesi: string | null; versi: number; set: ReadonlySet<string> } | null =
  null;

function snapshotPenanda(): ReadonlySet<string> {
  const sesi = identitasSesiKini();
  if (
    snapshotCache &&
    snapshotCache.sesi === sesi &&
    snapshotCache.versi === versiPenanda
  ) {
    return snapshotCache.set;
  }
  const set = new Set<string>();
  for (const kunci of penandaPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [
      string | null,
      string,
    ];
    if (sesiKunci === sesi) set.add(providerId);
  }
  snapshotCache = { sesi, versi: versiPenanda, set };
  return set;
}

export function usePenandaKesehatanBelumTerverifikasi(): ReadonlySet<string> {
  return useSyncExternalStore(
    (fn) => {
      pendengar.add(fn);
      const lepasSesi = dengarkanPerubahanIdentitasSesi(fn);
      return () => {
        pendengar.delete(fn);
        lepasSesi();
      };
    },
    snapshotPenanda,
    snapshotPenanda,
  );
}

const overlayMasihMenang = (
  waktuServerMentah: string | null | undefined,
  overlay: PengukuranKesehatan | undefined,
): overlay is PengukuranKesehatan => {
  if (!overlay) return false;
  const waktuServer = parseWaktuServer(waktuServerMentah);
  const waktuSnapshot = parseWaktuServer(overlay.waktuServer);
  // Snapshot registri yang lebih baru dari baris yang
  // sedang dirender menang; baris lebih baru menang.
  if (Number.isFinite(waktuSnapshot)) {
    return !Number.isFinite(waktuServer) || waktuServer <= waktuSnapshot;
  }
  // Overlay manual probe: hanya stempel server yang
  // mengurutkan, bukan jam klien waktuCatat. GET
  // pra-probe (stempel sama/lebih tua dari awal probe)
  // tidak menimpa; snapshot worker lebih baru menang.
  if (!Number.isFinite(waktuServer)) return true;
  const waktuAwal = parseWaktuServer(overlay.waktuServerAwal);
  if (!Number.isFinite(waktuAwal)) return true;
  return waktuServer <= waktuAwal;
};

export type StatusKesehatanEfektif =
  | 'disabled'
  | 'unknown'
  | 'healthy'
  | 'degraded'
  | 'unhealthy';

export function statusKesehatanEfektif(
  p: Pick<Provider, 'id' | 'enabled' | 'last_health_status' | 'last_health_at'>,
  penanda: ReadonlySet<string>,
  pengukuran?: ReadonlyMap<string, PengukuranKesehatan>,
): StatusKesehatanEfektif {
  if (!p.enabled) return 'disabled';
  if (penanda.has(p.id)) return 'unknown';
  const overlay = pengukuran?.get(p.id);
  if (overlayMasihMenang(p.last_health_at, overlay)) {
    return overlay.status;
  }
  if (p.last_health_status === 'healthy') return 'healthy';
  if (p.last_health_status === 'degraded') return 'degraded';
  if (p.last_health_status === 'unhealthy') return 'unhealthy';
  return 'unknown';
}

export function latensiKesehatanEfektif(
  p: Pick<Provider, 'id' | 'last_latency_ms' | 'last_health_at'>,
  pengukuran?: ReadonlyMap<string, PengukuranKesehatan>,
): number | undefined {
  const overlay = pengukuran?.get(p.id);
  if (overlayMasihMenang(p.last_health_at, overlay)) {
    return overlay.latencyMs ?? undefined;
  }
  return p.last_latency_ms ?? undefined;
}
