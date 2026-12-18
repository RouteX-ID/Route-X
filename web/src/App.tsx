import React, { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { usePenjagaPerubahan } from './lib/usePenjagaPerubahan';
import { adaPerubahanBelumTersimpan } from './lib/penjagaNavigasi';
import { mintaTabPengaturan } from './lib/tujuanTabPengaturan';
import { mintaTujuanCLI, ambilTujuanCLITertunda } from './lib/tujuanCLI';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { MobileNav } from './components/layout/MobileNav';
import { Login } from './pages/Login';
import { ChangePassword } from './pages/ChangePassword';
import { PageErrorBoundary } from './components/common/PageErrorBoundary';
import { WidgetErrorBoundary } from './components/common/WidgetErrorBoundary';
import { CommandPalette } from './components/common/CommandPalette';
import { adaLapisanTerbuka } from './lib/tumpukanOverlay';
import { RouteXLogo } from './components/common/RouteXLogo';
import { Loader2 } from 'lucide-react';
import { BahasaProvider, useBahasa } from './lib/bahasa/BahasaProvider';
import { t as terjemah } from './lib/bahasa/inti';

// Code-splitting dinamis via React.lazy() untuk memperkecil ukuran bundle awal dan mempercepat FCP
const Dashboard = React.lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const Observability = React.lazy(() => import('./pages/Observability').then((m) => ({ default: m.Observability })));
const Requests = React.lazy(() => import('./pages/Requests').then((m) => ({ default: m.Requests })));
const Providers = React.lazy(() => import('./pages/Providers').then((m) => ({ default: m.Providers })));
const Egress = React.lazy(() => import('./pages/Egress').then((m) => ({ default: m.Egress })));
const RoutingRules = React.lazy(() => import('./pages/RoutingRules').then((m) => ({ default: m.RoutingRules })));
const Budgets = React.lazy(() => import('./pages/Budgets').then((m) => ({ default: m.Budgets })));
const Webhooks = React.lazy(() => import('./pages/Webhooks').then((m) => ({ default: m.Webhooks })));
const Settings = React.lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const AuditLogs = React.lazy(() => import('./pages/AuditLogs').then((m) => ({ default: m.AuditLogs })));
const CLIIntegrations = React.lazy(() => import('./pages/CLIIntegrations').then((m) => ({ default: m.CLIIntegrations })));
const Client = React.lazy(() => import('./pages/Client').then((m) => ({ default: m.Client })));
// Halaman identitas: daftar akun admin dan status sesi.
const UsersPage = React.lazy(() => import('./pages/Users').then((m) => ({ default: m.UsersPage })));

// B-867: judul kanonis per rute — SATU sumber untuk <h1> Header
// (lewat getPageInfo di Shell) dan untuk document.title, agar tab
// peramban/riwayat/pengumuman pembaca layar membedakan halaman.
// Nama-nama ini adalah nama Sidebar (W4-B01); alias rute berbagi
// nama kanonis yang sama dengan rute utamanya.
function judulUntukPath(pathname: string): string {
  switch (pathname) {
    case '/observability':
      return terjemah('navigasi.observabilitas');
    case '/requests':
      return terjemah('navigasi.permintaan');
    case '/upstreams/providers':
    case '/providers':
    case '/upstreams/models':
    case '/models':
      return terjemah('navigasi.penyedia');
    case '/upstreams/egress':
    case '/egress':
      return terjemah('navigasi.poolEgress');
    case '/upstreams/routing':
    case '/gateway/routing':
    case '/routing':
    case '/gateway/breakers':
    case '/breakers':
      return terjemah('navigasi.perutean');
    case '/cli-integrations':
    case '/integrations':
      return terjemah('navigasi.integrasiCli');
    case '/client':
    case '/access/api-keys':
    case '/api-keys':
      // Konsolidasi Client (6 Des 2026): rute lama adalah redirect ke
      // /client (lihat getPageInfo) — alias berbagi judul kanonis yang
      // sama dengan rute utamanya, sesuai konvensi B-867 di atas.
      return terjemah('navigasi.client');
    case '/gateway/rate-limits':
    case '/rate-limits':
    case '/gateway/budgets':
    case '/budgets':
      return terjemah('navigasi.anggaran');
    case '/access/users':
    case '/users':
      return terjemah('navigasi.pengguna');
    case '/webhooks':
    case '/system/webhooks':
      return terjemah('navigasi.webhook');
    case '/system/settings':
    case '/settings':
      return terjemah('navigasi.pengaturan');
    case '/system/audit-logs':
    case '/audit-logs':
      return terjemah('navigasi.logAudit');
    case '/system/jobs':
    case '/system/diagnostics':
    case '/diagnostics':
      return terjemah('navigasi.observabilitas');
    case '/':
      return terjemah('navigasi.dasbor');
    default:
      // UI11: rute asing bukan Dasbor — judulnya sendiri agar tab
      // peramban/riwayat tidak menyamar sebagai halaman sah.
      return terjemah('navigasi.tidakDitemukanJudul');
  }
}

// UI04 (audit Astra): alias rute merender halaman yang sama dengan
// judul kanonis, tetapi Sidebar/MobileNav mencocokkan path mentah
// sehingga penanda aktif (visual + aria-current) hilang pada
// bookmark lama. Path kanonis KHUSUS penanda menu diturunkan di
// sini — satu tabel untuk kedua menu; hash, kueri, dan kunci
// halaman pengguna tidak diubah. Rute redirect eksplisit (models,
// rate-limits, api-keys) tidak dipetakan: penandanya mengikuti
// tujuan redirect-nya. Rute asing dibiarkan apa adanya (tanpa
// penanda), bukan dipaksa ke Dasbor.
const ALIAS_MENU: Record<string, string> = {
  '/providers': '/upstreams/providers',
  '/egress': '/upstreams/egress',
  '/routing': '/gateway/routing',
  '/upstreams/routing': '/gateway/routing',
  '/gateway/breakers': '/gateway/routing',
  '/breakers': '/gateway/routing',
  '/integrations': '/cli-integrations',
  '/budgets': '/gateway/budgets',
  '/users': '/access/users',
  '/webhooks': '/system/webhooks',
  '/settings': '/system/settings',
  '/audit-logs': '/system/audit-logs',
  '/system/jobs': '/observability',
  '/system/diagnostics': '/observability',
  '/diagnostics': '/observability',
};

function pathMenuKanonis(currentPath: string): string {
  const [pathname, searchStr] = currentPath.split('?');
  const kanonis = ALIAS_MENU[pathname] ?? pathname;
  return searchStr ? `${kanonis}?${searchStr}` : kanonis;
}

// UI02 zip kedua: kunci halaman CLI disamakan untuk alias
// (/integrations) dan kueri — memilih alat dari palet saat CLI
// sudah terbuka via alias/kueri menavigasi ke path kanonis dan
// dulu me-remount halaman (key=currentPath), membuang pilihan
// yang baru dikonsumsi instans lama. Dengan kunci kanonis,
// instans yang sama menerima event tujuan tanpa remount (kartu
// UI02: "bila CLI sudah terpasang, kirim satu event tanpa
// remount"); rute lain mempertahankan kunci currentPath persis.
function kunciHalaman(currentPath: string): string {
  const [pathname] = currentPath.split('?');
  if (pathname === '/cli-integrations' || pathname === '/integrations') {
    return '/cli-integrations';
  }
  return currentPath;
}

// Konsolidasi Client (B-1787): redirect rute TIDAK boleh dipanggil
// di tengah render getPageInfo (efek samping di render; rawan pada
// React 19 StrictMode). getPageInfo kini hanya MENANDAI redirectKe;
// komponen mungil ini menjalankannya dari useEffect sesudah render
// berkomitmen. Penjaga ref memastikan satu tujuan hanya dijalankan
// sekali per pemasangan (StrictMode menjalankan efek dua kali di
// mode pengembangan; navigate ke path aktif sendiri idempoten
// lewat B-1231, penjaga ini membuatnya tidak perlu diandalkan).
const EfekRedirect: React.FC<{ tujuan: string; jalankan: (path: string) => void }> = ({ tujuan, jalankan }) => {
  const sudahRef = useRef<string | null>(null);
  useEffect(() => {
    if (sudahRef.current !== tujuan) {
      sudahRef.current = tujuan;
      jalankan(tujuan);
    }
  }, [tujuan, jalankan]);
  return null;
};

const Shell: React.FC = () => {
  const { t, bahasa } = useBahasa();
  const { principal, user, isLoading } = useAuth();
  const [currentPath, setCurrentPath] = useState('/');
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  // B-1208 (Putaran #25): penjaga navigasi global — navigate
  // berkonsultasi ke pemeriksa-kotor terdaftar (registri
  // penjagaNavigasi, dievaluasi lazim saat dipanggil) dan BERTANYA
  // lewat confirmModal sebelum membuang draf halaman aktif; pola
  // yang sama dengan penjaga pindah tab B-1188 di Settings.
  // Keadaan bersih → pindah langsung, tanpa confirm.
  const { confirmModal } = useToast();
  const mintaNavigasi = usePenjagaPerubahan(confirmModal, adaPerubahanBelumTersimpan, {
    title: t('umum.penjagaJudul'),
    message: t('umum.penjagaPesan'),
    confirmText: t('umum.penjagaKonfirmasi'),
    cancelText: t('umum.penjagaBatal'),
    danger: true,
  });
  // Ref ke penjaga terbaru untuk listener hashchange yang dipasang
  // sekali: identitas mintaNavigasi berganti antar-render (opsi
  // konfirmasi adalah objek baru tiap render), jadi listener tidak
  // menangkapnya langsung dari closure pemasangan.
  const mintaNavigasiRef = useRef(mintaNavigasi);
  useEffect(() => {
    mintaNavigasiRef.current = mintaNavigasi;
  });

  // B-1222 (Putaran #26): hashchange dari LUAR navigate() — tombol
  // kembali/maju peramban dan edit hash manual — dulu memanggil
  // setCurrentPath langsung dan melewati penjaga B-1208 sepenuhnya.
  // Kini hash sah terakhir disimpan di hashSahRef: hashchange yang
  // hash-nya sama dengan hash sah bersifat idempoten (termasuk
  // hashchange yang dipicu navigate() sendiri dan pengembalian di
  // bawah); hash yang BERBEDA adalah navigasi eksternal dan
  // dijalankan lewat penjaga yang sama. Bila penjaga tidak
  // menjalankan callback-nya (operator membatalkan, atau konfirmasi
  // lain sedang berjalan sehingga dedup usePenjagaPerubahan
  // menahannya), hash peramban dikembalikan ke hash sah —
  // hashchange susulan dari pengembalian itu jatuh ke cabang
  // idempoten, jadi tidak ada dialog kedua dan tidak ada loop.
  const hashSahRef = useRef<string | null>(null);

  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.replace(/^#/, '') || '/';
      if (hashSahRef.current === null || hash === hashSahRef.current) {
        hashSahRef.current = hash;
        setCurrentPath(hash);
        return;
      }
      let diterima = false;
      const sesudahDitolak = () => {
        if (diterima) return;
        const sah = hashSahRef.current ?? '/';
        if ((window.location.hash.replace(/^#/, '') || '/') !== sah) {
          window.location.hash = sah;
        }
        setCurrentPath(sah);
      };
      void mintaNavigasiRef.current(() => {
        diterima = true;
        hashSahRef.current = hash;
        window.location.hash = hash;
        setCurrentPath(hash);
      }).then(sesudahDitolak, sesudahDitolak);
    };
    window.addEventListener('hashchange', handleHash);
    handleHash();
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  // UI02 zip kedua: niat CLI tertunda yang belum dikonsumsi
  // (halaman CLI belum terpasang, mis. chunk malas masih dimuat)
  // dibuang begitu rute aktif bukan CLI lagi — kunjungan CLI
  // berikutnya tidak boleh mewarisi pilihan basi itu.
  useEffect(() => {
    const [pathname] = currentPath.split('?');
    if (pathname !== '/cli-integrations' && pathname !== '/integrations') {
      ambilTujuanCLITertunda();
    }
  }, [currentPath]);

  // B-867: judul dokumen mengikuti rute dari sumber kanonis yang
  // sama dengan <h1> Header (judulUntukPath) — sebelumnya 15 rute
  // berbagi satu judul statis index.html sehingga tab peramban,
  // riwayat, dan pengumuman pergantian halaman tidak membedakan
  // halaman.
  // B-974..B-976: efek ini HANYA berlaku untuk cabang Shell. Tiga
  // cabang pra-shell di bawah memakai judulnya sendiri — sebelumnya
  // efek berjalan di semua cabang sehingga layar Masuk, "Memeriksa
  // sesi…", dan Perbarui Kata Sandi ikut berjudul "Dashboard —
  // Route-X" (judul mengikuti cabang yang tampil, bukan rute hash).
  useEffect(() => {
    if (isLoading) {
      document.title = `${t('umum.memeriksaSesi')} — Route-X`;
      return;
    }
    if (!principal || !user) {
      document.title = `${t('umum.masuk')} — Route-X`;
      return;
    }
    if (user.must_change_password) {
      document.title = `${t('umum.perbaruiKataSandi')} — Route-X`;
      return;
    }
    const [pathname] = currentPath.split('?');
    document.title = `${judulUntukPath(pathname)} — Route-X`;
  }, [currentPath, isLoading, principal, user, t, bahasa]);

  // B-809: palet tidak dibuka di atas lapisan overlay lain (Drawer/Modal/
  // sidebar mobile). Palet adalah lapisan tumpukan teratas; membukanya di
  // atas lapisan lain mencuri konteks lapisan bawah (di era Escape: satu
  // tekanan menutup dua lapisan sekaligus — fitur Escape dibuang oleh
  // B-1522, penjaga tumpukan ini tetap berlaku). Penjaga yang sama
  // berlaku untuk tombol Header dan pintasan Ctrl/⌘+K.
  const bukaPaletPerintah = () => {
    if (adaLapisanTerbuka()) return;
    setIsCommandPaletteOpen(true);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isCommandPaletteOpen) {
          setIsCommandPaletteOpen(false);
        } else {
          bukaPaletPerintah();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCommandPaletteOpen]);

  // Ronde 2 PR #61 (Codex P2): ganti=true memakai replaceState —
  // pengalihan rute lama tidak boleh menambah entri riwayat, kalau
  // tidak tombol Back terjebak bolak-balik ke hash lama.
  // UI02 + UI05 (audit Astra/e175746): sesudahDisetujui adalah efek
  // yang menjadi bagian dari niat navigasi (tujuan tool CLI dari
  // palet; identitas subtab Domain) — ia hanya berjalan di dalam
  // jalankanNavigasi, yaitu sesudah penjaga perubahan menyetujui
  // perpindahan (atau keadaan bersih). Pembatalan (atau dedup
  // konfirmasi yang sedang berjalan) membuang callback itu tanpa
  // efek samping; tidak ada keadaan tersimpan yang perlu
  // dibersihkan dan tab semula dipertahankan.
  // UI05 zip kedua: pindah subtab Domain pada halaman Pengaturan
  // yang sama tidak lagi lewat navigate ini — niatnya dikonsumsi
  // penjaga tab Settings (no-op bila sudah Domain, konfirmasi
  // hanya draf CacheTab); navigate di sini hanya untuk
  // kedatangan dari halaman lain / pemilihan tool CLI jinak.
  const navigate = (
    path: string,
    ganti = false,
    sesudahDisetujui?: () => void,
  ) => {
    const jalankanNavigasi = () => {
      // B-1222: hash sah diperbarui SEBELUM hash peramban ditulis,
      // agar hashchange yang dipicu penulisan ini jatuh ke cabang
      // idempoten penahan hashchange (bukan navigasi eksternal).
      hashSahRef.current = path;
      if (ganti) {
        window.history.replaceState(null, '', `#${path}`);
      } else {
        window.location.hash = path;
      }
      setCurrentPath(path);
      // Navigasi dari mana pun (palet perintah, hero, kartu) menutup drawer
      // mobile (audit3 V-FF-33): versi lama membiarkan drawer tetap terbuka
      // menutupi halaman tujuan di ponsel.
      setIsMobileOpen(false);
      // UI02/UI05: efek niat navigasi berjalan tepat sekali,
      // sesudah perpindahan benar-benar dijalankan.
      sesudahDisetujui?.();
    };
    // B-1231 (Putaran #27): navigasi ke path yang SEDANG AKTIF
    // bukanlah perpindahan halaman — tidak ada draf yang terbuang,
    // jadi penjaga B-1208 dilewati; versi lama tetap berkonsultasi
    // dan memunculkan dialog buang yang membingungkan saat operator
    // mengklik tautan halaman aktif dengan draf kotor. Bagian jinak
    // callback (hash sah, path, tutup drawer mobile) tetap
    // dijalankan agar klik itu tetap menutup drawer mobile.
    // Efek jinak UI02 (memilih tool CLI pada rute CLI yang sudah
    // aktif) melewati penjaga sesuai B-1231 dan langsung
    // dijalankan.
    if (path === currentPath) {
      jalankanNavigasi();
      return;
    }
    void mintaNavigasi(jalankanNavigasi);
  };

  if (isLoading) {
    return (
      // B-1037: <main> polos sebagai landmark; role="status" lama pada
      // <main> menimpa peran landmark sehingga dokumen pra-shell ini
      // berakhir nol landmark main yang terekspos ke teknologi bantu
      // (residu peran dari B-1011 yang tertutup di tingkat tag).
      // Wilayah status kini elemen terpisah DI DALAM main — pola yang
      // sama dengan live region di dalam konten halaman.
      <main className="min-h-dvh bg-bg-base flex flex-col items-center justify-center gap-3">
        {/* Logo terkunci Calm Console (audit W4 A01): kotak aksen datar +
            jalur putih via RouteXLogo — tanpa gradien, tanpa monogram "RX". */}
        <RouteXLogo size={40} />
        {/* A02: wadah berstatus untuk teknologi bantu, teks ukuran normal,
            dan menyebut yang sedang ditunggu (pemeriksaan sesi). */}
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-text-secondary flex items-center gap-2"
        >
          <Loader2 className="w-4 h-4 animate-spin text-accent-text" aria-hidden="true" />
          {t('umum.memeriksaSesi')}
        </p>
      </main>
    );
  }

  if (!principal || !user) {
    return (
      <PageErrorBoundary pageName="Masuk">
        <Login />
      </PageErrorBoundary>
    );
  }

  if (user.must_change_password) {
    return (
      <PageErrorBoundary pageName="Ganti Kata Sandi">
        <ChangePassword />
      </PageErrorBoundary>
    );
  }

  // Nama kanonis per rute = nama Sidebar (W4-B01): Header di sini adalah
  // satu-satunya pemilik judul halaman (<h1>); PageHeader di halaman
  // tidak lagi merender judul. Alias rute memakai nama kanonis yang sama.
  const getPageInfo = (): { title: string; content: React.ReactNode; redirectKe?: string } => {
    const [pathname, searchStr] = currentPath.split('?');
    const searchParams = new URLSearchParams(searchStr || '');

    switch (pathname) {
      case '/':
        return {
          title: judulUntukPath(pathname),
          content: <Dashboard onNavigate={navigate} />,
        };
      case '/observability':
        return {
          title: judulUntukPath(pathname),
          content: <Observability onNavigate={navigate} />,
        };
      case '/requests':
        return {
          title: judulUntukPath(pathname),
          content: <Requests initialTab={searchParams.get('tab') === 'errors' ? 'errors' : 'all'} />,
        };
      case '/upstreams/providers':
      case '/providers':
        return {
          title: judulUntukPath(pathname),
          content: <Providers />,
        };
      case '/upstreams/models':
      case '/models':
        // Redirect ke Penyedia — ditandai saja di sini; dijalankan
        // EfekRedirect dari useEffect (B-1787).
        return {
          title: judulUntukPath(pathname),
          content: null,
          redirectKe: '/upstreams/providers',
        };
      case '/upstreams/egress':
      case '/egress':
        return {
          title: judulUntukPath(pathname),
          content: <Egress />,
        };
      case '/upstreams/routing':
      case '/gateway/routing':
      case '/routing':
        return {
          title: judulUntukPath(pathname),
          content: <RoutingRules />,
        };
      case '/cli-integrations':
      case '/integrations':
        return {
          title: judulUntukPath(pathname),
          content: <CLIIntegrations />,
        };
      case '/client':
        return {
          title: judulUntukPath(pathname),
          content: <Client />,
        };
      case '/gateway/rate-limits':
      case '/rate-limits':
        return {
          title: judulUntukPath(pathname),
          content: null,
          redirectKe: '/gateway/budgets?tab=limits',
        };
      case '/gateway/budgets':
      case '/budgets':
        return {
          title: judulUntukPath(pathname),
          content: <Budgets initialTab={searchParams.get('tab') === 'limits' ? 'limits' : 'budgets'} />,
        };
      case '/gateway/breakers':
      case '/breakers':
        return {
          title: judulUntukPath(pathname),
          content: <RoutingRules />,
        };
      case '/access/api-keys':
      case '/api-keys':
        // Konsolidasi Client (6 Des 2026): halaman Kunci API dilebur
        // ke /client — rute lama REDIRECT (bukan alias polos) agar
        // sorotan menu aktif selalu sinkron (B-1788).
        return {
          title: judulUntukPath(pathname),
          content: null,
          redirectKe: '/client',
        };
      case '/access/users':
      case '/users':
        return {
          title: judulUntukPath(pathname),
          content: <UsersPage />,
        };
      case '/webhooks':
      case '/system/webhooks':
        return {
          title: judulUntukPath(pathname),
          content: <Webhooks />,
        };
      case '/system/settings':
      case '/settings':
        return {
          title: judulUntukPath(pathname),
          content: <Settings />,
        };
      case '/system/audit-logs':
      case '/audit-logs':
        return {
          title: judulUntukPath(pathname),
          content: <AuditLogs />,
        };
      case '/system/jobs':
      case '/system/diagnostics':
      case '/diagnostics':
        // Halaman Diagnostics dipensiunkan (Fase 2 R6): isinya pindah ke
        // section Kesehatan Sistem di Observability. Hash lama tetap
        // diterima agar bookmark tidak mati.
        return {
          title: judulUntukPath(pathname),
          content: <Observability onNavigate={navigate} />,
        };
      default:
        // UI11 (audit Astra): alamat tidak dikenal dulu diam-diam
        // menampilkan Dasbor. Kini halaman tidak-ditemukan yang
        // jujur dengan jalan pulang; hash tidak diubah saat render
        // (tombol Kembali peramban tetap berfungsi) dan rute mentah
        // tidak ditampilkan.
        return {
          title: judulUntukPath(pathname),
          content: (
            <div className="rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5 flex flex-col items-start gap-3">
              <p className="text-sm text-text-secondary">{t('navigasi.tidakDitemukanPesan')}</p>
              <button
                type="button"
                onClick={() => navigate('/')}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-semibold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {t('navigasi.dasbor')}
              </button>
            </div>
          ),
        };
    }
  };

  const { title, content, redirectKe } = getPageInfo();

  return (
    <div className="min-h-dvh bg-bg-base flex">
      {/* B-866: skip-link — elemen pertama yang dapat difokuskan di
          shell, tersembunyi sampai menerima fokus keyboard, agar
          pengguna keyboard/pembaca layar dapat melompati 13 item
          navigasi Sidebar pada setiap halaman. Router aplikasi ini
          berbasis hash, jadi href="#main" TIDAK boleh dibiarkan
          mengubah rute: klik dicegat dan fokus dipindahkan langsung
          ke <main id="main"> di bawah. */}
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[60] focus:rounded-nav focus:bg-bg-surface focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-text-primary focus:ring-2 focus:ring-accent"
      >
        {t('umum.lewatiKeKonten')}
      </a>
      {redirectKe ? <EfekRedirect tujuan={redirectKe} jalankan={(p) => navigate(p, true)} /> : null}
      <WidgetErrorBoundary title={t('umum.batasNavigasi')} className="m-2 rounded-xl">
        <Sidebar
          currentPath={pathMenuKanonis(currentPath)}
          onNavigate={navigate}
          isMobileOpen={isMobileOpen}
          setIsMobileOpen={setIsMobileOpen}
        />
      </WidgetErrorBoundary>
      <div className="flex-1 flex flex-col min-w-0">
        <WidgetErrorBoundary title={t('umum.batasPanelTajuk')} className="m-2 rounded-xl">
          <Header
            title={title}
            mobileMenuOpen={isMobileOpen}
            onOpenMobileMenu={() => setIsMobileOpen(true)}
            onOpenCommandPalette={bukaPaletPerintah}
          />
        </WidgetErrorBoundary>
        {/* B-866: id + tabIndex -1 menjadikan <main> target skip-link
            di atas (dapat difokuskan secara programatis tanpa masuk
            urutan Tab); outline ditekan karena fokus di sini hanya
            datang dari skip-link, bukan dari interaksi langsung. */}
        {/* T-06: padding bawah TIDAK boleh datang dari sm:p-6 —
            aturan varian sm itu menimpa pb-24 dalam cascade, sehingga
            pada pita 640–767px (nav bawah masih tampil, mis. zoom
            200%) ruang bawah tinggal 24px dan tombol kartu terakhir
            tertutup nav tetap 65px. Kini atas/samping sm dipisah
            (px/pt) dan bawah dinyatakan eksplisit: 6rem + safe-area
            di bawah md, 1.5rem pada md ke atas (nav bawah hilang). */}
        <main id="main" tabIndex={-1} className="flex-1 p-4 sm:px-6 sm:pt-6 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-6 max-w-7xl w-full mx-auto overflow-x-hidden focus:outline-none">
          <PageErrorBoundary key={kunciHalaman(currentPath)} pageName={title}>
            <React.Suspense
              fallback={
                <div className="flex flex-col items-center justify-center py-24 text-text-muted">
                  <Loader2 className="w-7 h-7 animate-spin text-accent-text mb-2" />
                  <span className="text-xs font-mono">{t('umum.memuatModul', { nama: title })}</span>
                </div>
              }
            >
              {/* Transisi masuk halaman (Fase 3 P6): kunci path membuat
                  pembungkus terpasang ulang di tiap navigasi sehingga
                  animasi page-in berjalan sekali per pergantian rute. */}
              <div key={kunciHalaman(currentPath)} className="page-transition">
                {content}
              </div>
            </React.Suspense>
          </PageErrorBoundary>
        </main>
      </div>
      <MobileNav
        currentPath={pathMenuKanonis(currentPath)}
        onNavigate={navigate}
        onOpenMore={() => setIsMobileOpen(true)}
        mobileMenuOpen={isMobileOpen}
      />
      <WidgetErrorBoundary title={t('palet.judul')}>
        <CommandPalette
          isOpen={isCommandPaletteOpen}
          onClose={() => setIsCommandPaletteOpen(false)}
          // UI02: callback niat navigasi palet diteruskan sebagai
          // parameter ketiga navigate (parameter kedua adalah
          // ganti/replaceState) agar efeknya menunggu persetujuan
          // penjaga perubahan.
          onNavigate={(path, sesudahDisetujui) => navigate(path, false, sesudahDisetujui)}
          onSelectCLI={(toolId) => {
            // B-489: palet dulu memanggil onSelectCLI yang tidak
            // pernah diteruskan App — memilih tool di palet hanya
            // menavigasi tanpa menyorot apa pun.
            // UI02: pemanggilan ini sendiri kini hanya terjadi
            // sesudah navigasi disetujui (lihat callback di
            // CommandPalette), jadi pembatalan tidak menyisakan
            // tujuan tersimpan.
            // UI02 zip kedua: toolId dibawa niat memori tepat
            // sekali (lib/tujuanCLI) + muatan event, bukan hanya
            // sessionStorage yang bisa dikonsumsi instans lama
            // sebelum remount alias / hilang saat storage melempar.
            // B-513 tetap: halaman CLI yang SUDAH terpasang
            // mengonsumsi lewat event tanpa mount ulang.
            mintaTujuanCLI(toolId);
          }}
          onAturDomain={() => {
            // UI05 (audit e175746): identitas subtab Domain hanya
            // dikirim dari aksi sesudah persetujuan penjaga —
            // batal pada dialog draf kotor mempertahankan tab
            // semula, setuju/bersih membuka tab Domain walau
            // rute Pengaturan sudah aktif.
            // UI05 zip kedua: bila Pengaturan SUDAH terbuka
            // (kanonis maupun alias /settings), niat dikirim
            // langsung dan dikonsumsi lewat penjaga tab Settings
            // (pindahTabBerpenjaga: no-op bila sudah di Domain,
            // konfirmasi hanya untuk draf CacheTab). Penjaga
            // navigasi global di sini memicu dialog buang-
            // perubahan tak perlu saat sudah di Domain dengan
            // draf kotor, dan navigasi alias→kanonis me-remount
            // Settings. Kedatangan dari halaman lain tetap lewat
            // navigate + penjaga rute seperti sebelumnya.
            const [pathname] = currentPath.split('?');
            if (pathname === '/system/settings' || pathname === '/settings') {
              mintaTabPengaturan('domain');
              return;
            }
            navigate('/system/settings', false, () => mintaTabPengaturan('domain'));
          }}
        />
      </WidgetErrorBoundary>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <BahasaProvider>
    <ToastProvider>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </ToastProvider>
    </BahasaProvider>
  );
};
