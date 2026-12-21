import React from 'react';
import { LayoutGrid } from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { ITEM_BAWAH_PONSEL, itemNavigasi, pathAktif } from '../../lib/navigasi';

export interface MobileNavProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenMore: () => void;
  // B-1157: keadaan drawer navigasi — tombol "Lainnya" adalah pemicu
  // kedua untuk drawer yang sama dengan hamburger Header, jadi ia
  // membawa aria-expanded + aria-controls yang sama (pola Header
  // B-1061). Bawaan false = drawer tertutup.
  mobileMenuOpen?: boolean;
}

// Navigasi bawah ala aplikasi mobile Muse: 4 tujuan utama + tombol "Lainnya"
// yang membuka drawer berisi seluruh grup navigasi sidebar.
// Refaktor UI/UX Des 2026: tujuan diambil dari peta navigasi tunggal
// (lib/navigasi) agar label, ikon, dan path sama persis dengan bilah sisi.
const ITEMS = ITEM_BAWAH_PONSEL.map(itemNavigasi);

export const MobileNav: React.FC<MobileNavProps> = ({ currentPath, onNavigate, onOpenMore, mobileMenuOpen = false }) => {
  const { t } = useBahasa();
  return (
    <nav
      aria-label={t('navigasi.bawahMobile')}
      className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-bg-sidebar border-t border-border pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="grid grid-cols-5">
        {ITEMS.map((item) => {
          const Icon = item.ikon;
          // FE-40 (issue #49): potong query sebelum membandingkan —
          // sama seperti Sidebar, agar penanda aktif tidak gagal pada
          // rute ber-query.
          const isActive = pathAktif(currentPath) === item.path;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => onNavigate(item.path)}
              aria-label={t(item.label)}
              aria-current={isActive ? 'page' : undefined}
              className="flex flex-col items-center justify-center gap-1 min-h-[64px] h-16 py-1.5 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span
                className={`inline-flex items-center justify-center transition-colors ${
                  isActive ? 'text-text-primary' : 'text-text-muted'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <span
                className={`text-label leading-none ${isActive ? 'text-white font-medium' : 'text-text-muted'}`}
              >
                {t(item.label)}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenMore}
          aria-label={t('navigasi.lainnyaAria')}
          aria-expanded={mobileMenuOpen}
          aria-controls="drawer-navigasi-mobile"
          className="flex flex-col items-center justify-center gap-1 min-h-[64px] h-16 py-1.5 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          <span className="inline-flex items-center justify-center text-text-muted">
            <LayoutGrid className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="text-label leading-none text-text-muted">{t('navigasi.lainnya')}</span>
        </button>
      </div>
    </nav>
  );
};
