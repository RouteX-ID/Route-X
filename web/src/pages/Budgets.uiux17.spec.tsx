import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget } from '../types';

// B-984 (Putaran Bersih UI/UX #17, L3-K01): tombol toggle
// anggaran di BudgetCard tanpa penjaga pending — klik ganda
// mengirim dua PUT toggle + dua toast sukses. Pembanding sehat:
// Toggle ProviderCard ber-disabled={isToggling}. Spec ini
// mengunci penjaga yang sama: selama toggle berjalan tombol
// nonaktif dan klik ulang tidak mengirim aksi kedua; sesudah
// selesai tombol aktif kembali.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockConfirmModal = vi.fn();

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, error: mockToastError, confirmModal: mockConfirmModal })) };
});

const BUDGET: Budget = {
  id: 'b-1',
  name: 'Budget Tim Internal',
  scope: 'global',
  scope_id: undefined,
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
};

const mockListBudgets = vi.fn(async () => ({ items: [BUDGET] as Budget[] }));
const mockToggleBudget = vi.fn(async (_id: string, _enabled: boolean) => ({}));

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
      create: vi.fn(async () => ({})),
      reset: vi.fn(async () => ({})),
      toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
      delete: vi.fn(async () => ({})),
    },
    rateLimits: {
      list: vi.fn(async () => ({ items: [] })),
      create: vi.fn(async () => ({})),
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

const renderBudgets = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>,
  );

describe('Budgets — penjaga pending toggle anggaran (B-984)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [BUDGET] });
    mockToggleBudget.mockResolvedValue({});
  });

  it('selama toggle berjalan: tombol nonaktif, klik ulang tidak mengirim PUT kedua', async () => {
    let resolve!: (v: Record<string, never>) => void;
    const promise = new Promise<Record<string, never>>((r) => {
      resolve = r;
    });
    mockToggleBudget.mockImplementation(() => promise);
    renderBudgets(<Budgets />);

    const tombol = await screen.findByRole('button', { name: 'Nonaktifkan anggaran' });
    fireEvent.click(tombol);
    expect(mockToggleBudget).toHaveBeenCalledTimes(1);
    expect(mockToggleBudget).toHaveBeenCalledWith('b-1', false);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockToggleBudget).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    // Muat ulang sesudah toggle memasang ulang kartu (loadData
    // mengangkat isLoading) — raih tombol segar, bukan referensi
    // lama yang sudah terlepas dari DOM.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Nonaktifkan anggaran' })).not.toBeDisabled();
    });
  });
});
