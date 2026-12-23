import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Login } from './pages/Login';
import { ChangePassword } from './pages/ChangePassword';
import { Webhooks } from './pages/Webhooks';
import { Settings } from './pages/Settings';
import { Client } from './pages/Client';
import { ToastProvider } from './context/ToastContext';
import type { DomainConfig } from './types';

// Putaran Bersih UI/UX #19 — Lane 3, spec pengunci MR-3 (halaman).
// Ditulis DULU di atas basis 21064052 dan dibuktikan MERAH di sana:
// - B-1044: penjaga lapis 1 hilang di Login, ChangePassword, Webhooks,
//   Settings (Domain + CreateSetting), APIKeys (buat kunci + simpan scope).
// - B-1052: Simpan Parameter Runtime tanpa lapis 1 + nilai kosong lolos
//   jalur edit (updateSetting terpanggil dengan nilai kosong, tanpa galat).

const mockLogin = vi.fn();
vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    refresh: vi.fn(async () => {}),
    logout: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
  }),
}));

const mockChangePassword = vi.fn();
const mockWebhookCreate = vi.fn();
const mockDomainUpdate = vi.fn();
const mockUpdateSetting = vi.fn();
const mockSettingsList = vi.fn();
const mockApiKeyCreate = vi.fn();
const mockSetAllowed = vi.fn();
const mockGetAllowed = vi.fn(async () => ({ model_ids: [] as string[], provider_ids: [] as string[] }));
const mockModelsList = vi.fn(async () => ({ items: [] as unknown[] }));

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
        changePassword: (...a: unknown[]) => mockChangePassword(...(a as [])),
      },
      webhooks: {
        list: vi.fn(async () => ({ items: [] })),
        create: (...a: unknown[]) => mockWebhookCreate(...(a as [])),
        toggle: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        test: vi.fn(async () => ({})),
        getDeliveries: vi.fn(async () => ({ items: [] })),
        getDelivery: vi.fn(async () => ({})),
      },
      system: {
        settings: (...a: unknown[]) => mockSettingsList(...(a as [])),
        updateSetting: (...a: unknown[]) => mockUpdateSetting(...(a as [])),
        deleteSetting: vi.fn(async () => {}),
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
          update: (...a: unknown[]) => mockDomainUpdate(...(a as [])),
          delete: vi.fn(async () => ({ status: 'ok' })),
        },
        backup: {
          status: vi.fn(async () => ({
            database_name: 'routex_prod',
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
      apiKeys: {
        listAll: vi.fn(async () => ({
          items: [
            {
              id: 'key-1',
              name: 'Kunci Uji',
              masked_key: 'sk-****1234',
              scopes: ['inference'],
              allowed_models: [],
              allowed_providers: [],
              enabled: true,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
          ],
        })),
        create: (...a: unknown[]) => mockApiKeyCreate(...(a as [])),
        getAllowed: (...a: unknown[]) => mockGetAllowed(...(a as [])),
        setAllowed: (...a: unknown[]) => mockSetAllowed(...(a as [])),
        rotate: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        remove: vi.fn(async () => ({})),
      },
      models: { listAll: (...a: unknown[]) => mockModelsList(...(a as [])) },
      budgets: { list: vi.fn(async () => ({ items: [] })), listAll: vi.fn(async () => ({ items: [] })), create: vi.fn(async () => ({})) },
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

beforeEach(() => {
  vi.clearAllMocks();
  mockSettingsList.mockResolvedValue({ items: [] });
  mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: [] });
  mockModelsList.mockResolvedValue({ items: [] });
});

// ---------------------------------------------------------------- Login
describe('B-1044 — Login: submit ganda = satu panggilan login', () => {
  it('dua submit saat login berjalan: login terpanggil sekali', async () => {
    const d = tangguh<void>();
    mockLogin.mockImplementation(() => d.promise);
    // Login memakai useToast sejak B-1067 (!150, umpan-balik salin) — render
    // wajib di dalam ToastProvider asli, seperti uji Login milik !150.
    const { container } = render(
      <ToastProvider>
        <Login />
      </ToastProvider>,
    );
    fireEvent.change(screen.getByLabelText(/Alamat Email/), {
      target: { value: 'admin@routex.local' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi/), {
      target: { value: 'sandi-uji-kuat' },
    });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockLogin).toHaveBeenCalledTimes(1);
    d.resolve(undefined);
  });
});

// ---------------------------------------------------------- ChangePassword
describe('B-1044 — ChangePassword: submit ganda = satu panggilan API', () => {
  it('dua submit saat changePassword berjalan: terpanggil sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockChangePassword.mockImplementation(() => d.promise);
    const { container } = render(<ChangePassword />);
    fireEvent.change(document.getElementById('current-password')!, {
      target: { value: 'SandiLama#2026' },
    });
    fireEvent.change(document.getElementById('new-password')!, {
      target: { value: 'SandiBaru#2026xyz' },
    });
    fireEvent.change(document.getElementById('confirm-password')!, {
      target: { value: 'SandiBaru#2026xyz' },
    });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockChangePassword).toHaveBeenCalledTimes(1);
    d.resolve({});
  });
});

// --------------------------------------------------------------- Webhooks
describe('B-1044 — Webhooks: submit ganda buat webhook = create sekali', () => {
  it('dua submit saat create berjalan: create terpanggil sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockWebhookCreate.mockImplementation(() => d.promise);
    render(
      <ToastProvider>
        <Webhooks />
      </ToastProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    await screen.findByText('Tambah Webhook');
    fireEvent.change(document.getElementById('wh-name')!, { target: { value: 'Hook Uji' } });
    fireEvent.change(document.getElementById('wh-url')!, {
      target: { value: 'https://example.com/hook' },
    });
    fireEvent.change(document.getElementById('wh-secret')!, {
      target: { value: 'rahasia-uji' },
    });
    const form = document.getElementById('create-webhook-form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockWebhookCreate).toHaveBeenCalledTimes(1);
    d.resolve({});
  });
});

// --------------------------------------------------------------- Settings
const renderSettings = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <Settings />
      </ToastProvider>
    </QueryClientProvider>,
  );

const keTabLanjutan = async () => {
  fireEvent.click(await screen.findByRole('tab', { name: /Pengaturan Lanjutan/ }));
};

describe('B-1044 — Settings Domain: submit ganda = update sekali', () => {
  it('dua submit saat domain.update berjalan: terpanggil sekali', async () => {
    const d = tangguh<DomainConfig>();
    mockDomainUpdate.mockImplementation(() => d.promise);
    const { container } = renderSettings();
    const input = await screen.findByLabelText(/Nama Domain FQDN/);
    fireEvent.change(input, { target: { value: 'contoh.com' } });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockDomainUpdate).toHaveBeenCalledTimes(1);
    d.resolve(MOCK_DOMAIN);
  });
});

describe('B-1044 — Settings CreateSetting: submit ganda = updateSetting sekali', () => {
  it('dua submit saat buat parameter berjalan: terpanggil sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockUpdateSetting.mockImplementation(() => d.promise);
    renderSettings();
    await keTabLanjutan();
    const tombolTambah = await screen.findAllByRole('button', { name: /Tambah Parameter/ });
    fireEvent.click(tombolTambah[0]);
    await screen.findByText('Tambah Parameter Runtime');
    fireEvent.change(document.getElementById('setting-key')!, {
      target: { value: 'uji.param_baru' },
    });
    fireEvent.change(document.getElementById('setting-value')!, {
      target: { value: 'nilai-uji' },
    });
    const formModal = document.getElementById('create-setting-form')!;
    fireEvent.submit(formModal);
    fireEvent.submit(formModal);
    expect(mockUpdateSetting).toHaveBeenCalledTimes(1);
    d.resolve({});
  });
});

describe('B-1052 — Simpan Parameter Runtime: lapis 1 + nilai kosong ditolak inline', () => {
  const siapkanBaris = async () => {
    mockSettingsList.mockResolvedValue({
      items: [{ key: 'uji.param', value: 'awal', description: 'Parameter uji' }],
    });
    renderSettings();
    await keTabLanjutan();
    // Tahap 5 Sistem: nilai disunting di drawer per parameter.
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah parameter uji.param' }));
    const area = await screen.findByLabelText('Nilai parameter uji.param');
    return area as HTMLTextAreaElement;
  };

  it('nilai dikosongkan lalu Simpan: updateSetting TIDAK terpanggil, galat inline terasosiasi tampil', async () => {
    const area = await siapkanBaris();
    fireEvent.change(area, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));
    const galat = await screen.findByText(/Nilai parameter tidak boleh kosong/);
    expect(mockUpdateSetting).not.toHaveBeenCalled();
    expect(galat.closest('[role="alert"]')).not.toBeNull();
    expect(area).toHaveAttribute('aria-invalid', 'true');
    expect(area.getAttribute('aria-describedby')).toBe(galat.closest('[role="alert"]')?.id);
  });

  it('klik Simpan baris lain saat simpan pertama berjalan: updateSetting sekali (penjaga savingKey bersama)', async () => {
    const d = tangguh<Record<string, never>>();
    mockUpdateSetting.mockImplementation(() => d.promise);
    mockSettingsList.mockResolvedValue({
      items: [
        { key: 'uji.satu', value: 'awal-1', description: 'Satu' },
        { key: 'uji.dua', value: 'awal-2', description: 'Dua' },
      ],
    });
    renderSettings();
    await keTabLanjutan();
    // Tahap 5 Sistem: satu drawer per parameter; simpan pertama masih
    // berjalan saat drawer parameter kedua dibuka dan disimpan.
    const ubahDanSimpan = async (kunci: string, nilai: string) => {
      fireEvent.click(await screen.findByRole('button', { name: `Ubah parameter ${kunci}` }));
      fireEvent.change(await screen.findByLabelText(`Nilai parameter ${kunci}`), {
        target: { value: nilai },
      });
      fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
      await waitFor(() =>
        expect(screen.queryByLabelText(`Nilai parameter ${kunci}`)).not.toBeInTheDocument(),
      );
    };
    await ubahDanSimpan('uji.satu', 'baru-1');
    await ubahDanSimpan('uji.dua', 'baru-2');
    expect(mockUpdateSetting).toHaveBeenCalledTimes(1);
    expect(mockUpdateSetting.mock.calls[0][0]).toBe('uji.satu');
    d.resolve({});
  });
});

// ---------------------------------------------------------------- APIKeys
const renderApiKeys = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Client />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

describe('B-1044 — APIKeys: submit ganda buat kunci = create sekali', () => {
  it('dua submit drawer buat kunci saat create berjalan: create sekali', async () => {
    const d = tangguh<{ id: string; raw_key: string }>();
    mockApiKeyCreate.mockImplementation(() => d.promise);
    renderApiKeys();
    fireEvent.click(await screen.findByRole('button', { name: /Buat Kunci API/ }));
    await screen.findByText(/Terbitkan token autentikasi/);
    fireEvent.change(document.getElementById('api-key-name-drawer')!, {
      target: { value: 'Kunci Ganda Uji' },
    });
    const form = document.getElementById('create-api-key-form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(mockApiKeyCreate).toHaveBeenCalled());
    expect(mockApiKeyCreate).toHaveBeenCalledTimes(1);
    d.resolve({ id: 'key-baru', raw_key: 'sk-baru' });
  });
});
