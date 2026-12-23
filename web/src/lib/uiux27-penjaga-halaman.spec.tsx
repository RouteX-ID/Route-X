import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { App } from '../App';
import { api } from '../api/client';

// Spec pengunci Perbaikan UI/UX #27, MR-1 — penjaga halaman:
// - B-1231: navigate() ke path yang SEDANG AKTIF (path ===
//   currentPath) dulu tetap berkonsultasi ke penjaga navigasi,
//   sehingga klik tautan halaman aktif saat draf kotor memunculkan
//   dialog buang padahal tidak ada halaman yang ditinggalkan dan
//   tidak ada yang terbuang. Kini path-sama melewati penjaga.
// - B-1232: draf modal Tambah Parameter (newSetting) di Settings
//   dulu tidak terdaftar ke pemeriksa-kotor global — hashchange
//   luar / navigasi membuangnya diam-diam. Draf bertahan di state
//   induk walau modal tertutup, jadi kekotorannya TANPA gerbang
//   isCreateSettingOpen. Settings sekaligus bermigrasi dari
//   pendaftaran manual ke hook bersama useDaftarkanPemeriksaKotor.
// - B-1233: edit konfigurasi tool CLI (toolConfigs) yang belum
//   diterapkan dulu tidak terdaftar ke penjaga global. Kini
//   dibandingkan terhadap potret awal per tool (termutakhir saat
//   loadData / sesudah handleApply sukses).
//
// Harness App SUNGGUHAN sejajar uiux26-penjaga-lanjutan.spec.tsx
// dan templat probe Lane 3 Sensus #27 (PR-1 Settings/newSetting,
// PR-3 CLIIntegrations): Shell + Sidebar + ToastProvider +
// confirmModal asli, tanpa mock penjaga; yang di-mock hanya sesi
// auth, penghitung CLI, status gateway, ISI halaman Dashboard
// (rintisan penanda), dan API client.

vi.mock('../context/AuthContext', () => ({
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

vi.mock('../lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('../lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

vi.mock('../pages/Dashboard', async () => {
  const ReactMod = await import('react');
  const Dashboard: React.FC = () => <div>Dasbor Uji</div>;
  return { Dashboard: () => <>{ReactMod.createElement(Dashboard)}</> };
});

const MOCK_SETTINGS = [
  { key: 'custom:timeout_threshold', value: 5000, description: 'Custom global timeout' },
];
const MOCK_CACHE_STATS = {
  enabled: true, ttl_seconds: 3600, total_entries: 5, hits: 3, misses: 1, hit_ratio: 0.75,
};
const MOCK_DOMAIN_CONFIG = {
  domain: 'ai.routex.io', mode: 'letsencrypt', status: 'active',
  public_url: 'https://ai.routex.io', base_url: 'https://ai.routex.io/v1',
  server_ip: '203.0.113.10', dns_matched: true,
};
const MOCK_BACKUP_STATUS = {
  database_name: 'routex_prod', database_size: '12.4 MB', database_bytes: 13002342,
  total_tables: 24, models_count: 8, providers_count: 4, routing_rules_count: 6,
  api_keys_count: 12,
  last_server_backup: { file_name: 'backup_2026-09-25.sql.gz', file_size_bytes: 1887437, created_at: '2026-09-25T12:00:00Z' },
};
const diagOk = { version: 'v-test', num_goroutine: 42, db_pool: { max_conns: 10, acquired_conns: 2 } };
const MOCK_MODELS = [
  { id: 'm-1', model_id: 'gpt-4o', display_name: 'GPT-4o', family: 'openai', created_at: '', updated_at: '' },
];
const MOCK_CLI_DATA = {
  total_detected: 1, total_available: 2, gateway_url: 'http://localhost:8080',
  default_env_file: '~/.routex/cli-env.sh',
  tools: [
    {
      id: 'claude', name: 'Claude Code', category: 'Coding Agent', installed: true,
      path: '/usr/local/bin/claude', version: '1.0.0', description: 'Official Anthropic CLI agent.',
      config_path: '~/.claude.json', supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only', active_target: 'gpt-4o', env_vars: {}, export_snippet: '',
    },
  ],
};

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      observability: {
        series: vi.fn(async () => ({ points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }] })),
        breakdown: vi.fn(async () => ({ items: [] })),
        summary: vi.fn(async () => ({ total_requests: 10, error_requests: 0, error_rate: 0, total_tokens: 100, total_cost_usd: 0.1 })),
        health: vi.fn(async () => ({ providers: [] })),
      },
      system: {
        settings: vi.fn(async () => ({ items: MOCK_SETTINGS })),
        updateSetting: vi.fn(async () => {}),
        deleteSetting: vi.fn(async () => {}),
        createSetting: vi.fn(async () => {}),
        cacheStats: vi.fn(async () => MOCK_CACHE_STATS),
        diagnostics: vi.fn(async () => diagOk),
        jobs: vi.fn(async () => ({ items: [] })),
        triggerJob: vi.fn(async () => ({})),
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
      budgets: { listAll: vi.fn(async () => ({ items: [] })), create: vi.fn(async () => ({})), reset: vi.fn(), toggle: vi.fn(), delete: vi.fn() },
      rateLimits: { list: vi.fn(async () => ({ items: [] })), create: vi.fn(async () => null), delete: vi.fn() },
      apiKeys: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
      models: { listAll: vi.fn(async () => ({ items: MOCK_MODELS })), list: vi.fn(async () => ({ items: MOCK_MODELS })) },
      routing: {
        // Satu aturan: mode perutean butuh target agar Terapkan aktif.
        listAll: vi.fn(async () => ({ items: [{ id: 'r-1', name: 'aturan-uji', strategy: 'priority', enabled: true }] })),
        list: vi.fn(async () => ({ items: [] })),
      },
      cli: {
        detected: vi.fn(async () => MOCK_CLI_DATA),
        configure: vi.fn(async () => ({ success: true })),
        exportScript: vi.fn(async () => ({ content: '# skrip' })),
      },
    },
  };
});

const DESKRIPSI_PENGATURAN =
  'Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.';

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '#/';
  sessionStorage.clear();
  localStorage.clear();
});

function ubahHashDariLuar(hashBaru: string) {
  window.location.hash = hashBaru;
  fireEvent(window, new Event('hashchange'));
}

function klikSidebar(nama: string) {
  const nav = screen.getByRole('navigation', { name: 'Navigasi Utama' });
  fireEvent.click(within(nav).getByRole('button', { name: nama }));
}

async function dialogBuang() {
  return screen.findByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' }, { timeout: 1500 });
}

function dialogBuangHilang() {
  return waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull(),
  );
}

async function bukaPengaturan() {
  window.location.hash = '#/system/settings';
  // FE-11 (issue #49): akar produksi (main.tsx) selalu memasang
  // QueryClientProvider; Settings kini memakai useQueryClient.
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  );
  await screen.findByText(DESKRIPSI_PENGATURAN);
}

async function buatDomainKotor() {
  const input = screen.getByLabelText(/Nama Domain FQDN/) as HTMLInputElement;
  await waitFor(() => expect(input.value).toBe('ai.routex.io'));
  fireEvent.change(input, { target: { value: 'baru.routex.io' } });
  expect(input.value).toBe('baru.routex.io');
}

async function buatNewSettingKotor() {
  fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));
  const tombolTambah = await screen.findAllByRole('button', { name: /Tambah Parameter/i });
  fireEvent.click(tombolTambah[0]);
  const inputKunci = await screen.findByLabelText(/Kunci Parameter/);
  fireEvent.change(inputKunci, { target: { value: 'probe:kunci_baru' } });
  const inputNilai = screen.getByLabelText(/Nilai Parameter/);
  fireEvent.change(inputNilai, { target: { value: '12345' } });
}

async function bukaCli() {
  // Refaktor UI/UX Des 2026: rute kanonis halaman ini di grup Akses.
  window.location.hash = '#/access/cli';
  // FE-11 (issue #49): akar produksi (main.tsx) selalu memasang
  // QueryClientProvider; Settings kini memakai useQueryClient.
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  );
  return screen.findByRole('button', { name: /^Ubah target/ });
}

async function buatToolKotor() {
  const tombolUbah = await bukaCli();
  fireEvent.click(tombolUbah);
  const tombolRouting = await screen.findByRole('button', { name: '2. Perutean' });
  fireEvent.click(tombolRouting);
  expect(tombolRouting.getAttribute('aria-pressed')).toBe('true');
  // Tahap 4: pengaturan ada di drawer; tutup dulu — drafnya bertahan di
  // halaman dan baris menandainya.
  fireEvent.click(screen.getByText('Tutup'));
  expect(await screen.findByText('Perubahan belum diterapkan')).toBeInTheDocument();
}

describe('B-1232 — draf Tambah Parameter (newSetting) terdaftar di penjaga global', () => {
  it('draf kotor + hashchange luar → dialog muncul; batal → tetap di Pengaturan', async () => {
    await bukaPengaturan();
    await buatNewSettingKotor();

    ubahHashDariLuar('#/');

    await dialogBuang();
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
    expect(screen.queryByText('Dasbor Uji')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await dialogBuangHilang();
    await waitFor(() => expect(window.location.hash).toBe('#/system/settings'));
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
  });

  it('draf kotor + modal ditutup (draf bertahan) + klik Dasbor → dialog muncul; konfirmasi → pindah ke Dasbor', async () => {
    await bukaPengaturan();
    await buatNewSettingKotor();

    // Tahap 5 Sistem: formulir kini drawer, perilaku drafnya sama.
    // Modal ditutup lewat tombol X: onClose induk hanya menutup
    // modal dan TIDAK membersihkan newSetting — draf bertahan di
    // state induk (alasan B-1232 tanpa gerbang isCreateSettingOpen).
    // Klik Sidebar tidak dipakai selagi modal terbuka karena
    // FocusTrap modal menelan klik di luar modal.
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: /Tambah Parameter Runtime/i })).toBeNull(),
    );

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));
    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe('#/'));
  });

  it('keadaan bersih → klik Dasbor tanpa dialog', async () => {
    await bukaPengaturan();
    const input = screen.getByLabelText(/Nama Domain FQDN/) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('ai.routex.io'));

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });
});

describe('B-1233 — edit konfigurasi tool CLI belum diterapkan terdaftar di penjaga global', () => {
  it('edit mode tool + klik Dasbor → dialog muncul; batal → tetap di Integrasi CLI', async () => {
    await buatToolKotor();

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(screen.queryByText('Dasbor Uji')).toBeNull();
    expect(window.location.hash).toBe('#/access/cli');

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await dialogBuangHilang();
    expect(window.location.hash).toBe('#/access/cli');
    expect(screen.queryByText('Dasbor Uji')).toBeNull();
  });

  it('edit mode tool + klik Dasbor → konfirmasi → pindah ke Dasbor', async () => {
    await buatToolKotor();

    klikSidebar('Dasbor');

    await dialogBuang();
    fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe('#/'));
  });

  it('tanpa edit → klik Dasbor tanpa dialog', async () => {
    await bukaCli();

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  // Pengunci jebakan positif-palsu (ditambahkan penuntas w1):
  // potret yang diperbarui sesudah Terapkan sukses WAJIB membuat
  // tool bersih lagi — potret basi di sini akan menahan navigasi
  // selamanya atas edit yang sudah diterapkan. Test ini lulus juga
  // di kode pra-B-1233 (di sana penjaga CLI belum ada sama sekali);
  // nilainya mengunci perilaku kode BARU, bukan membuktikan bug lama.
  it('edit diterapkan via Terapkan sukses → bersih: klik Dasbor tanpa dialog', async () => {
    await buatToolKotor();

    fireEvent.click(screen.getByRole('button', { name: /Terapkan ke CLI/i }));
    await waitFor(() => expect(vi.mocked(api.cli.configure).mock.calls.length).toBe(1));
    // Pindaian ulang verifikasi sesudah apply membuktikan handler
    // apply sudah tuntas (potret diperbarui SEBELUM pindai ini).
    await waitFor(() => expect(vi.mocked(api.cli.detected).mock.calls.length).toBeGreaterThanOrEqual(2));

    klikSidebar('Dasbor');

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
  });

  // Pengunci jebakan potret tertimpa (ditambahkan penuntas w1):
  // Pindai Ulang TIDAK boleh menimpa potret awal dengan keadaan
  // server (menghapus status kotor edit belum diterapkan) maupun
  // dengan toolConfigs berjalan (menandai edit itu bersih).
  it('edit belum diterapkan + Pindai Ulang → kotor bertahan: klik Dasbor muncul dialog', async () => {
    await buatToolKotor();

    fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/ })[0]);
    await waitFor(() => expect(vi.mocked(api.cli.detected).mock.calls.length).toBeGreaterThanOrEqual(2));

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(screen.queryByText('Dasbor Uji')).toBeNull();
    expect(window.location.hash).toBe('#/access/cli');
  });
});

describe('B-1231 — navigate() ke path yang sedang aktif melewati penjaga', () => {
  it('draf Settings kotor + klik tautan Pengaturan yang SEDANG AKTIF → TIDAK ada dialog, tetap di Pengaturan', async () => {
    await bukaPengaturan();
    await buatDomainKotor();

    klikSidebar('Pengaturan');

    // Beri waktu dialog (bila penjaga keliru berkonsultasi) untuk
    // muncul — asersi negatif eksplisit: dialog TIDAK boleh tampil
    // karena tidak ada halaman yang ditinggalkan.
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull();
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
    expect(window.location.hash).toBe('#/system/settings');
  });

  it('kontrol positif: draf Settings kotor + klik Dasbor → dialog muncul', async () => {
    await bukaPengaturan();
    await buatDomainKotor();

    klikSidebar('Dasbor');

    await dialogBuang();
    expect(screen.getByText(DESKRIPSI_PENGATURAN)).toBeInTheDocument();
    expect(screen.queryByText('Dasbor Uji')).toBeNull();
  });
});
