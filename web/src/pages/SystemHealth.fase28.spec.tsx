import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { ToastProvider } from '../context/ToastContext';

// Spec pengunci B-613 + B-614: butir supervisor di checklist Uji Langsung
// - B-613: job yang BELUM PERNAH berjalan (last_run_at kosong) adalah
//   `unknown` ("belum pernah berjalan"), BUKAN `healthy` — sehat hanya
//   bila ≥1 job pernah berjalan dan tidak ada yang gagal.
// - B-614: daftar jobs kosong yang SUKSES (`[]`) berarti "tidak ada
//   worker terdaftar", BUKAN "Data worker tidak tersedia" — yang
//   terakhir hanya sah bila fetch jobs gagal (daftar null).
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
      // FE-15 (issue #49): Uji Langsung kini juga memanggil
      // api.breakers.list — stub setia B-1541.
      breakers: {
        list: () => Promise.resolve({ items: [] }),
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

beforeEach(() => {
  diagMock.mockReset().mockResolvedValue(diagOk);
  jobsMock.mockReset();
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

async function klikUjiLive() {
  fireEvent.click(screen.getByText('Uji Langsung Gateway'));
}

describe('SystemHealthSection — butir supervisor Uji Langsung (B-613, B-614)', () => {
  it('B-613: 2 job belum pernah berjalan → unknown "belum pernah berjalan", lencana header BUKAN "SEMUA SISTEM OK"', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'budget-resetter', interval: '1m', last_status: '', last_duration_ms: 0, last_run_at: null },
        { name: 'oauth-refresh', interval: '5m', last_status: '', last_duration_ms: 0, last_run_at: null },
      ],
    });
    renderSection();
    await klikUjiLive();

    expect(await screen.findByText('2 worker belum pernah berjalan')).toBeInTheDocument();
    expect(screen.queryByText('2 worker pengawas aktif')).not.toBeInTheDocument();
    expect(screen.queryByText('SEMUA SISTEM OK')).not.toBeInTheDocument();
  });

  it('B-613 kontrol: ≥1 job pernah berjalan + tidak ada gagal → healthy "worker pengawas aktif" + "SEMUA SISTEM OK"', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'budget-resetter', interval: '1m', last_status: 'ok', last_duration_ms: 250, last_run_at: '2026-11-07T15:00:00Z' },
        { name: 'oauth-refresh', interval: '5m', last_status: '', last_duration_ms: 0, last_run_at: null },
      ],
    });
    renderSection();
    await klikUjiLive();

    expect(await screen.findByText('2 worker pengawas aktif')).toBeInTheDocument();
    expect(await screen.findByText('SEMUA SISTEM OK')).toBeInTheDocument();
  });

  it('B-613 kontrol: job gagal tetap degraded walau job lain pernah berjalan', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'budget-resetter', interval: '1m', last_status: 'failed', last_duration_ms: 120, last_run_at: '2026-11-07T15:00:00Z' },
        { name: 'oauth-refresh', interval: '5m', last_status: 'ok', last_duration_ms: 90, last_run_at: '2026-11-07T15:00:00Z' },
      ],
    });
    renderSection();
    await klikUjiLive();

    expect(await screen.findByText('1 dari 2 worker terakhir gagal')).toBeInTheDocument();
    expect(screen.queryByText('SEMUA SISTEM OK')).not.toBeInTheDocument();
  });

  it('B-614: jobs sukses dengan [] → "tidak ada worker terdaftar", BUKAN "Data worker tidak tersedia"', async () => {
    jobsMock.mockResolvedValue({ items: [] });
    renderSection();
    await klikUjiLive();

    expect(await screen.findByText('tidak ada worker terdaftar')).toBeInTheDocument();
    expect(screen.queryByText('Data worker tidak tersedia')).not.toBeInTheDocument();
  });

  it('B-614 kontrol negatif: fetch jobs GAGAL → "Data worker tidak tersedia" tetap tampil', async () => {
    jobsMock.mockRejectedValue(new Error('jobs putus'));
    renderSection();
    await klikUjiLive();

    expect(await screen.findByText('Data worker tidak tersedia')).toBeInTheDocument();
    expect(screen.queryByText('tidak ada worker terdaftar')).not.toBeInTheDocument();
  });
});
