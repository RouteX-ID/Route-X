import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { bukaDetailKunci } from '../test/detail-kunci';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './Client';
import { ToastProvider } from '../context/ToastContext';
import type { APIKey } from '../types';

// B-984 (Putaran Bersih UI/UX #17, L3-K01): tombol Aktifkan/
// Nonaktifkan kunci API tanpa penjaga pending — klik ganda
// mengirim dua PUT toggle + dua toast sukses. Pembanding sehat:
// Toggle ProviderCard ber-disabled={isToggling} (pola
// togglingProviderId). Spec ini mengunci penjaga yang sama:
// selama toggle berjalan tombol nonaktif dan klik ulang tidak
// mengirim aksi kedua; sesudah selesai tombol aktif kembali.

const KEY: APIKey = {
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const mockKeysList = vi.fn(async () => ({ items: [KEY] as APIKey[] }));
const mockModelsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockBudgetsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      cli: { detected: vi.fn(async () => ({ tools: [] })) },
      observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      apiKeys: {
        listAll: () => mockKeysList(),
        getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
        setAllowed: vi.fn(async () => ({})),
        toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
      },
      models: {
        listAll: () => mockModelsList(),
      },
      budgets: {
        list: () => mockBudgetsList(),
        listAll: () => mockBudgetsList(),
      },
    },
  };
});

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Client />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

describe('APIKeys — penjaga pending toggle kunci API (B-984)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [KEY] });
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [] });
    mockToggle.mockResolvedValue({});
  });

  function tundaToggle() {
    let resolve!: (v: Record<string, never>) => void;
    const promise = new Promise<Record<string, never>>((r) => {
      resolve = r;
    });
    mockToggle.mockImplementation(() => promise);
    return { resolve };
  }

  it('selama toggle berjalan: tombol Nonaktifkan nonaktif, klik ulang tidak mengirim PUT kedua', async () => {
    const { resolve } = tundaToggle();
    renderHalaman();

    await screen.findByPlaceholderText(/Cari kunci API/);
    await bukaDetailKunci();
    const tombol = await screen.findByRole('button', {
      name: 'Nonaktifkan kunci API Kunci Uji',
    });
    fireEvent.click(tombol);
    // S-03: menonaktifkan kini meminta konfirmasi dulu — PUT belum
    // terkirim sebelum dialog disetujui; penjaga B-984 berlaku atas
    // seluruh alur (dialog + PUT), bukan hanya PUT-nya.
    expect(mockToggle).toHaveBeenCalledTimes(0);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Ya, Nonaktifkan' }),
    );
    await vi.waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    expect(mockToggle).toHaveBeenCalledWith('key-1', false);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    expect(tombol).not.toBeDisabled();
  });
});
