import React from 'react';
import { Menu, Search, BookOpen } from 'lucide-react';
import { Tooltip } from '../common/Tooltip';
import { useGatewayStatus } from '../../lib/useGatewayStatus';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface HeaderProps {
  title: string;
  subtitle?: string;
  // Refaktor UI/UX Des 2026: label grup peta navigasi (Pantau/Gateway/
  // Akses/Sistem) sebagai segmen pertama remah — menggantikan merek
  // "Route-X" yang sudah ada di bilah sisi. Tanpa grup (rute asing)
  // merek tetap tampil.
  grup?: string;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette?: () => void;
  // B-1061: keadaan drawer navigasi mobile milik App — hamburger
  // mengumumkannya lewat aria-expanded/aria-controls.
  mobileMenuOpen?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  grup,
  onOpenMobileMenu,
  onOpenCommandPalette,
  mobileMenuOpen = false,
}) => {
  const statusGateway = useGatewayStatus();
  const { t } = useBahasa();
  // D02: teks status panjang yang sama dipakai tampilan ≥sm dan nama
  // aksesibel wadah status — aria-label lama ("Status Telemetri
  // Gateway" saja) menimpa isi teksnya bagi teknologi bantu sehingga
  // nilai status tidak ikut terumumkan.
  const teksStatus =
    statusGateway === 'online'
      ? t('umum.gatewayAktif')
      : statusGateway === 'offline'
        ? t('umum.gatewayTidakTersedia')
        : statusGateway === 'terbatas'
          ? t('umum.aksesDitolak')
          : t('umum.memeriksaGateway');

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-border bg-bg-base px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 transition-colors">
      {/* Kiri: Mobile Hamburger + Breadcrumb tipis minimalis */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-expanded={mobileMenuOpen}
          aria-controls="drawer-navigasi-mobile"
          className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center p-1.5 text-text-secondary hover:text-white rounded-full bg-bg-surface-1 border border-border hover:bg-bg-surface-2 shrink-0 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          aria-label={t('navigasi.bukaMenu')}
        >
          <Menu className="w-4 h-4" aria-hidden="true" />
        </button>

        <nav aria-label={t('navigasi.jalur')} className="min-w-0 flex items-center gap-2 text-xs">
          {/* B-839: brand TIDAK boleh membelah kata. Tanda hubung pada
              "Route-X" adalah peluang patah baris lunak CSS, sehingga
              tanpa nowrap span flex ini menyusut sampai lebar "Route-"
              dan membelah menjadi dua baris ("Route-" / "X") di header
              ponsel (terbukti sapuan perangkat). shrink-0 + nowrap
              membuat lebar minimumnya selebar nama utuh; tekanan ruang
              diserap judul halaman yang memang ber-truncate. */}
          {/* B-1664: di bawah 480px segmen merek + pemisahnya
              disembunyikan (BUKAN dibelah — B-839 tetap dihormati)
              agar judul halaman mendapat ruang; merek tetap hidup
              di laci navigasi & sidebar. */}
          {/* Neon PR-4: segmen merek + pemisah juga sembunyi
              di md–lg (768–1023px, sidebar 232px sudah memuat
              merek) — terukur 768px judul panjang terpotong
              75/110px dan menempel pil status (gap 0). */}
          <span className="text-text-muted font-normal select-none shrink-0 whitespace-nowrap max-[479px]:hidden md:max-lg:hidden">{grup ?? 'Route-X'}</span>
          <span className="text-text-muted/60 select-none max-[479px]:hidden md:max-lg:hidden" aria-hidden="true">
            /
          </span>
          <h1 className="font-semibold text-text-primary tracking-tight truncate" title={title}>
            {title}
          </h1>
          {subtitle && (
            <>
              <span className="text-text-muted/60 select-none" aria-hidden="true">
                /
              </span>
              <span className="hidden md:inline-block text-text-muted truncate font-mono">
                {subtitle}
              </span>
            </>
          )}
        </nav>
      </div>

      {/* Kanan: Minimalist Status Dot + Search Keycap Pill + Actions */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Status Gateway: titik status saja — versi tinggal di Login & Pengaturan (Fase 4).
            Statusnya DITURUNKAN dari endpoint overview nyata (B-224), bukan
            klaim hijau hardcoded: gagal memuat tampil sebagai tidak tersedia.
            Penolakan izin 403 (non-admin, B-102) tampil netral sebagai
            "Akses Ditolak" — gateway hidup, akun saja yang tak berizin
            membaca status (B-1540). */}
        <div
          role="status"
          aria-label={`${t('umum.statusTelemetri')}: ${teksStatus}`}
          // Refaktor UI/UX Des 2026: fon sans seperti kontrol lain; SATU-
          // SATUNYA indikator status gateway di kerangka (bilah sisi tidak
          // lagi menggandakannya).
          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-bg-surface-1 border border-border text-xs"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              statusGateway === 'online'
                ? 'bg-status-success'
                : statusGateway === 'offline'
                  ? 'bg-status-error'
                  : 'bg-text-muted'
            }`}
            aria-hidden="true"
          />
          <span
            className={`hidden sm:inline font-medium ${
              statusGateway === 'online'
                ? 'text-emerald-400'
                : statusGateway === 'offline'
                  ? 'text-rose-400'
                  : 'text-text-muted'
            }`}
          >
            {teksStatus}
          </span>
          <span
            className={`sm:hidden font-medium ${
              statusGateway === 'online'
                ? 'text-emerald-400'
                : statusGateway === 'offline'
                  ? 'text-rose-400'
                  : 'text-text-muted'
            }`}
          >
            {statusGateway === 'online'
              ? t('umum.aktif')
              : statusGateway === 'offline'
                ? t('umum.terputus')
                : statusGateway === 'terbatas'
                  ? t('umum.terbatas')
                  : '…'}
          </span>
        </div>

        {/* Search button: clean minimal keycap pill (⌘K).
            B-1894: lebar sedang w-32, penuh 280px mulai lg —
            terukur render nyata 768px: w-[280px] menekan h1
            judul halaman hingga lebar 0 dan w-44 masih
            memotongnya di 32px (sidebar 232px); w-32 +
            kbd sembunyi di bawah lg memberi h1 ruang penuh. */}
        {onOpenCommandPalette && (
          <>
            {/* B-935: tombol di dalam tooltip ini ber-kelas sm:hidden
                (hanya tampil di ponsel) — hideOnMobile mengikuti
                keluarga B-874 agar gelembung hover (yang menjanjikan
                ⌘K) tidak tampil di konteks sentuh tanpa papan ketik. */}
            <Tooltip content={t('umum.cariCepat')} position="bottom" hideOnMobile>
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="sm:hidden min-w-[44px] min-h-[44px] flex items-center justify-center p-2 rounded-full bg-bg-surface-1 hover:bg-bg-surface-2 border border-border text-text-secondary hover:text-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                aria-label={t('umum.bukaPalet')}
              >
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden sm:inline-flex items-center gap-2 h-9 w-32 lg:w-[280px] max-w-full px-3 rounded-[9px] bg-bg-surface hover:bg-bg-surface-2 border border-border hover:border-border-hover text-xs text-text-secondary hover:text-white transition-colors group cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
              aria-label={t('umum.bukaPaletPintasan')}
            >
              <Search
                className="w-3.5 h-3.5 text-text-muted group-hover:text-white transition-colors"
                aria-hidden="true"
              />
              <span className="text-text-secondary group-hover:text-white text-xs truncate">{t('umum.cariCepatPlaceholder')}</span>
              <kbd
                className="ml-auto hidden lg:inline-block text-label font-mono px-1.5 py-0.5 rounded-full bg-bg-surface-2 text-text-secondary border border-border group-hover:text-white transition-colors"
                aria-hidden="true"
              >
                ⌘K
              </kbd>
            </button>
          </>
        )}

        {/* API Docs link */}
        <a
          href="/docs"
          target="_blank"
          rel="noopener noreferrer"
          className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[28px] rounded-md bg-bg-surface-1 hover:bg-bg-surface-2 border border-border hover:border-border-hover text-xs text-text-secondary hover:text-white transition-colors"
          aria-label={t('umum.dokumentasiApiAria')}
        >
          <BookOpen className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
          <span>{t('umum.dokumentasiApi')}</span>
        </a>

        {/* Refaktor UI/UX Des 2026: pil peran DIBUANG dari tajuk — peran
            sudah tampil di baris akun bilah sisi (satu tempat per fakta). */}
      </div>
    </header>
  );
};
