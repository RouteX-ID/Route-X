import React from 'react';
import { KpiStrip, KpiCell } from '../common/KpiStrip';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface RingkasanPenyediaProps {
  stripProviderTerukur: boolean;
  totalProvider: number;
  healthyCount: number;
  jumlahProviderAktif: number;
  stripPoolTerukur: boolean;
  jumlahPoolEgress: number;
  // Audit tahap 3: daftar penyedia terpotong — total/rasio
  // ditampilkan sebagai batas bawah (≥N), bukan angka pasti palsu.
  providerTerpotong?: boolean;
  // Audit tahap 3: strip sedang disegarkan (refetch) — aria-busy
  // tanpa opacity (kontras PR #281).
  menyegarkan?: boolean;
}

const labelKelas = 'text-label font-medium uppercase tracking-wider text-text-muted truncate block';
const nilaiKelas = 'mt-1.5 text-xl leading-none font-semibold tabular-nums tracking-tight truncate';

// Refaktor UI/UX Des 2026: strip ringkasan Penyedia kini KpiStrip
// bersama (satu panel, sel berpemisah garis rambut — sama dengan
// Dasbor/Analitik), menggantikan strip buatan tangan di ShowcasePreset.
// ShowcasePreset sendiri dihapus: katalog presetnya menduplikasi
// langkah pilih-preset wisaya Tambah Penyedia (CreateProviderModal),
// jadi halaman kini punya SATU pintu tambah penyedia.
// B-345/B-555 tetap: angka hanya dari sumber yang sudah tiba dan tidak
// sedang galat; selain itu "—". P-06/FE-14 tetap: warna rasio sehat
// semantik (semua sehat emerald, sebagian amber, nol sehat rose,
// daftar aktif kosong netral) dengan penyebut penyedia AKTIF.
// Enkripsi kunci bukan status — teksnya netral, tanpa aksen.
export const RingkasanPenyedia: React.FC<RingkasanPenyediaProps> = ({
  stripProviderTerukur,
  totalProvider,
  healthyCount,
  jumlahProviderAktif,
  stripPoolTerukur,
  jumlahPoolEgress,
  providerTerpotong = false,
  menyegarkan = false,
}) => {
  const { t } = useBahasa();
  // Terpotong: rasio belum pasti — warna netral, bukan vonis sehat.
  const warnaSehat = !stripProviderTerukur || providerTerpotong
    ? 'text-text-muted'
    : jumlahProviderAktif === 0
      ? 'text-text-primary'
      : healthyCount === jumlahProviderAktif
        ? 'text-emerald-400'
        : healthyCount === 0
          ? 'text-rose-400'
          : 'text-amber-400';

  return (
    <KpiStrip data-testid="ringkasan-penyedia" aria-busy={menyegarkan || undefined}>
      <KpiCell>
        <span className={labelKelas}>{t('penyedia.totalPenyedia')}</span>
        <div className={`${nilaiKelas} ${stripProviderTerukur ? 'text-text-primary' : 'text-text-muted'}`}>
          {stripProviderTerukur ? (providerTerpotong ? `≥${totalProvider}` : totalProvider) : '—'}
        </div>
      </KpiCell>
      <KpiCell>
        <span className={labelKelas}>{t('penyedia.statusSehatLabel')}</span>
        <div className={`${nilaiKelas} ${warnaSehat}`}>
          {stripProviderTerukur
            ? providerTerpotong
              ? `≥${healthyCount} / ≥${jumlahProviderAktif}`
              : `${healthyCount} / ${jumlahProviderAktif}`
            : '—'}
        </div>
      </KpiCell>
      <KpiCell>
        <span className={labelKelas}>{t('penyedia.poolEgress')}</span>
        <div className={`${nilaiKelas} ${stripPoolTerukur ? 'text-text-primary' : 'text-text-muted'}`}>
          {stripPoolTerukur ? jumlahPoolEgress : '—'}
        </div>
      </KpiCell>
      <KpiCell>
        <span className={labelKelas}>{t('penyedia.enkripsiKunci')}</span>
        {/* Teks sm (bukan angka xl): 11 karakter mono xl terpotong
            di sel ponsel 320px. */}
        <div className="mt-2 text-sm font-mono font-semibold text-text-primary truncate" title="AES-256-GCM">
          AES-256-GCM
        </div>
      </KpiCell>
    </KpiStrip>
  );
};
