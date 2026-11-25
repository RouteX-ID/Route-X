import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { Observability } from './Observability';
import { ToastProvider } from '../context/ToastContext';

// Spec pengunci Fase 28 (halaman Observability):
// - B-615: kartu pool menampilkan "—"/"tidak tersedia" bila blok
//   db_pool absen, bukan "0 / 0" karangan.
// - B-616: rasio hit cache "—" bila totalCacheReqs === 0 (samakan
//   dengan CacheTab, B-453), bukan "0.0%".
// - B-617: sel error-rate + grafik P95/error-rate digerbang
//   total_requests > 0 — nol trafik menampilkan "—" netral, bukan
//   "0,00% Nominal" emerald + garis datar 0.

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

const titikNol = {
  timestamp: '2026-11-06T00:00:00Z',
  requests: 0,
  errors: 0,
  tokens: 0,
  cost_usd: 0,
  p95_latency_ms: 0,
};

beforeEach(() => {
  seriesMock
    .mockReset()
    .mockResolvedValue({ points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }] });
  breakdownMock.mockReset().mockResolvedValue({ items: [] });
  summaryMock
    .mockReset()
    .mockResolvedValue({ total_requests: 10, error_requests: 0, error_rate: 0, total_tokens: 100, total_cost_usd: 0.1 });
  cacheMock.mockReset().mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
  diagMock.mockReset().mockResolvedValue(diagOk);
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

function seksiPool() {
  return screen.getByLabelText('Server Aktif & Pool Koneksi');
}

describe('Observability — gerbang db_pool / rasio cache / nol-trafik (B-615, B-616, B-617)', () => {
  it('B-615: diagnostics tanpa db_pool → kartu pool "—" + "tidak tersedia", BUKAN "0 / 0"', async () => {
    diagMock.mockResolvedValue({ version: 'v-test', num_goroutine: 42 });
    renderPage();

    const pool = seksiPool();
    expect(await within(pool).findByText('—')).toBeInTheDocument();
    expect(await screen.findByText('Blok db_pool tidak tersedia dari endpoint diagnostik')).toBeInTheDocument();
    expect(screen.queryByText('0 / 0')).not.toBeInTheDocument();
    expect(screen.queryByText('Nganggur: 0')).not.toBeInTheDocument();
    expect(screen.queryByText('Terpakai: 0')).not.toBeInTheDocument();
  });

  it('B-615 kontrol: db_pool ada → "0 / 10" tampil, tanpa pesan tidak-tersedia', async () => {
    renderPage();

    expect(await within(seksiPool()).findByText('0 / 10')).toBeInTheDocument();
    expect(screen.queryByText('Blok db_pool tidak tersedia dari endpoint diagnostik')).not.toBeInTheDocument();
    // Kontrol positif label pool (susulan review otomatis PR #14):
    // label Indonesia benar-benar ter-render saat db_pool tersedia.
    expect(await within(seksiPool()).findByText('Nganggur: 0')).toBeInTheDocument();
    expect(await within(seksiPool()).findByText('Terpakai: 2')).toBeInTheDocument();
  });

  it('B-616: cache hits 0 + misses 0 → rasio "—", BUKAN "0.0%" (hitungan "0 kena" tetap tampil)', async () => {
    cacheMock.mockResolvedValue({ enabled: true, total_entries: 5, hits: 0, misses: 0 });
    renderPage();

    // B-1169 (Putaran Bersih UI/UX #23): "hits" menjadi "kena".
    expect(await screen.findByText('0 kena / 5 entri')).toBeInTheDocument();
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('B-616 kontrol: hits 3 + misses 1 → "75.0%" tampil', async () => {
    renderPage();

    expect(await screen.findByText('75.0%')).toBeInTheDocument();
  });

  it('B-617: summary total_requests 0 → sel error-rate "—" + "belum ada permintaan terukur", BUKAN "0,00% Nominal"', async () => {
    summaryMock.mockResolvedValue({
      total_requests: 0, error_requests: 0, error_rate: 0, total_tokens: 0, total_cost_usd: 0,
    });
    seriesMock.mockResolvedValue({ points: [titikNol] });
    renderPage();

    expect(await screen.findByText('belum ada permintaan terukur')).toBeInTheDocument();
    expect(screen.queryByText('0,00%')).not.toBeInTheDocument();
    expect(screen.queryByText('Nominal')).not.toBeInTheDocument();
  });

  it('B-617: nol-trafik + metrik Latensi → penanda netral, bukan grafik garis datar 0', async () => {
    summaryMock.mockResolvedValue({
      total_requests: 0, error_requests: 0, error_rate: 0, total_tokens: 0, total_cost_usd: 0,
    });
    seriesMock.mockResolvedValue({ points: [titikNol] });
    renderPage();
    await screen.findByText('belum ada permintaan terukur');

    fireEvent.click(screen.getByLabelText('Metrik Latensi'));
    expect(
      await screen.findByText('Latensi belum terukur — belum ada permintaan pada rentang ini.'),
    ).toBeInTheDocument();
  });

  it('B-617: nol-trafik + metrik Tingkat Kesalahan → penanda netral', async () => {
    summaryMock.mockResolvedValue({
      total_requests: 0, error_requests: 0, error_rate: 0, total_tokens: 0, total_cost_usd: 0,
    });
    seriesMock.mockResolvedValue({ points: [titikNol] });
    renderPage();
    await screen.findByText('belum ada permintaan terukur');

    fireEvent.click(screen.getByLabelText('Metrik Tingkat Kesalahan'));
    expect(
      await screen.findByText('Tingkat galat belum terukur — belum ada permintaan pada rentang ini.'),
    ).toBeInTheDocument();
  });

  it('B-617 kontrol: ada trafik → "0,00% Nominal" tampil dan grafik latensi tidak digerbang', async () => {
    renderPage();

    expect(await screen.findByText('0,00%')).toBeInTheDocument();
    expect(screen.getByText('Nominal')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Metrik Latensi'));
    expect(screen.queryByText(/belum terukur/)).not.toBeInTheDocument();
  });
});
