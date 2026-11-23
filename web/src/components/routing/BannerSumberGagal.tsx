import React from 'react';

interface BannerSumberGagalProps {
  // Nama sumber yang gagal saat daftar lamanya MASIH ADA
  // (cabang refetch): pilihan yang tampil adalah data terakhir.
  sumberBasi?: string | null;
  // Nama sumber yang gagal saat daftarnya memang belum pernah
  // termuat (cabang kosong): pilihan memang belum terukur.
  sumberKosong?: string | null;
  // Cadangan warisan untuk pemanggil yang hanya tahu gabungan
  // sumber gagal tanpa keadaan (prop sumberGagal lama): rumusan
  // tunggal lama dipertahankan untuk pemanggil itu.
  sumberGagal?: string | null;
}

/**
 * BannerSumberGagal — banner galat sumber di dalam drawer
 * RoutingRules yang SADAR KEADAAN PER SUMBER (B-679, Fase 33;
 * residu B-674 Putaran #20). Banner halaman sudah membedakan
 * cabang basi vs kosong sejak B-674, tetapi banner drawer
 * mewarisi rumusan tunggal B-449 "pilihan di bawah belum
 * terukur, bukan daftar kosong" untuk semua cabang — keliru
 * pada cabang refetch, ketika pilihan lama bernama justru
 * terender di drawer yang sama. Kini:
 * - sumber basi  → "pilihan di bawah memakai data terakhir
 *   yang berhasil dimuat, bukan keadaan terukur saat ini";
 * - sumber kosong → "pilihan di bawah belum terukur, bukan
 *   daftar kosong" (hanya di sini rumusan itu sah);
 * keduanya dapat tampil sekaligus, per sumber, seperti banner
 * halamannya. Simpan tetap digerbang total oleh prop
 * sumberGagal di drawer masing-masing — banner ini murni
 * kejujuran rumusan.
 */
export const BannerSumberGagal: React.FC<BannerSumberGagalProps> = ({
  sumberBasi,
  sumberKosong,
  sumberGagal,
}) => {
  if (!sumberBasi && !sumberKosong && !sumberGagal) return null;
  return (
    <p
      role="alert"
      className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3"
    >
      {sumberBasi && (
        <>
          Daftar gagal dimuat: {sumberBasi} — pilihan di bawah memakai data terakhir yang
          berhasil dimuat, bukan keadaan terukur saat ini.{' '}
        </>
      )}
      {sumberKosong && (
        <>Daftar gagal dimuat: {sumberKosong} — pilihan di bawah belum terukur, bukan daftar kosong.</>
      )}
      {!sumberBasi && !sumberKosong && sumberGagal && (
        <>Daftar gagal dimuat: {sumberGagal} — pilihan di bawah belum terukur, bukan daftar kosong.</>
      )}
    </p>
  );
};
