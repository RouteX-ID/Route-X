import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { App } from './App';
import { RuleCard } from './components/routing/RuleCard';
import { CLIToolCard } from './components/cli/CLIToolCard';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { ToastProvider } from './context/ToastContext';
import type { RoutingRule, CLITool, Model, EgressPool, APIKey } from './types';
import type { ToolConfig } from './components/cli/types';

// Putaran Bersih UI/UX #17 — MR-1 (struktur dokumen, B-974..B-983).
// Spec pengunci merah-dulu: ditulis SEBELUM perbaikan, dibuktikan
// MERAH atas basis main 2ae608b4, lalu hijau sesudah perbaikan.
//  A. document.title pra-shell (B-974..B-976): efek judul App
//     (judulUntukPath) berjalan pada SEMUA cabang Shell, termasuk
//     layar Masuk / "Memeriksa sesi…" / Perbarui Kata Sandi —
//     ketiganya berjudul "Dashboard — Route-X" atas basis.
//  B. Jenjang heading kartu tingkat-atas (B-977..B-979): nama kartu
//     RuleCard / CLIToolCard / EgressPoolCard dirender <h4> langsung
//     di bawah <h1> tanpa <h2>/<h3> perantara (keluarga B-865;
//     preseden ProviderCard/APIKeyCard = h3).
//  C. Sub-judul dialog resep QuickStartGuide (B-980): <h4> tanpa h3
//     perantara di dalam Modal yang judulnya <h2> (h2→h4).
//  D. Tooltip ponsel APIKeyCard (B-981): gelembung salin nilai
//     bertopeng (71 karakter, whitespace-nowrap tanpa max-width)
//     terpotong di viewport 375px — mengikuti keluarga B-874/B-825,
//     gelembung disembunyikan di layar kecil (hideOnMobile).

const mockUseAuth = vi.fn();

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => mockUseAuth(),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

const AUTH = {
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
};

beforeEach(() => {
  vi.clearAllMocks();
  document.title = '';
});

describe('UIUX17 — document.title pada layar pra-shell (B-974..B-976)', () => {
  it('B-974: layar Masuk berjudul "Masuk — Route-X", bukan "Dashboard — Route-X"', () => {
    mockUseAuth.mockReturnValue({ ...AUTH, principal: null, user: null, isLoading: false });
    render(<App />);
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Route-X' })).toBeInTheDocument();
    expect(document.title).toBe('Masuk — Route-X');
  });

  it('B-975: layar "Memeriksa sesi…" berjudul "Memeriksa sesi… — Route-X"', () => {
    mockUseAuth.mockReturnValue({ ...AUTH, principal: null, user: null, isLoading: true });
    render(<App />);
    expect(screen.getByText('Memeriksa sesi…')).toBeInTheDocument();
    expect(document.title).toBe('Memeriksa sesi… — Route-X');
  });

  it('B-976: layar Perbarui Kata Sandi berjudul "Perbarui Kata Sandi — Route-X"', () => {
    mockUseAuth.mockReturnValue({
      ...AUTH,
      user: { ...AUTH.user, must_change_password: true },
    });
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Perbarui Kata Sandi' })).toBeInTheDocument();
    expect(document.title).toBe('Perbarui Kata Sandi — Route-X');
  });
});

const RULE: RoutingRule = {
  id: 'r-1',
  name: 'Aturan Uji',
  priority: 1,
  match_capabilities: [],
  strategy: 'lowest_latency',
  max_attempts: 3,
  backoff_ms: 100,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 1,
  enabled: true,
  created_at: '',
  updated_at: '',
};

const TOOL: CLITool = {
  id: 'claude-code',
  name: 'Claude Code',
  description: 'CLI uji',
  category: 'cli',
  installed: true,
  supported_modes: ['model_only', 'routing', 'combo'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: {},
  env_var_api_key: 'ROUTE_X_API_KEY',
  export_snippet: '',
  gateway_supported: true,
} as CLITool;

const MODELS: Model[] = [
  {
    id: 'm-1',
    model_id: 'gpt-5',
    display_name: 'GPT-5',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as Model,
];

const CONFIG: ToolConfig = { mode: 'model_only', target: '', apiKey: '' };

const POOL: EgressPool = {
  id: 'pool-1',
  name: 'Pool Uji',
  description: '',
  kind: 'PROXY',
  enabled: true,
  weight: 1,
  region: 'global',
  last_health_status: 'healthy',
  created_at: '',
};

describe('UIUX17 — judul kartu tingkat-atas adalah <h3> (B-977..B-979)', () => {
  it('B-977: RuleCard — nama aturan memakai <h3>, bukan <h4>', () => {
    render(
      <RuleCard
        rule={RULE}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Aturan Uji', level: 3 })).toBeInTheDocument();
  });

  it('B-978: CLIToolCard — nama tool memakai <h3>, bukan <h4>', () => {
    render(
      <CLIToolCard
        tool={TOOL}
        config={CONFIG}
        models={MODELS}
        rules={[]}
        dynamicComboOptions={[]}
        userApiKey=""
        publicBaseURL=""
        isApplying={false}
        successMsg={undefined}
        diag={undefined}
        copiedKey={null}
        onModeChange={vi.fn()}
        onTargetChange={vi.fn()}
        onApiKeyChange={vi.fn()}
        onApply={vi.fn()}
        onTestConnection={vi.fn()}
        onCopy={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Claude Code', level: 3 })).toBeInTheDocument();
  });

  it('B-979: EgressPoolCard — nama pool memakai <h3>, bukan <h4>', () => {
    render(
      <EgressPoolCard
        pool={POOL}
        isTesting={false}
        onTestProbe={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Pool Uji', level: 3 })).toBeInTheDocument();
  });
});

// B-1067: render QuickStartGuide di describe ini dibungkus
// ToastProvider ASLI karena komponen kini memakai useToast.
describe('UIUX17 — sub-judul di dalam dialog resep adalah <h3> (B-980)', () => {
  // Modal merender judulnya sebagai <h2>; sub-judul langkah di dalam
  // badan dialog resep QuickStartGuide wajib <h3> (aturan turunan
  // B-865: sesudah h2 tidak langsung h4 tanpa h3 perantara).
  it('B-980: resep "coding" — kedua langkah memakai <h3>', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Coding Asisten/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '1. Parameter Sambungan Gateway', level: 3 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '2. Ekspor Variabel Shell Seketika', level: 3 }),
    ).toBeInTheDocument();
  });

  it('B-980: resep "budget" — langkah memakai <h3>', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Hemat Biaya/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Langkah Mudah Penerapan:', level: 3 }),
    ).toBeInTheDocument();
  });

  it('B-980: resep "uptime" — langkah memakai <h3>', () => {
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Anti-Gangguan/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Langkah Pengaktifan:', level: 3 }),
    ).toBeInTheDocument();
  });
});

const buatKunci = (overrides: Partial<APIKey>): APIKey => ({
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-••••1234',
  scopes: [],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...overrides,
});

describe('UIUX17 — tooltip ponsel APIKeyCard disembunyikan di layar kecil (B-981)', () => {
  it('B-981: gelembung "Salin nilai bertopeng…" ber-max-sm:hidden (hideOnMobile, keluarga B-874)', async () => {
    render(
      <ToastProvider>
        <APIKeyCard
          apiKey={buatKunci({})}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>,
    );
    // Tanpa raw_key, tooltip salin berisi janji 71 karakter yang
    // meluber melewati viewport 375px (terpotong overflow-hidden Card).
    const tombolSalin = screen.getByRole('button', { name: 'Salin kunci API untuk Kunci Uji' });
    fireEvent.mouseEnter(tombolSalin.parentElement!);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Salin nilai bertopeng');
    // Mengikuti pola spec B-874 (Header.spec B-935): gelembung tetap
    // muncul saat hover, tetapi ber-max-sm:hidden sehingga di ponsel
    // tidak tampil terpotong.
    expect(tooltip.className).toContain('max-sm:hidden');
  });
});
