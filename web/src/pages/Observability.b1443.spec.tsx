import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Observability } from './Observability';
import { ToastProvider } from '../context/ToastContext';

// Spek bukti Putaran #38 W-D — B-1443.
// Kartu "Server Aktif & Pool Koneksi" membaca diag.memory_allocated_mb,
// field warisan yang TIDAK pernah diterbitkan backend: DiagnosticsDTO
// (internal/admin/dto.go) hanya memuat memory.{alloc_bytes,
// total_alloc_bytes, sys_bytes, heap_alloc_bytes, heap_inuse_bytes,
// num_gc} dan tidak ada field *_mb di tingkat atas mana pun di Go.
// Akibatnya "Memory In-Use" selalu tampil "0 MB" berapa pun memori
// proses yang sebenarnya terukur. Mock di bawah memakai bentuk DTO
// backend yang SEBENARNYA (alloc_bytes = 50 MiB persis).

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

// Bentuk persis DiagnosticsDTO backend (tanpa field *_mb warisan).
const diagBackendAsli = {
  version: 'v-test-pb38',
  commit: 'abc123',
  built_at: '2026-11-18T00:00:00Z',
  uptime_seconds: 3600,
  go_version: 'go1.27.4',
  num_goroutine: 42,
  num_cpu: 4,
  memory: {
    alloc_bytes: 50 * 1024 * 1024,
    total_alloc_bytes: 100 * 1024 * 1024,
    sys_bytes: 70 * 1024 * 1024,
    heap_alloc_bytes: 50 * 1024 * 1024,
    heap_inuse_bytes: 56 * 1024 * 1024,
    num_gc: 7,
  },
  db_pool: { total_conns: 3, idle_conns: 1, acquired_conns: 2, max_conns: 10, acquire_count: 9, empty_acquire_wait: 0 },
};

beforeEach(() => {
  seriesMock.mockReset().mockResolvedValue({
    points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: '0.1', p50_latency_ms: 10, p95_latency_ms: 20 }],
  });
  breakdownMock.mockReset().mockResolvedValue({ items: [] });
  summaryMock.mockReset().mockResolvedValue({
    total_requests: 10, success_requests: 10, error_requests: 0, error_rate: 0,
    total_tokens: 100, prompt_tokens: 60, completion_tokens: 40,
    total_cost_usd: '0.1', cost_usd: '0.1', unpriced_requests: 0,
    avg_latency_ms: 12, p95_latency_ms: 20,
  });
  cacheMock.mockReset().mockResolvedValue({ enabled: true, ttl_seconds: 3600, hits: 3, misses: 1, total_entries: 5 });
  diagMock.mockReset().mockResolvedValue(diagBackendAsli);
  jobsMock.mockReset().mockResolvedValue({ items: [] });
  healthMock.mockReset().mockResolvedValue({ providers: [] });
});

describe('Observability B-1443 — Memori Terpakai dari DTO diagnostik asli', () => {
  it('B-1443: memori terukur 50 MiB (memory.alloc_bytes) tampil sebagai 50 MB, bukan 0 MB karangan', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    // Kontrol positif: bidang diagnostik lain dari DTO yang sama tampil —
    // halaman dan mock-nya hidup, yang gagal hanya jalur memorinya.
    expect(await screen.findByText('v-test-pb38')).toBeInTheDocument();
    expect(await screen.findByText('Memori Terpakai')).toBeInTheDocument();

    // Perilaku benar: nilai diturunkan dari memory.alloc_bytes backend.
    expect(screen.getByText('50 MB')).toBeInTheDocument();
    expect(screen.queryByText('0 MB')).not.toBeInTheDocument();
  });
});
