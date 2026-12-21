import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { ToastProvider } from '../context/ToastContext';

// FASE 36 — B-719 (W4-K8, Putaran Bersih #23): sensus gerbang
// aksi panel SystemHealthSection — "Jalankan Sekarang"
// (triggerJob) tetap menembak saat jobs basi, kontras dengan
// Reset breaker tetangganya yang sudah tergerbang pada panel
// yang sama. Fase 36: tombol NONAKTIF dan handler menolak di
// lapis kedua selama jobsGagal && jobs tampil.
// Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke halaman
// Kesehatan Sistem — spec ini kini merender pages/SystemHealth dengan
// stub API lengkap halaman itu (overview, pemutus, penyedia, aturan,
// model); asersi perilakunya tidak berubah. Tombol per pekerja kini
// "Jalankan" ringkas di baris padat, bernama aksesibel per pekerja.

const diagMock = vi.fn();
const jobsMock = vi.fn();
const cacheMock = vi.fn();
const healthMock = vi.fn();
const triggerMock = vi.fn();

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
        triggerJob: (name: string) => triggerMock(name),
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
  name: 'billing-rollup-b719',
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
  triggerMock.mockReset().mockResolvedValue({ status: 'triggered' });
});

function renderSection() {
  return render(
    <ToastProvider>
      <SystemHealth onNavigate={vi.fn()} />
    </ToastProvider>,
  );
}

describe('SystemHealthSection — gerbang Jalankan Sekarang atas jobs basi (B-719)', () => {
  it('jobs segar → Jalankan Sekarang aktif', async () => {
    renderSection();
    expect(await screen.findByText('billing-rollup-b719')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jalankan billing-rollup-b719 sekarang' })).not.toBeDisabled();
  });

  it('muat ulang jobs gagal → Jalankan Sekarang TERKUNCI dan triggerJob tidak terkirim', async () => {
    renderSection();
    expect(await screen.findByText('billing-rollup-b719')).toBeInTheDocument();

    jobsMock.mockRejectedValue(new Error('worker endpoint 503'));
    fireEvent.click(screen.getByTitle('Muat ulang data kesehatan sistem'));
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();

    const jalankan = screen.getByRole('button', { name: 'Jalankan billing-rollup-b719 sekarang' });
    expect(jalankan).toBeDisabled();
    fireEvent.click(jalankan);
    expect(triggerMock).not.toHaveBeenCalled();
  });
});
