import { useEffect, useRef } from 'react';
import { daftarkanPemeriksaKotor } from './penjagaNavigasi';

// B-1234 (Putaran Bersih UI/UX #27): hook bersama untuk
// mendaftarkan keadaan kotor permukaan MANA PUN (halaman, drawer,
// modal) ke registri penjaga navigasi global (lib/penjagaNavigasi).
// Sebelum putaran ini registri hanya berisi satu pendaftar
// (Settings), sehingga penahan hashchange B-1222 dan navigate()
// App buta terhadap draf drawer/modal di halaman lain: tombol
// Kembali peramban membuang draf yang oleh penjaga tutup permukaan
// itu sendiri dijanjikan terlindungi.
//
// Semantik: selama `aktif` benar (mis. drawer terbuka, halaman
// terpasang), pemeriksa terdaftar dan adaPerubahanBelumTersimpan()
// membaca nilai `kotor` TERBARU lewat ref — pemeriksa registri
// memang dievaluasi lazim saat navigasi diminta, jadi nilainya
// selalu segar tanpa pendaftaran ulang tiap kali `kotor` berubah
// (pola ref yang sama dengan mintaNavigasiRef di App). Saat
// `aktif` gugur atau komponen ter-unmount, pendaftaran dilepas
// otomatis — penjaga tidak pernah menahan navigasi dari permukaan
// yang sudah tertutup.
export function useDaftarkanPemeriksaKotor(aktif: boolean, kotor: boolean): void {
  const kotorRef = useRef(kotor);
  useEffect(() => {
    kotorRef.current = kotor;
  });

  useEffect(() => {
    if (!aktif) return;
    return daftarkanPemeriksaKotor(() => kotorRef.current);
  }, [aktif]);
}
