import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, EgressPool } from '../types';

// FASE 31 — B-667: label egress per kartu di daftar Providers
// mengikuti standar "data terakhir" B-650/B-668. Probe W5
// Putaran #18: refetch egressPools gagal mempertahankan
// poolsData lama — label nama pool pada kartu tampil definitif
// tanpa penanda basi di permukaan daftar (strip sudah "—" via
// B-555; peringatan poolsError hanya hidup di dalam drawer).

const POOL_LAMA: EgressPool = {
  id: 'pool-b667',
  name: 'Relay-Singapura-B667',
  description: '',
  kind: 'socks5',
  masked_hint: 'socks5://****@sg.proxy.com:1080',
  enabled: true,
  weight: 100,
  region: 'ap-southeast-1',
  last_health_status: 'healthy',
  last_latency_ms: 45,
  created_at: '2026-01-01T00:00:00Z',
} as EgressPool;

const PROVIDER: Provider = {
  id: 'prov-b667',
  name: 'openai-b667',
  display_name: 'Provider B667',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  egress_pool_id: 'pool-b667',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as Provider;

const mockListAll = vi.fn();
const mockEgressList = vi.fn();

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
      listOAuthSessions: async () => ({ items: [] }),
      toggle: async () => ({}),
    },
    egress: {
      list: () => mockEgressList(),
    },
    credentials: {
      list: async () => ({ items: [] }),
    },
  },
}));

describe('Providers — penanda data terakhir label egress per kartu (B-667)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROVIDER] });
    mockEgressList.mockResolvedValue({ items: [POOL_LAMA] });
  });

  it('refetch egressPools gagal → label kartu tetap tampil DAN penanda daftar muncul', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <Providers />
        </ToastProvider>
      </QueryClientProvider>,
    );

    // Label egress pada kartu tampil dari data segar, tanpa penanda.
    expect((await screen.findAllByText(/Relay-Singapura-B667/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/label jalur egress pada kartu/)).not.toBeInTheDocument();

    // Refetch egressPools gagal — React Query mempertahankan
    // poolsData lama (pola probe W5 persis).
    mockEgressList.mockRejectedValue(new Error('daftar egress 502'));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    });

    expect(await screen.findByText(/label jalur egress pada kartu/)).toBeInTheDocument();
    expect(screen.getAllByText(/Relay-Singapura-B667/).length).toBeGreaterThan(0);
  });
});
