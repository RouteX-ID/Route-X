// Batch B-1613 (sensus lanjutan B-1607): 31 situs toast.error validasi /
// simpan-terblokir yang sebelumnya jatuh ke judul generik bawaan
// ToastContext ("Terjadi Kesalahan") kini wajib membawa judul deskriptif
// mengikuti pola terkunci R-04/B-1607 — "Data <X> Tidak Lengkap" untuk
// validasi isian, "Daftar Gagal Dimuat" untuk simpan terblokir karena
// daftar sumber gagal dimuat, dan judul keadaan lain yang sesuai konteks.
// Isi pesan TIDAK berubah. Spec ini MERAH di main murni oleh asersi judul
// (argumen kedua toast.error belum ada) dan hijau sesudah perbaikan.
// Tiga situs dikeluarkan dari cakupan secara sadar (kelas kegagalan
// operasional/server, bukan validasi): CacheTab tanganiGagalSimpan,
// SystemHealthSection uji diagnostik, Providers hasil uji model.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import { EditRuleDrawer } from './components/routing/EditRuleDrawer';
import { RuleProvidersDrawer } from './components/routing/RuleProvidersDrawer';
import { Webhooks } from './pages/Webhooks';
import { UsersPage } from './pages/Users';
import { Client } from './pages/Client';
import { Budgets } from './pages/Budgets';
import { Settings } from './pages/Settings';
import { CLIIntegrations } from './pages/CLIIntegrations';
import type { CreateAPIKeyDrawerProps } from './components/apikeys/CreateAPIKeyDrawer';
import type { BudgetFormData, RateLimitFormData } from './components/budgets/types';
import type {
  BackupStatusResponse,
  CLIDetectedResponse,
  DomainConfig,
  Model,
  Provider,
  RoutingRule,
  User,
} from './types';

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

const mockGetUser = vi.hoisted(() => vi.fn());

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: toastMock })) };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

const MOCK_USER: User = {
  id: 'user-1',
  email: 'satu@routex.internal',
  display_name: 'Pengguna Satu',
  status: 'active',
  must_change_password: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as User;

const MOCK_SETTINGS = [
  { key: 'custom:timeout_threshold', value: '5000', description: 'Ambang waktu.' },
  { key: 'cli:config:version', value: '1', description: 'Parameter dicadangkan.' },
  { key: 'system:instance_id', value: 'inst-1', description: 'Parameter dicadangkan.' },
];

const MOCK_CACHE_STATS = {
  enabled: true,
  size_bytes: 1024,
  max_size_bytes: 1048576,
  hit_rate: 0.5,
  hits: 10,
  misses: 10,
  evictions: 0,
  ttl_seconds: 300,
};

const MOCK_DOMAIN: DomainConfig = {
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
      active_target: 'gpt-4o',
      env_var_api_key: 'ANTHROPIC_API_KEY',
      env_vars: {
        ANTHROPIC_BASE_URL: 'http://localhost:8080',
      },
      export_snippet: "export ANTHROPIC_BASE_URL='http://localhost:8080'",
    },
  ],
};

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      routing: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({ id: 'rule-uji' })),
        update: vi.fn(async () => ({ id: 'rule-uji' })),
      },
      webhooks: {
        list: vi.fn(async () => ({ items: [] })),
        getDeliveries: vi.fn(async () => ({ items: [] })),
        getDelivery: vi.fn(async () => ({})),
        test: vi.fn(async () => ({ status: 'success', duration_ms: 1 })),
        create: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
      },
      users: {
        list: vi.fn(async () => ({ items: [MOCK_USER] })),
        listAll: vi.fn(async () => ({ items: [MOCK_USER] })),
        get: (id: string) => mockGetUser(id),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        forceResetPassword: vi.fn(async () => ({})),
        revokeSessions: vi.fn(async () => ({ status: 'revoked', count: 0 })),
        unlock: vi.fn(async () => ({})),
      },
      apiKeys: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({})),
        rotate: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
      },
      budgets: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
      },
      rateLimits: {
        list: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
      },
      models: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
      },
      providers: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
      },
      system: {
        settings: vi.fn(async () => ({ items: MOCK_SETTINGS })),
        updateSetting: vi.fn(async () => {}),
        deleteSetting: vi.fn(async () => {}),
        cacheStats: vi.fn(async () => MOCK_CACHE_STATS),
        domain: {
          get: vi.fn(async () => MOCK_DOMAIN),
          update: vi.fn(async () => MOCK_DOMAIN),
          delete: vi.fn(async () => ({ status: 'ok' })),
        },
        backup: {
          status: vi.fn(async () => MOCK_BACKUP_STATUS),
          download: vi.fn(async () => {}),
          restore: vi.fn(async () => ({ status: 'ok' })),
        },
      },
      cli: {
        detected: vi.fn(async () => MOCK_CLI_DATA),
        configure: vi.fn(async () => ({ success: true })),
        exportScript: vi.fn(async () => ({ content: '' })),
      },
      egress: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
      },
    },
  };
});

// Stub drawer buat kunci API: handler halaman (lapis kedua) hanya tercapai
// lewat onSubmit drawer; stub memanggilnya dengan muatan terkontrol supaya
// validasi halaman yang diuji, bukan validasi drawer (sudah terkunci
// B-1607 lewat CreateAPIKeyDrawer.spec).
vi.mock('./components/apikeys/CreateAPIKeyDrawer', () => ({
  CreateAPIKeyDrawer: ({ onSubmit }: CreateAPIKeyDrawerProps) => (
    <div>
      <button
        type="button"
        onClick={() => void onSubmit({ name: '', rpm_limit: 0, tpm_limit: 0, monthlyBudgetUsd: '' })}
      >
        Stub Kirim Nama Kosong
      </button>
      <button
        type="button"
        onClick={() => void onSubmit({ name: 'Kunci Uji', rpm_limit: -1, tpm_limit: 0, monthlyBudgetUsd: '' })}
      >
        Stub Kirim RPM Negatif
      </button>
    </div>
  ),
}));

// Stub drawer anggaran & batas laju: alasan sama seperti di atas — yang
// diuji adalah validasi handler halaman Budgets.
vi.mock('./components/budgets/CreateBudgetDrawer', () => ({
  CreateBudgetDrawer: ({ onSubmit }: { onSubmit: (fd: BudgetFormData) => Promise<unknown> }) => (
    <div>
      <button
        type="button"
        onClick={() => void onSubmit({ name: '  ', scope: 'global', scope_id: '', period: 'monthly', max_spend_usd: '100', alert_threshold: 80, action: 'block' })}
      >
        Stub Anggaran Nama Kosong
      </button>
      <button
        type="button"
        onClick={() => void onSubmit({ name: 'Anggaran Uji', scope: 'global', scope_id: '', period: 'monthly', max_spend_usd: '0', alert_threshold: 80, action: 'block' })}
      >
        Stub Anggaran Batas Nol
      </button>
      <button
        type="button"
        onClick={() => void onSubmit({ name: 'Anggaran Uji', scope: 'global', scope_id: '', period: 'monthly', max_spend_usd: '100', alert_threshold: 0, action: 'block' })}
      >
        Stub Anggaran Ambang Nol
      </button>
      <button
        type="button"
        onClick={() => void onSubmit({ name: 'Anggaran Uji', scope: 'api_key', scope_id: ' ', period: 'monthly', max_spend_usd: '100', alert_threshold: 80, action: 'block' })}
      >
        Stub Anggaran Tanpa Target
      </button>
    </div>
  ),
}));

vi.mock('./components/budgets/CreateRateLimitDrawer', () => ({
  CreateRateLimitDrawer: ({ onSubmit }: { onSubmit: (fd: RateLimitFormData) => Promise<unknown> }) => (
    <div>
      <button
        type="button"
        onClick={() => void onSubmit({ scope: 'global', scope_id: '', requests_per_minute: -1, tokens_per_minute: 0, requests_per_second: 0 })}
      >
        Stub Batas Negatif
      </button>
      <button
        type="button"
        onClick={() => void onSubmit({ scope: 'global', scope_id: '', requests_per_minute: 0, tokens_per_minute: 0, requests_per_second: 0 })}
      >
        Stub Batas Semua Nol
      </button>
      <button
        type="button"
        onClick={() => void onSubmit({ scope: 'api_key', scope_id: ' ', requests_per_minute: 10, tokens_per_minute: 0, requests_per_second: 0 })}
      >
        Stub Batas Tanpa Target
      </button>
    </div>
  ),
}));

// Stub tab pengaturan lanjutan: baris parameter dicadangkan dibekukan UI
// asli (tanpa tombol simpan), jadi jalur simpan halaman untuk baris itu
// hanya tercapai lewat props-nya. Stub meneruskan panggilan props yang
// sama persis; tombol "Tambah Parameter" meniru tombol asli
// (onOpenCreateModal) supaya modal buat parameter asli tetap terpakai.
vi.mock('./components/settings/AdvancedSettingsTab', () => ({
  AdvancedSettingsTab: ({
    onSaveSetting,
    onEditChange,
    onOpenCreateModal,
  }: {
    onSaveSetting: (key: string) => void;
    onEditChange: (key: string, val: string) => void;
    onOpenCreateModal: () => void;
  }) => (
    <div>
      <button type="button" onClick={onOpenCreateModal}>
        Tambah Parameter
      </button>
      <button type="button" onClick={() => onSaveSetting('system:instance_id')}>
        Stub Simpan Dicadangkan
      </button>
      <button type="button" onClick={() => onEditChange('custom:timeout_threshold', '')}>
        Stub Kosongkan Nilai
      </button>
      <button type="button" onClick={() => onSaveSetting('custom:timeout_threshold')}>
        Stub Simpan Nilai
      </button>
    </div>
  ),
}));

const MODEL: Model = {
  id: 'm-1',
  model_id: 'gpt-uji',
  display_name: 'GPT Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
  providers: [
    {
      provider_id: 'prov-a',
      provider_name: 'Provider A',
      display_name: 'Provider A',
      upstream_model_name: 'gpt-uji-a',
    },
  ],
};

const MODEL_B: Model = {
  id: 'm-2',
  model_id: 'gpt-b',
  display_name: 'GPT B',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
  providers: [],
};

const MODEL_TANPA_PROV: Model = {
  id: 'mt-1',
  model_id: 'model-tanpa-provider',
  display_name: 'Model Tanpa Provider',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
  providers: [],
};

const PROVIDERS: Provider[] = [
  {
    id: 'prov-a', name: 'provider-a', display_name: 'Provider A', kind: 'openai',
    base_url: 'https://a.test', enabled: true, priority: 1, weight: 1,
    timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
  },
  {
    id: 'prov-b', name: 'provider-b', display_name: 'Provider B', kind: 'openai',
    base_url: 'https://b.test', enabled: true, priority: 2, weight: 1,
    timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
  },
];

const PROV_X: Provider = {
  id: 'prov-x', name: 'provider-x', display_name: 'Provider X', kind: 'openai',
  base_url: 'https://x.test', enabled: true, priority: 1, weight: 1,
  timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
};

const RULE: RoutingRule = {
  id: 'r-1',
  name: 'aturan-multi',
  description: '[model_only] aturan uji',
  priority: 100,
  match_model_id: 'm-1',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 4,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [
    { provider_id: 'prov-a', position: 0, weight: 5 },
    { provider_id: 'prov-b', position: 1, weight: 7 },
  ],
};

const RULE_COMBO_HANTU: RoutingRule = {
  ...RULE,
  id: 'r-2',
  name: 'aturan-combo-hantu',
  description: 'aturan combo uji',
  virtual_alias: 'alias-uji',
  pipeline: { strategy: 'priority', attempts: 3, models: ['model-hantu'] },
};

const RULE_COMBO_KOSONG: RoutingRule = {
  ...RULE,
  id: 'r-3',
  name: 'aturan-combo-kosong',
  description: 'aturan combo uji',
  virtual_alias: 'alias-uji',
  pipeline: { strategy: 'priority', attempts: 3, models: [] },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUser.mockResolvedValue({ roles: [], permissions: [] });
});

describe('B-1613 CreateRuleDrawer — judul toast validasi & simpan terblokir', () => {
  it('simpan terblokir sumberGagal=model → judul "Daftar Gagal Dimuat"', async () => {
    // Tombol simpan NONAKTIF saat sumberGagal (disabled={!!sumberGagal}),
    // jadi penjaga handler dicapai lewat submit formulir (Enter di field).
    render(
      <CreateRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        models={[]}
        providers={[]}
        onReconcile={vi.fn()}
        sumberGagal="model"
      />
    );

    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi formulir dicari di document, bukan wadah render.
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('daftar model gagal dimuat'),
      'Daftar Gagal Dimuat'
    );
  });

  it('model_only tanpa model → judul "Data Aturan Tidak Lengkap"', async () => {
    render(
      <CreateRuleDrawer isOpen={true} onClose={vi.fn()} models={[]} providers={[]} onReconcile={vi.fn()} />
    );

    fireEvent.click(await screen.findByRole('button', { name: /Buat Aturan|Simpan/ }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Pilih model target dulu — tanpa model, aturan menjadi catch-all semua model.',
      'Data Aturan Tidak Lengkap'
    );
  });

  it('provider tidak memetakan model → judul "Data Aturan Tidak Lengkap"', async () => {
    render(
      <CreateRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        models={[MODEL_TANPA_PROV]}
        providers={[PROV_X]}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /Model Tanpa Provider/ }));
    fireEvent.click(screen.getByLabelText(/Target Penyedia/));
    fireEvent.click(await screen.findByRole('option', { name: /Provider X/ }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('tidak memetakan model'),
      'Data Aturan Tidak Lengkap'
    );
  });

  it('combo pipeline kosong → galat pertama berjudul "Data Aturan Tidak Lengkap"', async () => {
    render(
      <CreateRuleDrawer isOpen={true} onClose={vi.fn()} models={[]} providers={[]} onReconcile={vi.fn()} />
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Failover & Kaskade Combo' }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('Daftar model minimal'),
      'Data Aturan Tidak Lengkap'
    );
  });

  it('combo model hantu (registry berubah) → judul "Data Aturan Tidak Lengkap"', async () => {
    const { rerender } = render(
      <CreateRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        models={[MODEL, MODEL_B]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Failover & Kaskade Combo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Model' }));
    fireEvent.click(screen.getByLabelText('Model urutan 1'));
    fireEvent.click(await screen.findByRole('option', { name: /GPT B/ }));

    rerender(
      <CreateRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/ }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('tidak terdaftar di registry'),
      'Data Aturan Tidak Lengkap'
    );
  });
});

describe('B-1613 EditRuleDrawer — judul toast validasi & simpan terblokir', () => {
  it('simpan terblokir sumberGagal=penyedia → judul "Daftar Gagal Dimuat"', async () => {
    // Tombol simpan NONAKTIF saat sumberGagal — penjaga dicapai lewat
    // submit formulir, sama seperti CreateRuleDrawer di atas.
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
        sumberGagal="penyedia"
      />
    );

    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi formulir dicari di document, bukan wadah render.
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('daftar penyedia gagal dimuat'),
      'Daftar Gagal Dimuat'
    );
  });

  it('model_only tanpa target → judul "Data Aturan Tidak Lengkap"', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={{ ...RULE, match_model_id: '' }}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: /simpan perubahan/i }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Pilih model target dulu — tanpa model, aturan menjadi catch-all semua model.',
      'Data Aturan Tidak Lengkap'
    );
  });

  it('provider terikat tidak memetakan model → judul "Data Aturan Tidak Lengkap"', async () => {
    // Penjaga V-FF-11 hanya menilai pilihan provider yang BENAR-BENAR
    // diubah operator (providerDiubah) — jadi uji memilih Provider B
    // lewat Select dulu; MODEL hanya memetakan prov-a.
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByLabelText(/Target Penyedia/));
    fireEvent.click(await screen.findByRole('option', { name: /Provider B/ }));
    fireEvent.click(screen.getByRole('button', { name: /simpan perubahan/i }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('tidak memetakan model'),
      'Data Aturan Tidak Lengkap'
    );
  });

  it('combo model hantu → judul "Data Aturan Tidak Lengkap"', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE_COMBO_HANTU}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: /simpan perubahan/i }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('tidak terdaftar di registry'),
      'Data Aturan Tidak Lengkap'
    );
  });

  it('combo pipeline kosong → galat pertama berjudul "Data Aturan Tidak Lengkap"', async () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE_COMBO_KOSONG}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: /simpan perubahan/i }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('Daftar model minimal'),
      'Data Aturan Tidak Lengkap'
    );
  });
});

describe('B-1613 RuleProvidersDrawer — judul toast simpan terblokir', () => {
  it('simpan terblokir sumberGagal=model → judul "Daftar Gagal Dimuat"', async () => {
    // Tombol "Simpan Penyedia" NONAKTIF saat sumberGagal — penjaga
    // handler dicapai lewat submit formulir.
    render(
      <RuleProvidersDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE}
        models={[MODEL]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
        sumberGagal="model"
      />
    );

    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi formulir dicari di document, bukan wadah render.
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('daftar model gagal dimuat'),
      'Daftar Gagal Dimuat'
    );
  });
});

describe('B-1613 Webhooks — judul toast validasi', () => {
  it('secret kosong → judul "Data Webhook Tidak Lengkap"', async () => {
    render(<Webhooks />);

    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    const nama = await screen.findByLabelText(/^Nama/);
    const url = screen.getByLabelText(/^URL Endpoint/);
    fireEvent.change(nama, { target: { value: 'Hook Uji' } });
    fireEvent.change(url, { target: { value: 'https://example.com/hook' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Webhook/ }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('Rahasia wajib diisi'),
      'Data Webhook Tidak Lengkap'
    );
  });
});

describe('B-1613 Users — judul toast validasi panel Kelola', () => {
  // Halaman merender tiap pengguna dua kali (tabel desktop + kartu
  // ponsel) — tombol Kelola pertama membuka drawer pengguna yang sama.
  const klikKelolaPertama = async () => {
    const semua = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(semua[0]);
  };

  it('nama tampilan dikosongkan → judul "Data Pengguna Tidak Lengkap"', async () => {
    render(<UsersPage />);

    await klikKelolaPertama();
    const nama = await screen.findByLabelText('Nama tampilan baru');
    fireEvent.change(nama, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Nama' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Nama tampilan baru wajib diisi.',
      'Data Pengguna Tidak Lengkap'
    );
  });

  it('kata sandi sementara kosong → judul "Data Pengguna Tidak Lengkap"', async () => {
    render(<UsersPage />);

    await klikKelolaPertama();
    await screen.findByLabelText('Kata sandi sementara');
    fireEvent.click(screen.getByRole('button', { name: 'Setel Ulang' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Kata sandi sementara wajib diisi.',
      'Data Pengguna Tidak Lengkap'
    );
  });
});

describe('B-1613 Client — judul toast validasi handler halaman', () => {
  // Konsolidasi Client: handler buat kunci kini hidup di halaman
  // Client gabungan (handleCreateSubmit yang sama dipindah utuh).
  const renderAPIKeys = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <Client />
      </QueryClientProvider>
    );
  };

  it('nama kunci kosong → judul "Data Kunci API Tidak Lengkap"', async () => {
    renderAPIKeys();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Kirim Nama Kosong' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Nama kunci wajib diisi.',
      'Data Kunci API Tidak Lengkap'
    );
  });

  it('batas RPM negatif → judul "Batas Laju Tidak Valid"', async () => {
    renderAPIKeys();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Kirim RPM Negatif' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Batas RPM/TPM tidak boleh negatif (0 = tanpa batas).',
      'Batas Laju Tidak Valid'
    );
  });
});

describe('B-1613 Budgets — judul toast validasi handler halaman', () => {
  const renderBudgets = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <Budgets />
      </QueryClientProvider>
    );
  };

  it('nama anggaran kosong → judul "Data Anggaran Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Anggaran Nama Kosong' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Nama anggaran wajib diisi.',
      'Data Anggaran Tidak Lengkap'
    );
  });

  it('batas maksimal 0 → judul "Data Anggaran Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Anggaran Batas Nol' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Batas maksimal wajib angka lebih dari 0 USD.',
      'Data Anggaran Tidak Lengkap'
    );
  });

  it('ambang peringatan 0 → judul "Data Anggaran Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Anggaran Ambang Nol' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Ambang peringatan wajib 1-100 persen.',
      'Data Anggaran Tidak Lengkap'
    );
  });

  it('anggaran cakupan api_key tanpa target → judul "Data Anggaran Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Anggaran Tanpa Target' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('Pilih target'),
      'Data Anggaran Tidak Lengkap'
    );
  });

  it('batas laju negatif → judul "Data Batas Laju Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Batas Negatif' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'RPM/TPM/RPS tidak boleh negatif.',
      'Data Batas Laju Tidak Lengkap'
    );
  });

  it('semua batas laju nol → judul "Data Batas Laju Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Batas Semua Nol' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.',
      'Data Batas Laju Tidak Lengkap'
    );
  });

  it('batas laju cakupan api_key tanpa target → judul "Data Batas Laju Tidak Lengkap"', async () => {
    renderBudgets();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Batas Tanpa Target' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Pilih atau masukkan target cakupan.',
      'Data Batas Laju Tidak Lengkap'
    );
  });
});

describe('B-1613 Settings — judul toast validasi parameter & cadangan', () => {
  const bukaTabLanjutan = async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Pengaturan Lanjutan/ }));
  };

  it('simpan baris dicadangkan → judul "Parameter Dicadangkan"', async () => {
    await bukaTabLanjutan();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Simpan Dicadangkan' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Parameter ini dicadangkan untuk subsistem internal dan tidak dapat diubah dari sini.',
      'Parameter Dicadangkan'
    );
  });

  it('simpan baris dengan nilai dikosongkan → judul "Data Parameter Tidak Lengkap"', async () => {
    await bukaTabLanjutan();

    fireEvent.click(await screen.findByRole('button', { name: 'Stub Kosongkan Nilai' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stub Simpan Nilai' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('tidak boleh kosong'),
      'Data Parameter Tidak Lengkap'
    );
  });

  it('buat parameter kunci kosong → judul "Data Parameter Tidak Lengkap"', async () => {
    await bukaTabLanjutan();

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Parameter' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Simpan Parameter' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('Kunci parameter tidak boleh kosong'),
      'Data Parameter Tidak Lengkap'
    );
  });

  it('buat parameter kunci dicadangkan → judul "Parameter Dicadangkan"', async () => {
    await bukaTabLanjutan();

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Parameter' }));
    const kunci = await screen.findByLabelText(/Kunci Parameter/);
    const nilai = screen.getByLabelText(/Nilai Parameter/);
    fireEvent.change(kunci, { target: { value: 'system:foo' } });
    fireEvent.change(nilai, { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Parameter' }));

    // Pesan jalur BUAT berbeda dari jalur EDIT (situs :413 vs :321) —
    // keduanya berjudul sama "Parameter Dicadangkan".
    expect(toastMock.error).toHaveBeenCalledWith(
      'Kunci awalan "cli:config:" dan "system:" dicadangkan untuk modul internal.',
      'Parameter Dicadangkan'
    );
  });

  it('buat parameter nilai kosong → judul "Data Parameter Tidak Lengkap"', async () => {
    await bukaTabLanjutan();

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Parameter' }));
    const kunci = await screen.findByLabelText(/Kunci Parameter/);
    fireEvent.change(kunci, { target: { value: 'custom:baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Parameter' }));

    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('tidak boleh kosong'),
      'Data Parameter Tidak Lengkap'
    );
  });

  it('berkas cadangan bukan .sql/.sql.gz → judul "Berkas Cadangan Tidak Valid"', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/ }));

    const input = document.getElementById('restore-file-input') as HTMLInputElement;
    const berkas = new File(['isi'], 'cadangan.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [berkas] } });

    expect(toastMock.error).toHaveBeenCalledWith(
      'Berkas cadangan harus berupa format .sql atau .sql.gz',
      'Berkas Cadangan Tidak Valid'
    );
  });

  it('berkas cadangan melebihi 50 MB → judul "Berkas Cadangan Tidak Valid"', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/ }));

    const input = document.getElementById('restore-file-input') as HTMLInputElement;
    const berkas = new File(['isi'], 'cadangan.sql', { type: 'application/sql' });
    Object.defineProperty(berkas, 'size', { value: 51 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [berkas] } });

    expect(toastMock.error).toHaveBeenCalledWith(
      'Ukuran berkas melebihi batas 50 MB.',
      'Berkas Cadangan Tidak Valid'
    );
  });
});

describe('B-1613 CLIIntegrations — judul toast salin skrip kosong', () => {
  it('skrip ekspor kosong → judul "Tidak Ada Teks"', async () => {
    render(<CLIIntegrations />);

    fireEvent.click(await screen.findByRole('button', { name: 'Panduan Shell' }));
    fireEvent.click(await screen.findByRole('button', { name: /Lihat Skrip Penuh/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Salin Skrip/ }));

    expect(toastMock.error).toHaveBeenCalledWith(
      'Tidak ada teks untuk disalin.',
      'Tidak Ada Teks'
    );
  });
});
