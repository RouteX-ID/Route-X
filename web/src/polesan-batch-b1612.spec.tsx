import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PanelPekerjaLatar } from './components/health/PanelPekerjaLatar';
import type { BackgroundJob } from './types';
import { labelNamaPekerjaan } from './lib/labelStatus';

// Spec pengunci Batch B-1612 (sisa Q-07): tiga nama pekerja backend
// yang terlewat dari PETA_NAMA_PEKERJAAN pada Batch Q-B —
// provider_health_checker (internal/worker/health.go),
// usage_rollup_scheduler (internal/worker/rollup.go),
// retention_cleaner (internal/worker/retention.go). Di main murni
// ketiga nama ini tampil MENTAH sebagai judul kartu Observabilitas;
// asersi-asersi di bawah MERAH oleh asersi di pohon pra-perbaikan.

const mockJobs = vi.fn();
const mockDiagnostics = vi.fn();
const mockCacheStats = vi.fn();
const mockHealth = vi.fn();

vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
  }),
}));

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      system: {
        diagnostics: () => mockDiagnostics(),
        jobs: () => mockJobs(),
        cacheStats: () => mockCacheStats(),
        triggerJob: vi.fn(),
      },
      observability: {
        health: () => mockHealth(),
      },
    },
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  mockDiagnostics.mockResolvedValue({
    version: 'v-test',
    num_goroutine: 42,
    db_pool: { max_conns: 10, acquired_conns: 2 },
  });
  mockCacheStats.mockResolvedValue({
    enabled: true,
    total_entries: 5,
    hits: 3,
    misses: 1,
    hit_ratio: 0.75,
  });
  mockHealth.mockResolvedValue({ providers: [{ status: 'healthy' }] });
  mockJobs.mockResolvedValue({ items: [] });
});

describe('B-1612 — tiga nama pekerja sisa Q-07 terpetakan', () => {
  it('labelNamaPekerjaan memetakan ketiga nama yang terlewat', () => {
    expect(labelNamaPekerjaan('provider_health_checker')).toBe('Pemeriksa Kesehatan Penyedia');
    expect(labelNamaPekerjaan('usage_rollup_scheduler')).toBe('Penjadwal Rekap Penggunaan');
    expect(labelNamaPekerjaan('retention_cleaner')).toBe('Pembersih Retensi');
  });

  it('sensus: seluruh 11 nama pekerja produksi terpetakan (tidak satu pun kembali mentah)', () => {
    // Sensus B-1612 dari sumber backend: Name() di internal/worker/*.go
    // (9 struct) + JobName JobFunc di cmd/ai-gateway/main.go (2) = 11.
    const namaProduksi = [
      'provider_health_checker',
      'usage_rollup_scheduler',
      'retention_cleaner',
      'partition_maintainer',
      'budget_period_resetter',
      'budget_announcer',
      'webhook_delivery_worker',
      'oauth_token_refresher',
      'session_cleanup',
      'response_cache_rekonsiliasi',
      'ban_expired_purge',
    ];
    for (const nama of namaProduksi) {
      expect(labelNamaPekerjaan(nama), nama).not.toBe(nama);
    }
  });

  // Refaktor UI/UX Des 2026: kartu pekerja (judul h4) menjadi BARIS
  // padat PanelPekerjaLatar di halaman Kesehatan Sistem — label
  // Indonesia kini teks utama tombol baris (bukan heading per kartu),
  // nama mentah tetap subteks mono.
  it('kartu pekerja: judul Indonesia untuk ketiga nama, nama mentah hanya subteks', async () => {
    const jobs: BackgroundJob[] = [
        {
          name: 'provider_health_checker',
          interval: 'every 5m',
          last_status: 'ok',
          last_run_at: '2026-11-21T01:00:00Z',
          last_duration_ms: 30,
        },
        {
          name: 'usage_rollup_scheduler',
          interval: 'every 1h',
          last_status: 'ok',
          last_run_at: '2026-11-21T01:00:00Z',
          last_duration_ms: 120,
        },
        {
          name: 'retention_cleaner',
          interval: 'every 1h',
          last_status: 'ok',
          last_run_at: '2026-11-21T01:00:00Z',
          last_duration_ms: 45,
        },
    ];
    render(
      <PanelPekerjaLatar jobs={jobs} memuat={false} gagal={false} sedangDipicu={new Set()} onJalankan={vi.fn()} />,
    );
    expect(
      await screen.findByRole('button', { name: /^Pemeriksa Kesehatan Penyedia/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Penjadwal Rekap Penggunaan/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Pembersih Retensi/ })).toBeInTheDocument();
    // Nama mentah TIDAK lagi menjadi label utama baris mana pun.
    expect(
      screen.queryByRole('button', { name: /^provider_health_checker/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^usage_rollup_scheduler/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^retention_cleaner/ }),
    ).not.toBeInTheDocument();
    // Nama mentah tetap tampil sebagai subteks (aturan tampil Q-07).
    expect(screen.getByText('provider_health_checker')).toBeInTheDocument();
    expect(screen.getByText('usage_rollup_scheduler')).toBeInTheDocument();
    expect(screen.getByText('retention_cleaner')).toBeInTheDocument();
  });

  it('penjaga arah sebaliknya: nama tak dikenal tetap kembali mentah (aturan kejujuran label)', () => {
    expect(labelNamaPekerjaan('pekerja_ngawur')).toBe('pekerja_ngawur');
    expect(labelNamaPekerjaan('')).toBe('');
    expect(labelNamaPekerjaan(null)).toBe('');
  });
});
