import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import type { Provider } from '../types';
import { catatIdentitasSesi } from '../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 11 temuan 2: drawer
// terbuka + overlay konfigurasi sesi lama tidak terbawa
// ke sesi pengganti; refresh sesi sama mempertahankan
// suntingan.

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

const mockListAll = vi.fn(async () => ({ items: [PROV_A] }));
const mockUpdate = vi.fn(async () => ({}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: { me: vi.fn(async () => ({})) },
      providers: {
        listAll: () => mockListAll(),
        listOAuthSessions: vi.fn(async () => ({ items: [] })),
        models: vi.fn(async () => ({ items: [] })),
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

describe('ronde 11 temuan 2 — batas umur halaman per sesi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockUpdate.mockResolvedValue({});
  });
  afterEach(() => {
    catatIdentitasSesi(null);
  });

  it('drawer Pengaturan terbuka + overlay B: A->B menutup drawer dan membuang overlay', async () => {
    catatIdentitasSesi('sesi-r11-a');
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) {
        return Promise.resolve({ items: [PROV_A] });
      }
      return new Promise<{ items: Provider[] }>((res) => {
        selesaikanDaftar = res;
      });
    });
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://b.example.com/v1' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    // Drawer TIDAK ditutup sebelum sesi berganti (celah
    // tes ronde 10): form masih membawa URL B.
    expect(screen.getByLabelText('URL Dasar Endpoint')).toHaveValue(
      'https://b.example.com/v1',
    );
    act(() => {
      catatIdentitasSesi('sesi-r11-b');
    });
    // Drawer sesi lama tertutup, overlay B tidak tampil.
    await vi.waitFor(() =>
      expect(screen.queryByLabelText('URL Dasar Endpoint')).toBeNull(),
    );
    expect(screen.queryByText('b.example.com/v1')).toBeNull();
    await act(async () => {
      selesaikanDaftar({ items: [PROV_A] });
    });
  });

  it('refresh sesi sama mempertahankan suntingan drawer + draf wisaya', async () => {
    catatIdentitasSesi('sesi-r11-a');
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    const nama = await screen.findByLabelText('Nama Tampilan');
    fireEvent.change(nama, { target: { value: 'Nama Suntingan R11' } });
    act(() => {
      catatIdentitasSesi('sesi-r11-a');
    });
    expect(screen.getByLabelText('Nama Tampilan')).toHaveValue(
      'Nama Suntingan R11',
    );
  });

  it('wisaya berisi draf tertutup saat sesi berganti', async () => {
    catatIdentitasSesi('sesi-r11-a');
    render(bungkus(<Providers />));
    await screen.findByText('Provider Alpha');
    fireEvent.click(screen.getByRole('button', { name: /Tambah Penyedia/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Pilih preset OpenAI/ }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-draf-r11' },
    });
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r11-b');
    });
    await vi.waitFor(() =>
      expect(screen.queryByLabelText(/Kunci Rahasia API/)).toBeNull(),
    );
  });
});
