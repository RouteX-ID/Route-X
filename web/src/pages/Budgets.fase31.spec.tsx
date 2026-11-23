import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget } from '../types';

// FASE 31 — B-668 (permukaan daftar Budgets): pembacaan W5
// Putaran #18 — kegagalan daftar anggaran dipertahankan di
// atas kartu lama dengan QueryError yang menamai server, tanpa
// kalimat yang mengaitkan kartu itu sebagai data terakhir.
// Spec ini mengunci penanda standar B-650 kini mengaitkannya
// (pemicu muat ulang: toggle anggaran berhasil lalu loadData
// gagal — pola probe permukaan manual-state).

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

const BUDGET_LAMA: Budget = {
  id: 'b-b668',
  name: 'Anggaran-B668',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '25.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-09-01T00:00:00Z',
  period_end: '2026-10-01T00:00:00Z',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
} as Budget;

const mockListBudgets = vi.fn();
const mockListRateLimits = vi.fn();
const mockToggleBudget = vi.fn();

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
    budgets: {
      list: () => mockListBudgets(),
      create: vi.fn(async () => ({ id: 'b-baru' })),
      reset: vi.fn(async () => ({ success: true })),
      toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
      delete: vi.fn(async () => ({})),
    },
    rateLimits: {
      list: () => mockListRateLimits(),
      create: vi.fn(async () => ({ id: 'rl-baru' })),
      delete: vi.fn(async () => ({})),
    },
    apiKeys: {
      list: vi.fn(async () => ({ items: [] })),
      listAll: vi.fn(async () => ({ items: [] })),
    },
    models: {
      list: vi.fn(async () => ({ items: [] })),
      listAll: vi.fn(async () => ({ items: [] })),
    },
  },
}));

const renderHalaman = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Budgets />
    </QueryClientProvider>,
  );

describe('Budgets — penanda data terakhir (B-668)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [BUDGET_LAMA] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    mockToggleBudget.mockResolvedValue({ success: true });
  });

  it('muat ulang gagal sesudah toggle → kartu lama tampil DAN penanda data terakhir muncul', async () => {
    renderHalaman();

    expect(await screen.findByText('Anggaran-B668')).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    // Toggle berhasil → loadData ulang → daftar anggaran gagal.
    mockListBudgets.mockRejectedValue(new Error('daftar anggaran 502'));
    fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan anggaran' }));

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getByText('Anggaran-B668')).toBeInTheDocument();
  });

  it('muat pertama gagal (tanpa data lama) → tanpa penanda data terakhir', async () => {
    mockListBudgets.mockRejectedValue(new Error('daftar anggaran 502'));
    renderHalaman();

    expect(await screen.findByText(/daftar anggaran 502/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });
});
