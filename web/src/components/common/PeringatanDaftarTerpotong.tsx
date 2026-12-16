import React from 'react';
import { InfoBanner } from './InfoBanner';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// PeringatanDaftarTerpotong — penanda visual daftar yang tidak terbaca
// utuh (sisa audit3 V-FF-28). `fetchAllPages` di api/request berhenti di
// batas aman (25 halaman / 5.000 item) dan menandai hasilnya `terpotong`;
// permukaan daftar yang memakai hasil itu wajib menampilkan penanda ini
// agar operator tidak mengira daftar yang tampil sudah lengkap.
export interface PeringatanDaftarTerpotongProps {
  // Frasa sumber daftar, mis. "provider" atau "aturan routing, model, dan provider".
  sumber: string;
  className?: string;
}

export const PeringatanDaftarTerpotong: React.FC<PeringatanDaftarTerpotongProps> = ({
  sumber,
  className = '',
}) => {
  const { t } = useBahasa();
  return (
  // B-1009: banner ini muncul SESUDAH muatan asinkron (daftar
  // terpotong diketahui dari hasil fetch) di 7 halaman — ia wajib
  // live region sopan. Dinyalakan di tingkat komponen ini, bukan
  // InfoBanner, karena InfoBanner juga dipakai konten statis.
  <InfoBanner
    variant="warning"
    liveRegion
    className={className}
    summary={t('umum.daftarTerpotong', { sumber })}
  />
  );
};
