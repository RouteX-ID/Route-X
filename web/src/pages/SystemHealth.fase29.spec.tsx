import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { ToastProvider } from '../context/ToastContext';

// Spec B-637 (Fase 29): uji langsung yang GAGAL — diagnostics reject pada
// uji ulang — tidak boleh membiarkan verdict hijau lama ("SEMUA SISTEM
// OK" + stempel "Uji terakhir: <jam lama>") berdiri tanpa penanda.
// Checklist diturunkan ke unknown dan penanda basi persisten tampil
// sampai uji berikutnya berhasil.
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

const jobsOk = {
  items: [
    { name: 'sync-model', interval: '5m', last_status: 'ok', last_run_at: '2026-11-07T15:00:00Z', last_duration_ms: 12 },
  ],
};

beforeEach(() => {
  diagMock.mockReset().mockResolvedValue(diagOk);
  jobsMock.mockReset().mockResolvedValue(jobsOk);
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

async function jalankanUjiLive() {
  fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));
}

describe('SystemHealthSection — uji langsung gagal (B-637)', () => {
  it('uji pertama sukses → "SEMUA SISTEM OK"; uji kedua diagnostics reject → verdict turun ke unknown + penanda basi, stempel lama tidak disajikan sebagai keadaan kini', async () => {
    renderSection();

    await jalankanUjiLive();
    expect(await screen.findByText('SEMUA SISTEM OK')).toBeInTheDocument();
    expect(screen.getByText(/Uji terakhir:/)).toBeInTheDocument();

    // Uji ulang: diagnostics reject (gateway mungkin sedang down).
    diagMock.mockRejectedValueOnce(new Error('diagnostics putus'));
    await jalankanUjiLive();

    expect(await screen.findByText(/Uji terakhir gagal/)).toBeInTheDocument();
    expect(screen.getByText(/tidak lagi menunjukkan hasil uji sebelumnya sebagai keadaan kini/)).toBeInTheDocument();
    expect(screen.queryByText('SEMUA SISTEM OK')).not.toBeInTheDocument();
    // Stempel jam lama TIDAK boleh tampil sebagai keadaan kini.
    expect(screen.queryByText(/Uji terakhir:/)).not.toBeInTheDocument();
    // Checklist diturunkan ke unknown: kelima baris berpenanda gagal.
    expect(await screen.findAllByText(/Uji langsung gagal/)).toHaveLength(5);
  });

  it('kontrol: uji pertama langsung gagal → tidak ada klaim hijau, penanda gagal tampil', async () => {
    diagMock.mockReset().mockRejectedValue(new Error('diagnostics putus'));
    renderSection();

    await jalankanUjiLive();

    expect(await screen.findByText(/Uji terakhir gagal/)).toBeInTheDocument();
    expect(screen.queryByText('SEMUA SISTEM OK')).not.toBeInTheDocument();
    expect(screen.queryByText(/Uji terakhir:/)).not.toBeInTheDocument();
  });

  it('uji gagal lalu uji berikutnya sukses → penanda gagal hilang dan verdict hijau kembali sah', async () => {
    renderSection();
    // Tunggu muatan awal selesai agar panggilan diagnostics berikutnya
    // adalah milik uji langsung.
    await screen.findByText('sync-model');
    diagMock.mockRejectedValueOnce(new Error('diagnostics putus'));
    await jalankanUjiLive();
    expect(await screen.findByText(/Uji terakhir gagal/)).toBeInTheDocument();

    diagMock.mockResolvedValue(diagOk);
    await jalankanUjiLive();
    expect(await screen.findByText('SEMUA SISTEM OK')).toBeInTheDocument();
    expect(screen.queryByText(/Uji terakhir gagal/)).not.toBeInTheDocument();
    expect(screen.getByText(/Uji terakhir:/)).toBeInTheDocument();
  });
});
