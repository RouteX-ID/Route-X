import { useSyncExternalStore } from 'react';

// Review Blacksmith PR h-black01#1 ronde 4 temuan 4:
// penjaga operasi berbayar/berbahaya yang hidup di state
// instance halaman (usePendingPerId) hilang saat halaman
// remount — navigasi ke katalog lalu kembali membuat Set
// kosong, sehingga Uji Inferensi kedua atas pemetaan yang
// sama lolos selagi POST pertama masih berjalan (token
// upstream berbayar dua kali). Registry ini hidup di
// tingkat modul seperti entitasTerhapus/penerima
// rekonsiliasi: kunci operasi bertahan lintas remount
// dalam dokumen yang sama. Kunci WAJIB memuat identitas
// sesi asal (lihat kunciPendingOperasi) — operasi sesi
// lama tidak mengunci operasi sesi penerus, dan
// penyelesaian instance lama hanya melepas kunci
// asalnya sendiri, bukan kunci operasi penerus yang
// kebetulan ber-ID sama. Snapshot immutable diganti tiap
// perubahan agar useSyncExternalStore membaca keadaan
// yang konsisten; pemakai menurunkan himpunan ID
// tampilannya dari snapshot itu (turunkanIdsPendingOperasi)
// sehingga kontrak prop komponen (Set ID pemetaan/penyedia/
// sesi) tidak berubah. Hanya operasi berbayar/berbahaya
// yang memakai registry ini (uji inferensi, probe
// penyedia/pool, sinkron model, refresh token OAuth);
// toggle bernilai eksplisit yang idempoten tetap
// usePendingPerId per instance.
export type JenisPendingOperasi =
  | 'ujiModel'
  | 'probePenyedia'
  | 'sinkronModel'
  | 'refreshOAuth'
  | 'probePoolEgress';

const kunciBerjalan = new Set<string>();
let snapshotBerjalan: ReadonlySet<string> = new Set();
const pendengar = new Set<() => void>();

const terbitkanSnapshot = () => {
  snapshotBerjalan = new Set(kunciBerjalan);
  for (const p of [...pendengar]) p();
};

const berlangganan = (p: () => void) => {
  pendengar.add(p);
  return () => {
    pendengar.delete(p);
  };
};

const bacaSnapshot = () => snapshotBerjalan;

// Kunci operasi: [jenis, identitas sesi asal, ...ID
// entitas]. JSON agar ID yang memuat pemisah apa pun
// tidak bertabrakan dengan gabungan ID lain.
export function kunciPendingOperasi(
  jenis: JenisPendingOperasi,
  sesiAsal: string | null,
  ...idEntitas: string[]
): string {
  return JSON.stringify([jenis, sesiAsal, ...idEntitas]);
}

// Turunkan himpunan ID tampil dari snapshot kunci:
// tanpa idInduk, ID pertama sesudah sesi yang dikembalikan
// (probe penyedia/pool, sinkron model); dengan idInduk,
// hanya kunci milik induk itu dan ID anaknya yang
// dikembalikan (uji model per penyedia aktif, refresh
// OAuth per penyedia aktif) — kontrak ModelsTab/
// KartuSesiOAuth tetap Set ID anak.
export function turunkanIdsPendingOperasi(
  kunci: ReadonlySet<string>,
  jenis: JenisPendingOperasi,
  sesiAsal: string | null,
  idInduk?: string,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const k of kunci) {
    let bagian: unknown;
    try {
      bagian = JSON.parse(k);
    } catch {
      continue;
    }
    if (!Array.isArray(bagian)) continue;
    if (bagian[0] !== jenis || bagian[1] !== sesiAsal) continue;
    if (idInduk !== undefined) {
      if (bagian[2] === idInduk && typeof bagian[3] === 'string') {
        ids.add(bagian[3]);
      }
    } else if (typeof bagian[2] === 'string') {
      ids.add(bagian[2]);
    }
  }
  return ids;
}

export function usePendingOperasiModul() {
  const kunci = useSyncExternalStore(
    berlangganan,
    bacaSnapshot,
    bacaSnapshot,
  );
  // Ref sinkron modul: klik kedua ditolak bahkan sebelum
  // render ulang menonaktifkan tombolnya, termasuk dari
  // instance hasil remount.
  const mulai = (k: string): boolean => {
    if (kunciBerjalan.has(k)) return false;
    kunciBerjalan.add(k);
    terbitkanSnapshot();
    return true;
  };
  const selesai = (k: string) => {
    if (kunciBerjalan.delete(k)) terbitkanSnapshot();
  };
  return { kunci, mulai, selesai };
}
