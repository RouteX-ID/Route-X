import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';

// Spec pengunci Putaran Bersih UI/UX #26, MR-1 — penjaga navigasi
// lanjutan:
// - B-1222: perubahan hash dari LUAR `navigate()` (tombol
//   kembali/maju peramban, edit hash manual) dulu memanggil
//   `setCurrentPath` langsung lewat `handleHash`, melewati penjaga
//   B-1208 sepenuhnya — draf kotor hilang diam-diam lewat jalur
//   peramban yang lazim. Kini hashchange berkonsultasi ke penjaga
//   yang sama; penolakan mengembalikan hash ke hash sah terakhir.
// - B-1226: pemeriksa-kotor Settings (B-1208) dulu hanya mencakup
//   draf TTL CacheTab + edit parameter runtime; draf Domain (nama
//   domain + metode SSL) di halaman yang sama lolos. Kini draf
//   Domain ikut terdaftar, dengan gerbang muatan `domainConfig !=
//   null` sejajar pola `cache != null` di CacheTab.
//
// Berkas BARU (bukan perluasan uiux25-penjaga-navigasi.spec.tsx)
// agar mock `domain.get` di sini dapat dikendalikan per test
// (kasus gagal-muat B-1226) tanpa mengubah harness spec lama yang
// mengunci B-1208. Harness-nya sama: App SUNGGUHAN (Shell +
// Sidebar + ToastProvider + confirmModal asli, tanpa mock
// penjaga); yang di-mock hanya sesi auth, penghitung CLI, status
// gateway, ISI halaman Dashboard (rintisan penanda), dan API
// client.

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
const domainGetMock = vi.fn(async (..._a: unknown[]) => MOCK_DOMAIN_CONFIG);

vi.mock('./api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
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
      domain: {
        get: (...a: unknown[]) => domainGetMock(...a),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({ status: 'ok' })),
      },
      backup: {
        status: vi.fn(async () => MOCK_BACKUP_STATUS),
        download: vi.fn(async () => {}),
        restore: vi.fn(async () => ({ status: 'ok' })),
      },
    },
  },
}));

const DESKRIPSI_PENGATURAN =
  'Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.';

beforeEach(() => {
  vi.clearAllMocks();
  domainGetMock.mockReset();
  domainGetMock.mockImplementation(async () => MOCK_DOMAIN_CONFIG);
  window.location.hash = '#/';
});

async function bukaPengaturan() {
  window.location.hash = '#/system/settings';
  render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
  await screen.findByText(DESKRIPSI_PENGATURAN);
}

async function buatTtlKotor() {
  fireEvent.click(screen.getByRole('button', { name: /Performa & Cache/i }));
  await screen.findByText('Cache Respons Redis');
  const inputTtl = screen.getByLabelText('Durasi simpan cache dalam menit') as HTMLInputElement;
  // Tunggu muatan server: ttl_seconds 3600 → teks '60' (potret bersih).
  await waitFor(() => expect(inputTtl.value).toBe('60'));
  fireEvent.change(inputTtl, { target: { value: '120' } });
  expect(inputTtl.value).toBe('120');
}

async function inputDomainTermuat() {
  const input = screen.getByLabelText(/Nama Domain FQDN/) as HTMLInputElement;
  // Tunggu muatan server: domainConfig.domain → input (potret bersih).
  await waitFor(() => expect(input.value).toBe('ai.routex.io'));
  return input;
}

async function buatDomainKotor() {
  const input = await inputDomainTermuat();
  fireEvent.change(input, { target: { value: 'baru.routex.io' } });
  expect(input.value).toBe('baru.routex.io');
}

function klikSidebar(nama: string) {
  const nav = screen.getByRole('navigation', { name: 'Navigasi Utama' });
  fireEvent.click(within(nav).getByRole('button', { name: nama }));
}

// Simulasi perubahan hash dari luar navigate(): tombol
// kembali/maju peramban atau edit hash manual. Penugasan hash di
// happy-dom juga menembakkan hashchange asinkron sendiri; tembakan
// manual di sini membuatnya sinkron/deterministik, dan tembakan
// asinkron susulannya harus idempoten terhadap hasil akhir.
function ubahHashDariLuar(hashBaru: string) {
  window.location.hash = hashBaru;
  fireEvent(window, new Event('hashchange'));
}

async function dialogBuang() {
  return screen.findByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' });
}

function dialogBuangHilang() {
  return waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull(),
  );
}

describe('B-1222 — hashchange dari luar navigate() melewati penjaga', () => {
  it('(i) draf kotor + hashchange ke path lain → dialog tampil, halaman TIDAK berpindah; batal → tetap + hash kembali ke hash sah', async () => {
    await bukaPengaturan();
    await buatTtlKotor();

    ubahHashDariLuar('#/');

    await dialogBuang();
    // Navigasi tertahan: halaman aktif tidak berpindah walau hash
    // peramban sudah berubah lebih dulu.
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
    expect(screen.queryByText('Dasbor Uji')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await dialogBuangHilang();
    // Penolakan mengembalikan hash peramban ke hash sah terakhir.
    await waitFor(() => expect(window.location.hash).toBe('#/system/settings'));
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
  });

  it('(ii) draf kotor + hashchange → konfirmasi → berpindah ke tujuan hash', async () => {
    await bukaPengaturan();
    await buatTtlKotor();

    ubahHashDariLuar('#/');
    await dialogBuang();
    fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe('#/'));
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  it('(iii) keadaan bersih + hashchange → langsung berpindah tanpa dialog', async () => {
    await bukaPengaturan();
    // Pastikan seluruh muatan (termasuk domain) selesai & bersih.
    await inputDomainTermuat();

    ubahHashDariLuar('#/');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  it('(iv) pengembalian hash saat ditolak TIDAK memicu dialog kedua / loop', async () => {
    await bukaPengaturan();
    await buatTtlKotor();

    ubahHashDariLuar('#/');
    await dialogBuang();
    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await dialogBuangHilang();
    await waitFor(() => expect(window.location.hash).toBe('#/system/settings'));

    // Hashchange susulan dari pengembalian hash (hash == hash sah)
    // harus idempoten: tidak ada dialog kedua walau draf masih
    // kotor, dan halaman tetap di Pengaturan.
    fireEvent(window, new Event('hashchange'));
    fireEvent(window, new Event('hashchange'));
    await waitFor(() => expect(window.location.hash).toBe('#/system/settings'));
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
  });
});

describe('B-1226 — draf Domain terdaftar di pemeriksa penjaga Settings', () => {
  it('edit domain → klik Dasbor → dialog muncul; batal → tetap di Pengaturan', async () => {
    await bukaPengaturan();
    await buatDomainKotor();

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(window.location.hash).toBe('#/system/settings');
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await dialogBuangHilang();
    expect(window.location.hash).toBe('#/system/settings');
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
  });

  it('edit domain → konfirmasi → pindah ke Dasbor', async () => {
    await bukaPengaturan();
    await buatDomainKotor();

    klikSidebar('Dasbor');
    await dialogBuang();
    fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
  });

  it('keadaan domain bersih → navigasi tanpa dialog', async () => {
    await bukaPengaturan();
    await inputDomainTermuat();

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  it('edit domain yang setara sesudah normalisasi simpan (trim + huruf kecil) TIDAK kotor → tanpa dialog', async () => {
    await bukaPengaturan();
    const input = await inputDomainTermuat();
    // Handler simpan domain menormalisasi dengan trim().toLowerCase()
    // sebelum mengirim — nilai yang setara sesudah normalisasi itu
    // bukan perubahan, jadi penjaga tidak boleh menahannya.
    fireEvent.change(input, { target: { value: '  AI.ROUTEX.IO  ' } });

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  it('domain gagal muat → edit domain TIDAK menahan navigasi (gerbang muatan domainConfig != null)', async () => {
    domainGetMock.mockRejectedValue(new Error('jaringan putus'));
    await bukaPengaturan();
    // Tunggu keadaan gagal-muat menetap di tab Domain.
    await screen.findByText(/Konfigurasi domain belum dapat dimuat/);
    const input = screen.getByLabelText(/Nama Domain FQDN/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'baru.routex.io' } });
    expect(input.value).toBe('baru.routex.io');

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });
});
