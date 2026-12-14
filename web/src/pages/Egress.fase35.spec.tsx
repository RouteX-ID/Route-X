import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { Egress } from './Egress';
import type { EgressPool, EgressProbeResult } from '../types';

// FASE 35 — B-691c (W5-K2 permukaan c, Putaran Bersih #22):
// halaman Egress adalah loader manual — penanda "data
// terakhir" (B-668) sudah menyatakan kartu pool sebagai data
// basi sesudah muat ulang gagal, tetapi aksi kartunya sendiri
// tidak digerbang: Edit membuka drawer dengan payload utuh
// dari pool basi dan Hapus mengeksekusi penghapusan atas baris
// basi. Perbaikan = pola gerbang aksi per sumber utama ×
// kelas halaman loader-manual (B-691): selama sumber utama
// basi (loadError ada + daftar lama tampil), tombol Edit dan
// Hapus NONAKTIF dan handler halaman menolak di lapis kedua.
// Uji Ping disengaja TIDAK dibekukan: ia aksi baca/probe yang
// justru memicu muat ulang penyegar, bukan tulis atas data
// basi.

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
  id: 'pool-w22',
  name: 'Relay-W22-Basi',
  description: 'Pool probe W22',
  kind: 'http',
  masked_hint: 'http://w22.proxy.corp:8080',
  enabled: true,
  weight: 100,
  region: 'eu-central',
  last_health_status: 'healthy',
  last_latency_ms: 231,
  created_at: '2026-01-01T00:00:00Z',
} as EgressPool;

const mockListFn = vi.fn();
const mockTestFn = vi.fn();
const mockDeleteFn = vi.fn(async (_id: string) => ({}));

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
      delete: (id: string) => mockDeleteFn(id),
      test: (id: string) => mockTestFn(id),
      provisionCloudflare: vi.fn(),
      provisionDeno: vi.fn(),
    },
  },
}));

describe('Egress — gerbang aksi kartu atas sumber utama basi (B-691)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [POOL_LAMA] });
    mockDeleteFn.mockResolvedValue({});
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

  it('muat ulang gagal → Ubah dan Hapus kartu basi NONAKTIF, hapus tidak tereksekusi', async () => {
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Relay-W22-Basi')).toBeInTheDocument();

    mockListFn.mockRejectedValue(new Error('daftar pool 502'));
    fireEvent.click(screen.getByRole('button', { name: /Uji Ping/i }));

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getByText('Relay-W22-Basi')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Ubah/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Hapus/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Hapus/ }));
    expect(mockDeleteFn).not.toHaveBeenCalled();
  });

  it('sumber segar → Ubah dan Hapus aktif seperti biasa', async () => {
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Relay-W22-Basi')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Ubah/ })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: /Hapus/ })).not.toBeDisabled();
  });

  it('PR-8: selama muat ulang berjalan Ubah/Hapus baris lama NONAKTIF, aktif lagi sesudahnya', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Relay-W22-Basi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ubah/ })).not.toBeDisabled();

    let selesaikan!: (v: { items: EgressPool[] }) => void;
    mockListFn.mockImplementation(
      () => new Promise<{ items: EgressPool[] }>((r) => { selesaikan = r; }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Muat ulang daftar pool egress' }));

    // Baris lama tetap tampil selama refresh, tetapi tidak bisa
    // diedit/dihapus — payload-nya pra-refresh.
    expect(screen.getByText('Relay-W22-Basi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ubah/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Hapus/ })).toBeDisabled();

    await act(async () => { selesaikan({ items: [POOL_LAMA] }); });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Ubah/ })).not.toBeDisabled(),
    );
  });
});
