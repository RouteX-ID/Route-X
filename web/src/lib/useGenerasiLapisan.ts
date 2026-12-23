import { useEffect, useRef } from 'react';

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
) {
  const generasiRef = useRef(0);
  const terbukaSebelumnyaRef = useRef(false);
  const kunciSebelumnyaRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const baruBuka = terbuka && !terbukaSebelumnyaRef.current;
    const targetBerganti =
      terbuka &&
      kunciSebelumnyaRef.current !== undefined &&
      kunciSebelumnyaRef.current !== kunciTarget;
    terbukaSebelumnyaRef.current = terbuka;
    kunciSebelumnyaRef.current = kunciTarget;
    if (baruBuka || targetBerganti) generasiRef.current += 1;
  }, [terbuka, kunciTarget]);
  return {
    tangkap: () => generasiRef.current,
    masihAktif: (generasi: number) => generasi === generasiRef.current,
    batalkan: () => {
      generasiRef.current += 1;
    },
  };
}
