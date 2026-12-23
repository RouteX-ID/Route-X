import type { EgressPool } from '../types';

// Ronde 20 temuan 8: daftar pool egress dibaca dua jalur —
// halaman Egress (loadPools lokal) dan cache ['egressPools']
// useDataProviders (Penyedia/wisaya/form inline). Dulu refresh
// Egress hanya memperbarui state lokal + registri sidik, jadi
// pool yang sudah terbukti terhapus di Egress masih tampil
// sebagai pilihan aktif di Penyedia selama staleTime cache.
// Kini satu pembaca bersama: nomor urut monotonik diambil
// saat GET DIMULAI (skala epoch-ms agar sebanding dengan
// urutan sidik lama), hasil hanya diterima bila urutannya
// tidak lebih lama dari hasil terakhir yang diterima, dan
// hasil diterima diterapkan ke cache bersama + registri
// sidik secara konsisten oleh pemanggilnya. dataUpdatedAt
// cache tetap terpisah untuk label reload uji model.
let urutanTerakhirDiterbitkan = 0;
let urutanTerakhirDiterima = 0;
let daftarTerakhirDiterima: EgressPool[] | null = null;

export const urutanPermintaanPoolBerikutnya = (): number => {
  urutanTerakhirDiterbitkan = Math.max(
    Date.now(),
    urutanTerakhirDiterbitkan + 1,
  );
  return urutanTerakhirDiterbitkan;
};

// true bila hasil ini diterima sebagai daftar terkini;
// false bila ada bacaan yang dimulai lebih baru sudah
// diterima lebih dulu (hasil ini basi, jangan diterapkan
// ke UI/cache/registri mana pun).
export const terimaDaftarPool = (
  urutan: number,
  items: EgressPool[],
): boolean => {
  if (urutan < urutanTerakhirDiterima) return false;
  urutanTerakhirDiterima = urutan;
  daftarTerakhirDiterima = items;
  return true;
};

export const daftarPoolTerakhirDiterima = (): {
  urutan: number;
  items: EgressPool[];
} | null =>
  daftarTerakhirDiterima === null
    ? null
    : { urutan: urutanTerakhirDiterima, items: daftarTerakhirDiterima };

export const urutanDaftarPoolTerakhirDiterima = (): number =>
  urutanTerakhirDiterima;
