import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { bukaDetailKunci } from './test/detail-kunci';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './pages/Client';
import { Budgets } from './pages/Budgets';
import { Egress } from './pages/Egress';
import { RoutingRules } from './pages/RoutingRules';
import { Settings } from './pages/Settings';
import { UsersPage } from './pages/Users';
import { Webhooks } from './pages/Webhooks';
import { Providers } from './pages/Providers';
import { CredentialsTab } from './components/providers/CredentialsTab';
import { CloudProvisionDrawer } from './components/egress/CloudProvisionDrawer';
import type {
  APIKey,
  Budget,
  Credential,
  DomainConfig,
  EgressPool,
  OAuthSession,
  Provider,
  ProviderModel,
  RateLimit,
  RoutingRule,
  User,
  Webhook,
} from './types';

// Putaran Bersih UI/UX #20 — MR-3 (B-1072, B-1082). Spec pengunci
// merah-dulu: ditulis SEBELUM perbaikan dan dibuktikan MERAH di atas
// basis 31899c16, lalu hijau sesudahnya.
// - B-1072: keluarga hapus/buka-kunci confirm-gated tanpa pending.
//   Teknik kunci = dua-klik-satu-batch-act (konvensi probe P5 Lane 3
//   #20): kedua klik hapus didispatch dalam SATU act() tanpa flush
//   di antaranya, sehingga penjaga berbasis state TIDAK sempat
//   ter-render dan hanya ref sinkron (lapis 1, pola B-1050) yang
//   menahan klik kedua; klik ulang tombol yang sudah disabled TIDAK
//   pernah dipakai sebagai bukti (jsdom tidak menyampaikan klik itu
//   — itu hanya membuktikan lapis 2). confirmModal di-mock
//   auto-setuju agar alur "konfirmasi → DELETE berjalan → klik
//   kedua" dapat diuji tanpa modal; dedup confirmModal sendiri
//   sudah dikunci spec ToastContext (klik ganda SEBELUM konfirmasi
//   hanya menghasilkan satu dialog).
// - B-1082: handleCopy CloudProvisionDrawer mengklaim "Tersalin"
//   tanpa menunggu clipboard — klaim + toast sukses hanya boleh
//   muncul SESUDAH promise clipboard selesai; gagal = toast galat
//   tanpa klaim, tanpa unhandled rejection; timer reset label
//   2 detik (pola B-921) tetap berfungsi.

const mockToast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
const mockConfirm = vi.fn(async () => true);
vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast, confirmModal: mockConfirm })) };
});

const mockUsersList = vi.fn();
const mockUsersGet = vi.fn(async () => ({ roles: ['User'], permissions: [] }));
const mockUsersDelete = vi.fn();
const mockUsersUnlock = vi.fn();
const mockApiKeysList = vi.fn();
const mockApiKeysRemove = vi.fn();
const mockBudgetsList = vi.fn();
const mockBudgetsDelete = vi.fn();
const mockRateLimitsList = vi.fn();
const mockRateLimitsDelete = vi.fn();
const mockModelsList = vi.fn();
const mockProvidersList = vi.fn();
const mockOAuthSessions = vi.fn();
const mockProviderModels = vi.fn();
const mockProvidersDelete = vi.fn();
const mockProvidersDeleteModel = vi.fn();
const mockCredentialsList = vi.fn();
const mockCredentialsDelete = vi.fn();
const mockEgressList = vi.fn();
const mockEgressDelete = vi.fn();
const mockProvisionCf = vi.fn();
const mockRoutingList = vi.fn();
const mockRoutingDelete = vi.fn();
const mockBreakersList = vi.fn();
const mockWebhooksList = vi.fn();
const mockWebhooksDelete = vi.fn();
const mockSettingsList = vi.fn();
const mockDeleteSetting = vi.fn();
const mockDeleteOAuthSession = vi.fn();

const MOCK_DOMAIN: DomainConfig = {
  domain: 'ai.routex.io',
  mode: 'letsencrypt',
  status: 'active',
  public_url: 'https://ai.routex.io',
  base_url: 'https://ai.routex.io/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
};

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    ApiError: ApiErrorMock,
    api: {
    cli: { detected: vi.fn(async () => ({ tools: [] })) },
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      auth: {
        setupHint: vi.fn(async () => ({ has_default_admin: false, default_email: null })),
        changePassword: vi.fn(async () => ({})),
      },
      users: {
        list: (...a: unknown[]) => mockUsersList(...(a as [])),
      listAll: () => mockUsersList(),
        get: (...a: unknown[]) => mockUsersGet(...(a as [])),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        delete: (...a: unknown[]) => mockUsersDelete(...(a as [])),
        forceResetPassword: vi.fn(async () => ({})),
        revokeSessions: vi.fn(async () => ({ status: 'revoked', count: 0 })),
        unlock: (...a: unknown[]) => mockUsersUnlock(...(a as [])),
      },
      apiKeys: {
        listAll: (...a: unknown[]) => mockApiKeysList(...(a as [])),
        create: vi.fn(async () => ({})),
        getAllowed: vi.fn(async () => ({ model_ids: [] as string[], provider_ids: [] as string[] })),
        setAllowed: vi.fn(async () => ({})),
        rotate: vi.fn(async () => ({ raw_key: 'sk-baru' })),
        toggle: vi.fn(async () => ({})),
        remove: (...a: unknown[]) => mockApiKeysRemove(...(a as [])),
      },
      budgets: {
        list: (...a: unknown[]) => mockBudgetsList(...(a as [])),
        listAll: (...a: unknown[]) => mockBudgetsList(...(a as [])),
        create: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        reset: vi.fn(async () => ({})),
        delete: (...a: unknown[]) => mockBudgetsDelete(...(a as [])),
      },
      rateLimits: {
        list: (...a: unknown[]) => mockRateLimitsList(...(a as [])),
        create: vi.fn(async () => ({})),
        delete: (...a: unknown[]) => mockRateLimitsDelete(...(a as [])),
      },
      models: { listAll: (...a: unknown[]) => mockModelsList(...(a as [])) },
      providers: {
        listAll: (...a: unknown[]) => mockProvidersList(...(a as [])),
        listOAuthSessions: (...a: unknown[]) => mockOAuthSessions(...(a as [])),
        models: (...a: unknown[]) => mockProviderModels(...(a as [])),
        delete: (...a: unknown[]) => mockProvidersDelete(...(a as [])),
        deleteModel: (...a: unknown[]) => mockProvidersDeleteModel(...(a as [])),
        toggle: vi.fn(async () => ({})),
        syncModels: vi.fn(async () => ({ count: 0 })),
        testModel: vi.fn(async () => ({ status: 'ok', latency_ms: 1 })),
        update: vi.fn(async () => ({})),
        probe: vi.fn(async () => ({})),
        addModel: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: (...a: unknown[]) => mockDeleteOAuthSession(...(a as [])),
        refreshOAuth: vi.fn(async () => ({})),
        setCredentialStrategy: vi.fn(async () => ({})),
      },
      credentials: {
        list: (...a: unknown[]) => mockCredentialsList(...(a as [])),
        toggle: vi.fn(async () => ({})),
        delete: (...a: unknown[]) => mockCredentialsDelete(...(a as [])),
        create: vi.fn(async () => ({})),
        setEgressPool: vi.fn(async () => ({})),
      },
      egress: {
        list: (...a: unknown[]) => mockEgressList(...(a as [])),
        delete: (...a: unknown[]) => mockEgressDelete(...(a as [])),
        test: vi.fn(async () => ({ status: 'healthy', latency_ms: 3 })),
        create: vi.fn(async () => ({})),
        provisionCloudflare: (...a: unknown[]) => mockProvisionCf(...(a as [])),
        provisionDeno: vi.fn(async () => ({})),
      },
      routing: {
        listAll: (...a: unknown[]) => mockRoutingList(...(a as [])),
        toggle: vi.fn(async () => ({})),
        delete: (...a: unknown[]) => mockRoutingDelete(...(a as [])),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        setProviders: vi.fn(async () => ({})),
      },
      breakers: {
        list: (...a: unknown[]) => mockBreakersList(...(a as [])),
        reset: vi.fn(async () => ({})),
      },
      webhooks: {
        list: (...a: unknown[]) => mockWebhooksList(...(a as [])),
        create: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        delete: (...a: unknown[]) => mockWebhooksDelete(...(a as [])),
        test: vi.fn(async () => ({})),
        getDeliveries: vi.fn(async () => ({ items: [] })),
        getDelivery: vi.fn(async () => ({})),
      },
      system: {
        settings: (...a: unknown[]) => mockSettingsList(...(a as [])),
        updateSetting: vi.fn(async () => ({})),
        deleteSetting: (...a: unknown[]) => mockDeleteSetting(...(a as [])),
        cacheStats: vi.fn(async () => ({
          enabled: true,
          ttl_seconds: 3600,
          total_entries: 0,
          hits: 0,
          misses: 0,
          hit_ratio: 0,
        })),
        domain: {
          get: vi.fn(async () => MOCK_DOMAIN),
          update: vi.fn(async () => MOCK_DOMAIN),
          delete: vi.fn(async () => ({ status: 'ok' })),
        },
        backup: {
          status: vi.fn(async () => ({
            database_name: 'routex',
            database_size: '1 MB',
            database_bytes: 1,
            total_tables: 1,
            models_count: 0,
            providers_count: 0,
            routing_rules_count: 0,
            api_keys_count: 0,
            last_server_backup: null,
          })),
          download: vi.fn(async () => {}),
          restore: vi.fn(async () => ({ status: 'ok' })),
        },
      },
    },
  };
});

function tangguh<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// ---------- clipboard terkendali (pola B-1067) ----------
let writeTextMock: ReturnType<typeof vi.fn>;
const pasangClipboard = (impl: (teks: string) => Promise<void>) => {
  writeTextMock = vi.fn(impl);
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
  // Jalur fallback util clipboard (execCommand) dibuat deterministik:
  // gagal total, agar penolakan writeText benar-benar menjadi galat.
  document.execCommand = vi.fn(() => false);
};

// ---------- fixture ----------
const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'provider-uji',
  display_name: 'Provider Uji',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 5000,
  max_retries: 3,
  consecutive_failures: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as Provider;

const KUNCI_UJI: APIKey = {
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as APIKey;

const ANGGARAN_UJI: Budget = {
  id: 'budget-1',
  name: 'Anggaran Uji',
  scope: 'global',
  scope_id: 'global',
  period: 'monthly',
  max_spend_usd: '100',
  spent_usd: '0',
  alert_threshold: 80,
  alert_threshold_pct: 80,
  action: 'notify',
  action_on_exceed: 'notify',
  period_start: '2026-11-01T00:00:00Z',
  period_end: '2026-11-30T00:00:00Z',
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as Budget;

const LIMIT_UJI: RateLimit = {
  id: 'limit-1',
  scope: 'global',
  scope_id: 'global',
  requests_per_minute: 100,
  tokens_per_minute: 1000,
  requests_per_second: 2,
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as RateLimit;

const POOL_UJI: EgressPool = {
  id: 'pool-1',
  name: 'Pool Uji',
  description: '',
  kind: 'socks5',
  enabled: true,
  weight: 100,
  region: 'sg',
  last_health_status: 'healthy',
  last_latency_ms: 3,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as EgressPool;

const ATURAN_UJI: RoutingRule = {
  id: 'rule-1',
  name: 'Aturan Uji',
  priority: 100,
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 100,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 1,
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as RoutingRule;

const PENGGUNA_AKTIF: User = {
  id: 'user-aktif',
  email: 'aktif@routex.internal',
  display_name: 'Pengguna Aktif',
  status: 'active',
  must_change_password: false,
  is_admin: false,
  roles: ['User'],
  failed_login_attempts: 0,
  locked_until: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as User;

const PENGGUNA_TERKUNCI: User = {
  id: 'user-terkunci',
  email: 'terkunci@routex.internal',
  display_name: 'Pengguna Terkunci',
  status: 'locked',
  must_change_password: false,
  is_admin: false,
  roles: ['User'],
  failed_login_attempts: 5,
  locked_until: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as User;

const WEBHOOK_UJI: Webhook = {
  id: 'wh-1',
  name: 'Hook Uji',
  url: 'https://example.com/hook',
  events: ['*'],
  masked_hint: 'whsec-****',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as Webhook;

const MODEL_UJI: ProviderModel = {
  id: 'map-1',
  model_id: 'model-1',
  provider_id: 'prov-1',
  upstream_model_name: 'model-uji',
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
} as ProviderModel;

const KREDENSIAL_UJI: Credential = {
  id: 'cred-1',
  provider_id: 'prov-1',
  label: 'Kunci Uji',
  masked_hint: 'sk-****aaaa',
  enabled: true,
  weight: 1,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as Credential;

const SESI_OAUTH: OAuthSession = {
  id: 'sesi-1',
  provider_id: 'prov-1',
  // BUKAN 'cred-1': kredensial penopang sesi OAuth disaring dari
  // daftar langsung (directCredentials) — id yang sama dengan
  // KREDENSIAL_UJI akan menyembunyikan baris kredensial itu.
  credential_id: 'cred-oauth-1',
  account_email: 'akun@example.com',
  client_id: 'client-uji',
  redirect_uri: 'https://example.com/callback',
  scopes: [],
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as OAuthSession;

const renderDenganQuery = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
};

// Dua klik hapus DALAM SATU act() (tanpa flush di antara) —
// teknik probe P5: hanya ref sinkron yang menahan klik kedua.
const klikHapusGandaSatuBatch = (tombol: HTMLElement) => {
  act(() => {
    fireEvent.click(tombol);
    fireEvent.click(tombol);
  });
};

// Sesudah DELETE selesai, muat ulang halaman dapat menampilkan
// skeleton yang me-unmount baris lalu me-mount-nya kembali —
// referensi tombol lama menjadi usang (tetap disabled di pohon
// yang sudah dilepas). Asersi "aktif lagi" wajib me-query ulang
// tombol yang HIDUP, bukan memakai referensi lama.
const tombolAktifLagi = async (nama: string | RegExp, indeks = 0) => {
  await waitFor(() => {
    const tombol = screen.getAllByRole('button', { name: nama })[indeks];
    expect(tombol).not.toBeDisabled();
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  mockConfirm.mockResolvedValue(true);
  mockUsersList.mockResolvedValue({ items: [PENGGUNA_AKTIF, PENGGUNA_TERKUNCI] });
  mockApiKeysList.mockResolvedValue({ items: [KUNCI_UJI] });
  mockBudgetsList.mockResolvedValue({ items: [ANGGARAN_UJI] });
  mockRateLimitsList.mockResolvedValue({ items: [LIMIT_UJI] });
  mockModelsList.mockResolvedValue({ items: [] });
  mockProvidersList.mockResolvedValue({ items: [PROVIDER] });
  mockOAuthSessions.mockResolvedValue({ items: [SESI_OAUTH] });
  mockProviderModels.mockResolvedValue({ items: [MODEL_UJI] });
  mockCredentialsList.mockResolvedValue({ items: [KREDENSIAL_UJI] });
  mockEgressList.mockResolvedValue({ items: [POOL_UJI] });
  mockRoutingList.mockResolvedValue({ items: [ATURAN_UJI] });
  mockBreakersList.mockResolvedValue({ items: [] });
  mockWebhooksList.mockResolvedValue({ items: [WEBHOOK_UJI] });
  mockSettingsList.mockResolvedValue({
    items: [{ key: 'uji.param', value: 'awal', description: 'Parameter uji' }],
  });
});

afterEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (window.navigator as any).clipboard;
});

// ---------------------------------------------------------------- B-1072
describe('B-1072 — APIKeys: dua klik hapus kunci dalam satu batch', () => {
  it('DELETE terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockApiKeysRemove.mockImplementation(() => d.promise);
    renderDenganQuery(<Client />);
    await bukaDetailKunci();
    const tombol = await screen.findByRole('button', {
      name: 'Hapus kunci API Kunci Uji secara permanen',
    });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockApiKeysRemove).toHaveBeenCalled());
    expect(mockApiKeysRemove).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus kunci API Kunci Uji secara permanen');
  });
});

describe('B-1072 — Budgets: dua klik hapus anggaran dalam satu batch', () => {
  it('DELETE anggaran terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockBudgetsDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<Budgets />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Detail anggaran/ }))[0]);
    const tombol = await screen.findByRole('button', { name: 'Hapus Anggaran' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockBudgetsDelete).toHaveBeenCalled());
    expect(mockBudgetsDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus Anggaran');
  });
});

describe('B-1072 — Budgets: dua klik hapus limit dalam satu batch', () => {
  it('DELETE limit terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockRateLimitsDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<Budgets />);
    fireEvent.click(await screen.findByRole('tab', { name: /Batas Laju Trafik/ }));
    const tombol = await screen.findByRole('button', { name: /^Hapus batas/ });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockRateLimitsDelete).toHaveBeenCalled());
    expect(mockRateLimitsDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi(/^Hapus batas/);
  });
});

describe('B-1072 — Egress: dua klik hapus pool dalam satu batch', () => {
  it('DELETE pool terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockEgressDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<Egress />);
    await screen.findByText('Pool Uji');
    const tombol = screen.getByRole('button', { name: 'Hapus' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockEgressDelete).toHaveBeenCalled());
    expect(mockEgressDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus');
  });
});

describe('B-1072 — RoutingRules: dua klik hapus aturan dalam satu batch', () => {
  it('DELETE aturan terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockRoutingDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<RoutingRules />);
    const tombol = await screen.findByRole('button', { name: 'Hapus aturan Aturan Uji' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockRoutingDelete).toHaveBeenCalled());
    expect(mockRoutingDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus aturan Aturan Uji');
  });
});

describe('B-1072 — Settings: dua klik hapus parameter dalam satu batch', () => {
  it('DELETE parameter terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan', async () => {
    const d = tangguh<Record<string, never>>();
    mockDeleteSetting.mockImplementation(() => d.promise);
    renderDenganQuery(<Settings />);
    fireEvent.click(await screen.findByRole('tab', { name: /Pengaturan Lanjutan/ }));
    // Tahap 5 Sistem: Hapus ada di drawer parameter.
    fireEvent.click(await screen.findByRole('button', { name: /^Ubah parameter / }));
    const tombol = await screen.findByRole('button', { name: 'Hapus' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockDeleteSetting).toHaveBeenCalled());
    expect(mockDeleteSetting).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    // Perilaku sukses normal dipertahankan: baris terhapus dari daftar.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hapus' })).not.toBeInTheDocument(),
    );
  });
});

describe('B-1072 — Users: dua klik hapus pengguna dalam satu batch', () => {
  it('DELETE pengguna terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockUsersDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<UsersPage />);
    await screen.findAllByText('aktif@routex.internal');
    // Tahap 5 Sistem: Hapus tinggal di drawer Kelola, bukan di baris.
    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);
    const tombol = await screen.findByRole('button', {
      name: 'Hapus pengguna aktif@routex.internal',
    });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockUsersDelete).toHaveBeenCalled());
    expect(mockUsersDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    // Hapus berhasil menutup drawer; akun lain tetap bisa dikelola.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await tombolAktifLagi('Kelola');
    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);
    await tombolAktifLagi('Hapus pengguna aktif@routex.internal');
  });
});

describe('B-1072 — Users: dua klik buka-kunci dalam satu batch', () => {
  it('unlock terpanggil sekali; tombol Buka Kunci nonaktif selama unlock berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockUsersUnlock.mockImplementation(() => d.promise);
    renderDenganQuery(<UsersPage />);
    await screen.findAllByText('terkunci@routex.internal');
    const tombol = screen.getAllByRole('button', { name: /Buka Kunci/ })[0];
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockUsersUnlock).toHaveBeenCalled());
    expect(mockUsersUnlock).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi(/Buka Kunci/);
  });
});

describe('B-1072 — Webhooks: dua klik hapus webhook dalam satu batch', () => {
  it('DELETE webhook terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockWebhooksDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<Webhooks />);
    // Tahap 5 Sistem: Hapus tinggal di drawer detail webhook.
    const bukaDetail = async () =>
      fireEvent.click(await screen.findByRole('button', { name: 'Detail webhook Hook Uji' }));
    await bukaDetail();
    const tombol = await screen.findByRole('button', { name: 'Hapus' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockWebhooksDelete).toHaveBeenCalled());
    expect(mockWebhooksDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    // Hapus berhasil menutup drawernya.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await bukaDetail();
    await tombolAktifLagi('Hapus');
  });
});

describe('B-1072 — Providers: dua klik hapus model dalam satu batch', () => {
  it('DELETE model terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockProvidersDeleteModel.mockImplementation(() => d.promise);
    renderDenganQuery(<Providers />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Uji',
      }),
    );
    const tombol = await screen.findByRole('button', { name: 'Hapus model model-uji' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockProvidersDeleteModel).toHaveBeenCalled());
    expect(mockProvidersDeleteModel).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus model model-uji');
  });
});

describe('B-1072 — Providers: dua klik hapus kredensial dalam satu batch', () => {
  it('DELETE kredensial terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    mockCredentialsDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<Providers />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Uji',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    const tombol = await screen.findByRole('button', { name: 'Hapus kunci API' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockCredentialsDelete).toHaveBeenCalled());
    expect(mockCredentialsDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus kunci API');
  });
});

describe('B-1072 — Providers: dua klik hapus provider dalam satu batch', () => {
  it('DELETE provider terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan', async () => {
    const d = tangguh<Record<string, never>>();
    mockProvidersDelete.mockImplementation(() => d.promise);
    renderDenganQuery(<Providers />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Uji',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }));
    const tombol = await screen.findByRole('button', { name: 'Hapus penyedia' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(mockProvidersDelete).toHaveBeenCalled());
    expect(mockProvidersDelete).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    // Perilaku sukses normal dipertahankan: drawer tertutup sesudah hapus.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hapus penyedia' })).not.toBeInTheDocument(),
    );
  });
});

describe('B-1072 — CredentialsTab: dua klik hapus sesi OAuth dalam satu batch', () => {
  it('DELETE sesi OAuth terpanggil sekali; tombol Hapus nonaktif selama DELETE berjalan lalu aktif lagi', async () => {
    const d = tangguh<Record<string, never>>();
    const hapusSesi = vi.fn(() => d.promise);
    const apiStub = {
      credentials: { setEgressPool: vi.fn(async () => ({})) },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: hapusSesi,
      },
    } as never;
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[SESI_OAUTH]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={mockConfirm}
        api={apiStub}
        copyWithFeedback={vi.fn(async () => {})}
      />,
    );
    const tombol = await screen.findByRole('button', { name: 'Hapus akun OAuth dari pool' });
    klikHapusGandaSatuBatch(tombol);
    await waitFor(() => expect(hapusSesi).toHaveBeenCalled());
    expect(hapusSesi).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    await act(async () => {
      d.resolve({});
    });
    await tombolAktifLagi('Hapus akun OAuth dari pool');
  });
});

// ---------------------------------------------------------------- B-1082
describe('B-1082 — CloudProvisionDrawer: klaim salin menunggu clipboard', () => {
  const keTampilanSukses = async () => {
    mockProvisionCf.mockResolvedValue({
      target_url: 'https://gw.example.com',
      pool: { name: 'Pool Uji' },
      already_exist: false,
    });
    render(<CloudProvisionDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.change(document.getElementById('cf-account-id')!, {
      target: { value: 'akun-123' },
    });
    fireEvent.change(document.getElementById('cf-api-token')!, { target: { value: 'token-123' } });
    fireEvent.submit(document.querySelector('form')!);
    await screen.findByText(/Berhasil Dikonfigurasi/);
  };

  it('promise clipboard BELUM selesai: tanpa label "Tersalin" dan tanpa toast sukses; sesudah selesai: "Tersalin" + toast sukses', async () => {
    let selesaikan!: () => void;
    pasangClipboard(
      () =>
        new Promise<void>((resolve) => {
          selesaikan = resolve;
        }),
    );
    await keTampilanSukses();
    fireEvent.click(screen.getByRole('button', { name: 'Salin' }));
    expect(screen.queryByText('Tersalin')).not.toBeInTheDocument();
    expect(mockToast.success).not.toHaveBeenCalledWith(
      'URL proksi berhasil disalin.',
      'Disalin',
    );
    await act(async () => {
      selesaikan();
    });
    expect(await screen.findByText('Tersalin')).toBeInTheDocument();
    expect(mockToast.success).toHaveBeenCalledWith(
      'URL proksi berhasil disalin.',
      'Disalin',
    );
  });

  it('clipboard ditolak: toast galat, TANPA label "Tersalin", tanpa toast sukses', async () => {
    const penolakan = Promise.reject(new Error('clipboard ditolak'));
    // Ditahan oleh uji sendiri agar penolakan yang tak ditangkap
    // produk (sebelum perbaikan) tidak menjadi unhandled rejection
    // di runner — perilaku produk tetap dinilai dari toast/label.
    penolakan.catch(() => {});
    pasangClipboard(() => penolakan);
    await keTampilanSukses();
    fireEvent.click(screen.getByRole('button', { name: 'Salin' }));
    await waitFor(() => expect(mockToast.error).toHaveBeenCalled());
    expect(mockToast.error).toHaveBeenCalledWith(
      expect.stringContaining('Gagal menyalin: '),
    );
    expect(screen.queryByText('Tersalin')).not.toBeInTheDocument();
    expect(mockToast.success).not.toHaveBeenCalledWith(
      'URL proksi berhasil disalin.',
      'Disalin',
    );
  });

  it('label "Tersalin" kembali menjadi "Salin" sesudah 2 detik (timer clear-before-set tetap hidup)', async () => {
    pasangClipboard(() => Promise.resolve());
    await keTampilanSukses();
    fireEvent.click(screen.getByRole('button', { name: 'Salin' }));
    expect(await screen.findByText('Tersalin')).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2100));
    });
    expect(await screen.findByText('Salin')).toBeInTheDocument();
    expect(screen.queryByText('Tersalin')).not.toBeInTheDocument();
  });
});
