import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { ToastProvider } from '../context/ToastContext';

// Spec B-226: toast hasil Uji Langsung harus diturunkan dari checklist
// FINAL yang dirender, dengan masukan SEGAR yang diambil di dalam
// uji — bukan dari state cache/jobs hasil muatan terakhir dan bukan
// hanya dari syarat "DB ok + tak ada provider unhealthy".
// Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke halaman
// Kesehatan Sistem — spec ini kini merender pages/SystemHealth dengan
// stub API lengkap halaman itu (overview, pemutus, penyedia, aturan,
// model); asersi perilakunya tidak berubah.

const diagMock = vi.fn();
const jobsMock = vi.fn();
const cacheMock = vi.fn();
const healthMock = vi.fn();
const breakersMock = vi.fn();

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
        list: () => breakersMock(),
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
  breakersMock.mockReset().mockResolvedValue({ items: [] });
});

function renderSection() {
  return render(
    <ToastProvider>
      <SystemHealth onNavigate={vi.fn()} />
    </ToastProvider>,
  );
}

describe('SystemHealthSection — gerbang galat muat (B-413)', () => {
  it('jobs GAGAL saja (diagnostik sehat) → QueryError tampil menamai sumber, klaim "tidak ada worker" diganti teks netral', async () => {
    jobsMock.mockRejectedValue(new Error('jobs putus'));
    renderSection();

    expect(await screen.findByText(/daftar worker gagal dimuat/)).toBeInTheDocument();
    expect(screen.getByText('Daftar worker latar belakang belum dapat dimuat.')).toBeInTheDocument();
    expect(
      screen.queryByText('Tidak ada worker latar belakang yang terdaftar atau sedang berjalan.'),
    ).not.toBeInTheDocument();
  });

  it('kedua sumber sehat dan jobs kosong → klaim tidak ada worker tetap sah', async () => {
    jobsMock.mockResolvedValue({ items: [] });
    renderSection();

    expect(
      await screen.findByText('Tidak ada worker latar belakang yang terdaftar atau sedang berjalan.'),
    ).toBeInTheDocument();
  });
});

describe('SystemHealthSection — Uji Langsung (B-226)', () => {
  it('worker yang BARU gagal (hanya terlihat dari pengambilan segar) → checklist DEGRADED + toast peringatan, BUKAN "Semua sistem nominal"', async () => {
    // Muatan awal: belum ada worker terdaftar. Pada pengambilan segar
    // di dalam uji, satu worker berstatus failed muncul.
    jobsMock
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({
        items: [
          { name: 'sync-model', interval: '5m', last_status: 'failed', last_run_at: null, last_duration_ms: 12 },
        ],
      });
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));

    expect(await screen.findByText(/1 dari 1 worker terakhir gagal/)).toBeInTheDocument();
    expect(await screen.findByText(/Supervisor Pekerja Latar terdegradasi/)).toBeInTheDocument();
    expect(screen.queryByText(/Semua sistem nominal/)).not.toBeInTheDocument();
  });

  it('semua komponen benar-benar sehat → toast sukses tetap tampil', async () => {
    // B-613 (Fase 28): job 'ok' HARUS punya last_run_at agar
    // dihitung pernah berjalan — 'ok' + last_run_at null adalah
    // data bertentangan yang kini dinilai unknown, bukan sehat.
    jobsMock.mockResolvedValue({
      items: [
        { name: 'sync-model', interval: '5m', last_status: 'ok', last_run_at: '2026-11-07T15:00:00Z', last_duration_ms: 12 },
      ],
    });
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));

    expect(await screen.findByText(/Semua sistem nominal/)).toBeInTheDocument();
  });

  it('FE-15 (Neon ronde 1 PR #53): daftar breaker GAGAL dimuat saja → baris unknown, BUKAN sehat', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'sync-model', interval: '5m', last_status: 'ok', last_run_at: '2026-11-07T15:00:00Z', last_duration_ms: 12 },
      ],
    });
    breakersMock.mockRejectedValue(new Error('breaker tidak terjangkau'));
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));

    // Satu sumber hilang sudah cukup untuk unknown: klaim sehat
    // hanya sah bila data breaker TERSEDIA dan provider sehat.
    expect(await screen.findByText(/Data pemutus sirkuit tidak tersedia/)).toBeInTheDocument();
    expect(screen.queryByText(/Semua sistem nominal/)).not.toBeInTheDocument();
  });

  it('FE-15 (Neon ronde 1 PR #53): breaker half_open → baris degraded dengan rincian uji coba', async () => {
    jobsMock.mockResolvedValue({
      items: [
        { name: 'sync-model', interval: '5m', last_status: 'ok', last_run_at: '2026-11-07T15:00:00Z', last_duration_ms: 12 },
      ],
    });
    breakersMock.mockResolvedValue({
      items: [{ id: 'b-1', provider_id: 'prov-1', model_id: 'm-1', state: 'half_open' }],
    });
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));

    expect(await screen.findByText(/sedang uji coba \(setengah terbuka\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Semua sistem nominal/)).not.toBeInTheDocument();
  });

  it('statistik cache gagal dimuat saat uji → cache "unknown" ikut menurunkan toast (bukan sukses)', async () => {
    // B-613 (Fase 28): lihat catatan di atas — job 'ok' perlu
    // last_run_at agar supervisor dinilai sehat dan toast hanya
    // menyebut cache.
    jobsMock.mockResolvedValue({
      items: [
        { name: 'sync-model', interval: '5m', last_status: 'ok', last_run_at: '2026-11-07T15:00:00Z', last_duration_ms: 12 },
      ],
    });
    // Pengambilan segar statistik cache di dalam uji GAGAL.
    cacheMock.mockReset().mockRejectedValue(new Error('cache tidak terjangkau'));
    renderSection();

    fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));

    expect(await screen.findByText(/Statistik cache tidak tersedia/)).toBeInTheDocument();
    expect(await screen.findByText(/Mesin Cache Respons Redis terdegradasi atau tidak diketahui/)).toBeInTheDocument();
    expect(screen.queryByText(/Semua sistem nominal/)).not.toBeInTheDocument();
  });
});
