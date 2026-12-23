import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRef } from 'react';
import { CLIIntegrations } from './pages/CLIIntegrations';
import { Settings } from './pages/Settings';
import { SystemHealth } from './pages/SystemHealth';
import { ProviderHealthMatrix } from './components/dashboard/ProviderHealthMatrix';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { Header } from './components/layout/Header';
import { Providers } from './pages/Providers';
import { BackupTab } from './components/settings/BackupTab';
import { adaPerubahanBelumTersimpan } from './lib/penjagaNavigasi';
import type {
  CLIDetectedResponse,
  Model,
  RoutingRule,
  APIKey,
  DomainConfig,
  BackupStatusResponse,
  Provider,
} from './types';

// Spec pengunci B-1630 (sensus live preview, verifikasi presisi
// 22 Nov 2026): lima butir perbaikan — (1) perjalanan mode Configure
// pulang-pergi harus bersih dari penanda kotor; (2) penanda sumber
// "installer" pada DTO domain tidak boleh menjadi nilai veld Select
// SSL; (3) ikon lencana ringkasan Daftar Periksa mengikuti statusnya;
// (4) title teks-utuh pada elemen ber-truncate; (5) aria-label tombol
// segarkan Cadangan pada keadaan ikon-saja.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};
const mockConfirmModal = vi.fn(async () => true);
vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast, confirmModal: mockConfirmModal })) };
});

vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    principal: {
      user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'SuperAdmin' },
      roles: ['Administrator'],
    },
  }),
}));

// ---- Data mock CLI (butir 1): target aktif SENGAJA model KEDUA ----
// Di kode lama, kembali ke "1. Model" menyetel target ke models[0]
// (gpt-4o) yang berbeda dari potret (claude-opus-4-5) → kotor abadi.
const MOCK_MODELS: Model[] = [
  {
    id: 'm-gpt4o',
    model_id: 'gpt-4o',
    display_name: 'GPT-4o',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'm-opus',
    model_id: 'claude-opus-4-5',
    display_name: 'Claude Opus 4.5',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '',
    updated_at: '',
  },
];

const MOCK_RULES: RoutingRule[] = [
  {
    id: 'rule-1',
    name: 'aturan-utama',
    description: '',
    priority: 1,
    enabled: true,
    conditions: [],
    target_provider_id: '',
    target_model: '',
    created_at: '',
    updated_at: '',
  } as unknown as RoutingRule,
];

const MOCK_KEYS: APIKey[] = [
  {
    id: 'key-1',
    name: 'Dev Key',
    masked_key: 'sk_live_...1234',
    raw_key: 'sk_live_abc123456789',
    scopes: ['read', 'write'],
    allowed_models: [],
    allowed_providers: [],
    rate_limit_rps: 10,
    enabled: true,
    created_at: '',
    updated_at: '',
  } as unknown as APIKey,
];

const MOCK_CLI_DATA: CLIDetectedResponse = {
  total_detected: 1,
  total_available: 1,
  gateway_url: 'http://localhost:8080',
  default_env_file: '~/.routex/cli-env.sh',
  tools: [
    {
      id: 'claude',
      name: 'Claude Code',
      category: 'Coding Agent',
      installed: true,
      path: '/usr/local/bin/claude',
      version: '1.0.0',
      description: 'Official Anthropic CLI agent.',
      config_path: '~/.claude.json',
      supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only',
      active_target: 'claude-opus-4-5',
      env_var_api_key: 'ANTHROPIC_API_KEY',
      env_vars: { ANTHROPIC_BASE_URL: 'http://localhost:8080' },
      export_snippet: "export ANTHROPIC_BASE_URL='http://localhost:8080'",
    },
  ],
};

// ---- Data mock Settings (butir 2) ----
const MOCK_DOMAIN_INSTALLER = {
  domain: 'gateway.uji.local',
  mode: 'installer',
  status: 'active',
  public_url: 'https://gateway.uji.local',
  base_url: 'https://gateway.uji.local/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
} as unknown as DomainConfig;

const MOCK_BACKUP_STATUS: BackupStatusResponse = {
  database_name: 'routex_prod',
  database_size: '12.4 MB',
  database_bytes: 13002342,
  total_tables: 24,
  models_count: 8,
  providers_count: 4,
  routing_rules_count: 6,
  api_keys_count: 12,
};

// ---- Mock API gabungan (satu modul untuk semua seksi) ----
const diagMock = vi.fn();
const jobsMock = vi.fn();
const cacheMock = vi.fn();
const healthMock = vi.fn();
const domainGetMock = vi.fn();

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      cli: {
        detected: vi.fn(async () => MOCK_CLI_DATA),
        configure: vi.fn(async (payload: { mode: string; target: string }) => ({
          success: true,
          tool: { ...MOCK_CLI_DATA.tools[0], active_mode: payload.mode, active_target: payload.target },
        })),
        exportScript: vi.fn(async () => ({
          content: '#!/usr/bin/env bash\nexport ROUTEX_GATEWAY="http://localhost:8080/v1"',
        })),
      },
      models: {
        list: vi.fn(async () => ({ items: MOCK_MODELS })),
        listAll: vi.fn(async () => ({ items: MOCK_MODELS })),
      },
      routing: {
        list: vi.fn(async () => ({ items: MOCK_RULES })),
        listAll: vi.fn(async () => ({ items: MOCK_RULES })),
      },
      apiKeys: {
        list: vi.fn(async () => ({ items: MOCK_KEYS })),
        listAll: vi.fn(async () => ({ items: MOCK_KEYS })),
      },
      system: {
        settings: vi.fn(async () => ({ items: [] })),
        updateSetting: vi.fn(async () => {}),
        deleteSetting: vi.fn(async () => {}),
        cacheStats: () => cacheMock(),
        overview: vi.fn(async () => ({ pid: 1 })),
        diagnostics: () => diagMock(),
        jobs: () => jobsMock(),
        triggerJob: vi.fn(),
        domain: {
          get: () => domainGetMock(),
          update: vi.fn(async () => ({ ...MOCK_DOMAIN_INSTALLER, message: 'ok' })),
          delete: vi.fn(async () => ({ status: 'ok' })),
        },
        backup: {
          status: vi.fn(async () => MOCK_BACKUP_STATUS),
          download: vi.fn(async () => {}),
          restore: vi.fn(async () => ({ status: 'restored' })),
        },
      },
      observability: {
        health: () => healthMock(),
      },
      // FE-15 (issue #49): SystemHealthSection kini juga memanggil
      // breakers.list — tanpa stub ini panggilan itu melempar dan
      // seluruh uji langsung tercatat gagal.
      breakers: {
        list: vi.fn(async () => ({ items: [] })),
      },
      providers: {
        listAll: vi.fn(async () => ({ items: [PROV_KIND_PANJANG] })),
        listOAuthSessions: vi.fn(async () => ({ items: [] })),
        models: vi.fn(async () => ({ items: [] })),
      },
      egress: { list: vi.fn(async () => ({ items: [] })) },
      credentials: { list: vi.fn(async () => ({ items: [] })) },
    },
  };
});

const PROV_KIND_PANJANG: Provider = {
  id: 'prov-a',
  name: 'Provider Alpha',
  display_name: 'Provider Alpha',
  kind: 'openai-compatible-custom',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as Provider;

const diagOk = {
  version: 'v-test',
  num_goroutine: 42,
  db_pool: { max_conns: 10, acquired_conns: 2 },
};

beforeEach(() => {
  vi.clearAllMocks();
  diagMock.mockReset().mockResolvedValue(diagOk);
  jobsMock.mockReset();
  cacheMock
    .mockReset()
    .mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1, hit_ratio: 0.75 });
  healthMock.mockReset().mockResolvedValue({ providers: [{ status: 'healthy' }] });
  domainGetMock.mockReset().mockResolvedValue(MOCK_DOMAIN_INSTALLER);
});

// ================= Butir 1 — dirty-state Configure =================

describe('B-1630 butir 1 — perjalanan mode Configure pulang-pergi bersih', () => {
  async function renderCLI() {
    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    // Panel konfigurasi target dibuka dulu (pola fase35) agar tab
    // Mode ter-render.
    fireEvent.click(
      await screen.findByRole('button', { name: /^Ubah target/ }),
    );
    await screen.findByRole('button', { name: '1. Model' });
    // Beri kesempatan potret awal (toolConfigsAwal) terisi dari muatan.
    await waitFor(() => {
      expect(adaPerubahanBelumTersimpan()).toBe(false);
    });
  }

  it('muat awal bersih; ke Routing kotor; pulang ke Model bersih lagi', async () => {
    await renderCLI();
    fireEvent.click(screen.getByRole('button', { name: '2. Perutean' }));
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '1. Model' }));
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });

  it('perjalanan penuh Routing → Combo → Model juga berakhir bersih', async () => {
    await renderCLI();
    fireEvent.click(screen.getByRole('button', { name: '2. Perutean' }));
    fireEvent.click(screen.getByRole('button', { name: '3. Combo' }));
    fireEvent.click(screen.getByRole('button', { name: '1. Model' }));
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

// ================= Butir 2 — Select SSL "installer" =================

describe('B-1630 butir 2 — DTO installer tidak bocor ke Select SSL', () => {
  it('Select menampilkan label sah, tanpa peringatan nilai-yatim, draf tidak kotor', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    // Tab Domain adalah tab bawaan; tunggu nilai domain termuat.
    await screen.findByDisplayValue('gateway.uji.local');
    expect(
      screen.queryByText(/Nilai tersimpan tidak ada dalam daftar opsi/),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Let's Encrypt / Standar DNS")).toBeInTheDocument();
    expect(screen.queryByText('installer')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(adaPerubahanBelumTersimpan()).toBe(false);
    });
  });
});

// ================= Butir 3 — ikon lencana Daftar Periksa =================

function ikonPadaLencana(label: string): string {
  // Teks label yang sama bisa tampil di lebih dari satu lencana;
  // yang diuji adalah lencana ringkasan — yang memuat ikon svg di
  // wadah fleksibelnya. Naiki beberapa leluhur dari tiap kandidat
  // dan ambil svg pertama yang ditemukan.
  for (const el of screen.getAllByText(label)) {
    let node: HTMLElement | null = el as HTMLElement;
    for (let i = 0; i < 4 && node; i++) {
      const svg = node.querySelector ? node.querySelector('svg') : null;
      if (svg) return svg.getAttribute('class') ?? '';
      node = node.parentElement;
    }
  }
  return '';
}

describe('B-1630 butir 3 — ikon ringkasan mengikuti status', () => {
  it('BELUM DIUJI berikon tanda-tanya, BUKAN centang', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'budget-resetter', interval: '1m', last_status: '', last_duration_ms: 0, last_run_at: null },
        { name: 'oauth-refresh', interval: '5m', last_status: '', last_duration_ms: 0, last_run_at: null },
      ],
    });
    render(<SystemHealth onNavigate={vi.fn()} />);
    // Sebelum uji: BELUM DIUJI bertanda tanya.
    expect((await screen.findAllByText('BELUM DIUJI')).length).toBeGreaterThan(0);
    const kelasAwal = ikonPadaLencana('BELUM DIUJI');
    expect(kelasAwal).toMatch(/lucide-(circle-help|help-circle)/);
    expect(kelasAwal).not.toMatch(/lucide-check(\s|$)/);
    // Refaktor UI/UX Des 2026: sesudah uji yang menyisakan butir tak
    // terukur (pekerja belum pernah jalan) lencana kini jujur
    // "SEBAGIAN TAK TERUKUR" — bukan lagi "BELUM DIUJI" padahal uji
    // sudah lewat — tetap bertanda tanya, bukan centang.
    fireEvent.click(screen.getByText('Uji Langsung Gateway'));
    expect((await screen.findAllByText('SEBAGIAN TAK TERUKUR')).length).toBeGreaterThan(0);
    const kelas = ikonPadaLencana('SEBAGIAN TAK TERUKUR');
    expect(kelas).toMatch(/lucide-(circle-help|help-circle)/);
    expect(kelas).not.toMatch(/lucide-check(\s|$)/);
  });

  it('SEMUA SISTEM OK tetap berikon centang', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'budget-resetter', interval: '1m', last_status: 'ok', last_duration_ms: 250, last_run_at: '2026-11-07T15:00:00Z' },
        { name: 'oauth-refresh', interval: '5m', last_status: '', last_duration_ms: 0, last_run_at: null },
      ],
    });
    render(<SystemHealth onNavigate={vi.fn()} />);
    fireEvent.click(screen.getByText('Uji Langsung Gateway'));
    expect((await screen.findAllByText('SEMUA SISTEM OK')).length).toBeGreaterThan(0);
    expect(ikonPadaLencana('SEMUA SISTEM OK')).toMatch(/lucide-check(\s|$)/);
  });

  it('ADA SISTEM LURING berikon silang, BUKAN centang', async () => {
    diagMock.mockResolvedValue({ version: 'v-test', num_goroutine: 42 });
    jobsMock.mockResolvedValue({
      items: [
        { name: 'budget-resetter', interval: '1m', last_status: 'ok', last_duration_ms: 250, last_run_at: '2026-11-07T15:00:00Z' },
      ],
    });
    render(<SystemHealth onNavigate={vi.fn()} />);
    fireEvent.click(screen.getByText('Uji Langsung Gateway'));
    expect((await screen.findAllByText('ADA SISTEM LURING')).length).toBeGreaterThan(0);
    const kelas = ikonPadaLencana('ADA SISTEM LURING');
    expect(kelas).toMatch(/lucide-(circle-x|x-circle)/);
    expect(kelas).not.toMatch(/lucide-check(\s|$)/);
  });
});

// ================= Butir 4 — title pada elemen ber-truncate =================

describe('B-1630 butir 4 — title teks-utuh untuk elipsis', () => {
  it('H3 matriks kesehatan ber-title utuh', () => {
    render(<ProviderHealthMatrix providers={[]} onNavigate={vi.fn()} memuat={false} />);
    expect(screen.getByText('Status Kesehatan Penyedia Upstream')).toHaveAttribute(
      'title',
      'Status Kesehatan Penyedia Upstream',
    );
  });

  it('span Panduan Cepat (keadaan ciut) ber-title utuh', () => {
    render(<QuickStartGuide onNavigate={vi.fn()} collapsed onToggleCollapse={vi.fn()} />);
    expect(screen.getByText('Panduan Cepat Memulai Route-X')).toHaveAttribute(
      'title',
      'Panduan Cepat Memulai Route-X',
    );
  });

  it('H1 Header ber-title sama dengan judul halaman', () => {
    render(<Header title="Observabilitas" onOpenMobileMenu={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('title', 'Observabilitas');
  });

  it('span kind di kepala drawer Penyedia ber-title nilai kind utuh', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    // Teks kind tampil dua kali (kartu provider + kepala drawer);
    // yang diuji adalah span kepala drawer (kelas text-label).
    const kandidat = await screen.findAllByText('openai-compatible-custom');
    const span = kandidat.find((el) =>
      (el.getAttribute('class') ?? '').includes('text-label'),
    );
    expect(span).toBeDefined();
    expect(span).toHaveAttribute('title', 'openai-compatible-custom');
  });
});

// ================= Butir 5 — aria-label tombol segarkan Cadangan =================

describe('B-1630 butir 5 — aria-label Segarkan Status Pencadangan', () => {
  it('tombol ber-aria-label penuh untuk keadaan ikon-saja', () => {
    render(
      <BackupTab
        exportFormat="sql.gz"
        selectedBackupFile={null}
        isRestoring={false}
        backupFeedback={null}
        fileInputRef={createRef<HTMLInputElement>()}
        setExportFormat={vi.fn()}
        onRefresh={vi.fn()}
        onFileChange={vi.fn()}
        onOpenRestoreModal={vi.fn()}
        onExport={vi.fn()}
        isExporting={false}
        onOpenResetModal={vi.fn()}
        backupStatus={null}
        isBackupLoading={false}
        backupError={null}
      />,
    );
    // Tahap 5 Sistem: title bawaan browser dibuang (nol kontrol
    // bawaan browser); nama aksesibel penuhnya tetap dijaga.
    const tombol = screen.getByRole('button', { name: 'Segarkan Status Pencadangan' });
    expect(tombol).toHaveAttribute('aria-label', 'Segarkan Status Pencadangan');
    expect(tombol).not.toHaveAttribute('title');
  });
});
