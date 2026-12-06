import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './Client';
import { ToastProvider } from '../context/ToastContext';
import type { APIKey } from '../types';

// B-555 (toolbar APIKeys): hitungan "Menampilkan X dari Y kunci"
// berada DI LUAR cabang galat daftar — saat refetch gagal daftar
// bertukar ke QueryError tetapi toolbar tetap mengutip hitungan
// data basi secara definitif. Kini pada keadaan galat hitungan
// tampil sebagai penanda netral '—' (pola chip B-518).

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
    cli: { detected: vi.fn(async () => ({ tools: [] })) },
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
    apiKeys: {
      listAll: () => mockKeysList(),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => ({})),
    },
    models: {
      listAll: () => mockModelsList(),
    },
    budgets: {
      list: () => mockBudgetsList(),
      listAll: () => mockBudgetsList(),
    },
  },
}));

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

describe('APIKeys — toolbar saat refetch gagal (B-555)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [KEY] });
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [] });
  });

  it('refetch gagal → hitungan toolbar menjadi "—", bukan angka basi definitif', async () => {
    renderHalaman();

    const kolomCari = await screen.findByPlaceholderText(/Cari kunci API/);
    const toolbar = kolomCari.closest('div')?.parentElement as HTMLElement;
    expect(toolbar.textContent).toContain('Menampilkan');
    expect(toolbar.textContent).toContain('dari');
    expect(toolbar.textContent).not.toContain('—');

    mockKeysList.mockRejectedValue(new Error('daftar kunci meledak'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan daftar kunci/i }));

    expect(await screen.findByText(/daftar kunci meledak/)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(toolbar).getAllByText('—')).toHaveLength(2);
    });
  });
});

// B-1690: tombol primer header "Buat Kunci API" disembunyikan saat
// daftar kosong & tidak galat (CTA EmptyState "Buat Kunci API
// Pertama" menjadi satu-satunya CTA primer, pola B-1665), dan tampil
// lagi saat ada kunci atau saat muat gagal.
describe('APIKeys — CTA header saat daftar kosong (B-1690)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [] });
  });

  it('daftar kosong tanpa galat → tombol header tersembunyi, CTA EmptyState tampil', async () => {
    mockKeysList.mockResolvedValue({ items: [] });
    renderHalaman();

    expect(
      await screen.findByRole('button', { name: 'Buat Kunci API Pertama' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Buat Kunci API' }),
    ).not.toBeInTheDocument();
  });

  it('daftar terisi → tombol header "Buat Kunci API" tampil', async () => {
    mockKeysList.mockResolvedValue({ items: [KEY] });
    renderHalaman();

    expect(
      await screen.findByRole('button', { name: 'Buat Kunci API' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Buat Kunci API Pertama' }),
    ).not.toBeInTheDocument();
  });

  it('muat gagal → tombol header "Buat Kunci API" tampil lagi', async () => {
    mockKeysList.mockRejectedValue(new Error('daftar kunci meledak'));
    renderHalaman();

    expect(
      await screen.findByRole('button', { name: 'Buat Kunci API' }),
    ).toBeInTheDocument();
  });
});
