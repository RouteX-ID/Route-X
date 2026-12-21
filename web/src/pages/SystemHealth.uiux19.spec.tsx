import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { ToastProvider } from '../context/ToastContext';

// Putaran Bersih UI/UX #19 — B-1051 (Lane 3 K-10): keluarga tombol
// uji/picu yang hanya berpenjaga lapis 2. Di berkas ini:
// handleRunLiveTest & handleTriggerJob (picu worker latar NYATA)
// tanpa penjaga lapis 1. Spec mengunci guard handler untuk
// keduanya. MERAH di basis, HIJAU sesudah perbaikan.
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
        triggerJob: (...a: unknown[]) => triggerMock(...a),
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

const JOB = {
  name: 'sync-model',
  interval: '5m',
  last_status: 'success',
  last_run_at: '2026-11-13T00:00:00Z',
  last_duration_ms: 12,
};

beforeEach(() => {
  vi.clearAllMocks();
  diagMock.mockResolvedValue(diagOk);
  jobsMock.mockResolvedValue({ items: [JOB] });
  cacheMock.mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1, hit_ratio: 0.75 });
  healthMock.mockResolvedValue({ providers: [{ status: 'healthy' }] });
  triggerMock.mockResolvedValue({ message: 'Worker dipicu' });
});

function renderSection() {
  return render(
    <ToastProvider>
      <SystemHealth onNavigate={vi.fn()} />
    </ToastProvider>,
  );
}

describe('SystemHealthSection — lapis 1 uji langsung & picu worker (B-1051)', () => {
  it('uji langsung berjalan: klik kedua tidak mengambil diagnostik segar kedua', async () => {
    renderSection();
    const tombol = await screen.findByRole('button', { name: /uji langsung gateway/i });
    // Muatan awal selesai: diagnostik terpanggil tepat sekali.
    await waitFor(() => {
      expect(diagMock).toHaveBeenCalledTimes(1);
    });

    let resolve!: (v: typeof diagOk) => void;
    const promise = new Promise<typeof diagOk>((r) => {
      resolve = r;
    });
    diagMock.mockImplementation(() => promise);

    // Dua klik dalam SATU batch act: klik kedua tiba sebelum render
    // ulang menonaktifkan tombol — hanya lapis 1 (ref sinkron) yang
    // menahannya.
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(diagMock).toHaveBeenCalledTimes(2);
    fireEvent.click(tombol);
    expect(diagMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolve(diagOk);
    });
  });

  it('picu worker berjalan: klik kedua pada worker yang sama tidak memicu kedua', async () => {
    renderSection();
    const tombol = await screen.findByRole('button', { name: 'Jalankan sync-model sekarang' });

    let resolve!: (v: { message: string }) => void;
    const promise = new Promise<{ message: string }>((r) => {
      resolve = r;
    });
    triggerMock.mockImplementation(() => promise);

    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(triggerMock).toHaveBeenCalledTimes(1);
    expect(triggerMock).toHaveBeenCalledWith('sync-model');
    fireEvent.click(tombol);
    expect(triggerMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve({ message: 'Worker dipicu' });
    });
  });
});
