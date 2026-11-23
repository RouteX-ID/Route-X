import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget } from '../types';

// B-1441: GET /gateway/budgets dan /gateway/rate-limits menerbitkan
// next_cursor (ListEnvelope, halaman bawaan 50), tetapi tipe klien
// budgets.list()/rateLimits.list() dulu hanya {items} sehingga kursor
// gugur di lapisan tipe dan halaman Budgets tidak pernah menandai
// pemotongan kedua sumber itu — padahal banner
// PeringatanDaftarTerpotong-nya sudah ada untuk sumber lain.
// Perilaku yang dikunci: next_cursor pada salah satu daftar
// melahirkan penanda daftar tidak lengkap yang sama.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

const BUDGET1: Budget = {
  id: 'b-b1441-1',
  name: 'Anggaran B1441',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '10.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-11-01T00:00:00Z',
  period_end: '2026-12-01T00:00:00Z',
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
};

const mockBudgetsList = vi.fn();
const mockLimitsList = vi.fn();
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
    budgets: { list: () => mockBudgetsList(), create: async () => ({}), delete: async () => ({}), toggle: async () => ({}), reset: async () => ({}) },
    rateLimits: { list: () => mockLimitsList(), create: async () => ({}), delete: async () => ({}) },
    apiKeys: { listAll: async () => ({ items: [] }) },
    models: { listAll: async () => ({ items: [] }) },
  },
}));

const renderHalaman = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Budgets />
    </QueryClientProvider>,
  );

describe('B-1441 — next_cursor daftar anggaran & batas laju', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLimitsList.mockResolvedValue({ items: [] });
  });

  it('kontrol: tanpa next_cursor → tidak ada peringatan terpotong', async () => {
    mockBudgetsList.mockResolvedValue({ items: [BUDGET1] });
    renderHalaman();
    expect(await screen.findByText('Anggaran B1441')).toBeInTheDocument();
    expect(screen.queryByText(/tidak lengkap/i)).toBeNull();
  });

  it('next_cursor anggaran hadir → peringatan daftar tidak lengkap tampil', async () => {
    mockBudgetsList.mockResolvedValue({ items: [BUDGET1], next_cursor: 'kursor-halaman-2' });
    renderHalaman();
    expect(await screen.findByText('Anggaran B1441')).toBeInTheDocument();
    expect(await screen.findByText(/tidak lengkap/i)).toBeInTheDocument();
  });

  it('next_cursor batas laju hadir → peringatan daftar tidak lengkap tampil', async () => {
    mockBudgetsList.mockResolvedValue({ items: [BUDGET1] });
    mockLimitsList.mockResolvedValue({ items: [], next_cursor: 'kursor-batas-2' });
    renderHalaman();
    expect(await screen.findByText('Anggaran B1441')).toBeInTheDocument();
    expect(await screen.findByText(/tidak lengkap/i)).toBeInTheDocument();
  });
});
