import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Egress } from './Egress';
import type { EgressPool, EgressProbeResult } from '../types';

// FASE 31 — B-668 (permukaan grid pool Egress): probe W5
// Putaran #18 — muat ulang gagal sesudah sukses pertama: kartu
// lama tampil definitif di bawah QueryError persisten "Data
// gagal dimuat", tanpa teks yang mengaitkan kartu sebagai data
// terakhir. Spec ini mengunci penanda standar B-650.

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

const POOL_LAMA: EgressPool = {
  id: 'pool-b668',
  name: 'Relay-Frankfurt-B668',
  description: 'Pool probe B-668',
  kind: 'http',
  masked_hint: 'http://frankfurt.proxy.corp:8080',
  enabled: true,
  weight: 100,
  region: 'eu-central',
  last_health_status: 'healthy',
  last_latency_ms: 231,
  created_at: '2026-01-01T00:00:00Z',
} as EgressPool;

const mockListFn = vi.fn();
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

describe('Egress — penanda data terakhir grid pool (B-668)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [POOL_LAMA] });
    const probeResult: EgressProbeResult = {
      status: 'healthy',
      latency_ms: 231,
      exit_ip: '103.21.244.2',
      country: 'Germany',
      datacenter: 'FRA-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy merespons',
    };
    mockTestFn.mockResolvedValue(probeResult);
  });

  it('muat ulang gagal sesudah Uji Ping → kartu lama tampil DAN penanda data terakhir muncul', async () => {
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Relay-Frankfurt-B668')).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    // Uji Ping berhasil memicu loadPools ulang; muatan ulang itu
    // kini gagal — pola probe W5 persis.
    mockListFn.mockRejectedValue(new Error('daftar pool 502'));
    fireEvent.click(screen.getByRole('button', { name: /Uji Ping/i }));

    expect(await screen.findByText('Data gagal dimuat')).toBeInTheDocument();
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getByText('Relay-Frankfurt-B668')).toBeInTheDocument();
  });

  it('muat pertama gagal (tanpa data lama) → tanpa penanda data terakhir', async () => {
    mockListFn.mockRejectedValue(new Error('daftar pool 502'));
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Data gagal dimuat')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
    });
  });
});
