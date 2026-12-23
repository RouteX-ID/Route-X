import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { SystemHealth } from './pages/SystemHealth';
import { ToastProvider } from './context/ToastContext';
import { daftarkanPemeriksaKotor } from './lib/penjagaNavigasi';

// Spec pengunci B-1208 (Putaran Bersih UI/UX #25, MR-2 — penjaga
// navigasi global): `navigate` App dulu hanya menulis
// `window.location.hash` + `setCurrentPath` tanpa berkonsultasi ke
// penjaga mana pun, sehingga draf TTL CacheTab (dan edit parameter
// runtime) di Settings hilang diam-diam saat operator keluar halaman.
// Kini navigate berkonsultasi ke pemeriksa-kotor terdaftar dan
// BERTANYA lewat confirmModal asli (judul mengikuti pola penjaga
// B-1069/B-1188 "Buang Perubahan Belum Tersimpan?"), bukan mengangkat
// state secara diam-diam.
//
// Yang dirender adalah App SUNGGUHAN (Shell + Sidebar + ToastProvider
// + confirmModal asli, tanpa mock penjaga); yang di-mock hanya sesi
// auth (pola App.spec), penghitung CLI, status gateway, ISI halaman
// Dashboard (rintisan penanda), dan API client (pola
// Settings.spec/Observability.spec).

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    principal: {
      user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'Admin Uji' },
      roles: ['Administrator'],
    },
    user: {
      id: 'usr-1',
      email: 'admin@routex.local',
      display_name: 'Admin Uji',
      must_change_password: false,
    },
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

vi.mock('./pages/Dashboard', async () => {
  const ReactMod = await import('react');
  const Dashboard: React.FC = () => <div>Dasbor Uji</div>;
  return { Dashboard: () => <>{ReactMod.createElement(Dashboard)}</> };
});

const MOCK_SETTINGS = [
  { key: 'custom:timeout_threshold', value: 5000, description: 'Custom global timeout' },
];

const MOCK_CACHE_STATS = {
  enabled: true,
  ttl_seconds: 3600,
  total_entries: 5,
  hits: 3,
  misses: 1,
  hit_ratio: 0.75,
};

const MOCK_DOMAIN_CONFIG = {
  domain: 'ai.routex.io',
  mode: 'letsencrypt',
  status: 'active',
  public_url: 'https://ai.routex.io',
  base_url: 'https://ai.routex.io/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
};

const MOCK_BACKUP_STATUS = {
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

const diagOk = {
  version: 'v-test',
  num_goroutine: 42,
  db_pool: { max_conns: 10, acquired_conns: 2 },
};

const settingsMock = vi.fn(async (..._a: unknown[]) => ({ items: MOCK_SETTINGS }));
const cacheStatsMock = vi.fn(async (..._a: unknown[]) => MOCK_CACHE_STATS);
const diagMock = vi.fn(async (..._a: unknown[]) => diagOk);
const jobsMock = vi.fn(async (..._a: unknown[]) => ({ items: [] }));
const healthMock = vi.fn(async (..._a: unknown[]) => ({ providers: [] }));
const seriesMock = vi.fn(async (..._a: unknown[]) => ({
  points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }],
}));
const breakdownMock = vi.fn(async (..._a: unknown[]) => ({ items: [] }));
const summaryMock = vi.fn(async (..._a: unknown[]) => ({
  total_requests: 10,
  error_requests: 0,
  error_rate: 0,
  total_tokens: 100,
  total_cost_usd: 0.1,
}));

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      observability: {
        series: (...a: unknown[]) => seriesMock(...a),
        breakdown: (...a: unknown[]) => breakdownMock(...a),
        summary: (...a: unknown[]) => summaryMock(...a),
        health: () => healthMock(),
      },
      system: {
        settings: (...a: unknown[]) => settingsMock(...a),
        updateSetting: vi.fn(async () => {}),
        deleteSetting: vi.fn(async () => {}),
        cacheStats: (...a: unknown[]) => cacheStatsMock(...a),
        diagnostics: (...a: unknown[]) => diagMock(...a),
        jobs: (...a: unknown[]) => jobsMock(...a),
        triggerJob: vi.fn(async () => ({})),
        // Refaktor UI/UX Des 2026: tautan cache kini di halaman
        // Kesehatan Sistem — stub sumber halaman itu.
        overview: vi.fn(async () => null),
        domain: {
          get: vi.fn(async () => MOCK_DOMAIN_CONFIG),
          update: vi.fn(async () => ({})),
          delete: vi.fn(async () => ({ status: 'ok' })),
        },
        backup: {
          status: vi.fn(async () => MOCK_BACKUP_STATUS),
          download: vi.fn(async () => {}),
          restore: vi.fn(async () => ({ status: 'ok' })),
        },
      },
      breakers: { list: vi.fn(async () => ({ items: [] })), reset: vi.fn() },
      providers: { listAll: vi.fn(async () => ({ items: [] })) },
      routing: { listAll: vi.fn(async () => ({ items: [] })) },
      models: { listAll: vi.fn(async () => ({ items: [] })) },
    },
  };
});

const DESKRIPSI_PENGATURAN =
  'Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.';

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '#/';
});

async function bukaPengaturan() {
  window.location.hash = '#/system/settings';
  render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
  await screen.findByText(DESKRIPSI_PENGATURAN);
}

async function buatTtlKotor() {
  fireEvent.click(screen.getByRole('tab', { name: /Performa & Cache/i }));
  await screen.findByText('Cache Respons Redis');
  const inputTtl = screen.getByLabelText('Durasi simpan cache dalam menit') as HTMLInputElement;
  // Tunggu muatan server: ttl_seconds 3600 → teks '60' (potret bersih).
  await waitFor(() => expect(inputTtl.value).toBe('60'));
  fireEvent.change(inputTtl, { target: { value: '120' } });
  expect(inputTtl.value).toBe('120');
}

function klikSidebar(nama: string) {
  const nav = screen.getByRole('navigation', { name: 'Navigasi Utama' });
  fireEvent.click(within(nav).getByRole('button', { name: nama }));
}

async function dialogBuang() {
  return screen.findByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' });
}

describe('B-1208 — penjaga navigasi global: draf TTL kotor (a/b)', () => {
  it('(a) navigasi saat TTL kotor → confirm tampil DAN navigasi TIDAK terjadi; batal → tetap di Pengaturan', async () => {
    await bukaPengaturan();
    await buatTtlKotor();

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(
      screen.getByText(/Pindah halaman sekarang akan membuang perubahan itu/),
    ).toBeInTheDocument();
    // Navigasi tertahan: hash + halaman tidak berubah.
    expect(window.location.hash).toBe('#/system/settings');
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull(),
    );
    expect(window.location.hash).toBe('#/system/settings');
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
  });

  it('(b) konfirmasi → navigasi berlanjut ke Dasbor', async () => {
    await bukaPengaturan();
    await buatTtlKotor();

    klikSidebar('Dasbor');
    await dialogBuang();
    fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });
});

describe('B-1208 — penjaga navigasi global: keadaan bersih (c)', () => {
  it('(c) navigasi saat bersih → langsung pindah tanpa confirm', async () => {
    await bukaPengaturan();

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });
});

describe('B-1208 — penjaga navigasi global: edit parameter runtime (catatan sekunder)', () => {
  it('(e) edit nilai parameter runtime yang belum disimpan → confirm saat keluar halaman', async () => {
    await bukaPengaturan();
    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));
    await screen.findByText('Parameter Runtime');
    // Tahap 5 Sistem: nilai disunting di drawer; draf bertahan sesudah ditutup.
    fireEvent.click(screen.getByRole('button', { name: 'Ubah parameter custom:timeout_threshold' }));
    const inputNilai = screen.getByDisplayValue('5000') as HTMLTextAreaElement;
    fireEvent.change(inputNilai, { target: { value: '6000' } });
    expect(inputNilai.value).toBe('6000');
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    expect(await screen.findByText('Belum disimpan')).toBeInTheDocument();

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(window.location.hash).toBe('#/system/settings');
  });
});

// Refaktor UI/UX Des 2026: isi SystemHealthSection pindah ke halaman
// Kesehatan Sistem (/system/health). Tautan cache kini menempel di
// baris cache panel Pemeriksaan dan membuka tab Cache langsung
// (/system/settings?tab=cache); tautan pemutus sirkuit dibuang karena
// panelnya kini di halaman yang sama. Penjaga navigasinya tetap sama.
describe('B-1208/L-06 — tombol SystemHealthSection melewati penjaga (d)', () => {
  it('(d1) komponen: tautan cache memanggil onNavigate (App.navigate) dan TIDAK menulis hash langsung', async () => {
    const onNavigate = vi.fn();
    render(
      <ToastProvider>
        <SystemHealth onNavigate={onNavigate} />
      </ToastProvider>,
    );
    const tombol = await screen.findByRole('button', { name: /Atur cache/ });

    fireEvent.click(tombol);
    expect(onNavigate).toHaveBeenCalledWith('/system/settings?tab=cache');
    expect(window.location.hash).toBe('#/');

    // Tautan silang ke Perutean tidak ada lagi (pemutus di halaman ini).
    expect(
      screen.queryByRole('button', { name: /pemutus sirkuit lengkap ada di Perutean & Failover/ }),
    ).toBeNull();
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('(d2) App, keadaan bersih: tombol SystemHealthSection menavigasi ke Pengaturan tanpa confirm', async () => {
    window.location.hash = '#/system/health';
    render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
    const tombol = await screen.findByRole('button', { name: /Atur cache/ });

    fireEvent.click(tombol);

    expect(await screen.findByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
    expect(window.location.hash).toBe('#/system/settings?tab=cache');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  it('(d3) App, pemeriksa kotor terdaftar: tombol SystemHealthSection → confirm; batal → tetap; konfirmasi → pindah', async () => {
    // Draf kotor tidak dapat hidup bersamaan dengan halaman
    // Observabilitas di aplikasi nyata (draf tinggal di Settings yang
    // ter-unmount saat keluar) — jadi sumber kotor di sini adalah
    // pemeriksa terdaftar langsung lewat seam publik yang sama dengan
    // yang dipakai Settings; penjaga (App.navigate + confirmModal
    // asli) dan tombolnya tetap yang sungguhan. Cabang kotor dari
    // pemeriksa Settings sendiri dibuktikan (a)/(b).
    const lepas = daftarkanPemeriksaKotor(() => true);
    try {
      window.location.hash = '#/system/health';
      render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
      const tombol = await screen.findByRole('button', { name: /Atur cache/ });

      fireEvent.click(tombol);
      await dialogBuang();
      expect(window.location.hash).toBe('#/system/health');

      fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull(),
      );
      expect(window.location.hash).toBe('#/system/health');

      fireEvent.click(tombol);
      await dialogBuang();
      fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));
      expect(await screen.findByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
      expect(window.location.hash).toBe('#/system/settings?tab=cache');
    } finally {
      lepas();
    }
  });
});
