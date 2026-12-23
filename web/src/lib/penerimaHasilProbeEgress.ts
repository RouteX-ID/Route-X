import { useEffect, useRef } from 'react';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
} from './identitasSesi';
import type { EgressProbeFeedbackData } from '../components/egress/EgressProbeFeedback';

// Penerima hasil probe Egress yang AKTIF tampil (review
// Blacksmith PR h-black01#1 ronde 5 temuan 5): registry
// pending modul hanya melindungi kunci probe lintas
// remount, bukan kepemilikan hasilnya — panel sukses +
// rekonsiliasi daftar penyelesaian probe instance lama
// dulu menulis ke state instance yang sudah dilepas,
// sehingga bukti probe hilang dari halaman baru dan
// daftarnya tidak disegarkan. Halaman Egress
// mendaftarkan dirinya di sini selama lifecycle-nya,
// beridentitas sesi; penyelesaian probe yang pemiliknya
// sudah lepas meneruskan hasil + rekonsiliasi daftar ke
// penerima aktif sesi asalnya. Sesi login pengganti
// tidak pernah menerima hasil sesi lama. Tumpukan per
// sesi agar instance hasil remount yang terdaftar
// belakangan yang menang.
export interface PenerimaHasilProbeEgress {
  // Simpan panel hasil probe pool ini pada halaman
  // penerima. sidikKonfigurasi = snapshot konfigurasi
  // pemilik probe saat dimulai; penerima membandingkannya
  // dengan pool terbaca kini — beda berarti entri
  // historis berlabel konfigurasi lama, bukan panel kini.
  terimaHasilProbe: (
    feedback: EgressProbeFeedbackData,
    sidikKonfigurasi: string | null,
    // Ronde 6 temuan 10: nomor urut MULAI probe pemilik
    // hasil ini (monotonik tingkat modul) — penerima
    // memakai nomor asli itu untuk urutan panel + batas
    // DELETE, bukan nomor baru saat hasil diterima.
    seq: number,
  ) => void;
  // Rekonsiliasi daftar pool halaman penerima
  // (loadPools(true) instance itu).
  rekonsiliasiDaftar: () => void;
}

// Ronde 6 temuan 10: urutan mulai probe monotonik
// tingkat modul — seq per instance halaman mengulang
// dari nol sesudah remount, sehingga probe lama yang
// selesai belakangan tampil di atas probe yang dimulai
// sesudah remount dan batas DELETE instance baru tidak
// mencakup probe instance lama.
let urutanProbeTerakhir = 0;
const urutanProbeTerakhirPerPool = new Map<string, number>();
export const urutanProbeBerikutnya = (poolId?: string): number => {
  urutanProbeTerakhir += 1;
  if (poolId !== undefined) {
    urutanProbeTerakhirPerPool.set(poolId, urutanProbeTerakhir);
  }
  return urutanProbeTerakhir;
};
export const urutanProbeKini = (): number => urutanProbeTerakhir;
// Ronde 7 temuan 10: hasil probe tertunda (daftar
// penerima belum termuat) dibuang bila probe yang
// lebih baru atas pool yang sama sudah dimulai —
// panel lama tidak hidup lagi di belakang probe baru
// yang gagal.
export const urutanProbeTerakhirPool = (poolId: string): number =>
  urutanProbeTerakhirPerPool.get(poolId) ?? 0;

const penerimaPerSesi = new Map<
  string,
  Set<PenerimaHasilProbeEgress>
>();

const kunciSesi = (sesi: string | null) => JSON.stringify([sesi]);

function daftarkanPenerimaHasilProbeEgress(
  sesi: string | null,
  penerima: PenerimaHasilProbeEgress,
): () => void {
  const kunci = kunciSesi(sesi);
  let tumpukan = penerimaPerSesi.get(kunci);
  if (!tumpukan) {
    tumpukan = new Set();
    penerimaPerSesi.set(kunci, tumpukan);
  }
  tumpukan.add(penerima);
  return () => {
    tumpukan.delete(penerima);
    if (tumpukan.size === 0) penerimaPerSesi.delete(kunci);
  };
}

export function penerimaHasilProbeEgressAktif(
  sesi: string | null,
): PenerimaHasilProbeEgress | null {
  const tumpukan = penerimaPerSesi.get(kunciSesi(sesi));
  if (!tumpukan || tumpukan.size === 0) return null;
  return [...tumpukan][tumpukan.size - 1];
}

export function usePenerimaHasilProbeEgress(
  callback: PenerimaHasilProbeEgress,
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const penerimaRef = useRef<PenerimaHasilProbeEgress | null>(null);
  if (penerimaRef.current === null) {
    penerimaRef.current = {
      terimaHasilProbe: (feedback, sidik, seq) =>
        callbackRef.current.terimaHasilProbe(feedback, sidik, seq),
      rekonsiliasiDaftar: () =>
        callbackRef.current.rekonsiliasiDaftar(),
    };
  }
  useEffect(() => {
    const penerima = penerimaRef.current;
    if (!penerima) return;
    let lepas = daftarkanPenerimaHasilProbeEgress(
      identitasSesiKini(),
      penerima,
    );
    const lepasDengar = dengarkanPerubahanIdentitasSesi((baru) => {
      lepas();
      lepas = daftarkanPenerimaHasilProbeEgress(baru, penerima);
    });
    return () => {
      lepasDengar();
      lepas();
    };
  }, []);
}
