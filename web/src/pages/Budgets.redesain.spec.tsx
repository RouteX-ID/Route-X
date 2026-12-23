import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';

// Spec pengunci W2-10 (Tahap Redesain): gagal muat + daftar kosong
// TIDAK boleh jatuh ke grid kosong tanpa penanda — cabang eksplisit
// per tab menyatakan daftar belum dapat dimuat (pola B-410 Requests),
// terpisah dari keadaan kosong yang sah ("Belum Ada Anggaran…").

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: vi.fn().mockResolvedValue(true) })) };
});

const mockListBudgets = vi.fn();
const mockListRateLimits = vi.fn();
const mockListApiKeys = vi.fn();
const mockListModels = vi.fn();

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
        create: vi.fn(),
        reset: vi.fn(),
        toggle: vi.fn(),
        delete: vi.fn(),
      },
      rateLimits: {
        list: () => mockListRateLimits(),
        create: vi.fn(),
        delete: vi.fn(),
      },
      apiKeys: {
        list: () => mockListApiKeys(),
        listAll: () => mockListApiKeys(),
      },
      models: {
        list: () => mockListModels(),
        listAll: () => mockListModels(),
      },
    },
  };
});

const renderBudgets = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Budgets />
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mockListApiKeys.mockResolvedValue({ items: [] });
  mockListModels.mockResolvedValue({ items: [] });
});

describe('Budgets — gagal muat + kosong (W2-10)', () => {
  it('tab anggaran: sumber gagal + daftar kosong → penanda belum dapat dimuat, bukan grid/keadaan kosong', async () => {
    mockListBudgets.mockRejectedValue(new Error('anggaran tidak terjangkau'));
    mockListRateLimits.mockResolvedValue({ items: [] });
    renderBudgets();

    expect(await screen.findByTestId('budgets-error-state')).toBeInTheDocument();
    expect(screen.getByText('Daftar anggaran belum dapat dimuat')).toBeInTheDocument();
    expect(screen.queryByTestId('budgets-grid')).not.toBeInTheDocument();
    expect(screen.queryByTestId('budgets-empty-state')).not.toBeInTheDocument();
  });

  it('tab limits: sumber limits gagal + daftar kosong → penanda yang sama di tab limits', async () => {
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockRejectedValue(new Error('limits tidak terjangkau'));
    renderBudgets();

    fireEvent.click(await screen.findByRole('tab', { name: /Batas Laju Trafik/ }));

    expect(await screen.findByTestId('limits-error-state')).toBeInTheDocument();
    expect(screen.getByText('Daftar batas laju belum dapat dimuat')).toBeInTheDocument();
    expect(screen.queryByTestId('limits-grid')).not.toBeInTheDocument();
    expect(screen.queryByTestId('limits-empty-state')).not.toBeInTheDocument();
  });

  it('kontrol: muat sukses + kosong → keadaan kosong sah tetap tampil', async () => {
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    renderBudgets();

    expect(await screen.findByTestId('budgets-empty-state')).toBeInTheDocument();
    expect(screen.queryByTestId('budgets-error-state')).not.toBeInTheDocument();
  });
});

describe('Budgets — galat per tab (FE-23)', () => {
  it('limits gagal + budgets sehat kosong → tab budgets tampil keadaan KOSONG sah, bukan galat', async () => {
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockRejectedValue(new Error('limits tidak terjangkau'));
    renderBudgets();

    expect(await screen.findByTestId('budgets-empty-state')).toBeInTheDocument();
    expect(screen.queryByTestId('budgets-error-state')).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('tab', { name: /Batas Laju Trafik/ }));
    expect(await screen.findByTestId('limits-error-state')).toBeInTheDocument();
  });

  it('budgets gagal + limits sehat kosong → tab limits tampil keadaan KOSONG sah, bukan galat', async () => {
    mockListBudgets.mockRejectedValue(new Error('anggaran tidak terjangkau'));
    mockListRateLimits.mockResolvedValue({ items: [] });
    renderBudgets();

    expect(await screen.findByTestId('budgets-error-state')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('tab', { name: /Batas Laju Trafik/ }));
    expect(await screen.findByTestId('limits-empty-state')).toBeInTheDocument();
    expect(screen.queryByTestId('limits-error-state')).not.toBeInTheDocument();
  });
});

describe('Budgets — PenandaDataTerakhir terikat tab aktif (ronde 1 Neon PR #71, temuan 3)', () => {
  const anggaranPenuh = {
    id: 'b-1',
    name: 'Anggaran Uji',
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
  };
  const limitPenuh = {
    id: 'rl-1',
    scope: 'global',
    scope_id: 'global',
    requests_per_minute: 60,
    tokens_per_minute: 100000,
    requests_per_second: 10,
    enabled: true,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  };

  it('limits BASI (daftar lama tampil + galat muat ulang) → penanda TIDAK di tab budgets, tampil di tab limits', async () => {
    mockListBudgets.mockResolvedValue({ items: [anggaranPenuh] });
    mockListRateLimits.mockResolvedValue({ items: [limitPenuh] });
    renderBudgets();

    await screen.findByText('Anggaran Uji');
    // Picu muat ulang saat sumber limits gagal: toggle anggaran
    // memanggil loadData; daftar limits lama bertahan (basi).
    mockListRateLimits.mockRejectedValue(new Error('limits tidak terjangkau'));
    fireEvent.click(await screen.findByRole('switch', { name: /^Nonaktifkan anggaran/ }));
    await waitFor(() => expect(mockListRateLimits).toHaveBeenCalledTimes(2));

    // Tahap 4: galat tampil di tab pemilik sumbernya saja. Tab budgets
    // segar: galat limits maupun penanda tidak boleh tampil di atasnya.
    expect(screen.queryByText(/limits tidak terjangkau/)).not.toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('tab', { name: /Batas Laju Trafik/ }));
    // Daftar limits lama masih tampil + galat → penanda wajib ada.
    expect(await screen.findByText(/limits tidak terjangkau/)).toBeInTheDocument();
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
  });

  it('budgets BASI (daftar lama tampil + galat muat ulang) → penanda tampil di tab budgets, TIDAK di tab limits', async () => {
    mockListBudgets.mockResolvedValue({ items: [anggaranPenuh] });
    mockListRateLimits.mockResolvedValue({ items: [limitPenuh] });
    renderBudgets();

    await screen.findByText('Anggaran Uji');
    mockListBudgets.mockRejectedValue(new Error('anggaran tidak terjangkau'));
    fireEvent.click(await screen.findByRole('switch', { name: /^Nonaktifkan anggaran/ }));
    await screen.findByText(/anggaran tidak terjangkau/);

    // Tab budgets basi: penanda wajib tampil di atas daftar lama.
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('tab', { name: /Batas Laju Trafik/ }));
    // Tab limits segar: penanda tidak boleh bocor ke sini.
    await waitFor(() => {
      expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
    });
  });
});
