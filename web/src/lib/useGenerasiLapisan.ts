import { useEffect, useRef } from 'react';
import { useIdentitasSesi } from './identitasSesi';

// Generasi sesi lapisan (modal/drawer) — sapuan review
// Blacksmith PR h-black01#1 ronde 5 temuan 4: penyelesaian
// simpan asinkron lapisan lama tidak boleh menutup lapisan
// baru, membuka entitas yang sudah terhapus, menulis state
// draf lapisan baru, atau mematikan indikator simpannya.
// Generasi naik tiap lapisan dibuka baru dan tiap target
// lapisannya berganti selagi terbuka; pemanggil menangkap
// generasi saat simpan dimulai dan memeriksa masihAktif()
// sesudah tiap await sebelum operasi lanjutan/state/
// onClose. batalkan() untuk penutupan paksa sinkron
// (target aktif dihapus) sebelum onClose dipanggil.
// Invalidasi cache mutasi yang sudah terkirim TIDAK
// digerbang generasi ini — itu rekonsiliasi global, bukan
// milik lapisan.
export function useGenerasiLapisan(
  terbuka: boolean,
  kunciTarget?: string | null,
  // Review Blacksmith PR h-black01#1 ronde 6 temuan 2:
  // sesi lapisan baru wajib menginisialisasi status
  // simpannya sendiri — komponen tetap terpasang saat
  // tertutup, jadi boolean simpan sesi lama yang
  // finally-nya (benar) tidak boleh mengubah sesi baru
  // akan mengunci tombol/handler sesi baru selamanya
  // bila tidak direset di sini. Dedup simpan target
  // yang sama hidup terpisah di registry pending modul
  // (kunci per target), bukan di indikator UI ini.
  onSesiBaru?: () => void,
) {
  const generasiRef = useRef(0);
  const onSesiBaruRef = useRef(onSesiBaru);
  onSesiBaruRef.current = onSesiBaru;
  const terbukaSebelumnyaRef = useRef(false);
  // Sapuan ronde 11 temuan 2/7: identitas sesi berganti
  // selagi lapisan terbuka adalah sesi lapisan baru —
  // generasi naik (penyelesaian lama tidak menulis
  // state/menutup lapisan sesi pengganti) dan indikator
  // simpan diinisialisasi ulang lewat onSesiBaru.
  // Halaman Gateway juga mereset seluruh state-nya per
  // sesi; ini menjaga pemakaian komponen mandiri.
  const sesiKini = useIdentitasSesi();
  const sesiSebelumnyaRef = useRef(sesiKini);
  useEffect(() => {
    if (sesiSebelumnyaRef.current === sesiKini) return;
    sesiSebelumnyaRef.current = sesiKini;
    if (terbukaSebelumnyaRef.current) {
      generasiRef.current += 1;
      onSesiBaruRef.current?.();
    }
  }, [sesiKini]);
  const kunciSebelumnyaRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const baruBuka = terbuka && !terbukaSebelumnyaRef.current;
    const targetBerganti =
      terbuka &&
      kunciSebelumnyaRef.current !== undefined &&
      kunciSebelumnyaRef.current !== kunciTarget;
    terbukaSebelumnyaRef.current = terbuka;
    kunciSebelumnyaRef.current = kunciTarget;
    if (baruBuka || targetBerganti) {
      generasiRef.current += 1;
      onSesiBaruRef.current?.();
    }
  }, [terbuka, kunciTarget]);
  return {
    tangkap: () => generasiRef.current,
    masihAktif: (generasi: number) => generasi === generasiRef.current,
    batalkan: () => {
      generasiRef.current += 1;
    },
  };
}
