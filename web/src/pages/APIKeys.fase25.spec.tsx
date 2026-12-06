import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './Client';
import { ToastProvider } from '../context/ToastContext';
import type { APIKey } from '../types';

// B-558 (meter anggaran APIKeys): query ['budgets'] hanya
// mendestruktur `data` tanpa `isError`; saat refetch gagal
// sesudah sukses React Query menahan data terakhir dan kartu
// tetap menampilkan `$45.00 / $50.00 (90%)` + batang secara
// definitif tanpa penanda. Pada muat-awal gagal kartu kunci
// beranggaran tak terbedakan dari kartu tanpa anggaran (meter
// satu-satunya indikator anggaran di kartu). Kini gerbang
// isError budgets → meter '—' berpenanda basi per kartu +
// spanduk gagal-muat persisten di halaman (pola B-554/B-555).
//
// B-572 (teks spanduk B-558, cabang refetch): spanduk lama berbunyi
// "meter anggaran pada kartu memakai data terakhir yang berhasil
// dimuat" — padahal di cabang refetch meter justru TIDAK memakai
// data terakhir (kartu menampilkan '—' + "Data anggaran basi").
// Spanduk kini menyatakan meter tidak menampilkan angka terakhir.
// Asersi /tidak menampilkan angka terakhir/ + larangan frasa lama
// di bawah adalah pengunci B-572: keduanya GAGAL di teks lama.

const KEY_BERANGGARAN: APIKey = {
  id: 'key-1',
  name: 'Kunci Beranggaran',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const KEY_TANPA_ANGGARAN: APIKey = {
  id: 'key-2',
  name: 'Kunci Tanpa Anggaran',
  masked_key: 'sk-****5678',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const ANGGARAN_KEY_1 = {
  id: 'b-1',
  name: 'Anggaran Kunci Beranggaran',
  scope: 'api_key',
  scope_id: 'key-1',
  period: 'monthly',
  max_spend_usd: '50.00',
  spent_usd: '45.00',
  enabled: true,
  alert_threshold_pct: 80,
};

const mockKeysList = vi.fn(async () => ({ items: [KEY_BERANGGARAN, KEY_TANPA_ANGGARAN] as APIKey[] }));
const mockModelsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockBudgetsList = vi.fn(
  async (): Promise<{ items: unknown[]; terpotong?: boolean }> => ({
    items: [ANGGARAN_KEY_1] as unknown[],
  }),
);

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
  const hasil = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Client />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...hasil, queryClient };
};

describe('APIKeys — meter anggaran saat budgets gagal (B-558)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [KEY_BERANGGARAN, KEY_TANPA_ANGGARAN] });
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [ANGGARAN_KEY_1] });
  });

  it('budgets sukses → meter definitif tampil, tanpa spanduk gagal-muat', async () => {
    renderHalaman();

    expect(await screen.findByText(/\$45\.00 \/ \$50\.00 \(90%\)/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Hanya kartu beranggaran yang punya meter; kartu tanpa anggaran tetap tanpa meter.
    expect(screen.getAllByText(/Anggaran Bulanan/)).toHaveLength(1);
  });

  it('refetch budgets gagal sesudah sukses → meter menjadi "—" berpenanda basi, bukan angka basi definitif', async () => {
    renderHalaman();

    expect(await screen.findByText(/\$45\.00 \/ \$50\.00 \(90%\)/)).toBeInTheDocument();

    // Jalur nyata halaman gabungan: tombol Segarkan memuat ulang
    // semua sumber (Konsolidasi Client — invalidasi React Query
    // digantikan pemuatan ulang loadData).
    mockBudgetsList.mockRejectedValue(new Error('anggaran meledak'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan daftar kunci/i }));

    expect(await screen.findByText(/Data anggaran basi/)).toBeInTheDocument();
    expect(screen.queryByText(/\$45\.00 \/ \$50\.00 \(90%\)/)).not.toBeInTheDocument();
    // Spanduk gagal-muat persisten ikut tampil di halaman.
    expect(await screen.findByRole('alert')).toHaveTextContent(/Anggaran gagal dimuat/);
    // B-572: spanduk tidak boleh mengklaim meter memakai data
    // terakhir — di cabang refetch ini meter justru menampilkan '—'.
    expect(screen.getByRole('alert')).toHaveTextContent(/tidak menampilkan angka terakhir/);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/memakai data terakhir/);
    // Label meter tetap ada (kartu beranggaran tetap terbedakan),
    // tetapi angkanya penanda netral '—', bukan angka basi.
    expect(screen.getAllByText(/Anggaran Bulanan/)).toHaveLength(1);
    expect(screen.getByRole('progressbar', { name: /belum terukur/ })).toBeInTheDocument();
  });

  it('muat-awal budgets gagal → spanduk gagal-muat persisten tampil, meter tidak tampil sama sekali', async () => {
    mockBudgetsList.mockRejectedValue(new Error('anggaran meledak'));
    renderHalaman();

    expect(await screen.findByText('Kunci Beranggaran')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Anggaran gagal dimuat/);
    // B-572: teks spanduk yang sama harus akurat juga di cabang
    // muat-awal — meter tidak menampilkan angka terakhir.
    expect(screen.getByRole('alert')).toHaveTextContent(/tidak menampilkan angka terakhir/);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/memakai data terakhir/);
    expect(screen.queryByText(/\$45\.00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Anggaran Bulanan/)).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('FE-38 ronde 3: budgets terpotong → penanda daftar tidak lengkap tampil', async () => {
    mockBudgetsList.mockResolvedValueOnce({ items: [ANGGARAN_KEY_1], terpotong: true });
    renderHalaman();

    expect(await screen.findByText('Kunci Beranggaran')).toBeInTheDocument();
    expect(
      screen.getByText(/Daftar anggaran \(meter kartu kunci\) mungkin tidak lengkap/),
    ).toBeInTheDocument();
  });
});

// B-1002 (Putaran Bersih UI/UX #17, Lane 5 K-02): pencarian kunci
// API wajib mengumumkan jumlah hasil lewat pengumum sr-only
// role="status" + aria-live="polite" (pola B-970 di Requests).
describe('APIKeys — pengumum live hasil pencarian kunci (B-1002)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [KEY_BERANGGARAN, KEY_TANPA_ANGGARAN] });
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [ANGGARAN_KEY_1] });
  });

  it('pengumum menyebut jumlah kunci tampil dan berubah mengikuti pencarian', async () => {
    renderHalaman();

    const pengumum = await screen.findByText('2 kunci API ditampilkan.');
    expect(pengumum).toHaveAttribute('role', 'status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
    expect(pengumum).toHaveClass('sr-only');

    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Cari kunci API berdasarkan nama atau awalan kunci' }),
      { target: { value: 'Beranggaran' } },
    );
    expect(await screen.findByText('1 kunci API ditampilkan.')).toBeInTheDocument();

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Cari kunci API berdasarkan nama atau awalan kunci' }),
      { target: { value: 'tidak-ada-yang-cocok' } },
    );
    expect(await screen.findByText('0 kunci API ditampilkan.')).toBeInTheDocument();
    expect(screen.getByText(/Tidak ada kunci API yang cocok/)).toBeInTheDocument();
  });

  it('muatan kunci gagal: pengumum menyatakan gagal, bukan hitungan definitif (pola B-555)', async () => {
    mockKeysList.mockRejectedValue(new Error('daftar kunci meledak'));
    renderHalaman();
    const pengumum = await screen.findByText('Daftar kunci API gagal dimuat.');
    expect(pengumum).toHaveAttribute('role', 'status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
  });
});
