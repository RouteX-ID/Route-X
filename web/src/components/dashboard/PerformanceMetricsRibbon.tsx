import React from 'react';
import type { ObservabilitySummary } from '../../types';
import { formatUSD } from '../../utils/money';
import { formatToken, formatAngka, formatPersen } from '../../lib/formatToken';
import { formatDurasiMs } from '../../lib/formatWaktu';
import { Skeleton } from '../common/Skeleton';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface PerformanceMetricsRibbonProps {
  summary: ObservabilitySummary | null;
  isLoading?: boolean;
  loadError?: string | null;
  // B-1532: loadError lahir dari penolakan izin 403 (non-admin
  // memang tidak berizin atas endpoint data, B-102) — keterangannya
  // wajib menyebut izin, bukan menyuruh memeriksa koneksi.
  loadErrorIzin?: boolean;
  // D04: sub-teks galat tertaut ke daftar permintaan galat terfilter
  // (/requests?tab=errors) — opsional agar pemakai tanpa navigasi
  // tetap menampilkan teks polos, bukan tombol mati.
  onNavigate?: (path: string) => void;
}

// Fase 4 (Calm Console): empat kartu metrik menjadi strip KPI polos —
// tanpa kotak, tile ikon berwarna, dan footer dekoratif. Label, nilai,
// dan sub-info dipertahankan persis agar jangkar uji tidak berubah;
// hierarki kini dibawa tipografi dan garis pemisah tipis.
//
// B-228: selama ringkasan BELUM ada (sedang dimuat atau gagal dimuat),
// strip menampilkan "—" plus keterangan keadaan, BUKAN angka nol yang
// tampak sehat ("0 permintaan · 0.0% err" berwarna hijau) yang versi
// lama hasilkan dari `summary?.x ?? 0` untuk summary null. Angka hanya
// pernah dirender dari ringkasan nyata.
export const PerformanceMetricsRibbon: React.FC<PerformanceMetricsRibbonProps> = ({
  summary,
  isLoading = false,
  loadError = null,
  loadErrorIzin = false,
  onNavigate,
}) => {
  const { t, tJamak } = useBahasa();
  const belumAda = summary == null;
  const keteranganKeadaan = loadError
    ? loadErrorIzin
      ? t('dasbor.kpiGagalIzin')
      : t('dasbor.kpiGagalKoneksi')
    : isLoading
      ? t('dasbor.memuatData')
      : t('dasbor.belumAdaData');
  const errorRate = summary?.error_rate ?? 0;
  const isHealthyError = errorRate <= 5;
  // B-617: error-rate/P95 hanya bermakna bila ADA permintaan
  // terukur — summary nol-trafik menampilkan "—" netral, bukan
  // "0.0% err" emerald + "0 ms" yang tampak sehat.
  const adaPermintaan = (summary?.total_requests ?? 0) > 0;
  const totalTokens = summary?.total_tokens ?? 0;
  // Polesan P-07: format token bersama (dulu lokal "(n/1000).toFixed(1)k"
  // membuat 48 token tampil "0.0k").
  const formattedTokens = formatToken(totalTokens);

  // Panel KPI (instruksi Arpay 22 Nov 2026): keempat sel dibungkus
  // panel samar yang sama dengan panel grafik TrafficChart —
  // `bg-bg-surface-1/40` + `border-border/60` (perlakuan B-1614),
  // radius + padding mengikuti panel grafik; tata letak strip dan
  // isi tidak berubah. Skema lama (garis pemisah kiri di desktop)
  // gugur karena tiap sel kini berbatas panelnya sendiri.
  const selKelas =
    'min-w-0 bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5';
  const labelKelas =
    'text-label font-medium uppercase tracking-wider text-text-muted truncate block';
  // V-01 (Polesan #7): nilai KPI menyusut jujur — sel min-w-0 +
  // nilai truncate ber-title nilai penuh. Nilai ekstrem (biaya
  // agregat ≥8 digit dolar, lebar 193px) sebelumnya meluber dari
  // sel grid ponsel (132–167px) dan bertabrakan dengan KPI
  // tetangga; kini terpotong ber-elipsis dan nilai penuh terbaca
  // lewat title. Nilai wajar tidak berubah tampilannya.
  const nilaiKelas =
    'mt-1.5 text-2xl sm:text-[28px] leading-none font-semibold text-text-primary tabular-nums tracking-tight truncate';
  // Polesan P-19: di bawah 480px sub-keterangan membungkus alami —
  // truncate satu baris memotongnya di ponsel ("8 permintaan belum
  // berha…"); >=480px perilaku lama dipertahankan.
  const subKelas =
    'mt-2 text-label text-text-muted font-mono tabular-nums min-[480px]:truncate';

  // R-06 (Polesan #3): keadaan memuat memakai bahasa yang sama
  // dengan Observabilitas/Permintaan — kerangka pulse + teks
  // pendamping — bukan teks saja di atas nilai "—". Cabang galat
  // dan kosong di bawah tidak berubah.
  if (belumAda && isLoading && !loadError) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5 animate-pulse">
        <div className={selKelas}>
          <span className={labelKelas}>{t('dasbor.totalPermintaan')}</span>
          <Skeleton className="mt-2 h-7 w-20" />
          <div className={subKelas}>{keteranganKeadaan}</div>
        </div>
        <div className={selKelas}>
          <span className={labelKelas}>{t('umum.totalToken')}</span>
          <Skeleton className="mt-2 h-7 w-16" />
          <Skeleton className="mt-2 h-3 w-24" />
        </div>
        <div className={selKelas}>
          <span className={labelKelas}>{t('dasbor.estimasiBiaya')}</span>
          <Skeleton className="mt-2 h-7 w-16" />
          <Skeleton className="mt-2 h-3 w-20" />
        </div>
        <div className={selKelas}>
          <span className={labelKelas}>{t('umum.latensi')}</span>
          <Skeleton className="mt-2 h-7 w-16" />
          <Skeleton className="mt-2 h-3 w-24" />
        </div>
      </div>
    );
  }

  if (belumAda) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5">
        <div className={selKelas}>
          <span className={labelKelas}>{t('dasbor.totalPermintaan')}</span>
          <div className={nilaiKelas}>—</div>
          <div className={subKelas}>{keteranganKeadaan}</div>
        </div>
        <div className={selKelas}>
          <span className={labelKelas}>{t('umum.totalToken')}</span>
          <div className={nilaiKelas}>—</div>
          <div className={subKelas}>—</div>
        </div>
        <div className={selKelas}>
          <span className={labelKelas}>{t('dasbor.estimasiBiaya')}</span>
          <div className={nilaiKelas}>—</div>
          <div className={subKelas}>—</div>
        </div>
        <div className={selKelas}>
          <span className={labelKelas}>{t('umum.latensi')}</span>
          <div className={nilaiKelas}>—</div>
          <div className={subKelas}>—</div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5">
      {/* Metrik 1: Total Requests */}
      <div className={selKelas}>
        <span className={labelKelas}>{t('dasbor.totalPermintaan')}</span>
        <div className={nilaiKelas} title={formatAngka(summary?.total_requests ?? 0)}>{formatAngka(summary?.total_requests ?? 0)}</div>
        <div className={subKelas}>
          <span>{t('dasbor.berhasilJumlah', { jumlah: formatAngka(summary?.success_requests ?? 0) })}</span>
          <span aria-hidden="true"> · </span>
          {adaPermintaan && onNavigate ? (
            <button
              type="button"
              onClick={() => onNavigate('/requests?tab=errors')}
              aria-label={t('dasbor.lihatDaftarGalat', { persen: formatPersen(errorRate) })}
              className={`inline-flex items-center min-h-[44px] sm:min-h-[28px] rounded cursor-pointer hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${isHealthyError ? 'text-emerald-400' : 'text-rose-400'}`}
            >
              {t('dasbor.galatPersen', { persen: formatPersen(errorRate) })}
            </button>
          ) : (
            <span className={adaPermintaan ? (isHealthyError ? 'text-emerald-400' : 'text-rose-400') : 'text-text-muted'}>
              {adaPermintaan ? t('dasbor.galatPersen', { persen: formatPersen(errorRate) }) : t('dasbor.galatKosong')}
            </span>
          )}
        </div>
      </div>

      {/* Metrik 2: Total Tokens */}
      <div className={selKelas}>
        <span className={labelKelas}>{t('umum.totalToken')}</span>
        <div className={nilaiKelas} title={formattedTokens}>{formattedTokens}</div>
        <div className={subKelas}>
          {t('dasbor.masukKeluar', {
            masuk: formatToken(summary?.prompt_tokens ?? 0),
            keluar: formatToken(summary?.completion_tokens ?? 0),
          })}
        </div>
      </div>

      {/* Metrik 3: Estimated Cost */}
      <div className={selKelas}>
        <span className={labelKelas}>{t('dasbor.estimasiBiaya')}</span>
        {/* W2-13: presisi total periode disamakan 4 digit seperti
            Observability (sebelumnya 8 — angka yang sama terbaca
            berbeda antarlayar). */}
        <div className={nilaiKelas} title={formatUSD(summary?.total_cost_usd, 4)}>{formatUSD(summary?.total_cost_usd, 4)}</div>
        <div className={subKelas}>
          {(summary?.unpriced_requests ?? 0) > 0
            ? tJamak('dasbor.belumBertarifSatu', 'dasbor.belumBertarifLain', summary?.unpriced_requests ?? 0)
            : t('dasbor.kumulatifJendela')}
        </div>
      </div>

      {/* Metrik 4: P95 Latency */}
      <div className={selKelas}>
        <span className={labelKelas}>{t('umum.latensi')}</span>
        <div className={nilaiKelas} title={summary?.p95_latency_ms != null ? formatDurasiMs(summary.p95_latency_ms) : '—'}>{summary?.p95_latency_ms != null ? formatDurasiMs(summary.p95_latency_ms) : '—'}</div>
        <div className={subKelas}>
          {t('dasbor.rataRata', { nilai: summary?.avg_latency_ms != null ? formatDurasiMs(summary.avg_latency_ms) : '—' })}
        </div>
      </div>
    </div>
  );
};
