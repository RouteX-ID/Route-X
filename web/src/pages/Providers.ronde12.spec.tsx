import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { queryClient } from '../lib/queryClient';
import type { Provider } from '../types';
import { catatIdentitasSesi } from '../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 12 temuan 2, 6, 8
// (halaman Penyedia + cache sesi).

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return {
    useToast: buatUseToastMock(() => ({
      toast: mockToast,
      confirmModal: vi.fn(async () => true),
    })),
  };
});

const penyedia = (id: string, tambahan: Partial<Provider> = {}): Provider =>
  ({
    id,
    name: id,
    display_name: id,
    kind: 'openai',
    base_url: 'https://api.example.com/v1',
    enabled: true,
    priority: 100,
    weight: 100,
    timeout_ms: 30000,
    max_retries: 2,
    consecutive_failures: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...tambahan,
  }) as Provider;

const ALPHA = penyedia('prov-alpha', {
  name: 'Provider Alpha',
  display_name: 'Provider Alpha',
});
const BETA = penyedia('prov-beta', {
  name: 'Provider Beta',
  display_name: 'Provider Beta',
});

const mockMe = vi.fn();
const mockListAll = vi.fn(async () => ({ items: [ALPHA] }));
const mockEgressList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockCredList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockModels = vi.fn(async () => ({ items: [] as unknown[] }));
const mockOAuthList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockUpdate = vi.fn(async () => ({}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        me: () => mockMe(),
        login: vi.fn(async () => ({})),
        logout: vi.fn(async () => ({})),
      },
      providers: {
        listAll: () => mockListAll(),
        listOAuthSessions: (...a: unknown[]) => mockOAuthList(...(a as [])),
        models: (...a: unknown[]) => mockModels(...(a as [])),
        probe: vi.fn(async () => ({ status: 'healthy', latency_ms: 5 })),
        testModel: vi.fn(async () => ({ status: 'healthy', latency_ms: 5 })),
        toggle: vi.fn(async () => ({})),
        syncModels: vi.fn(async () => ({ count: 0 })),
        delete: vi.fn(async () => ({})),
        update: (...a: unknown[]) => mockUpdate(...(a as [])),
        setCredentialStrategy: vi.fn(async () => ({})),
      },
      models: {
        listAll: vi.fn(async () => ({ items: [] })),
        pricingHistory: async () => ({ items: [] }),
        pricingReference: async () => ({
          available: false,
          provider_kind: 'openai',
          upstream_model: 'model-alpha',
        }),
      },
      egress: {
        list: () => mockEgressList(),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        test: vi.fn(async () => ({})),
        provisionCloudflare: vi.fn(),
        provisionDeno: vi.fn(),
      },
      credentials: {
        create: vi.fn(async () => ({})),
        list: (...a: unknown[]) => mockCredList(...(a as [])),
        setEgressPool: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
      },
    },
  };
});

const principal = (sesi: string) => ({
  principal: {
    user: {
      id: 'u-1',
      email: 'admin@routex.internal',
      display_name: 'Administrator',
      status: 'active',
      must_change_password: false,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      roles: ['admin'],
    },
    roles: ['admin'],
    permissions: ['*'],
    session_id: sesi,
    session: { id: sesi },
  },
  csrf_token: 'csrf-uji',
});

const TombolRefresh = () => {
  const { refresh } = useAuth();
  return <button onClick={() => void refresh()}>Segarkan sesi uji</button>;
};

const bungkusSegar = (ui: React.ReactElement) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {ui}
  </QueryClientProvider>
);

describe('Providers — ronde 12', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryClient.clear();
    mockMe.mockResolvedValue(principal('sesi-r12-a'));
    mockListAll.mockResolvedValue({ items: [ALPHA] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockCredList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [] });
    mockOAuthList.mockResolvedValue({ items: [] });
    mockUpdate.mockResolvedValue({});
  });
  afterEach(() => {
    queryClient.clear();
    catatIdentitasSesi(null);
  });

  it('temuan 2: A->B langsung membersihkan cache; A->A mempertahankan', async () => {
    let selesaikanDaftarB!: (v: { items: Provider[] }) => void;
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) return Promise.resolve({ items: [ALPHA] });
      return new Promise<{ items: Provider[] }>((res) => {
        selesaikanDaftarB = res;
      });
    });
    mockEgressList.mockResolvedValue({
      items: [
        {
          id: 'pool-a',
          name: 'Pool Sesi A',
          kind: 'http',
          enabled: true,
          region: 'eu',
          created_at: '2026-01-01T00:00:00Z',
        },
      ],
    });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TombolRefresh />
          <Providers />
        </AuthProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Provider Alpha')).toBeInTheDocument();
    // Refresh sesi sama: cache segar dipertahankan, nol GET baru.
    fireEvent.click(screen.getByRole('button', { name: 'Segarkan sesi uji' }));
    await act(async () => {});
    expect(mockListAll).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Provider Alpha')).toBeInTheDocument();
    // Pergantian langsung A->B: kartu+pool A hilang selagi GET B tertahan.
    mockMe.mockResolvedValue(principal('sesi-r12-b'));
    fireEvent.click(screen.getByRole('button', { name: 'Segarkan sesi uji' }));
    await waitFor(() =>
      expect(screen.queryByText('Provider Alpha')).toBeNull(),
    );
    expect(screen.queryByText(/Pool Sesi A/)).toBeNull();
    await act(async () => {
      selesaikanDaftarB({ items: [BETA] });
    });
    expect(await screen.findByText('Provider Beta')).toBeInTheDocument();
    expect(screen.queryByText('Provider Alpha')).toBeNull();
  });

  it('temuan 6: ganti nama tampilan kustom tidak menghilangkan formulir Pengaturan', async () => {
    const relay = penyedia('relay-internal', {
      name: 'relay-internal',
      display_name: 'Relay',
      kind: 'openai_compatible',
      base_url: 'https://relay.example.com/v1',
    });
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) return Promise.resolve({ items: [relay] });
      return new Promise<{ items: Provider[] }>((res) => {
        selesaikanDaftar = res;
      });
    });
    catatIdentitasSesi('sesi-r12-a');
    render(bungkusSegar(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Relay',
      }),
    );
    const nama = await screen.findByLabelText('Nama Tampilan');
    fireEvent.change(nama, { target: { value: 'Relay OpenAI Kantor' } });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    // GET konfirmasi tertahan: formulir tetap tersedia.
    expect(screen.getByLabelText('Nama Tampilan')).toHaveValue(
      'Relay OpenAI Kantor',
    );
    expect(screen.getByLabelText('URL Dasar Endpoint')).toHaveValue(
      'https://relay.example.com/v1',
    );
    await act(async () => {
      selesaikanDaftar({
        items: [{ ...relay, display_name: 'Relay OpenAI Kantor' }],
      });
    });
    await act(async () => {});
    expect(screen.getByLabelText('Nama Tampilan')).toHaveValue(
      'Relay OpenAI Kantor',
    );
  });

  it('temuan 6 kontrol: preset asli dan entitas terpisah bernomor tanpa formulir manual', async () => {
    for (const namaTeknis of ['openai-main', 'openai-main-2']) {
      const preset = penyedia(namaTeknis, {
        name: namaTeknis,
        display_name: 'OpenAI',
        base_url: 'https://api.openai.com/v1',
      });
      mockListAll.mockResolvedValue({ items: [preset] });
      catatIdentitasSesi('sesi-r12-a');
      const { unmount } = render(bungkusSegar(<Providers />));
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Buka pengaturan penyedia OpenAI',
        }),
      );
      await act(async () => {});
      expect(screen.queryByLabelText('Nama Tampilan')).toBeNull();
      unmount();
      catatIdentitasSesi(null);
    }
  });

  it('ronde 13 temuan 2: slug mirip preset kind/endpoint berbeda tetap manual', async () => {
    const kasus = [
      // kind berbeda dari preset OpenAI.
      penyedia('openai-main-2', {
        name: 'openai-main-2',
        display_name: 'Relay Saya',
        kind: 'openai_compatible',
        base_url: 'https://relay.example.com/v1',
      }),
      // kind sama, endpoint relay sendiri.
      penyedia('openai-main-3', {
        name: 'openai-main-3',
        display_name: 'Relay Saya',
        kind: 'openai',
        base_url: 'https://relay.example.com/v1/',
      }),
    ];
    for (const relay of kasus) {
      mockListAll.mockResolvedValue({ items: [relay] });
      catatIdentitasSesi('sesi-r13-a');
      const { unmount } = render(bungkusSegar(<Providers />));
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Buka pengaturan penyedia Relay Saya',
        }),
      );
      expect(await screen.findByLabelText('Nama Tampilan')).toBeInTheDocument();
      expect(screen.getByLabelText('URL Dasar Endpoint')).toBeInTheDocument();
      unmount();
      catatIdentitasSesi(null);
    }
  });

  it('temuan 8: rincian drawer A tertahan lalu ganti sesi — nol GET OAuth lanjutan A', async () => {
    catatIdentitasSesi('sesi-r12-a');
    let selesaikanKred!: (v: { items: unknown[] }) => void;
    let selesaikanModel!: (v: { items: unknown[] }) => void;
    let panggilanKred = 0;
    mockCredList.mockImplementation(() => {
      panggilanKred += 1;
      // Panggilan ringkasan halaman A + B langsung selesai;
      // panggilan rincian drawer A tertahan.
      if (panggilanKred === 2) {
        return new Promise<{ items: unknown[] }>((res) => {
          selesaikanKred = res;
        });
      }
      return Promise.resolve({ items: [] });
    });
    mockModels.mockImplementation(
      () =>
        new Promise<{ items: unknown[] }>((res) => {
          selesaikanModel = res;
        }),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Provider Alpha')).toBeInTheDocument();
    await waitFor(() => expect(mockOAuthList).toHaveBeenCalledTimes(1));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    await waitFor(() => expect(mockCredList).toHaveBeenCalledTimes(2));
    expect(mockModels).toHaveBeenCalledTimes(1);
    // Ganti sesi: halaman remount, ringkasan B memanggil OAuth sendiri.
    act(() => {
      // AuthProvider membersihkan cache pada pergantian
      // langsung (dibuktikan temuan 2); di sini dicerminkan.
      queryClient.clear();
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r12-b');
    });
    await waitFor(() => expect(mockOAuthList).toHaveBeenCalledTimes(2));
    const oauthSesudahB = mockOAuthList.mock.calls.length;
    await act(async () => {
      selesaikanKred({ items: [] });
      selesaikanModel({ items: [] });
    });
    await act(async () => {});
    expect(mockOAuthList.mock.calls.length).toBe(oauthSesudahB);
  });
});
