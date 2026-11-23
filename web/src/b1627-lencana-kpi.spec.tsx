import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Observability } from './pages/Observability';
import { ToastProvider } from './context/ToastContext';

// Spec pengunci B-1627: lencana status (Terdegradasi/Nominal) di sel
// Tingkat Kesalahan strip KPI Observabilitas meluber keluar panel di
// ponsel — baris nilai `flex items-center gap-2` TANPA flex-wrap:
// nilai text-2xl "75.00%" (±89px) + lencana "Terdegradasi" (±93px) +
// gap melebihi lebar dalam sel pada 390 (±139px), lencana terdorong
// menembus tepi panel (bukti: tangkapan layar Arpay dari preview).
// Baris nilai wajib membawa `flex-wrap` agar lencana membungkus ke
// baris berikut di ponsel dan tetap sebaris di desktop.
// Di main murni spec ini MERAH oleh asersi flex-wrap.

const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();
const cacheMock = vi.fn();
const diagMock = vi.fn();
const jobsMock = vi.fn();
const healthMock = vi.fn();

vi.mock('./api/client', () => ({
  // Stub setia ekspor runtime api/client (pola Observability.fase28).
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

beforeEach(() => {
  seriesMock
    .mockReset()
    .mockResolvedValue({ points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 12, errors: 9, tokens: 158, cost_usd: 0 }] });
  breakdownMock.mockReset().mockResolvedValue({ items: [] });
  summaryMock.mockReset();
  cacheMock.mockReset().mockResolvedValue({ enabled: true, total_entries: 0, hits: 0, misses: 0 });
  diagMock.mockReset().mockResolvedValue({ version: 'v-test', num_goroutine: 42, db_pool: { max_conns: 10, acquired_conns: 2 } });
  jobsMock.mockReset().mockResolvedValue({ items: [] });
  healthMock.mockReset().mockResolvedValue({ providers: [] });
});

function renderPage() {
  return render(
    <ToastProvider>
      <Observability />
    </ToastProvider>,
  );
}

describe('B-1627 — lencana status sel Tingkat Kesalahan tidak meluber di ponsel', () => {
  it('cabang Terdegradasi (errorRate > 5): baris nilai flex-wrap, lencana ter-render utuh', async () => {
    summaryMock.mockResolvedValue({
      total_requests: 12,
      error_requests: 9,
      error_rate: 75,
      total_tokens: 158,
      total_cost_usd: 0,
    });
    renderPage();

    const nilai = await screen.findByText('75.00%');
    const lencana = screen.getByText('Terdegradasi');
    // Lencana dan nilai berbagi baris yang sama; baris itu wajib bisa
    // membungkus agar lencana tidak terdorong keluar sel di ponsel.
    expect(lencana.parentElement).toBe(nilai.parentElement);
    expect(lencana.parentElement!.classList.contains('flex')).toBe(true);
    expect(lencana.parentElement!.classList.contains('flex-wrap')).toBe(true);
    // Lencana ter-render utuh (tidak truncate/terpotong teksnya).
    expect(lencana.textContent).toBe('Terdegradasi');
  });

  it('cabang Nominal (errorRate <= 5): baris nilai flex-wrap, lencana ter-render utuh', async () => {
    summaryMock.mockResolvedValue({
      total_requests: 200,
      error_requests: 5,
      error_rate: 2.5,
      total_tokens: 900,
      total_cost_usd: 0.1,
    });
    renderPage();

    const nilai = await screen.findByText('2.50%');
    const lencana = screen.getByText('Nominal');
    expect(lencana.parentElement).toBe(nilai.parentElement);
    expect(lencana.parentElement!.classList.contains('flex')).toBe(true);
    expect(lencana.parentElement!.classList.contains('flex-wrap')).toBe(true);
    expect(lencana.textContent).toBe('Nominal');
  });
});
