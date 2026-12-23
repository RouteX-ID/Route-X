import { useEffect, useRef } from 'react';
import { identitasSesiKini } from './identitasSesi';

// Pengumuman penghapusan entitas yang TERKONFIRMASI
// sukses (sapuan review Blacksmith PR h-black01#1 ronde
// 3 temuan 4): DELETE pool egress / pemetaan model yang
// selesai sesudah halaman remount tidak boleh
// meninggalkan drawer edit pool / drawer harga pemetaan
// itu terbuka di halaman baru — entitasnya sudah hilang
// dari daftar, tetapi snapshot drawer-nya masih bisa
// diaksi (simpan edit / pasang harga ke entitas yang
// sudah tidak ada). Ronde 21 temuan 5: ketiadaan pool
// di daftar egress LENGKAP yang diterima juga bukti
// (endpoint tidak berhalaman/terpotong) dan diumumkan
// jalur rekonsiliasiPool. Penyedia memakai kontrak penerima
// rekonsiliasi halaman (penerimaRekonsiliasiPenyedia)
// karena state-nya milik halaman Penyedia; pool +
// pemetaan tidak punya halaman pemilik tunggal (drawer
// harga punya dua pintu), jadi pengumumannya registry
// modul sederhana ini. Review ronde 4 temuan 2: penyedia
// ikut diumumkan — cascade DELETE penyedia menghapus
// pemetaannya, jadi drawer harga pemetaan penyedia itu
// di katalog dan modal anak (tambah model manual,
// hubungkan akun ke pool) wajib tertutup walau drawer
// induknya ditangani penerima rekonsiliasi. Sapuan
// ronde 4: aturan perutean pola yang sama dengan pool
// (drawer edit/penyedia aturan yang dibuka kembali
// sesudah remount tidak bertahan sesudah DELETE
// terkonfirmasi). Hanya keberhasilan DELETE yang
// definitif yang diumumkan — galat ambigu tidak, dan
// ketiadaan ID di daftar mana pun tidak pernah menjadi
// bukti (daftar bisa terpotong). Terikat identitas sesi
// saat DELETE dimulai: penyelesaian operasi sesi lama
// tidak menutup drawer sesi penerus.
export type JenisEntitasTerhapus =
  | 'poolEgress'
  | 'pemetaanModel'
  | 'penyedia'
  | 'aturanPerutean'
  // Ronde 7 temuan 5: kredensial + sesi OAuth ikut
  // diumumkan (tanpa pendengar tutup lapisan) agar
  // versi penghapusan terkonfirmasinya di bawah bisa
  // membatalkan antrean PUT egress yang targetnya
  // sudah terhapus sebelum dispatch.
  | 'kredensial'
  | 'sesiOAuth';

type PendengarEntitasTerhapus = (
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
) => void;

const pendengar = new Set<PendengarEntitasTerhapus>();

// Ronde 7 temuan 5: versi penghapusan TERKONFIRMASI
// per sesi+jenis+ID di tingkat modul. Penjaga registry
// DELETE (pendingOperasiModul) hanya menjawab apakah
// DELETE sedang berjalan — antrean tulis yang dispatch
// sesudah DELETE selesai + kuncinya lepas lolos
// penjaga itu dan menulis ke entitas yang sudah
// hilang. Kerja tertunda menangkap versi ini saat
// pilihan/permintaan diterima dan membandingkannya
// lagi tepat sebelum dispatch/pengakuan hasil: versi
// bergerak berarti DELETE terkonfirmasi terjadi di
// antaranya. Hanya keberhasilan DELETE definitif
// yang menaikkan versi (umumkanEntitasTerhapus hanya
// dipanggil cabang sukses) — batal/gagal tidak.
// Terikat sesi asal seperti pengumumannya: hapus sesi
// lama tidak membatalkan kerja sesi penerus, dan ID
// buat-ulang yang dipilih sesudah penghapusan
// menangkap versi barunya sendiri.
const versiHapusPerEntitas = new Map<string, number>();
// Ronde 9 temuan 2: nomor urut penghapusan monoton
// global + urutan terakhir per sesi+jenis+ID. Kerja
// tertunda yang ID targetnya baru diketahui sesudah
// operasi pertama (POST penyedia wisaya) menangkap
// batas urutan SEBELUM operasi itu: DELETE sukses
// yang terjadi di antaranya — termasuk selagi
// pemrakarsa unmount dan kunci DELETE sudah lepas —
// terbaca dari urutan terakhir yang melewati batas,
// walau versi per entitas yang baru ditangkap
// sesudahnya sudah sama dengan versi pascapenghapusan.
let urutanHapusTerakhirGlobal = 0;
const urutanHapusPerEntitas = new Map<string, number>();

export function urutanHapusKini(): number {
  return urutanHapusTerakhirGlobal;
}

export function urutanHapusTerakhir(
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
): number {
  return urutanHapusPerEntitas.get(kunciVersiHapus(jenis, id, sesiAsal)) ?? 0;
}

// Pembungkus khusus penyedia untuk pemanggil .tsx
// (literal jenis di sana tertangkap sensus i18n).
export function urutanHapusPenyediaTerakhir(
  id: string,
  sesiAsal: string | null,
): number {
  return urutanHapusTerakhir('penyedia', id, sesiAsal);
}
const kunciVersiHapus = (
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
) => JSON.stringify([jenis, sesiAsal, id]);

export function versiEntitasTerhapus(
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
): number {
  return versiHapusPerEntitas.get(kunciVersiHapus(jenis, id, sesiAsal)) ?? 0;
}

export function umumkanEntitasTerhapus(
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
): void {
  const kunci = kunciVersiHapus(jenis, id, sesiAsal);
  versiHapusPerEntitas.set(kunci, (versiHapusPerEntitas.get(kunci) ?? 0) + 1);
  urutanHapusTerakhirGlobal += 1;
  urutanHapusPerEntitas.set(kunci, urutanHapusTerakhirGlobal);
  for (const p of [...pendengar]) p(jenis, id, sesiAsal);
}

export function useEntitasTerhapus(
  jenis: JenisEntitasTerhapus,
  onTerhapus: (id: string) => void,
): void {
  const callbackRef = useRef(onTerhapus);
  callbackRef.current = onTerhapus;
  useEffect(() => {
    const dengar: PendengarEntitasTerhapus = (j, id, sesiAsal) => {
      if (j !== jenis) return;
      if (identitasSesiKini() !== sesiAsal) return;
      callbackRef.current(id);
    };
    pendengar.add(dengar);
    return () => {
      pendengar.delete(dengar);
    };
  }, [jenis]);
}
