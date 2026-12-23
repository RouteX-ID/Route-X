import { useSyncExternalStore } from 'react';
import type { Provider } from '../types';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
} from './identitasSesi';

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

const kunciPenanda = (sesi: string | null, providerId: string) =>
  JSON.stringify([sesi, providerId]);

const umumkan = () => {
  versiPenanda += 1;
  for (const fn of [...pendengar]) fn();
};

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

export function generasiKesehatan(
  sesi: string | null,
  providerId: string,
): number {
  return generasiPerKunci.get(kunciPenanda(sesi, providerId)) ?? 0;
}

export function catatPerubahanKonfigurasiKesehatan(
  sesi: string | null,
  providerId: string,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  generasiPerKunci.set(kunci, (generasiPerKunci.get(kunci) ?? 0) + 1);
  pengukuranPerKunci.delete(kunci);
  tandaiKesehatanBelumTerverifikasi(sesi, providerId);
  umumkan();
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
}
const sidikPerKunci = new Map<string, Record<string, string>>();
const FIELD_PENGUKURAN = [
  'base_url', 'kind', 'egress_pool_id',
  'credential_strategy', 'system_as_user',
] as const;

// Versi definisi pool + versi yang sudah diterapkan ke
// tiap penyedia. Catatan diterapkan mencegah invalidasi
// ganda, tetapi perubahan pool yang terjadi sebelum
// dependensi penyedia diketahui tetap diterapkan saat
// dependensi itu pertama terbaca.
const versiPoolPerKunci = new Map<string, number>();
const versiPoolSidikDiterapkan = new Map<string, number>();
const versiDependensiDiterapkan = new Map<string, Map<string, number>>();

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

export function catatSidikKesehatanAwal(
  sesi: string | null,
  providerId: string,
  field: FieldPengukuranKesehatan,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const lama = sidikPerKunci.get(kunci);
  const baru = { ...(lama ?? {}) };
  let berubah = false;
  for (const k of FIELD_PENGUKURAN) {
    if (!Object.prototype.hasOwnProperty.call(field, k)) continue;
    const nilai = String(field[k] ?? '');
    if (lama && lama[k] !== undefined && lama[k] !== nilai) berubah = true;
    baru[k] = nilai;
  }
  const poolUtama = baru.egress_pool_id;
  if (poolUtama) {
    const kunciPool = kunciPoolPenyedia(sesi, providerId, poolUtama);
    const versiPool = versiPoolKesehatan(sesi, poolUtama);
    if (versiPoolSidikDiterapkan.get(kunciPool) !== versiPool) {
      versiPoolSidikDiterapkan.set(kunciPool, versiPool);
      if (versiPool > 0) berubah = true;
    }
  }
  sidikPerKunci.set(kunci, baru);
  if (berubah) catatPerubahanKonfigurasiKesehatan(sesi, providerId);
}

// Kembalikan true bila perubahan nyata (generasi naik +
// penanda). Tanpa baseline field itu: catat saja bila
// belum ada sidik sama sekali untuk penyedia ini.
export function umumkanFieldPengukuranKesehatan(
  sesi: string | null,
  providerId: string,
  field: FieldPengukuranKesehatan,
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
  if (berubah) catatPerubahanKonfigurasiKesehatan(sesi, providerId);
  return berubah;
}

// Ronde 15 temuan 1: overlay pengukuran probe sah —
// konsumen menampilkan hasil ini walau GET rekonsiliasi
// gagal/masih lama; dibuang saat konfigurasi berubah.
export interface PengukuranKesehatan {
  status: 'healthy' | 'degraded' | 'unhealthy';
  latencyMs: number;
  waktuCatat: number;
  waktuServerAwal?: string | null;
}
const pengukuranPerKunci = new Map<string, PengukuranKesehatan>();

export function catatPengukuranKesehatan(
  sesi: string | null,
  providerId: string,
  pengukuran: Omit<PengukuranKesehatan, 'waktuCatat'> & { waktuCatat?: number },
): void {
  pengukuranPerKunci.set(kunciPenanda(sesi, providerId), {
    ...pengukuran,
    waktuCatat: pengukuran.waktuCatat ?? Date.now(),
  });
  penandaPerKunci.delete(kunciPenanda(sesi, providerId));
  umumkan();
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
    snapshotPengukuranCache.versi === versiPenanda
  ) {
    return snapshotPengukuranCache.map;
  }
  const map = new Map<string, PengukuranKesehatan>();
  for (const [kunci, nilai] of pengukuranPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi) map.set(providerId, nilai);
  }
  snapshotPengukuranCache = { sesi, versi: versiPenanda, map };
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

export function catatDependensiPoolPenyedia(
  sesi: string | null,
  providerId: string,
  poolIds: Array<string | null | undefined>,
): void {
  const kunci = kunciPenanda(sesi, providerId);
  const set = new Set(poolIds.filter((id): id is string => !!id));
  dependensiPoolPerKunci.set(kunci, set);
  let diterapkan = versiDependensiDiterapkan.get(kunci);
  if (!diterapkan) {
    diterapkan = new Map();
    versiDependensiDiterapkan.set(kunci, diterapkan);
  }
  let berubah = false;
  for (const poolId of set) {
    const versiPool = versiPoolKesehatan(sesi, poolId);
    if (diterapkan.get(poolId) !== versiPool) {
      diterapkan.set(poolId, versiPool);
      if (versiPool > 0) berubah = true;
    }
  }
  if (berubah) catatPerubahanKonfigurasiKesehatan(sesi, providerId);
}

export function versiDependensiPoolPenyedia(
  sesi: string | null,
  providerId: string,
  poolUtama?: string | null,
): string {
  const ids = new Set(dependensiPoolPerKunci.get(kunciPenanda(sesi, providerId)) ?? []);
  if (poolUtama) ids.add(poolUtama);
  return [...ids]
    .sort()
    .map((id) => `${id}:${versiPoolKesehatan(sesi, id)}`)
    .join(',');
}

export function catatPerubahanDefinisiPool(
  sesi: string | null,
  poolId: string,
): void {
  const kunciPool = kunciPenanda(sesi, poolId);
  const versiBaru = (versiPoolPerKunci.get(kunciPool) ?? 0) + 1;
  versiPoolPerKunci.set(kunciPool, versiBaru);
  const terdampak = new Set<string>();
  for (const [kunci, sidik] of sidikPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi && sidik.egress_pool_id === poolId) {
      terdampak.add(providerId);
      versiPoolSidikDiterapkan.set(
        kunciPoolPenyedia(sesi, providerId, poolId),
        versiBaru,
      );
    }
  }
  for (const [kunci, deps] of dependensiPoolPerKunci) {
    const [sesiKunci, providerId] = JSON.parse(kunci) as [string | null, string];
    if (sesiKunci === sesi && deps.has(poolId)) {
      terdampak.add(providerId);
      let diterapkan = versiDependensiDiterapkan.get(kunci);
      if (!diterapkan) {
        diterapkan = new Map();
        versiDependensiDiterapkan.set(kunci, diterapkan);
      }
      diterapkan.set(poolId, versiBaru);
    }
  }
  for (const providerId of terdampak) {
    catatPerubahanKonfigurasiKesehatan(sesi, providerId);
  }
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
  // GET pra-probe yang terlambat membawa stempel server
  // awal yang sama; snapshot sesudah probe/worker membawa
  // stempel berbeda dan menang atomik untuk status+latensi.
  if ((waktuServerMentah ?? null) === (overlay.waktuServerAwal ?? null)) {
    return true;
  }
  const waktuServer = waktuServerMentah
    ? Date.parse(waktuServerMentah)
    : NaN;
  return !Number.isFinite(waktuServer) || waktuServer <= overlay.waktuCatat;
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
    return overlay.latencyMs;
  }
  return p.last_latency_ms ?? undefined;
}
