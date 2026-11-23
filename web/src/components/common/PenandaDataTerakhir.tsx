import React from 'react';

interface PenandaDataTerakhirProps {
  /** Kalimat penanda; bawaan adalah kalimat standar B-650. */
  pesan?: string;
}

/**
 * PenandaDataTerakhir adalah penanda "data terakhir" PERSISTEN
 * standar B-650 (Fase 30, CacheTab) yang diseragamkan B-668
 * (Fase 31) ke semua permukaan ber-state remote: tampil saat
 * sebuah permukaan menampilkan data lama di atas galat
 * muat-ulang yang persisten, dan menyatakan secara eksplisit
 * bahwa yang tampil adalah data terakhir yang berhasil dimuat —
 * bukan keadaan terukur saat ini. Tanpa kalimat ini, QueryError
 * yang mencolok pun tidak mengaitkan angka/kartu di bawahnya
 * sebagai data lama.
 */
export const PenandaDataTerakhir: React.FC<PenandaDataTerakhirProps> = ({ pesan }) => (
  <p
    role="status"
    className="mt-4 text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3"
  >
    {pesan ?? 'Data di bawah adalah data terakhir yang berhasil dimuat, bukan keadaan terukur saat ini.'}
  </p>
);
