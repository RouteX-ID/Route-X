import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { ToastProvider } from '../context/ToastContext';

// FASE 31 — B-668 (permukaan grid jobs SystemHealthSection):
// probe W5 Putaran #18 — muat ulang jobs gagal sesudah sukses
// pertama: QueryError persisten menamai sumber tampil dan kartu
// job lama tetap definitif (badge OK, "4321 ms"), tetapi kalimat
// "data terakhir" ABSEN. Spec ini mengunci penanda standar B-650
// kini mengaitkan grid itu.
// Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke halaman
// Kesehatan Sistem — spec ini kini merender pages/SystemHealth dengan
// stub API lengkap halaman itu (overview, pemutus, penyedia, aturan,
// model); asersi perilakunya tidak berubah.

const diagMock = vi.fn();
const jobsMock = vi.fn();
const cacheMock = vi.fn();
const healthMock = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      system: {
        diagnostics: () => diagMock(),
        jobs: () => jobsMock(),
        cacheStats: () => cacheMock(),
        overview: () => Promise.resolve(null),
        triggerJob: vi.fn(),
      },
      observability: {
        health: () => healthMock(),
      },
      breakers: {
        list: () => Promise.resolve({ items: [] }),
        reset: vi.fn(),
      },
      providers: { listAll: () => Promise.resolve({ items: [] }) },
      routing: { listAll: () => Promise.resolve({ items: [] }) },
      models: { listAll: () => Promise.resolve({ items: [] }) },
    },
  };
});

const diagOk = {
  version: 'v-test',
  num_goroutine: 42,
  db_pool: { max_conns: 10, acquired_conns: 2 },
};

const JOB_LAMA = {
  name: 'billing-rollup-b668',
  interval: '1h',
  last_status: 'ok',
  last_run_at: '2026-11-08T10:00:00Z',
  last_duration_ms: 4321,
};

beforeEach(() => {
  diagMock.mockReset().mockResolvedValue(diagOk);
  jobsMock.mockReset().mockResolvedValue({ items: [JOB_LAMA] });
  cacheMock
    .mockReset()
    .mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1, hit_ratio: 0.75 });
  healthMock.mockReset().mockResolvedValue({ providers: [{ status: 'healthy' }] });
});

function renderSection() {
  return render(
    <ToastProvider>
      <SystemHealth onNavigate={vi.fn()} />
    </ToastProvider>,
  );
}

describe('SystemHealthSection — penanda data terakhir grid jobs (B-668)', () => {
  it('muat ulang jobs gagal → kartu lama tampil DAN penanda data terakhir muncul', async () => {
    renderSection();

    // Muat pertama sukses: kartu job tampil, tanpa penanda.
    expect(await screen.findByText('billing-rollup-b668')).toBeInTheDocument();
    expect(screen.getByText('4321 ms')).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    // Muat ulang gagal (diagnostics tetap sehat).
    jobsMock.mockRejectedValue(new Error('worker endpoint 503'));
    fireEvent.click(screen.getByTitle('Muat ulang data kesehatan sistem'));

    // QueryError persisten menamai sumber + penanda data terakhir.
    expect(await screen.findByText(/daftar worker gagal dimuat/)).toBeInTheDocument();
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    // Kartu lama tetap tampil (kini terait sebagai data terakhir).
    expect(screen.getByText('billing-rollup-b668')).toBeInTheDocument();
    expect(screen.getByText('4321 ms')).toBeInTheDocument();
  });

  it('muat pertama jobs gagal (tanpa data lama) → tanpa penanda data terakhir', async () => {
    jobsMock.mockRejectedValue(new Error('worker endpoint 503'));
    renderSection();

    expect(await screen.findByText(/daftar worker gagal dimuat/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });
});
