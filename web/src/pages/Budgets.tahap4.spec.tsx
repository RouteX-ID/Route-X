import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget } from '../types';

// Tahap 4 refaktor UI/UX (grup Akses): perilaku baru halaman Anggaran
// & Batas Laju — strip KPI, persen jujur di atas 100%, pending per ID,
// urutan muatan, dan tab yang ikut alamat.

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

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      budgets: {
        listAll: () => mockListBudgets(),
        create: vi.fn(async () => ({})),
        reset: vi.fn(async () => ({})),
        toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
        delete: vi.fn(async () => ({})),
      },
      rateLimits: {
        list: vi.fn(async () => ({
          items: [{ id: 'rl-1', scope: 'global', scope_id: 'global', requests_per_minute: 60, enabled: true }],
        })),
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
  };
});

const renderBudgets = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>,
  );

const sel = (testId: string, label: string) => {
  const strip = screen.getByTestId(testId);
  return within(strip).getByText(label).parentElement as HTMLElement;
};

describe('Budgets — tahap 4 Akses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [BUDGET] });
    mockToggleBudget.mockResolvedValue({});
  });

  it('strip KPI: ambang dan terlampaui hanya menghitung anggaran aktif', async () => {
    mockListBudgets.mockResolvedValue({
      items: [
        BUDGET,
        { ...BUDGET, id: 'b-2', name: 'Dekat Batas', spent_usd: '85.00' },
        { ...BUDGET, id: 'b-3', name: 'Lewat Batas', spent_usd: '250.00' },
        { ...BUDGET, id: 'b-4', name: 'Mati', spent_usd: '300.00', enabled: false },
      ],
    });
    renderBudgets(<Budgets />);
    await screen.findByText('Lewat Batas');
    expect(sel('ringkasan-anggaran', 'Total anggaran')).toHaveTextContent('4');
    expect(sel('ringkasan-anggaran', 'Anggaran aktif')).toHaveTextContent('3');
    expect(sel('ringkasan-anggaran', 'Mencapai ambang')).toHaveTextContent('1');
    expect(sel('ringkasan-anggaran', 'Terlampaui')).toHaveTextContent('1');
    // Persen teks jujur (250%), batang tetap berhenti di 100.
    expect(screen.getByText('250%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: /Lewat Batas/ })).toHaveAttribute('aria-valuenow', '100');
  });

  it('muat gagal tanpa data: KPI "—", bukan 0', async () => {
    mockListBudgets.mockRejectedValue(new Error('anggaran 502'));
    renderBudgets(<Budgets />);
    await screen.findByText(/anggaran 502/);
    expect(sel('ringkasan-anggaran', 'Total anggaran')).toHaveTextContent('—');
  });

  it('pending per ID: selesainya sakelar A tidak membebaskan sakelar B', async () => {
    mockListBudgets.mockResolvedValue({ items: [BUDGET, { ...BUDGET, id: 'b-2', name: 'Anggaran B' }] });
    const selesai: Record<string, () => void> = {};
    mockToggleBudget.mockImplementation(
      (id: string) => new Promise((r) => { selesai[id] = () => r({}); }),
    );
    renderBudgets(<Budgets />);
    const a = await screen.findByRole('switch', { name: 'Nonaktifkan anggaran Budget Tim Internal' });
    const b = screen.getByRole('switch', { name: 'Nonaktifkan anggaran Anggaran B' });
    fireEvent.click(a);
    fireEvent.click(b);
    await waitFor(() => expect(mockToggleBudget).toHaveBeenCalledTimes(2));
    await act(async () => { selesai['b-1'](); });
    await waitFor(() => expect(a).not.toBeDisabled());
    expect(b).toBeDisabled();
    await act(async () => { selesai['b-2'](); });
    await waitFor(() => expect(b).not.toBeDisabled());
  });

  it('muatan lama yang tiba belakangan tidak menimpa muatan terbaru', async () => {
    renderBudgets(<Budgets />);
    await screen.findByText('Budget Tim Internal');
    const tunda: Array<(v: { items: Budget[] }) => void> = [];
    mockListBudgets.mockImplementation(() => new Promise((r) => { tunda.push(r); }));
    fireEvent.click(screen.getByRole('switch', { name: /^Nonaktifkan anggaran/ }));
    await waitFor(() => expect(tunda).toHaveLength(1));
    // Mutasi lain memicu muatan kedua selagi yang pertama tertunda.
    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Batas Laju' }));
    fireEvent.click(await screen.findByRole('button', { name: /60 RPM/ }));
    fireEvent.change(screen.getByLabelText(/Target Kunci API/), { target: { value: 'kunci-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Batas Laju' }));
    await waitFor(() => expect(tunda).toHaveLength(2));
    await act(async () => { tunda[1]({ items: [{ ...BUDGET, name: 'Terbaru' }] }); });
    await act(async () => { tunda[0]({ items: [{ ...BUDGET, name: 'Basi' }] }); });
    fireEvent.click(screen.getByRole('tab', { name: /Batas Anggaran/ }));
    expect(await screen.findByText('Terbaru')).toBeInTheDocument();
    expect(screen.queryByText('Basi')).not.toBeInTheDocument();
  });

  it('tab melapor ke induk (alamat) dan bisa dipindah dengan panah', async () => {
    const onTabChange = vi.fn();
    renderBudgets(<Budgets onTabChange={onTabChange} />);
    const tabAnggaran = await screen.findByRole('tab', { name: /Batas Anggaran/ });
    const tabBatas = screen.getByRole('tab', { name: /Batas Laju/ });
    expect(tabAnggaran).toHaveAttribute('tabindex', '0');
    expect(tabBatas).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(tabAnggaran, { key: 'ArrowRight' });
    expect(onTabChange).toHaveBeenCalledWith('limits');
    expect(tabBatas).toHaveAttribute('aria-selected', 'true');
    expect(tabBatas).toHaveFocus();
  });
});
