import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Activity,
  Terminal,
  Server,
  Network,
  GitFork,
  Coins,
  Sliders,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
  Code2,
  Laptop,
  Users,
  Webhook,
  ScrollText,
} from 'lucide-react';
import FocusTrap from 'focus-trap-react';
import { useAuth } from '../../context/AuthContext';
import { Tooltip } from '../common/Tooltip';
import { RouteXLogo } from '../common/RouteXLogo';
import { muatJumlahToolCli } from '../../lib/cliCount';
import { useGatewayStatus } from '../../lib/useGatewayStatus';
import { labelPeran } from '../../lib/labelStatus';
import { buatPenandaOverlay } from '../../lib/tumpukanOverlay';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

declare global {
  interface Window {
    __routexBodyLockCount?: number;
    __routexBodyLockPrevOverflow?: string;
  }
}

// Kunci body bersama lintas Modal/Drawer agar lapisan bertumpuk tidak saling melepas kunci.
function __acquireBodyLock(): void {
  window.__routexBodyLockCount = (window.__routexBodyLockCount || 0) + 1;
  if (window.__routexBodyLockCount === 1) {
    window.__routexBodyLockPrevOverflow = document.body.style.overflow;
  }
  document.body.style.overflow = 'hidden';
}

function __releaseBodyLock(): void {
  window.__routexBodyLockCount = Math.max(0, (window.__routexBodyLockCount || 1) - 1);
  if (window.__routexBodyLockCount === 0) {
    document.body.style.overflow = window.__routexBodyLockPrevOverflow ?? '';
  }
}

export interface SidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  isMobileOpen: boolean;
  setIsMobileOpen: (open: boolean) => void;
}

// B-1155/B-1156 (Putaran #23): rezim drawer mobile dinilai dari lebar
// viewport — gerbang md (768px), SAMA seperti kelas CSS di bawah
// (`md:static`, `md:translate-x-0`). `inert`/peran dialog hanya berlaku
// di bawah md; di md+ aside adalah sidebar statis yang selalu terlihat
// dan tidak boleh inert maupun ber-peran dialog. Pola matchMedia
// mengikuti Dashboard (lebar dinilai saat muat + langganan perubahan).
function useLayarKecil(): boolean {
  const [kecil, setKecil] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 767px)').matches,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setKecil(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return kecil;
}

interface NavItem {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentPath,
  onNavigate,
  isMobileOpen,
  setIsMobileOpen,
}) => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  // Ciut HANYA berlaku di desktop (audit3 V-FF-39): satu state isCollapsed
  // dulu dipakai bersama oleh sidebar desktop dan drawer mobile, jadi
  // sidebar yang diciutkan di desktop ikut tampil sebagai rel ikon 64px
  // saat dibuka sebagai drawer di ponsel. Drawer mobile selalu melebar.
  const efektifCiut = isCollapsed && !isMobileOpen;
  // Badge CLI dihitung dari registri backend (bukan konstanta): memuat
  // sekali per sesi lewat cache bersama di lib/cliCount.
  const [jumlahToolCli, setJumlahToolCli] = useState<number | null>(null);
  useEffect(() => {
    let hidup = true;
    muatJumlahToolCli().then((n) => {
      if (hidup) setJumlahToolCli(n);
    });
    return () => {
      hidup = false;
    };
  }, []);
  const { user, principal, logout } = useAuth();
  const { t } = useBahasa();
  const statusGateway = useGatewayStatus();
  // B-1155/B-1156: keadaan drawer mobile — dipakai untuk `inert` saat
  // tertutup dan peran dialog saat terbuka (lihat <aside> di bawah).
  const layarKecil = useLayarKecil();
  const drawerMobileTerbuka = layarKecil && isMobileOpen;
  const drawerMobileTertutup = layarKecil && !isMobileOpen;

  // B-1191 (Putaran #24): drawer yang dibuka di ponsel lalu viewport
  // membesar melewati md (768px) harus menutup. Tanpa ini, kunci gulir
  // body + FocusTrap dari efek di bawah tetap aktif di atas sidebar yang
  // sudah menjadi statis — sementara backdrop, tombol tutup X, dan
  // hamburger semuanya `md:hidden`, jadi tidak ada affordance tutup.
  // Ditutup HANYA pada peralihan ponsel→desktop (ref mengingat rezim
  // sebelumnya): bentuk "tutup kapan pun !layarKecil && isMobileOpen"
  // akan menutup drawer yang di-render terbuka di desktop sejak mount
  // dan mematahkan pengunci B-817; di produksi keduanya setara karena
  // keadaan desktop+terbuka hanya bisa muncul lewat peralihan ini.
  const layarKecilSebelumnyaRef = useRef(layarKecil);
  useEffect(() => {
    if (layarKecilSebelumnyaRef.current && !layarKecil && isMobileOpen) {
      setIsMobileOpen(false);
    }
    layarKecilSebelumnyaRef.current = layarKecil;
  }, [layarKecil, isMobileOpen, setIsMobileOpen]);

  // B-817: dalam mode mobile, sidebar adalah drawer — daftarkan ke
  // tumpukan overlay bersama selama terbuka.
  // B-828: mandat itu dilengkapi FocusTrap di sekeliling <aside>
  // (aktif hanya saat isMobileOpen) — sebelumnya fokus keyboard dapat
  // men-Tab keluar dari drawer navigasi yang terbuka ke konten di
  // belakangnya, tidak konsisten dengan Drawer/Modal/Palet yang
  // semuanya mengurung fokus. escapeDeactivates:false pada trap di
  // bawah menjaga Escape tidak menonaktifkan kurungan fokus.
  // B-1522 (keputusan Arpay 18 Nov 2026): jalur tutup Escape B-817
  // DIBUANG — fitur Escape dihilangkan dari seluruh aplikasi (satu-satunya pengecualian: Select
  // menutup dropdown/sheet-nya sendiri, B-1775); drawer
  // navigasi menutup lewat backdrop, tombol X, navigasi, atau
  // peralihan rezim ke desktop. Pendaftaran tumpukan + kunci body
  // tetap berjalan seperti sebelumnya.
  const penandaRef = useRef(buatPenandaOverlay());
  useEffect(() => {
    const penanda = penandaRef.current;
    if (!isMobileOpen) return;
    penanda.masuk();
    // B-929: sidebar mobile adalah overlay layar-penuh berbentuk drawer —
    // ikutkan ke kunci gulir body bersama (Drawer/Modal) selama terbuka,
    // agar halaman di belakang tidak ikut bergulir di ponsel. Cleanup
    // melepas kunci juga saat komponen terlepas dalam keadaan terbuka.
    __acquireBodyLock();
    return () => {
      __releaseBodyLock();
      penanda.keluar();
    };
  }, [isMobileOpen, setIsMobileOpen]);

  const navGroups: NavGroup[] = [
    {
      title: t('navigasi.grupRingkasan'),
      items: [
        { name: t('navigasi.dasbor'), path: '/', icon: LayoutDashboard },
        { name: t('navigasi.permintaan'), path: '/requests', icon: Terminal },
        { name: t('navigasi.observabilitas'), path: '/observability', icon: Activity },
      ],
    },
    {
      title: t('navigasi.grupPenyedia'),
      items: [
        { name: t('navigasi.penyedia'), path: '/upstreams/providers', icon: Server },
        { name: t('navigasi.perutean'), path: '/gateway/routing', icon: GitFork },
        { name: t('navigasi.integrasiCli'), path: '/cli-integrations', icon: Code2, badge: jumlahToolCli !== null ? String(jumlahToolCli) : undefined },
        { name: t('navigasi.poolEgress'), path: '/upstreams/egress', icon: Network },
      ],
    },
    {
      title: t('navigasi.grupAkses'),
      items: [
        // Konsolidasi Client (6 Des 2026): Client adalah satu-satunya
        // pintu kunci API + perangkat — menu Kunci API dilebur ke sini
        // dan Client pindah ke grup ini sebagai entri pertama.
        { name: t('navigasi.client'), path: '/client', icon: Laptop },
        { name: t('navigasi.pengguna'), path: '/access/users', icon: Users },
        { name: t('navigasi.anggaran'), path: '/gateway/budgets', icon: Coins },
      ],
    },
    {
      title: t('navigasi.grupSistem'),
      items: [
        { name: t('navigasi.webhook'), path: '/system/webhooks', icon: Webhook },
        { name: t('navigasi.logAudit'), path: '/system/audit-logs', icon: ScrollText },
        { name: t('navigasi.pengaturan'), path: '/system/settings', icon: Sliders },
      ],
    },
  ];

  return (
    <>
      {/* Mobile backdrop — z di atas MobileNav (z-40) dan di bawah aside
          (z-50) (audit3 V-FF-33): z yang sama dulu membuat urutan lukis
          menentukan pemenang sehingga ketukan bisa jatuh ke MobileNav.
          Gerbang rezim kerangka di berkas ini (backdrop, aside statis,
          tombol tutup, tombol ciut) adalah md (768px), BUKAN lg —
          Putaran Bersih UI/UX #1 MR-E: tata letak murni mengikuti lebar
          viewport, dan mode Desktop Chrome Android melaporkan ±980px
          yang pada gerbang lg tak pernah mencapai rezim desktop.
          Kepadatan item navigasi (lg:min-h/text) SENGAJA tetap lg —
          itu tata letak konten, bukan pergantian kerangka. */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[45] md:hidden"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* B-828: FocusTrap aktif hanya dalam mode drawer mobile
          (isMobileOpen); di desktop trap nonaktif dan <aside> berperilaku
          persis seperti sebelumnya. clickOutsideDeactivates sejajar
          Drawer — klik backdrop tetap menutup lewat handler backdrop
          di atas. */}
      <FocusTrap
        active={isMobileOpen}
        focusTrapOptions={{ escapeDeactivates: false, clickOutsideDeactivates: true }}
      >
      <aside
        id="drawer-navigasi-mobile"
        className={`fixed md:static top-0 left-0 bottom-0 z-50 flex flex-col bg-bg-sidebar border-r border-border transition-all duration-200 select-none ${
          efektifCiut ? 'w-[64px]' : 'w-[232px]'
        } ${isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
        aria-label={t('navigasi.bilahSisi')}
        // B-1155: saat tertutup di ponsel aside hanya digeser keluar
        // layar — tanpa `inert`, 16 tombol tak terlihat tetap dalam
        // urutan Tab. `inert` (React 19, atribut boolean) mengeluarkan
        // seluruh subtree dari urutan Tab + pohon aksesibilitas; hanya
        // saat tertutup di ponsel, agar sidebar desktop tidak mati.
        // B-1156: saat terbuka di ponsel aside adalah dialog modal
        // seperti Drawer/Modal/Palet — beri peran + aria-modal; saat
        // tertutup atau di desktop ia sidebar statis, tanpa peran.
        inert={drawerMobileTertutup || undefined}
        role={drawerMobileTerbuka ? 'dialog' : undefined}
        aria-modal={drawerMobileTerbuka ? true : undefined}
      >
        {/* Brand Header */}
        <div className={`h-14 flex items-center border-b border-border ${efektifCiut ? 'justify-center px-2' : 'justify-between px-4'}`}>
          <button
            type="button"
            className={`group flex items-center justify-center gap-2.5 overflow-hidden cursor-pointer text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded-md p-1 min-w-[44px] min-h-[44px] transition-colors ${efektifCiut ? '' : '-m-1'}`}
            onClick={() => onNavigate('/')}
            aria-label={t('navigasi.beranda')}
          >
            <RouteXLogo size={24} className="shrink-0" />

            {!efektifCiut && (
              <div className="flex items-center gap-2 truncate">
                <span className="font-semibold tracking-tight text-text-primary text-sm leading-none">
                  Route-X
                </span>
              </div>
            )}
          </button>

          {/* Tombol tutup drawer khusus mobile (V-FF-33): header drawer
              dulu tanpa tombol tutup sama sekali — satu-satunya jalan
              keluar adalah mengetuk backdrop. */}
          {isMobileOpen && (
            <button
              type="button"
              onClick={() => setIsMobileOpen(false)}
              aria-label={t('navigasi.tutupMenu')}
              className="md:hidden shrink-0 inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md text-text-secondary hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Navigation List */}
        <nav aria-label={t('navigasi.utama')} className="flex-1 overflow-y-auto px-2 py-3 space-y-4 scrollbar-thin">
          {navGroups.map((group, gIdx) => (
            <div key={gIdx} className="space-y-0.5">
              {!efektifCiut && (
                <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wider text-text-muted uppercase">
                  {group.title}
                </div>
              )}
              {efektifCiut && <div className="h-px bg-border my-1.5 mx-1" aria-hidden="true" />}
              {group.items.map((item) => {
                const Icon = item.icon;
                // FE-40 (issue #49): currentPath dapat membawa query
                // (mis. /gateway/budgets?tab=limits) — bandingkan hanya
                // bagian path-nya agar penanda menu aktif tidak gagal
                // pada rute ber-query.
                const isActive = currentPath.split('?')[0] === item.path;
                const buttonContent = (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(item.path);
                      setIsMobileOpen(false);
                    }}
                    aria-label={item.name}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full min-h-[44px] lg:min-h-[34px] flex items-center gap-2.5 px-2.5 py-1.5 text-xs lg:text-[13.5px] transition-colors rounded-[8px] group cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                      isActive
                        ? 'bg-bg-surface-2 text-white font-medium'
                        : 'text-text-secondary hover:text-white hover:bg-bg-surface-1'
                    } ${efektifCiut ? 'justify-center px-0' : ''}`}
                  >
                    <Icon
                      aria-hidden="true"
                      className={`w-4 h-4 flex-shrink-0 transition-colors ${
                        isActive ? 'text-accent-text' : 'text-text-muted group-hover:text-white'
                      }`}
                    />
                    {!efektifCiut && (
                      <div className="flex-1 flex items-center justify-between min-w-0">
                        <span className="truncate">{item.name}</span>
                        {item.badge && (
                          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-full bg-accent/15 text-accent-text border border-accent/30">
                            {item.badge}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );

                return efektifCiut ? (
                  <Tooltip key={item.path} content={item.name} position="right" className="w-full">
                    {buttonContent}
                  </Tooltip>
                ) : (
                  <React.Fragment key={item.path}>
                    {buttonContent}
                  </React.Fragment>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Compact Unified Footer: user info, gateway status, logout, and collapse */}
        {/* B-843: di viewport kecil footer ini duduk di tepi bawah layar
            (sidebar menjadi panel geser penuh) — padding bawahnya kini
            menghormati safe-area dengan lantai 0.5rem, pola max() B-824. */}
        <div className="p-2 border-t border-border bg-bg-sidebar flex flex-col gap-1.5 max-md:[padding-bottom:max(0.5rem,env(safe-area-inset-bottom,0px))]">
          {!efektifCiut && user ? (
            <div className="flex items-center justify-between px-2 py-1.5 rounded-md bg-bg-surface-1/60 border border-border text-xs">
              {/* User details */}
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className="w-6 h-6 rounded-full bg-bg-surface-2 text-text-primary flex items-center justify-center font-semibold text-[11px] shrink-0 border border-border"
                  aria-hidden="true"
                >
                  {user.display_name.charAt(0).toUpperCase()}
                </div>
                <div className="flex flex-col min-w-0 leading-tight">
                  <span className="text-xs font-medium text-text-primary truncate">
                    {user.display_name}
                  </span>
                  <span className="text-[11px] text-text-muted truncate font-mono">
                    {labelPeran(principal?.roles[0])}
                  </span>
                </div>
              </div>

              {/* Status indicator & Logout */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Indikator status diturunkan dari endpoint overview
                    nyata (B-224) — bukan label "Aktif" hardcoded.
                    Penolakan 403 untuk non-admin (B-102) tampil netral
                    "Akses Ditolak", bukan "Tidak Tersedia" (B-1540). */}
                <div
                  className={`flex items-center gap-1 text-[11px] font-mono mr-1 ${
                    statusGateway === 'online'
                      ? 'text-emerald-400'
                      : statusGateway === 'offline'
                        ? 'text-rose-400'
                        : 'text-text-muted'
                  }`}
                  title={
                    statusGateway === 'online'
                      ? t('umum.gatewayAktif')
                      : statusGateway === 'offline'
                        ? t('umum.gatewayTidakTersedia')
                        : statusGateway === 'terbatas'
                          ? t('umum.aksesDitolak')
                          : t('umum.statusGatewayTakDiketahui')
                  }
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
                  <span className="hidden xl:inline">
                    {statusGateway === 'online'
                      ? t('umum.aktif')
                      : statusGateway === 'offline'
                        ? t('umum.terputus')
                        : statusGateway === 'terbatas'
                          ? t('umum.terbatas')
                          : '…'}
                  </span>
                  <span className="sr-only">
                    {statusGateway === 'online'
                      ? t('umum.gatewayAktif')
                      : statusGateway === 'offline'
                        ? t('umum.gatewayTidakTersedia')
                        : statusGateway === 'terbatas'
                          ? t('umum.aksesDitolak')
                          : t('umum.statusGatewayTakDiketahui')}
                  </span>
                </div>
                <Tooltip content={t('navigasi.keluar')} position="top">
                  <button
                    type="button"
                    onClick={logout}
                    aria-label={t('navigasi.keluarAkun')}
                    className="p-1 min-w-[44px] min-h-[44px] lg:min-w-[28px] lg:min-h-[28px] inline-flex items-center justify-center text-text-secondary hover:text-rose-400 rounded-full hover:bg-bg-surface-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </Tooltip>
              </div>
            </div>
          ) : efektifCiut && user ? (
            <div className="flex flex-col items-center gap-2 py-1">
              <Tooltip content={`${user.display_name} (${labelPeran(principal?.roles[0])})`} position="right">
                <div
                  className="w-7 h-7 rounded-full bg-bg-surface-2 text-text-primary flex items-center justify-center font-semibold text-xs shrink-0 border border-border"
                  aria-hidden="true"
                >
                  {user.display_name.charAt(0).toUpperCase()}
                </div>
              </Tooltip>
              <Tooltip content={t('navigasi.keluarAkun')} position="right">
                <button
                  type="button"
                  onClick={logout}
                  aria-label={t('navigasi.keluarAkun')}
                  className="p-1.5 min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-text-secondary hover:text-rose-400 rounded-full hover:bg-bg-surface-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
          ) : null}

          {/* Collapser Toggle */}
          <div className="flex items-center justify-end px-1 pt-0.5">
            <Tooltip content={isCollapsed ? t('navigasi.perluas') : t('navigasi.ciutkan')} position="right">
              <button
                type="button"
                onClick={() => setIsCollapsed(!isCollapsed)}
                className={`hidden md:flex min-w-[28px] min-h-[28px] items-center justify-center rounded text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                  isCollapsed ? 'mx-auto' : 'ml-auto'
                }`}
                aria-label={isCollapsed ? t('navigasi.perluas') : t('navigasi.ciutkan')}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </Tooltip>
          </div>
        </div>
      </aside>
      </FocusTrap>
    </>
  );
};
