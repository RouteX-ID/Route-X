import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { RoutingRules } from './RoutingRules';
import type { Provider, RoutingRule } from '../types';
import { catatIdentitasSesi } from '../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 10 temuan 4 + 5
// (konfirmasi hapus terikat sesi pembuka; penyelesaian
// toggle aturan tidak memengaruhi sesi pengganti).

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
let selesaikanKonfirmasi: ((v: boolean) => void) | null = null;
const mockConfirm = vi.fn(
  () =>
    new Promise<boolean>((res) => {
      selesaikanKonfirmasi = res;
    }),
);
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return {
    useToast: buatUseToastMock(() => ({
      toast: mockToast,
      confirmModal: mockConfirm,
    })),
  };
});

const PROV_A: Provider = {
  id: 'prov-a',
  name: 'Provider Alpha',
  display_name: 'Provider Alpha',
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
};

const ATURAN: RoutingRule = {
  id: 'aturan-a',
  name: 'Aturan Alpha',
  model_pattern: 'gpt-*',
  strategy: 'round_robin',
  enabled: true,
  priority: 1,
  providers: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as RoutingRule;

const mockDeleteProvider = vi.fn(async (_id: string) => ({}));
const mockRoutingToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));
const mockRoutingListAll = vi.fn(async () => ({ items: [ATURAN] }));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: { me: vi.fn(async () => ({})) },
      providers: {
        listAll: vi.fn(async () => ({ items: [PROV_A] })),
        listOAuthSessions: vi.fn(async () => ({ items: [] })),
        models: vi.fn(async () => ({ items: [] })),
        probe: vi.fn(async () => ({ status: 'healthy', latency_ms: 5 })),
        testModel: vi.fn(async () => ({ status: 'healthy', latency_ms: 5 })),
        toggle: vi.fn(async () => ({})),
        syncModels: vi.fn(async () => ({ count: 0 })),
        delete: (id: string) => mockDeleteProvider(id),
        update: vi.fn(async () => ({})),
        setCredentialStrategy: vi.fn(async () => ({})),
      },
      routing: {
        listAll: () => mockRoutingListAll(),
        toggle: (id: string, enabled: boolean) =>
          mockRoutingToggle(id, enabled),
        delete: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        setProviders: vi.fn(async () => ({})),
        simulate: vi.fn(async () => ({})),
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
        list: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        test: vi.fn(async () => ({})),
        provisionCloudflare: vi.fn(),
        provisionDeno: vi.fn(),
      },
      credentials: {
        create: vi.fn(async () => ({})),
        list: vi.fn(async () => ({ items: [] })),
        setEgressPool: vi.fn(async () => ({})),
        toggle: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
      },
    },
  };
});

const bungkus = (ui: React.ReactElement) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {ui}
  </QueryClientProvider>
);

describe('ronde 10 — konfirmasi + penyelesaian terikat sesi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    selesaikanKonfirmasi = null;
    mockConfirm.mockImplementation(
      () =>
        new Promise<boolean>((res) => {
          selesaikanKonfirmasi = res;
        }),
    );
    mockRoutingListAll.mockResolvedValue({ items: [ATURAN] });
  });
  afterEach(() => {
    catatIdentitasSesi(null);
  });

  it('temuan 4: konfirmasi hapus penyedia sesudah sesi A->kosong->B tidak menerbitkan DELETE', async () => {
    catatIdentitasSesi('sesi-r10-a');
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Hapus penyedia' }),
    );
    await vi.waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r10-b');
    });
    await act(async () => {
      selesaikanKonfirmasi?.(true);
    });
    await act(async () => {});
    expect(mockDeleteProvider).not.toHaveBeenCalled();
  });

  it('temuan 4 kontrol: konfirmasi sesi sama meneruskan tepat satu DELETE', async () => {
    catatIdentitasSesi('sesi-r10-a');
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Hapus penyedia' }),
    );
    await vi.waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    await act(async () => {
      selesaikanKonfirmasi?.(true);
    });
    await vi.waitFor(() =>
      expect(mockDeleteProvider).toHaveBeenCalledTimes(1),
    );
  });

  it('temuan 5: toggle aturan ditolak sesudah sesi berganti — tanpa toast/reload sesi pengganti', async () => {
    catatIdentitasSesi('sesi-r10-a');
    let tolakToggle!: (e: Error) => void;
    mockRoutingToggle.mockImplementation(
      () =>
        new Promise<Record<string, never>>((_res, rej) => {
          tolakToggle = rej;
        }),
    );
    render(<RoutingRules />);
    const sakelar = await screen.findByRole('switch', {
      name: /Aturan Alpha/,
    });
    fireEvent.click(sakelar);
    await vi.waitFor(() => expect(mockRoutingToggle).toHaveBeenCalled());
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r10-b');
    });
    // Ronde 11 temuan 2 (sapuan): halaman sesi B
    // memuat daftarnya sendiri saat mount; yang diuji
    // di sini penyelesaian toggle A tidak menambah
    // reload di atas muatan B itu.
    await act(async () => {});
    const panggilanDaftar = mockRoutingListAll.mock.calls.length;
    await act(async () => {
      tolakToggle(new Error('toggle gagal'));
    });
    await act(async () => {});
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockRoutingListAll.mock.calls.length).toBe(panggilanDaftar);
  });
});
