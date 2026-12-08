import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider } from '../types';

// B-1841: lencana kesehatan drawer provider sehat kembali memakai
// gerbang `!= null` — backend kini menulis LatencyMS: nil bila probe
// tidak pernah berjalan (adapter gagal disiapkan), jadi latensi 0
// adalah latensi TERUKUR dan tampil "(0 ms)"; hanya null (belum
// terukur) yang tampil tanpa angka.

const buatProvider = (overrides: Partial<Provider>): Provider => ({
  id: 'prov-b1841',
  name: 'b1841-utama',
  display_name: 'Provider B1841',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...overrides,
});

const mockListAll = vi.fn();
const mockCredentialsList = vi.fn();
const mockModelsList = vi.fn();
const mockOAuthSessions = vi.fn(async (_id: string) => ({ items: [] as unknown[] }));

vi.mock('../api/client', () => ({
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
    },
    egress: {
      list: async () => ({ items: [] }),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
    },
  },
}));

const renderHalaman = (provider: Provider) => {
  mockListAll.mockResolvedValue({ items: [provider] });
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

const bukaDrawer = async () => {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider B1841',
    }),
  );
};

describe('Providers — lencana drawer latensi 0 terukur (B-1841)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [] });
  });

  it('healthy + latensi terukur 0 → lencana "SEHAT (0 ms)"', async () => {
    renderHalaman(buatProvider({ last_latency_ms: 0 }));
    await bukaDrawer();
    expect(await screen.findByText('SEHAT (0 ms)')).toBeInTheDocument();
  });

  it('healthy tanpa latensi (null) → lencana "SEHAT" tanpa angka ms', async () => {
    renderHalaman(buatProvider({ last_latency_ms: undefined }));
    await bukaDrawer();
    expect(await screen.findByText('SEHAT')).toBeInTheDocument();
    expect(screen.queryByText(/\(\d+ ms\)/)).not.toBeInTheDocument();
  });
});
