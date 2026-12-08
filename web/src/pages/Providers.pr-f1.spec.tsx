import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, Credential, ProviderModel } from '../types';

// PR-F1 — FE-22 (issue #49): mutasi kredensial wajib menginvalidasi
// ['providersPoolSummary'] dan mutasi model wajib menginvalidasi
// ['models']. loadProviderDetails hanya menyegarkan state lokal
// drawer; tanpa invalidasi eksplisit, ringkasan pool dan daftar model
// global (halaman Kunci API, staleTime 5 menit) tampil basi.

const PROVIDER: Provider = {
  id: 'prov-f1',
  name: 'penyedia-f1',
  display_name: 'Penyedia F1',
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
} as Provider;

const KREDENSIAL: Credential = {
  id: 'kred-f1',
  provider_id: 'prov-f1',
  label: 'Kunci F1',
  masked_hint: 'sk-****f1',
  enabled: true,
  weight: 100,
} as Credential;

const MODEL: ProviderModel = {
  id: 'map-f1',
  provider_id: 'prov-f1',
  upstream_model_name: 'model-f1',
  model_id: 'model-1',
} as ProviderModel;

const mockListAll = vi.fn();
const mockCredentialsList = vi.fn();
const mockModelsList = vi.fn();
const mockToggle = vi.fn();
const mockHapusKredensial = vi.fn();
const mockSyncModels = vi.fn();
const mockDeleteModel = vi.fn();

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec).
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    providers: {
      listAll: () => mockListAll(),
      listOAuthSessions: async () => ({ items: [] }),
      models: (id: string) => mockModelsList(id),
      syncModels: (id: string) => mockSyncModels(id),
      deleteModel: (pid: string, mid: string) => mockDeleteModel(pid, mid),
    },
    egress: {
      list: async () => ({ items: [] }),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
      toggle: (pid: string, cid: string, enabled: boolean) => mockToggle(pid, cid, enabled),
      delete: (pid: string, cid: string) => mockHapusKredensial(pid, cid),
    },
  },
}));

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const mataInvalidasi = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Providers />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { queryClient, mataInvalidasi };
};

const bukaDrawer = async () => {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Penyedia F1',
    }),
  );
};

const dipanggilDenganKunci = (
  mataInvalidasi: { mock: { calls: unknown[][] } },
  kunci: string,
) =>
  mataInvalidasi.mock.calls.some(
    (panggilan: unknown[]) =>
      JSON.stringify((panggilan[0] as { queryKey?: unknown })?.queryKey) ===
      JSON.stringify([kunci]),
  );

describe('Providers — invalidasi cache pasca mutasi (FE-22, PR-F1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROVIDER] });
    mockCredentialsList.mockResolvedValue({ items: [KREDENSIAL] });
    mockModelsList.mockResolvedValue({ items: [MODEL] });
    mockToggle.mockResolvedValue({});
    mockHapusKredensial.mockResolvedValue({});
    mockSyncModels.mockResolvedValue({ count: 1, message: 'ok' });
    mockDeleteModel.mockResolvedValue({});
  });

  it('toggle kredensial → invalidateQueries [providersPoolSummary]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Nonaktifkan kunci API ke mode siaga' }),
    );
    await waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dipanggilDenganKunci(mataInvalidasi, 'providersPoolSummary')).toBe(true),
    );
  });

  it('hapus kredensial → invalidateQueries [providersPoolSummary]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus kunci API' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Hapus' }));
    await waitFor(() => expect(mockHapusKredensial).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dipanggilDenganKunci(mataInvalidasi, 'providersPoolSummary')).toBe(true),
    );
  });

  it('sinkronisasi model → invalidateQueries [models]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Tarik daftar model dari upstream' }),
    );
    await waitFor(() => expect(mockSyncModels).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dipanggilDenganKunci(mataInvalidasi, 'models')).toBe(true));
  });

  it('hapus model → invalidateQueries [models]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus model model-f1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Hapus' }));
    await waitFor(() => expect(mockDeleteModel).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(dipanggilDenganKunci(mataInvalidasi, 'models')).toBe(true));
  });
});
