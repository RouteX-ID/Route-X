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
// sudah tidak ada). Penyedia memakai kontrak penerima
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
  | 'aturanPerutean';

type PendengarEntitasTerhapus = (
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
) => void;

const pendengar = new Set<PendengarEntitasTerhapus>();

export function umumkanEntitasTerhapus(
  jenis: JenisEntitasTerhapus,
  id: string,
  sesiAsal: string | null,
): void {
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
