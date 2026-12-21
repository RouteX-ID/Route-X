import React from 'react';
import { kelasSelKepalaPadat, kelasSelKepalaPadatKanan } from '../common/DataTableShell';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// Refaktor UI/UX Des 2026: kepala tabel Permintaan SATU sumber untuk
// tabel asli dan kerangkanya (dulu disalin dua kali dan kerangka
// memakai padding sendiri). Satu kolom per nilai — kolom gabungan lama
// ("Token & Biaya", "Durasi & TTFT", "Waktu & Klien") memaksa dua
// baris teks per sel. Kolom angka rata kanan; kolom latensi berlabel
// persis "Latensi" (umum.latensi). Visibilitas responsif kolom
// (TTFT/ID dari lg, Klien dari xl) harus sama dengan RequestTableRow.
export const KepalaTabelPermintaan: React.FC = () => {
  const { t } = useBahasa();
  return (
    <thead>
      <tr className="border-b border-border/60">
        <th scope="col" className={kelasSelKepalaPadat}>{t('permintaan.kolomStatus')}</th>
        <th scope="col" className={kelasSelKepalaPadat}>{t('permintaan.waktu')}</th>
        <th scope="col" className={kelasSelKepalaPadat}>{t('permintaan.model')}</th>
        <th scope="col" className={kelasSelKepalaPadat}>{t('permintaan.penyedia')}</th>
        <th scope="col" className={kelasSelKepalaPadatKanan}>{t('permintaan.kolomToken')}</th>
        <th scope="col" className={kelasSelKepalaPadatKanan}>{t('permintaan.kolomBiaya')}</th>
        <th scope="col" className={kelasSelKepalaPadatKanan}>{t('umum.latensi')}</th>
        <th scope="col" className={`${kelasSelKepalaPadatKanan} hidden lg:table-cell`}>TTFT</th>
        <th scope="col" className={`${kelasSelKepalaPadat} hidden xl:table-cell`}>{t('permintaan.kolomKlien')}</th>
        <th scope="col" className={`${kelasSelKepalaPadat} hidden lg:table-cell`}>{t('permintaan.kolomId')}</th>
        <th scope="col" className={kelasSelKepalaPadatKanan}>
          <span className="sr-only">{t('permintaan.kolomAksi')}</span>
        </th>
      </tr>
    </thead>
  );
};
