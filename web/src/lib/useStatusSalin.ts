import { useCallback, useEffect, useRef, useState } from 'react';

// Status umpan-balik salin bersama (B-1904 R2): pola yang sama di
// sembilan permukaan — tandai nilai (true/id kunci), lalu reset
// otomatis sesudah 2000ms. Semantik dipertahankan persis dari salinan
// per berkas sebelumnya: clear-before-set (klik ulang memperpanjang
// jendela, B-921) dan timer dibersihkan saat unmount (B-927).
//
// `tandai` memasang nilai + menjadwalkan reset ke nilaiReset.
// `atur` memasang nilai tanpa menyentuh timer (mis. reset manual
// saat drawer dibuka kembali).

export function useStatusSalin<T>(nilaiReset: T) {
  const [nilai, setNilai] = useState<T>(nilaiReset);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const terpasangRef = useRef(false);

  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const tandai = useCallback(
    (baru: T) => {
      if (!terpasangRef.current) return;
      setNilai(baru);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setNilai(nilaiReset), 2000);
    },
    [nilaiReset],
  );

  const atur = useCallback((baru: T) => {
    setNilai(baru);
  }, []);

  return [nilai, tandai, atur] as const;
}
