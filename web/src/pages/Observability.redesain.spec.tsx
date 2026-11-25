import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Observability } from './Observability';
import { ToastProvider } from '../context/ToastContext';

// Spec pengunci Tahap Redesain untuk Observability:
// - W2-09: grafik role="img" + aria-label metrik/rentang/terakhir/puncak.
// - W2-17: batang komposisi bersemantik progressbar.

vi.mock('recharts', async () => {
  const original = await vi.importActual<Record<string, unknown>>('recharts');
  return {
    ...original,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-container" style={{ width: 800, height: 400 }}>
        {children}
      </div>
    ),
  };
});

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

beforeEach(() => {
  seriesMock.mockReset().mockResolvedValue({
    points: [
      { timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: '0.1', p50_latency_ms: 10, p95_latency_ms: 20 },
      { timestamp: '2026-11-06T01:00:00Z', requests: 30, errors: 1, tokens: 300, cost_usd: '0.3', p50_latency_ms: 12, p95_latency_ms: 25 },
    ],
  });
  breakdownMock.mockReset().mockResolvedValue({
    items: [{ id: 'prov-1', name: 'penyedia-uji', requests: 40, tokens: 400, cost_usd: '0.4', percentage: 40 }],
  });
  summaryMock
    .mockReset()
    .mockResolvedValue({ total_requests: 40, error_requests: 1, error_rate: 2.5, total_tokens: 400, total_cost_usd: '0.4' });
  cacheMock.mockReset().mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
  diagMock.mockReset().mockResolvedValue({ version: 'v-test', num_goroutine: 42, db_pool: { max_conns: 10, acquired_conns: 2 } });
  jobsMock.mockReset().mockResolvedValue({ items: [] });
  healthMock.mockReset().mockResolvedValue({ providers: [] });
});

describe('Observability — aksesibilitas grafik & batang (W2-09/W2-17)', () => {
  it('grafik dibungkus role="img" berlabel metrik + rentang + terakhir + puncak', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    const grafik = await screen.findByRole('img', { name: /Grafik Permintaan rentang 24 Jam/ });
    expect(grafik.getAttribute('aria-label')).toContain('nilai terakhir 30');
    expect(grafik.getAttribute('aria-label')).toContain('puncak 30');
  });

  it('B-1666: klik tombol "30 Hari" meneruskan kunci mentah 30d ke API + judul KPI berlabel Indonesia', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Rentang waktu 30 Hari' }));
    await waitFor(() => {
      expect(seriesMock).toHaveBeenCalledWith(expect.anything(), '30d');
    });
    expect(await screen.findByText(/Laju & Jumlah Permintaan \(30 Hari\)/)).toBeInTheDocument();
  });

  it('batang komposisi memakai role progressbar dengan pangsa terukur', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    const bar = await screen.findByRole('progressbar', { name: /Pangsa lalu lintas penyedia-uji/ });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '40');
  });
});
