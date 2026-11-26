import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, ProviderModel } from '../types';

// Putaran Bersih UI/UX #18 — B-1026 + B-1027 (Lane 3 K-08/K-09):
// penjaga pending lapis kedua (pola terkunci B-984/B-985) yang
// tertinggal di halaman Providers.
// - B-1026: handleToggleProvider adalah satu-satunya handler
//   toggle tanpa guard `if (togglingProviderId === prov.id) return;`
//   (lapis-1 `disabled` pada Toggle kartu sudah ada).
// - B-1027: handleProbe dan handleTestModel tanpa guard handler;
//   uji model menjalankan inferensi upstream nyata berbayar, jadi
//   aktivasi ganda = biaya ganda. Tombol probe di header Drawer
//   bahkan tidak memiliki lapis-1 sama sekali (tidak `disabled`),
//   sehingga klik ganda di sana benar-benar menembak probe kedua
//   di basis — spec probe header di bawah MERAH di basis dan hijau
//   sesudah guard + disabled ditambahkan.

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

const MODEL: ProviderModel = {
  id: 'mod-1',
  model_id: 'm1',
  provider_id: 'prov-a',
  upstream_model_name: 'gpt-uji',
  enabled: true,
  created_at: new Date().toISOString(),
};

const mockListAll = vi.fn(async () => ({ items: [PROV_A] as Provider[] }));
const mockCredentialsList = vi.fn(async (_id: string) => ({ items: [] as unknown[] }));
const mockModelsList = vi.fn(async (_id: string) => ({ items: [MODEL] as ProviderModel[] }));
const mockOAuthSessions = vi.fn(async (_id: string) => ({ items: [] as unknown[] }));
const mockToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));
const mockProbe = vi.fn(async (_id: string) => ({ status: 'healthy', latency_ms: 5 }));
const mockTestModel = vi.fn(async (_id: string, _model: string) => ({
  status: 'healthy',
  latency_ms: 5,
}));

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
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
      listOAuthSessions: (id: string) => mockOAuthSessions(id),
      models: (id: string) => mockModelsList(id),
      toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
      probe: (id: string) => mockProbe(id),
      testModel: (id: string, model: string) => mockTestModel(id, model),
      syncModels: async () => ({ count: 0, message: '' }),
    },
    egress: {
      list: async () => ({ items: [] }),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
    },
  },
}));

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

function tunda<T>(fn: { mockImplementation: (impl: () => Promise<T>) => void }) {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  fn.mockImplementation(() => promise);
  return { resolve };
}

describe('Providers — penjaga pending toggle provider (B-1026, pola B-984)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [MODEL] });
    mockToggle.mockResolvedValue({});
  });

  it('selama toggle berjalan: Toggle nonaktif, klik ulang tidak mengirim PUT kedua', async () => {
    const { resolve } = tunda<Record<string, never>>(mockToggle);
    renderHalaman();

    const tombol = await screen.findByRole('switch', {
      name: 'Nonaktifkan penyedia Provider Alpha',
    });
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(mockToggle).toHaveBeenCalledWith('prov-a', false);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    expect(tombol).not.toBeDisabled();
  });
});

describe('Providers — penjaga pending probe + uji model (B-1027, preseden B-985)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [MODEL] });
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 5 });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 5 });
  });

  it('probe via kartu: selama probe berjalan tombol Uji Latensi nonaktif + aria-busy, klik ulang tidak memanggil probe kedua', async () => {
    const { resolve } = tunda<{ status: string; latency_ms: number }>(mockProbe);
    renderHalaman();

    const tombol = await screen.findByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    fireEvent.click(tombol);
    expect(mockProbe).toHaveBeenCalledTimes(1);
    expect(mockProbe).toHaveBeenCalledWith('prov-a');
    expect(tombol).toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(tombol);
    expect(mockProbe).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ status: 'healthy', latency_ms: 5 });
    });
    expect(tombol).not.toBeDisabled();
  });

  it('probe via header Drawer: selama probe berjalan tombol nonaktif, klik ulang tidak memanggil probe kedua', async () => {
    const { resolve } = tunda<{ status: string; latency_ms: number }>(mockProbe);
    renderHalaman();

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const tombol = await screen.findByRole('button', {
      name: 'Periksa status kesehatan provider',
    });
    fireEvent.click(tombol);
    expect(mockProbe).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockProbe).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ status: 'healthy', latency_ms: 5 });
    });
    expect(tombol).not.toBeDisabled();
  });

  it('uji model: selama uji berjalan tombol nonaktif, klik ulang tidak memanggil inferensi kedua', async () => {
    const { resolve } = tunda<{ status: string; latency_ms: number }>(mockTestModel);
    renderHalaman();

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const tombol = await screen.findByRole('button', {
      name: 'Uji inferensi model gpt-uji',
    });
    fireEvent.click(tombol);
    expect(mockTestModel).toHaveBeenCalledTimes(1);
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'gpt-uji');
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockTestModel).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ status: 'healthy', latency_ms: 5 });
    });
    expect(tombol).not.toBeDisabled();
  });
});
