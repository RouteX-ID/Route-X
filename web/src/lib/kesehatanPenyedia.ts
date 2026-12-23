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
  tandaiKesehatanBelumTerverifikasi(sesi, providerId);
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

export type StatusKesehatanEfektif =
  | 'disabled'
  | 'unknown'
  | 'healthy'
  | 'degraded'
  | 'unhealthy';

export function statusKesehatanEfektif(
  p: Pick<Provider, 'id' | 'enabled' | 'last_health_status'>,
  penanda: ReadonlySet<string>,
): StatusKesehatanEfektif {
  if (!p.enabled) return 'disabled';
  if (penanda.has(p.id)) return 'unknown';
  if (p.last_health_status === 'healthy') return 'healthy';
  if (p.last_health_status === 'degraded') return 'degraded';
  if (p.last_health_status === 'unhealthy') return 'unhealthy';
  return 'unknown';
}
