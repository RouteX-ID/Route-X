import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { Egress } from './Egress';
import { useSubmitProviderBaru } from '../lib/useSubmitProviderBaru';
import type { Provider, EgressPool, ProviderModel } from '../types';

// CodeRabbit PR #282 (review 6441069164) — 4 temuan minor:
// 1. Pending toggle/sync/kunci di useDataProviders dilacak per ID:
//    operasi A lalu B tidak mengaktifkan lagi tombol A, klik A
//    tidak mengirim request kedua, cleanup A tidak menghapus
//    indikator B.
// 2. Wizard provider (useSubmitProviderBaru) yang memanggil
//    api.providers.syncModels langsung menginvalidasi query
//    kanonis katalog eksplisit, tidak mengandalkan loadData.
// 3. Mutasi pool Egress menginvalidasi probe berjalan: hasil
//    probe lama sesudah pool lain dihapus tidak menampilkan
//    banner sehat.
// 4. Finally probe hanya membersihkan indikator run-nya sendiri
//    (token per operasi).
// Review 6443068612 (minor lanjutan): pola yang sama di uji model
// Providers (testingModelId ID-tunggal) + sapuan tahap 3 — probe
// provider, toggle sesi OAuth, refresh OAuth, pending egress per
// target, dan toggle aturan perutean kini pending per ID juga.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const buatProvider = (id: string, nama: string): Provider => ({
  id,
  name: nama,
  display_name: nama,
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

const PROV_A = buatProvider('prov-a', 'Provider Alpha');
const PROV_B = buatProvider('prov-b', 'Provider Beta');

const buatPool = (id: string, nama: string): EgressPool =>
  ({
    id,
    name: nama,
    description: '',
    kind: 'http',
    masked_hint: 'http://proxy.corp:8080',
    enabled: true,
    weight: 100,
    region: 'eu-central',
    last_health_status: 'healthy',
    last_latency_ms: 100,
    created_at: '2026-01-01T00:00:00Z',
  }) as EgressPool;

const POOL_A = buatPool('pool-a', 'Pool Alpha');
const POOL_B = buatPool('pool-b', 'Pool Beta');

const mockListAll = vi.fn();
const mockToggle = vi.fn();
const mockEgressList = vi.fn();
const mockEgressTest = vi.fn();
const mockEgressDelete = vi.fn();
const mockProbe = vi.fn();
const mockTestModel = vi.fn();
const mockModels = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      providers: {
        listAll: () => mockListAll(),
        listOAuthSessions: async () => ({ items: [] }),
        models: (id: string) => mockModels(id),
        probe: (id: string) => mockProbe(id),
        testModel: (id: string, nama: string) => mockTestModel(id, nama),
        toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
        syncModels: async () => ({ count: 0 }),
      },
      egress: {
        list: () => mockEgressList(),
        create: vi.fn(),
        update: vi.fn(),
        delete: (id: string) => mockEgressDelete(id),
        test: (id: string) => mockEgressTest(id),
        provisionCloudflare: vi.fn(),
        provisionDeno: vi.fn(),
      },
      credentials: {
        list: async () => ({ items: [] }),
      },
    },
  };
});

function tundaPerId<T>() {
  const penyelesai = new Map<string, (v: T) => void>();
  const impl = (id: string) =>
    new Promise<T>((resolve) => {
      penyelesai.set(id, resolve);
    });
  return { impl, selesaikan: (id: string, v: T) => penyelesai.get(id)?.(v) };
}

const bungkus = (ui: React.ReactElement) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {ui}
  </QueryClientProvider>
);

describe('PR #282 temuan 1 — pending toggle provider per ID', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
  });

  it('toggle A lalu B: tombol A tetap nonaktif, klik A tanpa PUT kedua, selesai A tidak membuka B', async () => {
    const tunda = tundaPerId<Record<string, never>>();
    mockToggle.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Providers />));

    const saklarA = await screen.findByRole('switch', {
      name: 'Nonaktifkan penyedia Provider Alpha',
    });
    const saklarB = screen.getByRole('switch', {
      name: 'Nonaktifkan penyedia Provider Beta',
    });

    fireEvent.click(saklarA);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(saklarA).toBeDisabled();

    // Operasi kedua atas provider lain tidak menggusur indikator A.
    fireEvent.click(saklarB);
    expect(mockToggle).toHaveBeenCalledTimes(2);
    expect(saklarA).toBeDisabled();
    expect(saklarB).toBeDisabled();

    fireEvent.click(saklarA);
    expect(mockToggle).toHaveBeenCalledTimes(2);

    // Cleanup A hanya melepas A; B masih berjalan.
    await act(async () => {
      tunda.selesaikan('prov-a', {});
    });
    expect(saklarA).not.toBeDisabled();
    expect(saklarB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('prov-b', {});
    });
    expect(saklarB).not.toBeDisabled();
  });
});

describe('PR #282 temuan 2 — wizard sinkron menginvalidasi katalog kanonis', () => {
  it('buat provider + sinkron: invalidateQueries katalogModel/kanonik terpanggil', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const spyInvalidasi = vi.spyOn(queryClient, 'invalidateQueries');
    const apiStub = {
      providers: {
        create: vi.fn(async () => PROV_A),
        syncModels: vi.fn(async () => ({ count: 3 })),
        oauthExchange: vi.fn(),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { result } = renderHook(
      () =>
        useSubmitProviderBaru({
          isOpen: true,
          onClose: vi.fn(),
          initialPreset: null,
          providers: [],
          isProvidersError: false,
          isPoolsError: false,
          loadData: vi.fn(async () => {}),
          handleOpenDrawer: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
          // Stub parsial: hanya jalur yang ditempuh submit ini.
          api: apiStub as never,
          t: ((kunci: string) => kunci) as never,
          tJamak: ((_satu: string, lain: string) => lain) as never,
          confirmModal: vi.fn(async () => true) as never,
        }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      },
    );

    act(() => {
      result.current.setNewProv({
        name: 'provider-alpha',
        display_name: 'Provider Alpha',
        kind: 'openai',
        base_url: 'https://api.example.com/v1',
        priority: 100,
        weight: 100,
        timeout_ms: 30000,
        egress_pool_id: undefined,
      });
      result.current.setQuickApiKey('sk-uji');
    });
    await act(async () => {
      await result.current.handleSubmit({
        preventDefault: vi.fn(),
      } as unknown as React.FormEvent);
    });

    expect(apiStub.providers.syncModels).toHaveBeenCalledWith('prov-a');
    expect(spyInvalidasi).toHaveBeenCalledWith({
      queryKey: ['katalogModel', 'kanonik'],
    });
  });
});

describe('PR #282 temuan 3+4 — probe Egress per ID + invalidasi mutasi', () => {
  const hasilSehat = (ip: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressDelete.mockResolvedValue({});
  });

  it('probe A lalu B: A tetap nonaktif, klik A tanpa probe kedua, finally A tidak membuka B', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledTimes(1);
    expect(ujiA).toBeDisabled();

    fireEvent.click(ujiB);
    expect(mockEgressTest).toHaveBeenCalledTimes(2);
    expect(ujiA).toBeDisabled();
    expect(ujiB).toBeDisabled();

    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledTimes(2);

    // Hasil A tiba sesudah B dimulai: banner A diabaikan (seq),
    // finally A hanya melepas indikator A.
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1'));
    });
    expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull();
    expect(ujiA).not.toBeDisabled();
    expect(ujiB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(ujiB).not.toBeDisabled();
  });

  it('probe berjalan lalu pool lain dihapus: hasil probe lama tidak menampilkan banner', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');

    // Mutasi pool (hapus Pool Beta) menginvalidasi probe berjalan.
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    const hapus = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapus[hapus.length - 1]);
    });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-b');
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Pool Beta')).toBeNull();

    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.9'));
    });
    expect(screen.queryByText(/203\.0\.113\.9/)).toBeNull();
    // Indikator uji tetap dibersihkan finally run itu sendiri.
    const [ujiASesudah] = screen.getAllByRole('button', { name: /Uji Ping/ });
    expect(ujiASesudah).not.toBeDisabled();
  });
});

describe('PR #282 review 6443068612 — uji model + probe provider pending per ID', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
  });

  it('uji model A lalu B: tombol A tetap nonaktif, klik A tanpa inferensi kedua, selesai A tidak membuka B', async () => {
    const tunda = tundaPerId<{ status: string; latency_ms: number }>();
    mockTestModel.mockImplementation((_id: string, nama: string) =>
      tunda.impl(nama),
    );
    render(bungkus(<Providers />));

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const ujiA = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    const ujiB = screen.getByRole('button', {
      name: 'Uji inferensi model model-beta',
    });

    fireEvent.click(ujiA);
    expect(mockTestModel).toHaveBeenCalledTimes(1);
    expect(ujiA).toBeDisabled();

    // Uji model kedua tidak menggusur indikator model pertama.
    fireEvent.click(ujiB);
    expect(mockTestModel).toHaveBeenCalledTimes(2);
    expect(ujiA).toBeDisabled();
    expect(ujiB).toBeDisabled();

    fireEvent.click(ujiA);
    expect(mockTestModel).toHaveBeenCalledTimes(2);

    await act(async () => {
      tunda.selesaikan('model-alpha', { status: 'healthy', latency_ms: 10 });
    });
    expect(ujiA).not.toBeDisabled();
    expect(ujiB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('model-beta', { status: 'healthy', latency_ms: 12 });
    });
    expect(ujiB).not.toBeDisabled();
  });

  it('probe provider A lalu B: tombol A tetap nonaktif, klik A tanpa probe kedua, selesai A tidak membuka B', async () => {
    const tunda = tundaPerId<{ status: string; latency_ms: number }>();
    mockProbe.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Providers />));

    const probeA = await screen.findByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    const probeB = screen.getByRole('button', {
      name: 'Uji latensi koneksi Provider Beta',
    });

    fireEvent.click(probeA);
    expect(mockProbe).toHaveBeenCalledTimes(1);
    expect(probeA).toBeDisabled();

    fireEvent.click(probeB);
    expect(mockProbe).toHaveBeenCalledTimes(2);
    expect(probeA).toBeDisabled();
    expect(probeB).toBeDisabled();

    fireEvent.click(probeA);
    expect(mockProbe).toHaveBeenCalledTimes(2);

    await act(async () => {
      tunda.selesaikan('prov-a', { status: 'healthy', latency_ms: 10 });
    });
    expect(probeA).not.toBeDisabled();
    expect(probeB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('prov-b', { status: 'healthy', latency_ms: 12 });
    });
    expect(probeB).not.toBeDisabled();
  });
});
