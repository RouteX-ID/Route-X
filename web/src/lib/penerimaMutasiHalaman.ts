import { useEffect, useRef } from 'react';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
} from './identitasSesi';
import type { HasilMutasiPool } from './kesehatanPenyedia';

// Penerima penyelesaian mutasi halaman yang AKTIF tampil
// (review Blacksmith PR h-black01#1 ronde 7 temuan 4):
// simpan aturan/pool yang selesai sesudah halaman remount
// dulu hanya memanggil onSuccess instance lama — daftar
// lokal halaman baru (yang GET awalnya sudah selesai
// dengan data lama) tidak dimuat ulang dan hasil
// simulasi halaman baru tidak dibatalkan. Halaman
// Perutean/Egress mendaftarkan dirinya di sini selama
// lifecycle-nya, beridentitas sesi; penyelesaian mutasi
// meneruskan rekonsiliasinya ke penerima aktif sesi
// asalnya (pola penerimaHasilProbeEgress). Sesi login
// pengganti tidak pernah menerima penyelesaian sesi
// lama. Tumpukan per halaman+sesi agar instance hasil
// remount yang terdaftar belakangan yang menang.
// Argumen opsional = ID pool yang berubah (Egress:
// label historis panel probe + generasi mutasi pool
// itu); Perutean mengabaikannya.
export type HalamanMutasi = 'perutean' | 'egress';
export type RekonsiliasiMutasiHalaman = (
  idBerubah?: string,
  termasukPenyedia?: boolean,
  idTerhapus?: string,
  jalurBerubah?: boolean,
  // Ronde 20 temuan 10: jenis penanda mutasi pool.
  jenisMutasi?: 'edit' | 'delete-confirmed' | 'ambiguous',
  // Ronde 21 temuan 6: baseline DTO / ekspektasi ambigu.
  hasilMutasi?: HasilMutasiPool,
) => void;

const penerimaPerKunci = new Map<
  string,
  Set<RekonsiliasiMutasiHalaman>
>();

const kunciPenerima = (halaman: HalamanMutasi, sesi: string | null) =>
  JSON.stringify([halaman, sesi]);

function daftarkanPenerimaMutasiHalaman(
  halaman: HalamanMutasi,
  sesi: string | null,
  penerima: RekonsiliasiMutasiHalaman,
): () => void {
  const kunci = kunciPenerima(halaman, sesi);
  let tumpukan = penerimaPerKunci.get(kunci);
  if (!tumpukan) {
    tumpukan = new Set();
    penerimaPerKunci.set(kunci, tumpukan);
  }
  tumpukan.add(penerima);
  return () => {
    tumpukan.delete(penerima);
    if (tumpukan.size === 0) penerimaPerKunci.delete(kunci);
  };
}

export function penerimaMutasiHalamanAktif(
  halaman: HalamanMutasi,
  sesi: string | null,
): RekonsiliasiMutasiHalaman | null {
  const tumpukan = penerimaPerKunci.get(kunciPenerima(halaman, sesi));
  if (!tumpukan || tumpukan.size === 0) return null;
  return [...tumpukan][tumpukan.size - 1];
}

export function usePenerimaMutasiHalaman(
  halaman: HalamanMutasi,
  callback: RekonsiliasiMutasiHalaman,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const penerimaRef = useRef<RekonsiliasiMutasiHalaman | null>(null);
  if (penerimaRef.current === null) {
    penerimaRef.current = (
      idBerubah,
      termasukPenyedia,
      idTerhapus,
      jalurBerubah,
      jenisMutasi,
      hasilMutasi,
    ) =>
      callbackRef.current(
        idBerubah,
        termasukPenyedia,
        idTerhapus,
        jalurBerubah,
        jenisMutasi,
        hasilMutasi,
      );
  }
  useEffect(() => {
    const penerima = penerimaRef.current;
    if (!penerima) return;
    let lepas = daftarkanPenerimaMutasiHalaman(
      halaman,
      identitasSesiKini(),
      penerima,
    );
    const lepasDengar = dengarkanPerubahanIdentitasSesi((baru) => {
      lepas();
      lepas = daftarkanPenerimaMutasiHalaman(halaman, baru, penerima);
    });
    return () => {
      lepasDengar();
      lepas();
    };
  }, [halaman]);
}

// Ronde 13 temuan 4: mutasi pemetaan model (sinkron/
// tambah/hapus, termasuk galat ambigu yang mungkin
// terapan) menyegarkan Perutean yang sudah terbuka —
// daftar model lokal + hasil simulasinya tidak boleh
// tertinggal dari pemetaan server terbaru. Draf aturan
// tidak disentuh penerima (resetSimulasi + loadRules).
export function umumkanMutasiPemetaanKePerutean(
  sesiAsal: string | null,
): void {
  if (identitasSesiKini() !== sesiAsal) return;
  penerimaMutasiHalamanAktif('perutean', sesiAsal)?.();
}
