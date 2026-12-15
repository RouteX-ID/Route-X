import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Sidebar } from './components/layout/Sidebar';
import { MobileNav } from './components/layout/MobileNav';
import { Settings } from './pages/Settings';
import type { DomainConfig, BackupStatusResponse } from './types';

// Spec pengunci Perbaikan UI/UX #23 MR-1 — Struktur & overlay.
// B-1155: sidebar mobile tertutup harus inert (tak terjangkau keyboard/AT).
// B-1156: drawer navigasi mobile harus role="dialog" + aria-modal.
// B-1157: tombol "Lainnya" MobileNav harus aria-expanded + aria-controls.
// B-1188: pindah tab Pengaturan saat edit TTL CacheTab kotor harus
//   meminta konfirmasi (pola usePenjagaPerubahan B-1069).
//
// CATATAN happy-dom: lingkungan test ini TIDAK menegakkan `inert` pada
// .focus() (probe: fokus tetap mendarat di dalam subtree inert), jadi
// B-1155 dikunci lewat atribut `inert` di DOM — perilaku urutan Tab
// nyata adalah vonis oracle peramban (jatah induk).

const mockLogout = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('./context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

const MOCK_CACHE_STATS = {
  enabled: true,
  ttl_seconds: 3600,
  total_entries: 5,
  hits: 3,
  misses: 1,
  hit_ratio: 0.75,
};

const MOCK_DOMAIN_CONFIG: DomainConfig = {
  domain: 'ai.routex.io',
  mode: 'letsencrypt',
  status: 'active',
  public_url: 'https://ai.routex.io',
  base_url: 'https://ai.routex.io/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
};

const MOCK_BACKUP_STATUS: BackupStatusResponse = {
  database_name: 'routex_prod',
  database_size: '12.4 MB',
  database_bytes: 13002342,
  total_tables: 24,
  models_count: 8,
  providers_count: 4,
  routing_rules_count: 6,
  api_keys_count: 12,
  last_server_backup: {
    file_name: 'backup_2026-09-25.sql.gz',
    file_size_bytes: 1887437,
    created_at: '2026-09-25T12:00:00Z',
  },
};

const mockCacheStats = vi.fn();
const mockUpdateCacheSettings = vi.fn();
const mockFlushCache = vi.fn();

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};
const mockConfirmModal = vi.fn();

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast, confirmModal: mockConfirmModal })) };
});

vi.mock('./api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  // Tiruan ApiError klien asli (client.ts) — useGatewayStatus
  // membedakan 403 izin dari kegagalan jaringan lewat kelas ini
  // (B-1540); tanpa ekspor ini mock melempar saat hook menilai
  // galat overview (pola stub yang sama dengan Dashboard.spec).
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  api: {
    system: {
      settings: vi.fn(async () => ({ items: [] })),
      updateSetting: vi.fn(async () => {}),
      deleteSetting: vi.fn(async () => {}),
      cacheStats: () => mockCacheStats(),
      updateCacheSettings: (enabled: boolean, ttl: number) =>
        mockUpdateCacheSettings(enabled, ttl),
      flushCache: () => mockFlushCache(),
      domain: {
        get: vi.fn(async () => ({ ...MOCK_DOMAIN_CONFIG })),
        update: vi.fn(async () => ({ ...MOCK_DOMAIN_CONFIG, message: 'ok' })),
        delete: vi.fn(async () => ({ status: 'ok' })),
      },
      backup: {
        status: vi.fn(async () => ({ ...MOCK_BACKUP_STATUS })),
        download: vi.fn(async () => {}),
        restore: vi.fn(async () => ({ status: 'ok' })),
      },
    },
  },
}));

// Stub matchMedia: gerbang rezim sidebar adalah md (768px) —
// '(max-width: 767px)' = ponsel, selain itu = desktop.
const matchMediaAsli = window.matchMedia.bind(window);
function pasangLayar(kecil: boolean) {
  window.matchMedia = (query: string) =>
    ({
      matches: kecil && query === '(max-width: 767px)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

function renderSidebar(isMobileOpen: boolean) {
  return render(
    <Sidebar
      currentPath="/"
      onNavigate={vi.fn()}
      isMobileOpen={isMobileOpen}
      setIsMobileOpen={vi.fn()}
    />,
  );
}

describe('B-1155 — sidebar mobile tertutup tidak terjangkau (inert)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
  });
  afterEach(() => {
    window.matchMedia = matchMediaAsli;
  });

  it('ponsel + tertutup: aside ber-inert', async () => {
    pasangLayar(true);
    renderSidebar(false);
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    expect(aside.hasAttribute('inert')).toBe(true);
    expect(aside.classList.contains('-translate-x-full')).toBe(true);
  });

  it('ponsel + terbuka: aside TIDAK inert', async () => {
    pasangLayar(true);
    renderSidebar(true);
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    expect(aside.hasAttribute('inert')).toBe(false);
  });

  it('desktop + tertutup: aside TIDAK inert (sidebar statis selalu terlihat)', async () => {
    pasangLayar(false);
    renderSidebar(false);
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    expect(aside.hasAttribute('inert')).toBe(false);
  });
});

describe('B-1156 — drawer navigasi mobile adalah dialog modal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
  });
  afterEach(() => {
    window.matchMedia = matchMediaAsli;
  });

  it('ponsel + terbuka: role="dialog" + aria-modal="true"', async () => {
    pasangLayar(true);
    renderSidebar(true);
    await act(async () => {});

    const dialog = screen.getByRole('dialog', { name: 'Bilah Sisi Navigasi' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('ponsel + tertutup: bukan dialog', async () => {
    pasangLayar(true);
    renderSidebar(false);
    await act(async () => {});

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText('Bilah Sisi Navigasi')).toBeInTheDocument();
  });

  it('desktop + terbuka: bukan dialog (sidebar statis, bukan overlay)', async () => {
    pasangLayar(false);
    renderSidebar(true);
    await act(async () => {});

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('B-1157 — tombol "Lainnya" MobileNav mengumumkan keadaan drawer', () => {
  it('mobileMenuOpen=true: aria-expanded=true + aria-controls menunjuk drawer', () => {
    render(
      <MobileNav
        currentPath="/"
        onNavigate={vi.fn()}
        onOpenMore={vi.fn()}
        mobileMenuOpen
      />,
    );
    const tombol = screen.getByRole('button', { name: 'Lainnya, buka semua menu' });
    expect(tombol).toHaveAttribute('aria-expanded', 'true');
    expect(tombol).toHaveAttribute('aria-controls', 'drawer-navigasi-mobile');
  });

  it('mobileMenuOpen=false: aria-expanded=false + aria-controls tetap menunjuk drawer', () => {
    render(
      <MobileNav
        currentPath="/"
        onNavigate={vi.fn()}
        onOpenMore={vi.fn()}
        mobileMenuOpen={false}
      />,
    );
    const tombol = screen.getByRole('button', { name: 'Lainnya, buka semua menu' });
    expect(tombol).toHaveAttribute('aria-expanded', 'false');
    expect(tombol).toHaveAttribute('aria-controls', 'drawer-navigasi-mobile');
  });

  it('tanpa prop (bawaan): aria-expanded=false — drawer tertutup', () => {
    render(<MobileNav currentPath="/" onNavigate={vi.fn()} onOpenMore={vi.fn()} />);
    const tombol = screen.getByRole('button', { name: 'Lainnya, buka semua menu' });
    expect(tombol).toHaveAttribute('aria-expanded', 'false');
    expect(tombol).toHaveAttribute('aria-controls', 'drawer-navigasi-mobile');
  });
});

describe('B-1188 — pindah tab Pengaturan menjaga draf TTL CacheTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirmModal.mockResolvedValue(true);
    mockCacheStats.mockResolvedValue({ ...MOCK_CACHE_STATS });
    mockUpdateCacheSettings.mockResolvedValue(undefined);
    mockFlushCache.mockResolvedValue({ deleted: 0, message: 'ok' });
  });

  async function bukaTabCacheDanKotoriTtl() {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    // Tab awal 'domain' — pindah ke cache dan tunggu statistik termuat.
    fireEvent.click(screen.getByRole('tab', { name: /Performa & Cache/ }));
    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('AKTIF');
    const inputTtl = await screen.findByLabelText('Durasi simpan cache dalam menit');
    // Statistik server: ttl 3600 dtk = 60 menit — ubah draf jadi 120.
    fireEvent.change(inputTtl, { target: { value: '120' } });
    // B-1843: InputBilangan kini type="text" — nilai dibaca sebagai
    // string '120' (angka 120 hanya cocok untuk input type="number").
    expect(inputTtl).toHaveValue('120');
    return inputTtl;
  }

  it('TTL kotor + pindah tab: konfirmasi tampil; bila disetujui, tab berpindah', async () => {
    await bukaTabCacheDanKotoriTtl();

    fireEvent.click(screen.getByRole('tab', { name: /Domain & HTTPS/ }));

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledTimes(1);
    });
    const opsi = mockConfirmModal.mock.calls[0][0] as { message: string };
    expect(opsi.message).toMatch(/belum disimpan/i);
    // Disetujui (mock true) → tab domain tampil, CacheTab terlepas.
    await waitFor(() => {
      expect(screen.getByText('Domain Publik & Otomatis HTTPS (SSL)')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Durasi simpan cache dalam menit')).toBeNull();
  });

  it('TTL kotor + pindah tab: bila ditolak, tetap di tab cache dengan draf utuh', async () => {
    mockConfirmModal.mockResolvedValue(false);
    await bukaTabCacheDanKotoriTtl();

    fireEvent.click(screen.getByRole('tab', { name: /Domain & HTTPS/ }));

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledTimes(1);
    });
    await act(async () => {});
    // Tetap di tab cache — draf 120 menit tidak hilang.
    // B-1843: InputBilangan kini type="text", nilai dibaca string.
    expect(screen.getByLabelText('Durasi simpan cache dalam menit')).toHaveValue('120');
    expect(screen.queryByText('Domain Publik & Otomatis HTTPS (SSL)')).toBeNull();
  });

  it('TTL bersih + pindah tab: tanpa konfirmasi, tab langsung berpindah', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('tab', { name: /Performa & Cache/ }));
    await screen.findByLabelText('Durasi simpan cache dalam menit');

    fireEvent.click(screen.getByRole('tab', { name: /Domain & HTTPS/ }));

    await waitFor(() => {
      expect(screen.getByText('Domain Publik & Otomatis HTTPS (SSL)')).toBeInTheDocument();
    });
    expect(mockConfirmModal).not.toHaveBeenCalled();
  });
});
