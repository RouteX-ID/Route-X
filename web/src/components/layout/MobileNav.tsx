import React from 'react';
import { LayoutDashboard, Terminal, Server, Laptop, LayoutGrid } from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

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

interface MobileNavItem {
  name: KunciBahasa;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
}

// Navigasi bawah ala aplikasi mobile Muse: 4 tujuan utama + tombol "Lainnya"
// yang membuka drawer berisi seluruh grup navigasi sidebar.
const ITEMS: MobileNavItem[] = [
  { name: 'navigasi.dasbor', path: '/', icon: LayoutDashboard },
  { name: 'navigasi.permintaan', path: '/requests', icon: Terminal },
  { name: 'navigasi.penyedia', path: '/upstreams/providers', icon: Server },
  { name: 'navigasi.client', path: '/client', icon: Laptop },
];

export const MobileNav: React.FC<MobileNavProps> = ({ currentPath, onNavigate, onOpenMore, mobileMenuOpen = false }) => {
  const { t } = useBahasa();
  return (
    <nav
      aria-label={t('navigasi.bawahMobile')}
      className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-bg-sidebar border-t border-border pb-[env(safe-area-inset-bottom,0px)]"
    >
      <div className="grid grid-cols-5">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          // FE-40 (issue #49): potong query sebelum membandingkan —
          // sama seperti Sidebar, agar penanda aktif tidak gagal pada
          // rute ber-query.
          const isActive = currentPath.split('?')[0] === item.path;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => onNavigate(item.path)}
              aria-label={t(item.name)}
              aria-current={isActive ? 'page' : undefined}
              className="flex flex-col items-center justify-center gap-1 min-h-[64px] h-16 py-1.5 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <span
                className={`inline-flex items-center justify-center transition-colors ${
                  isActive ? 'text-accent-text' : 'text-text-muted'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <span
                className={`text-[11px] leading-none ${isActive ? 'text-white font-medium' : 'text-text-muted'}`}
              >
                {t(item.name)}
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
          <span className="text-[11px] leading-none text-text-muted">{t('navigasi.lainnya')}</span>
        </button>
      </div>
    </nav>
  );
};
