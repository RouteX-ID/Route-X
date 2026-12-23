import React from 'react';
import { KpiStrip, KpiCell } from '../common/KpiStrip';
import type { BackgroundJob, CircuitBreakerStatus } from '../../types';
import { formatWaktu } from '../../lib/formatWaktu';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { ItemPemeriksaan, RingkasanPemeriksaan } from './pemeriksaan';

// Strip KPI Kesehatan Sistem (Refaktor UI/UX Des 2026): jawaban satu
// pandang "apakah gateway sehat?" sebelum operator membaca panel.
// Setiap angka diturunkan dari data API yang SUDAH dimuat halaman —
// daftar periksa Uji Langsung, daftar pemutus sirkuit, daftar pekerja
// latar — tanpa metrik karangan. Sumber yang belum/gagal terukur
// tampil "—" dengan sebabnya, bukan nol (pola B-284/B-312).

// Label boleh membungkus di bawah 480px: pada 320px "STATUS
// KESELURUHAN" dulu terpotong (Refaktor UI/UX Des 2026).
const labelKelas = 'text-label font-medium uppercase tracking-wider text-text-muted block min-[480px]:truncate';
const nilaiKelas =
  'mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold tabular-nums tracking-tight truncate';
// Subteks maksimal dua baris di desktop: petunjuk "jalankan Uji
// Langsung di panel Pemeriksaan" dulu terpotong di 1440px.
const subKelas = 'mt-2 text-label text-text-muted font-mono tabular-nums min-[480px]:line-clamp-2';

// Warna titik = palet StatusDot (emerald/amber/rose/muted): warna
// hanya untuk status; kata statusnya tetap teks primer agar terbaca.
const TITIK_RINGKASAN: Record<RingkasanPemeriksaan, string> = {
  sehat: 'bg-emerald-400',
  terdegradasi: 'bg-amber-400',
  luring: 'bg-rose-400',
  ujiGagal: 'bg-amber-400',
  sebagian: 'bg-text-muted',
  belumDiuji: 'bg-text-muted',
};

export interface RingkasanKesehatanProps {
  ringkasan: RingkasanPemeriksaan;
  checks: ItemPemeriksaan[];
  ujiTerakhirPada: number | null;
  breakers: CircuitBreakerStatus[];
  // Daftar pemutus terukur = muatan terakhir berhasil dan tidak
  // sedang dimuat ulang (gerbang B-312/B-555 panel pemutus).
  breakersTerukur: boolean;
  breakersMemuat: boolean;
  jobs: BackgroundJob[];
  jobsTerukur: boolean;
  jobsMemuat: boolean;
}

export const RingkasanKesehatan: React.FC<RingkasanKesehatanProps> = ({
  ringkasan,
  checks,
  ujiTerakhirPada,
  breakers,
  breakersTerukur,
  breakersMemuat,
  jobs,
  jobsTerukur,
  jobsMemuat,
}) => {
  const { t } = useBahasa();
  const labelStatus = {
    sehat: t('kesehatan.statusSehat'),
    terdegradasi: t('kesehatan.statusTerdegradasi'),
    luring: t('kesehatan.statusLuring'),
    ujiGagal: t('kesehatan.statusUjiGagal'),
    sebagian: t('kesehatan.statusSebagian'),
    belumDiuji: t('kesehatan.statusBelumDiuji'),
  }[ringkasan];
  const sudahDiuji = ringkasan !== 'belumDiuji' && ringkasan !== 'ujiGagal';
  const lulus = checks.filter((c) => c.status === 'healthy').length;
  const terbuka = breakers.filter((b) => b.state === 'open').length;
  const adaUnknown = breakers.some((b) => b.state === 'unknown');
  const ujiCoba = breakers.filter((b) => b.state === 'half_open').length;
  const jobGagal = jobs.filter((j) => j.last_status === 'failed').length;
  const jobBelumJalan = jobs.filter((j) => !j.last_run_at).length;

  return (
    <KpiStrip aria-label={t('kesehatan.ringkasanAria')}>
      <KpiCell>
        <span className={labelKelas}>{t('kesehatan.kpiStatus')}</span>
        <div className="mt-1.5 flex items-center gap-2 min-w-0 min-h-[24px] sm:min-h-[28px]">
          <span className={`w-2 h-2 rounded-full shrink-0 ${TITIK_RINGKASAN[ringkasan]}`} aria-hidden="true" />
          <span className="text-base sm:text-lg leading-tight font-semibold text-text-primary tracking-tight truncate">
            {labelStatus}
          </span>
        </div>
        <div className={subKelas}>
          {ujiTerakhirPada !== null && ringkasan !== 'ujiGagal'
            ? t('kesehatan.ujiTerakhirPada', { waktu: formatWaktu(new Date(ujiTerakhirPada)) })
            : t('kesehatan.jalankanUjiPetunjuk')}
        </div>
      </KpiCell>

      <KpiCell>
        <span className={labelKelas}>{t('kesehatan.kpiPemeriksaan')}</span>
        {/* Sebelum uji (atau sesudah uji gagal) hitungan lulus belum
            terukur: "0/5" akan terbaca sebagai lima kegagalan. */}
        <div className={`${nilaiKelas} ${sudahDiuji ? 'text-text-primary' : 'text-text-muted'}`}>
          {sudahDiuji ? `${lulus}/${checks.length}` : '—'}
        </div>
        <div className={subKelas}>
          {sudahDiuji ? t('kesehatan.pemeriksaanLulus') : t('kesehatan.belumTerukurUji')}
        </div>
      </KpiCell>

      <KpiCell>
        <span className={labelKelas}>{t('kesehatan.kpiSirkuitTerbuka')}</span>
        <div
          className={`${nilaiKelas} ${
            !breakersTerukur || adaUnknown ? 'text-text-muted' : terbuka > 0 ? 'text-rose-400' : 'text-text-primary'
          }`}
        >
          {breakersTerukur && !adaUnknown ? terbuka : '—'}
        </div>
        <div className={subKelas}>
          {!breakersTerukur || adaUnknown
            ? breakersMemuat
              ? t('kesehatan.memuat')
              : t('kesehatan.tidakTersedia')
            : ujiCoba > 0
              ? t('kesehatan.sirkuitUjiCobaDipantau', { ujiCoba, total: breakers.length })
              : t('kesehatan.sirkuitDipantau', { total: breakers.length })}
        </div>
      </KpiCell>

      <KpiCell>
        <span className={labelKelas}>{t('kesehatan.kpiPekerjaGagal')}</span>
        <div
          className={`${nilaiKelas} ${
            !jobsTerukur ? 'text-text-muted' : jobGagal > 0 ? 'text-rose-400' : 'text-text-primary'
          }`}
        >
          {jobsTerukur ? jobGagal : '—'}
        </div>
        <div className={subKelas}>
          {!jobsTerukur
            ? jobsMemuat
              ? t('kesehatan.memuat')
              : t('kesehatan.tidakTersedia')
            : jobBelumJalan > 0
              ? t('kesehatan.pekerjaBelumJalanDariTotal', { belum: jobBelumJalan, total: jobs.length })
              : t('kesehatan.pekerjaDariTotal', { total: jobs.length })}
        </div>
      </KpiCell>
    </KpiStrip>
  );
};
