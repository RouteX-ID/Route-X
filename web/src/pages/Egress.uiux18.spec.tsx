import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Egress } from './Egress';
import type { EgressPool } from '../types';

// Putaran Bersih UI/UX #18 — B-1027 (Lane 3 K-09, preseden B-985):
// probe egress (handleTestProbe) hanya bertumpu pada lapis-1
// (tombol Uji Ping nonaktif lewat isLoading) tanpa penjaga di
// handler-nya. Spec ini mengunci penjaga pending-nya: selama probe
// berjalan tombol nonaktif + aria-busy dan klik ulang tidak
// memanggil `api.egress.test` kedua; sesudah selesai aktif lagi.

// Mock focus-trap-react untuk lingkungan jsdom
vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: {
      success: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    },
    confirmModal: vi.fn(async () => true),
  }),
}));

const POOL: EgressPool = {
  id: 'pool-1',
  name: 'Singapore SOCKS5',
  description: 'Pool residensial utama',
  kind: 'socks5',
  masked_hint: 'socks5://****@sg.proxy.com:1080',
  enabled: true,
  weight: 100,
  region: 'ap-southeast-1',
  last_health_status: 'healthy',
  last_latency_ms: 45,
  created_at: '2026-01-01T00:00:00Z',
};

const mockListFn = vi.fn(async () => ({ items: [POOL] as EgressPool[] }));
const mockTestFn = vi.fn();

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
    egress: {
      list: () => mockListFn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      test: (id: string) => mockTestFn(id),
      provisionCloudflare: vi.fn(),
      provisionDeno: vi.fn(),
    },
  },
}));

describe('Egress — penjaga pending probe egress (B-1027, preseden B-985)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [POOL] });
  });

  it('selama probe berjalan: tombol Uji Ping nonaktif + aria-busy, klik ulang tidak memanggil uji kedua', async () => {
    let resolve!: (v: { status: string; latency_ms: number }) => void;
    const promise = new Promise<{ status: string; latency_ms: number }>((r) => {
      resolve = r;
    });
    mockTestFn.mockImplementation(() => promise);
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });
    const tombol = screen.getAllByRole('button', { name: /Uji Ping/i })[0];
    fireEvent.click(tombol);
    expect(mockTestFn).toHaveBeenCalledTimes(1);
    expect(mockTestFn).toHaveBeenCalledWith('pool-1');
    expect(tombol).toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(tombol);
    expect(mockTestFn).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ status: 'healthy', latency_ms: 3 });
    });
    expect(tombol).not.toBeDisabled();
  });
});
