import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { bukaDetailKunci } from '../test/detail-kunci';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CreateAPIKeyDrawer } from '../components/apikeys/CreateAPIKeyDrawer';
import { CreateRateLimitDrawer } from '../components/budgets/CreateRateLimitDrawer';
import { RuleProvidersDrawer } from '../components/routing/RuleProvidersDrawer';
import { CreateProviderModal } from '../components/providers/CreateProviderModal';
import { Client } from '../pages/Client';
import { adaPerubahanBelumTersimpan } from './penjagaNavigasi';
import type { APIKey, Model, Provider, RoutingRule } from '../types';
import type { api as ApiClient } from '../api/client';

// Putaran Bersih UI/UX #27 — B-1235: lima drawer keluarga B-1053
// yang belum berpenjaga tutup — drafnya musnah tanpa konfirmasi
// karena mekanismenya reset/resinkron SAAT TUTUP/BUKA:
// CreateAPIKeyDrawer (reset semua field pada setiap tutup),
// CreateRateLimitDrawer (efek [isOpen] menimpa form dari
// initialValues tiap buka), RuleProvidersDrawer (efek [rule,
// isOpen] me-resinkron pilihan/bobot tiap buka), APIKeyScopeDrawer
// (state di pages/APIKeys, resinkron saat buka), dan
// CreateProviderModal (efek baruBuka membersihkan kunci + menimpa
// form tiap buka). Spec ini mengunci pola kanonis CreateBudgetDrawer
// (B-1053): form KOTOR menutup hanya sesudah konfirmasi buang lewat
// confirmModal; menolak konfirmasi menjaga permukaan tetap terbuka
// dengan isian utuh; form BERSIH menutup langsung TANPA dialog
// (asersi negatif). Kelimanya juga terdaftar ke registri navigasi
// global lewat useDaftarkanPemeriksaKotor (MR inti B-1234) —
// dibuktikan untuk dua permukaan lewat adaPerubahanBelumTersimpan().
// Perpustakaan asli — FocusTrap NYATA (tanpa mock).
// MERAH di basis de5ad406 (tutup langsung membuang tanpa dialog),
// HIJAU sesudah perbaikan.

const mockConfirm = vi.fn(async (_opsi: { title: string }) => false);

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: (o: unknown) => mockConfirm(o as { title: string }),
  }),
}));

const KEY: APIKey = {
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: ['model-1'],
  allowed_providers: ['prov-1'],
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as APIKey;

const MODEL = {
  id: 'model-1',
  model_id: 'intern-s2',
  display_name: 'Intern S2',
  family: 'InternLM',
  providers: [
    {
      provider_id: 'prov-1',
      provider_name: 'intern-ai',
      display_name: 'Intern-AI',
      upstream_model_name: 'Intern S2',
    },
  ],
} as unknown as Model;

const mockGetAllowed = vi.fn(async () => ({ model_ids: ['model-1'], provider_ids: ['prov-1'] }));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      cli: { detected: vi.fn(async () => ({ tools: [] })) },
      observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      apiKeys: {
        listAll: vi.fn(async () => ({ items: [KEY] })),
        getAllowed: (...a: unknown[]) => mockGetAllowed(...(a as [])),
        setAllowed: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        rotate: vi.fn(async () => ({ raw_key: 'sk-baru' })),
        remove: vi.fn(async () => ({})),
        create: vi.fn(async () => ({ id: 'key-baru', raw_key: 'sk-baru' })),
      },
      models: {
        listAll: vi.fn(async () => ({ items: [MODEL] })),
      },
      budgets: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({})),
      },
      routing: {
        setProviders: vi.fn(async () => ({})),
      },
    },
  };
});

const KUNCI_UJI = [KEY] as unknown as APIKey[];

const buatProvider = (id: string, display_name: string): Provider =>
  ({
    id,
    name: display_name.toLowerCase(),
    display_name,
    kind: 'openai',
    base_url: 'https://api.example.com/v1',
    enabled: true,
    priority: 0,
    weight: 1,
    timeout_ms: 1000,
    max_retries: 0,
    consecutive_failures: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }) as Provider;

const PROVIDERS: Provider[] = [buatProvider('prov-1', 'OpenAI'), buatProvider('prov-2', 'Anthropic')];

const RULE = {
  id: 'rule-1',
  name: 'Aturan Uji',
  priority: 1,
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 0,
  failure_threshold: 3,
  open_duration_ms: 0,
  half_open_probes: 1,
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  providers: [{ provider_id: 'prov-1', position: 0, weight: 3 }],
} as unknown as RoutingRule;

const toastStub = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  mockConfirm.mockResolvedValue(false);
  mockGetAllowed.mockResolvedValue({ model_ids: ['model-1'], provider_ids: ['prov-1'] });
});

describe('B-1235 — CreateAPIKeyDrawer', () => {
  it('nama diisi lalu Batal: konfirmasi buang dipicu, drawer tetap terbuka dengan isian utuh saat ditolak', async () => {
    const onClose = vi.fn();
    render(
      <CreateAPIKeyDrawer isOpen onClose={onClose} onSubmit={vi.fn(async () => undefined)} />,
    );
    const nama = document.getElementById('api-key-name-drawer') as HTMLInputElement;
    fireEvent.change(nama, { target: { value: 'Kunci Draf' } });
    // Terdaftar global selama terbuka + kotor.
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(mockConfirm.mock.calls[0][0]).toMatchObject({
      title: expect.stringContaining('Buang Perubahan'),
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(nama.value).toBe('Kunci Draf');
  });

  it('nama diisi lalu Batal & buang disetujui: drawer ditutup', async () => {
    mockConfirm.mockResolvedValue(true);
    const onClose = vi.fn();
    render(
      <CreateAPIKeyDrawer isOpen onClose={onClose} onSubmit={vi.fn(async () => undefined)} />,
    );
    fireEvent.change(document.getElementById('api-key-name-drawer') as HTMLInputElement, {
      target: { value: 'Kunci Draf' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('form bersih: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(
      <CreateAPIKeyDrawer isOpen onClose={onClose} onSubmit={vi.fn(async () => undefined)} />,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1235 — CreateRateLimitDrawer', () => {
  it('RPM diubah lalu Batal: konfirmasi buang dipicu, tidak ditutup saat ditolak', async () => {
    const onClose = vi.fn();
    render(
      <CreateRateLimitDrawer
        isOpen
        onClose={onClose}
        onSubmit={vi.fn(async () => null)}
        apiKeys={KUNCI_UJI}
      />,
    );
    fireEvent.change(document.getElementById('rate-limit-rpm') as HTMLInputElement, {
      target: { value: '61' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect((document.getElementById('rate-limit-rpm') as HTMLInputElement).value).toBe('61');
  });

  it('RPM diubah lalu Batal & buang disetujui: drawer ditutup', async () => {
    mockConfirm.mockResolvedValue(true);
    const onClose = vi.fn();
    render(
      <CreateRateLimitDrawer
        isOpen
        onClose={onClose}
        onSubmit={vi.fn(async () => null)}
        apiKeys={KUNCI_UJI}
      />,
    );
    fireEvent.change(document.getElementById('rate-limit-rpm') as HTMLInputElement, {
      target: { value: '61' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('form bersih: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(
      <CreateRateLimitDrawer
        isOpen
        onClose={onClose}
        onSubmit={vi.fn(async () => null)}
        apiKeys={KUNCI_UJI}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1235 — RuleProvidersDrawer', () => {
  it('provider ditambah lalu Batal: konfirmasi buang dipicu, pilihan utuh saat ditolak', async () => {
    const onClose = vi.fn();
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />,
    );
    const kotak = screen.getByRole('checkbox', { name: 'Pilih penyedia Anthropic' });
    fireEvent.click(kotak);
    expect(kotak).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(kotak).toBeChecked();
  });

  it('provider ditambah lalu Batal & buang disetujui: drawer ditutup', async () => {
    mockConfirm.mockResolvedValue(true);
    const onClose = vi.fn();
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pilih penyedia Anthropic' }));
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('tanpa perubahan: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onReconcile={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1235 — CreateProviderModal', () => {
  const renderModal = (onClose: () => void) =>
    render(
      <CreateProviderModal
        isOpen={true}
        onClose={onClose}
        selectedPreset={null}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        api={{} as unknown as typeof ApiClient}
      />,
    );

  it('kunci API diisi lalu Batal: konfirmasi buang dipicu, modal tetap terbuka dengan isian utuh saat ditolak', async () => {
    const onClose = vi.fn();
    renderModal(onClose);
    const kunci = document.getElementById('quick-api-key') as HTMLInputElement;
    fireEvent.change(kunci, { target: { value: 'sk-draf-rahasia' } });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(mockConfirm.mock.calls[0][0]).toMatchObject({
      title: expect.stringContaining('Buang Perubahan'),
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(kunci.value).toBe('sk-draf-rahasia');
  });

  it('nama tampilan diubah lalu Batal & buang disetujui: modal ditutup', async () => {
    mockConfirm.mockResolvedValue(true);
    const onClose = vi.fn();
    renderModal(onClose);
    fireEvent.change(document.getElementById('provider-display-name') as HTMLInputElement, {
      target: { value: 'Provider Berubah' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('form bersih: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    renderModal(onClose);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1235 — APIKeyScopeDrawer (state di halaman APIKeys)', () => {
  const renderHalaman = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <Client />
      </QueryClientProvider>,
    );
  };

  const bukaDrawerCakupan = async () => {
    await bukaDetailKunci();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Konfigurasi cakupan model untuk Kunci Uji' }),
    );
    const kotak = await screen.findByRole('checkbox', {
      name: 'Pilih model Intern S2 dari penyedia Intern-AI',
    });
    await waitFor(() => {
      expect(kotak).toBeChecked();
    });
    return kotak;
  };

  it('cakupan diubah lalu Batal: konfirmasi buang dipicu, drawer tetap terbuka dengan pilihan utuh saat ditolak', async () => {
    renderHalaman();
    const kotak = await bukaDrawerCakupan();
    fireEvent.click(kotak);
    expect(kotak).not.toBeChecked();
    // Terdaftar global selama drawer cakupan terbuka + kotor.
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(mockConfirm.mock.calls[0][0]).toMatchObject({
      title: expect.stringContaining('Buang Perubahan'),
    });
    // Drawer tidak ditutup: checkbox cakupan masih terender.
    expect(
      screen.getByRole('checkbox', { name: 'Pilih model Intern S2 dari penyedia Intern-AI' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Pilih model Intern S2 dari penyedia Intern-AI' }),
    ).not.toBeChecked();
  });

  it('cakupan diubah lalu Batal & buang disetujui: drawer ditutup dan pendaftaran global lepas', async () => {
    mockConfirm.mockResolvedValue(true);
    renderHalaman();
    const kotak = await bukaDrawerCakupan();
    fireEvent.click(kotak);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(
        screen.queryByRole('checkbox', {
          name: 'Pilih model Intern S2 dari penyedia Intern-AI',
        }),
      ).toBeNull();
    });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });

  it('tanpa perubahan: Batal menutup langsung tanpa konfirmasi', async () => {
    renderHalaman();
    await bukaDrawerCakupan();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(
        screen.queryByRole('checkbox', {
          name: 'Pilih model Intern S2 dari penyedia Intern-AI',
        }),
      ).toBeNull();
    });
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});
