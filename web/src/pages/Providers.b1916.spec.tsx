import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider } from '../types';

// B-1916: sinkronisasi provider A yang selesai SETELAH pengguna
// membuka provider B tidak boleh menampilkan model A di panel B.
// handleSyncModels(A) memanggil loadProviderDetails(A) sesudah
// await syncModels — muat ulang ID yang bukan provider aktif
// wajib diabaikan SEBELUM nomor permintaan dinaikkan, supaya
// muatan B yang sedang berjalan tidak ikut terbatalkan.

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

const modelMilik = (providerId: string, nama: string) => ({
  items: [
    {
      id: `map-${providerId}`,
      provider_id: providerId,
      upstream_model_name: nama,
      model_id: nama,
    },
  ],
});

const mockListAll = vi.fn();
const mockCredentialsList = vi.fn();
const mockModelsList = vi.fn();
const mockOAuthSessions = vi.fn();
const mockSyncModels = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      providers: {
        listAll: () => mockListAll(),
        listOAuthSessions: (id: string) => mockOAuthSessions(id),
        models: (id: string) => mockModelsList(id),
        syncModels: (id: string) => mockSyncModels(id),
      },
      egress: {
        list: async () => ({ items: [] }),
      },
      credentials: {
        list: (id: string) => mockCredentialsList(id),
      },
    },
  };
});

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Providers />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

const bukaDrawer = async (nama: string) => {
  fireEvent.click(
    await screen.findByRole('button', {
      name: `Kelola model dan akun penyedia ${nama}`,
    }),
  );
};

describe('Providers — sinkronisasi provider lama (B-1916)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockImplementation(async (id: string) =>
      id === 'prov-a'
        ? modelMilik('prov-a', 'model-milik-alpha')
        : modelMilik('prov-b', 'model-milik-beta'),
    );
  });

  it('sinkronisasi A selesai sesudah B dibuka: panel tetap model B', async () => {
    let selesaikanSinkron!: (nilai: { count: number }) => void;
    mockSyncModels.mockImplementation(
      () =>
        new Promise<{ count: number }>((resolve) => {
          selesaikanSinkron = resolve;
        }),
    );
    renderHalaman();

    // Buka A, mulai sinkronisasi yang tertunda.
    await bukaDrawer('Provider Alpha');
    expect(await screen.findByText('model-milik-alpha')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Tarik daftar model dari upstream' }),
    );
    expect(mockSyncModels).toHaveBeenCalledWith('prov-a');

    // Tutup drawer A, buka B sampai model B tampil.
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    await bukaDrawer('Provider Beta');
    expect(await screen.findByText('model-milik-beta')).toBeInTheDocument();
    const panggilanModelA = () =>
      mockModelsList.mock.calls.filter(([id]) => id === 'prov-a').length;
    expect(panggilanModelA()).toBe(1);

    // Sinkronisasi A baru selesai sekarang — muat ulang A diabaikan:
    // panel B tidak berubah dan API model A tidak dipanggil lagi.
    await act(async () => {
      selesaikanSinkron({ count: 1 });
    });
    expect(screen.getByText('model-milik-beta')).toBeInTheDocument();
    expect(screen.queryByText('model-milik-alpha')).toBeNull();
    expect(panggilanModelA()).toBe(1);
  });

  it('sinkronisasi A selesai selagi muatan B berjalan: muatan B tidak terbatalkan', async () => {
    let selesaikanSinkron!: (nilai: { count: number }) => void;
    mockSyncModels.mockImplementation(
      () =>
        new Promise<{ count: number }>((resolve) => {
          selesaikanSinkron = resolve;
        }),
    );
    let selesaikanModelB!: (nilai: ReturnType<typeof modelMilik>) => void;
    mockModelsList.mockImplementation(async (id: string) => {
      if (id === 'prov-a') return modelMilik('prov-a', 'model-milik-alpha');
      return new Promise<ReturnType<typeof modelMilik>>((resolve) => {
        selesaikanModelB = resolve;
      });
    });
    renderHalaman();

    await bukaDrawer('Provider Alpha');
    expect(await screen.findByText('model-milik-alpha')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Tarik daftar model dari upstream' }),
    );

    // Buka B; muatan model B masih tertahan.
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    await bukaDrawer('Provider Beta');
    await waitFor(() => expect(mockModelsList).toHaveBeenCalledWith('prov-b'));

    // Sinkronisasi A selesai di tengah muatan B — nomor permintaan
    // tidak boleh naik, jadi respons B yang tiba sesudahnya sah.
    await act(async () => {
      selesaikanSinkron({ count: 1 });
    });
    await act(async () => {
      selesaikanModelB(modelMilik('prov-b', 'model-milik-beta'));
    });
    expect(await screen.findByText('model-milik-beta')).toBeInTheDocument();
    expect(screen.queryByText('model-milik-alpha')).toBeNull();
  });
});
