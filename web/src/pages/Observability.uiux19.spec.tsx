import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Observability } from './Observability';
import { ToastProvider } from '../context/ToastContext';

// Putaran Bersih UI/UX #19 — B-1051 (Lane 3 K-10): handleTestLive
// di Observability hanya berpenjaga lapis 2 (isLoading tombol).
// Spec mengunci lapis 1: klik kedua selama uji berjalan tidak
// memanggil diagnostik kedua. MERAH di basis, HIJAU sesudah
// perbaikan.

const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();
const cacheMock = vi.fn();
const diagMock = vi.fn();
const jobsMock = vi.fn();
const healthMock = vi.fn();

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
    observability: {
      series: (...a: unknown[]) => seriesMock(...a),
      breakdown: (...a: unknown[]) => breakdownMock(...a),
      summary: (...a: unknown[]) => summaryMock(...a),
      health: () => healthMock(),
    },
    system: {
      cacheStats: () => cacheMock(),
      diagnostics: () => diagMock(),
      jobs: () => jobsMock(),
      triggerJob: vi.fn(),
    },
  },
}));

const diagOk = {
  version: 'v-test',
  num_goroutine: 42,
  db_pool: { max_conns: 10, acquired_conns: 2 },
};

beforeEach(() => {
  vi.clearAllMocks();
  seriesMock.mockResolvedValue({
    points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }],
  });
  breakdownMock.mockResolvedValue({ items: [] });
  summaryMock.mockResolvedValue({
    total_requests: 10,
    error_requests: 0,
    error_rate: 0,
    total_tokens: 100,
    total_cost_usd: 0.1,
  });
  cacheMock.mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
  diagMock.mockResolvedValue(diagOk);
  jobsMock.mockResolvedValue({ items: [] });
  healthMock.mockResolvedValue({ providers: [] });
});

describe('Observability — lapis 1 Uji Langsung (B-1051)', () => {
  it('uji berjalan: klik kedua tidak memanggil diagnostik kedua', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );
    const tombol = await screen.findByRole('button', { name: /uji latensi langsung gateway/i });
    const panggilanAwal = diagMock.mock.calls.length;

    let resolve!: (v: typeof diagOk) => void;
    const promise = new Promise<typeof diagOk>((r) => {
      resolve = r;
    });
    diagMock.mockImplementation(() => promise);

    // Dua klik dalam SATU batch act (klik kedua sebelum render
    // ulang menonaktifkan tombol) — hanya lapis 1 yang menahannya.
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(diagMock.mock.calls.length).toBe(panggilanAwal + 1);
    fireEvent.click(tombol);
    expect(diagMock.mock.calls.length).toBe(panggilanAwal + 1);

    await act(async () => {
      resolve(diagOk);
    });
    await waitFor(() => {
      expect(tombol).not.toBeDisabled();
    });
  });
});
