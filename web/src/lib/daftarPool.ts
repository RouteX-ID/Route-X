import type { EgressPool } from '../types';
import { generasiSesiKini } from './identitasSesi';

// Ronde 20 temuan 8: daftar pool egress dibaca dua jalur —
// halaman Egress (loadPools lokal) dan cache ['egressPools']
// useDataProviders (Penyedia/wisaya/form inline). Satu
// pembaca bersama: nomor urut monotonik diambil saat GET
// DIMULAI, hasil hanya diterima bila urutannya tidak lebih
// lama dari hasil terakhir yang diterima.
// Ronde 21 temuan 1: token permintaan terikat generasi
// sesi — respons sesi lama yang tiba sesudah identitas
// berganti ditolak sebelum menyentuh cache/registri sesi
// baru; daftar terakhir + watermark terikat generasi.
let urutanTerakhirDiterbitkan = 0;
let urutanTerakhirDiterima = 0;
let daftarTerakhirDiterima: EgressPool[] | null = null;
let generasiDaftarTerakhir: number | null = null;

export interface TokenPermintaanPool {
  urutan: number;
  generasi: number;
}

export const urutanPermintaanPoolBerikutnya = (): number => {
  urutanTerakhirDiterbitkan = Math.max(
    Date.now(),
    urutanTerakhirDiterbitkan + 1,
  );
  return urutanTerakhirDiterbitkan;
};

export const tangkapPermintaanPool = (): TokenPermintaanPool => ({
  urutan: urutanPermintaanPoolBerikutnya(),
  generasi: generasiSesiKini(),
});

export interface HasilTerimaDaftarPool {
  diterima: boolean;
  sesiBerubah: boolean;
  hilangIds: string[];
}

export const terimaDaftarPool = (
  token: TokenPermintaanPool,
  items: EgressPool[],
): HasilTerimaDaftarPool => {
  if (token.generasi !== generasiSesiKini()) {
    return { diterima: false, sesiBerubah: true, hilangIds: [] };
  }
  if (generasiDaftarTerakhir !== token.generasi) {
    // Daftar pertama sesi ini: watermark sesi lama tidak
    // menolaknya, dan tidak ada pembanding hilang.
    generasiDaftarTerakhir = token.generasi;
    urutanTerakhirDiterima = 0;
    daftarTerakhirDiterima = null;
  }
  if (token.urutan < urutanTerakhirDiterima) {
    return { diterima: false, sesiBerubah: false, hilangIds: [] };
  }
  const idBaru = new Set(items.map((p) => p.id));
  const hilangIds = (daftarTerakhirDiterima ?? [])
    .map((p) => p.id)
    .filter((id) => !idBaru.has(id));
  urutanTerakhirDiterima = token.urutan;
  daftarTerakhirDiterima = items;
  return { diterima: true, sesiBerubah: false, hilangIds };
};

// DELETE lokal terkonfirmasi sudah mengumumkan sendiri;
// buang dari daftar pembanding agar refresh konfirmasi
// tidak mengumumkan ulang (ronde 21 temuan 5).
export const buangPoolDariDaftarTerakhir = (poolId: string): void => {
  if (daftarTerakhirDiterima) {
    daftarTerakhirDiterima = daftarTerakhirDiterima.filter(
      (p) => p.id !== poolId,
    );
  }
};

export const daftarPoolTerakhirDiterima = (): {
  urutan: number;
  items: EgressPool[];
} | null =>
  daftarTerakhirDiterima === null ||
  generasiDaftarTerakhir !== generasiSesiKini()
    ? null
    : { urutan: urutanTerakhirDiterima, items: daftarTerakhirDiterima };

export const urutanPermintaanPoolTerakhirDiterbitkan = (): number =>
  urutanTerakhirDiterbitkan;

export const urutanDaftarPoolTerakhirDiterima = (): number =>
  generasiDaftarTerakhir !== generasiSesiKini()
    ? 0
    : urutanTerakhirDiterima;
