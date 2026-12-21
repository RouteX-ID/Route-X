import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, RefreshCw, Sparkles } from 'lucide-react';
import { Button } from '../common/Button';
import type { SystemOverview } from '../../types';
import { formatUptime } from './utils';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useStatusSalin } from '../../lib/useStatusSalin';
import { copyTextToClipboard } from '../../utils/clipboard';
import { pesanGalatMentah } from '../../utils/error';
import { RUTE } from '../../lib/navigasi';

// Baris status Dasbor (Refaktor UI/UX Des 2026). Nama berkas/komponen
// "DashboardHero" dipertahankan agar impor tidak bergeser, tetapi bobot
// hero dibuang: tanpa judul besar terlihat, tanpa garis bawah pemisah,
// tanpa ikon hias per metrik, tanpa tombol "Integrasi CLI" (sudah ada
// di bilah sisi dan Panduan Cepat). Isinya kini yang dicari operator
// di puncak halaman: status gateway (titik + label), URL dasar yang
// dipakai klien beserta tombol salin, tiga angka ringkas, tautan ke
// Kesehatan Sistem, dan SATU aksi primer — aksi lain senyap (ghost).

export interface DashboardHeroProps {
  // Audit mandiri tahap 2 butir 11: label status gateway diturunkan
  // dari keberhasilan/kegagalan overview ITU SENDIRI, bukan galat
  // summary — summary gagal tidak membuat hero merah bila overview
  // segar sukses, dan overview gagal berulang tidak hijau dari
  // potret basi.
  overviewGagal?: boolean;
  // Penolakan izin 403 atas overview (non-admin B-102) — label
  // menyebut akses, bukan ketersediaan (semangat B-1537).
  overviewGagalIzin?: boolean;
  healthyProvidersCount: number;
  totalProvidersCount: number;
  // B-346: apakah daftar provider PERNAH benar-benar tiba — tanpa ini
  // "0/0 karena belum/gagal dimuat" tak terbedakan dari "0/0 terukur".
  providersTerukur: boolean;
  // Butir 8: hitungan x/y dari daftar provider parsial (listAll
  // terpotong) ditandai "+" — bukan hitungan lengkap.
  providersTerpotong?: boolean;
  overview: SystemOverview | null;
  isLoading: boolean;
  isRefreshing: boolean;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  // Jalan kembali membuka Panduan Cepat yang sudah ditutup (R1 Fase 2);
  // diisi Dashboard hanya selama panduan berstatus dismissed.
  onShowGuide?: () => void;
}

export const DashboardHero: React.FC<DashboardHeroProps> = ({
  overviewGagal = false,
  overviewGagalIzin = false,
  healthyProvidersCount,
  totalProvidersCount,
  providersTerukur,
  providersTerpotong = false,
  overview,
  isLoading,
  isRefreshing,
  onRefresh,
  onNavigate,
  onShowGuide,
}) => {
  const { t } = useBahasa();
  // URL dasar = origin tempat dasbor benar-benar disajikan + /v1
  // (B-1657: sama dengan contoh kode Panduan Cepat; bukan localhost
  // tertulis mati).
  const urlDasar = `${window.location.origin}/v1`;
  const [tersalin, tandaiTersalin, aturTersalin] = useStatusSalin(false);
  const [galatSalin, setGalatSalin] = useState<string | null>(null);

  // B-1067/B-1082: klaim "Tersalin" WAJIB menunggu hasil clipboard;
  // kegagalan dilaporkan jujur, tanpa klaim tersalin.
  // Butir 12/15: hanya klik salin TERAKHIR yang boleh menulis
  // keadaan (dua klik berurutan tidak menampilkan galat+tersalin
  // bersamaan), dan tidak ada setState sesudah unmount.
  const salinSeqRef = useRef(0);
  const terpasangRef = useRef(true);
  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
    };
  }, []);
  const salinUrl = async () => {
    const seq = ++salinSeqRef.current;
    try {
      await copyTextToClipboard(urlDasar);
      if (!terpasangRef.current || seq !== salinSeqRef.current) return;
      setGalatSalin(null);
      tandaiTersalin(true);
    } catch (err: unknown) {
      if (!terpasangRef.current || seq !== salinSeqRef.current) return;
      aturTersalin(false);
      setGalatSalin(pesanGalatMentah(err));
    }
  };

  // B-346: klaim "Beroperasi" digerbangi keberadaan overview — sumber
  // status gateway itu sendiri.
  const statusTidakDiketahui = !overviewGagal && !isLoading && overview === null;
  const labelStatus = overviewGagal
    ? overviewGagalIzin
      ? t('umum.aksesDitolak')
      : t('umum.gatewayTidakTersedia')
    : isLoading && overview === null
      ? t('dasbor.memuatStatus')
      : statusTidakDiketahui
        ? t('dasbor.statusTidakDiketahui')
        : t('dasbor.beroperasi');

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      {/* Judul tetap ada untuk kerangka heading pembaca layar (h1
          Header → h2 di sini), tetapi tidak lagi berbobot visual. */}
      <h2 className="sr-only">{t('dasbor.kontrolGateway')}</h2>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
        {/* B-285: selama muatan pertama, status TIDAK boleh mengklaim
            "Beroperasi" emerald. Putaran Bersih UI/UX (sasaran B-1540):
            WARNA mengikuti sebab yang sama dengan label — overviewGagal
            izin (403) NETRAL muted, rose hanya untuk ketidaktersediaan
            sungguhan. */}
        <div
          role="status"
          aria-live="polite"
          className={`inline-flex items-center gap-2 text-xs font-medium shrink-0 ${
            overviewGagal
              ? overviewGagalIzin
                ? 'text-text-muted'
                : 'text-rose-400'
              : (isLoading && overview === null) || statusTidakDiketahui
                ? 'text-text-muted'
                : 'text-emerald-400'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              overviewGagal
                ? overviewGagalIzin
                  ? 'bg-text-muted'
                  : 'bg-rose-500'
                : (isLoading && overview === null) || statusTidakDiketahui
                  ? 'bg-text-muted'
                  : 'bg-emerald-500'
            }`}
            aria-hidden="true"
          />
          <span>{labelStatus}</span>
        </div>

        {/* URL dasar klien + salin: hal pertama yang dibutuhkan untuk
            menyambungkan aplikasi; dulu hanya tersedia di dalam blok
            kode Panduan Cepat. */}
        <div className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
          <span className="text-label text-text-muted shrink-0">{t('dasbor.urlDasar')}</span>
          <code className="font-mono text-xs text-text-primary truncate" title={urlDasar}>
            {urlDasar}
          </code>
          <button
            type="button"
            onClick={() => void salinUrl()}
            aria-label={t('dasbor.salinUrlDasarAria')}
            className="inline-flex items-center justify-center shrink-0 w-11 h-11 sm:pointer-fine:w-7 sm:pointer-fine:h-7 rounded text-text-muted hover:text-text-primary hover:bg-bg-surface-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            {tersalin ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <span role="status" aria-live="polite" className={galatSalin ? 'text-label text-rose-400' : 'sr-only'}>
            {galatSalin ? t('umum.gagalMenyalin', { pesan: galatSalin }) : tersalin ? t('umum.tersalin') : ''}
          </span>
        </div>

        {/* Tiga angka ringkas, teks senyap tanpa ikon hias. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono text-text-secondary">
          <span>
            {/* B-285/B-346: hitungan upstream belum terukur → "—",
                bukan "0/0" karangan. */}
            <span className="text-text-primary font-medium">{providersTerukur ? `${healthyProvidersCount}/${totalProvidersCount}${providersTerpotong ? '+' : ''}` : '—'}</span>{t('dasbor.upstreamSehatAkhir')}
          </span>
          <span className="text-text-muted" aria-hidden="true">·</span>
          <span>
            {/* B-346: in-flight dari overview; tanpa overview "—". */}
            <span className="text-text-primary font-medium">{overview ? overview.in_flight_requests : '—'}</span>{t('dasbor.berjalanAkhir')}
          </span>
          {overview?.uptime_seconds !== undefined && (
            <>
              <span className="text-text-muted" aria-hidden="true">·</span>
              <span>
                {t('dasbor.waktuAktifAwal')}<span className="text-text-primary font-medium">{formatUptime(overview.uptime_seconds)}</span>
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onNavigate(RUTE.kesehatan)}
          className="inline-flex items-center gap-1 min-h-[44px] sm:pointer-fine:min-h-[28px] text-xs text-text-secondary hover:text-text-primary hover:underline cursor-pointer rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          {t('dasbor.tautanKesehatanSistem')}
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={onRefresh}
          isLoading={isLoading || isRefreshing}
          icon={<RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
          aria-label={t('dasbor.segarkanMetrikAria')}
        >
          {t('umum.segarkan')}
        </Button>

        {onShowGuide && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onShowGuide}
            aria-label={t('dasbor.bukaPanduanCepat')}
            icon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            {t('dasbor.panduan')}
          </Button>
        )}

        {/* Satu-satunya aksi primer baris status (B-898: nama kanonis
            halaman Permintaan pada aria-label; B-1662: label terlihat
            "Riwayat Permintaan"). */}
        <Button
          variant="primary"
          size="sm"
          onClick={() => onNavigate(RUTE.permintaan)}
          icon={<ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />}
          aria-label={t('dasbor.bukaHalamanPermintaan')}
        >
          {t('dasbor.riwayatPermintaan')}
        </Button>
      </div>
    </div>
  );
};
