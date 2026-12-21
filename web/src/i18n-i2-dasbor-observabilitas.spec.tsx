import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Dashboard } from './pages/Dashboard';
import { Observability } from './pages/Observability';
import { SystemHealth } from './pages/SystemHealth';
import { ToastProvider } from './context/ToastContext';
import { aturBahasaAktif } from './lib/bahasa/inti';

// PR-I2: satu uji render en untuk permukaan utama Dasbor +
// Observabilitas (rencana i18n §4) — bukan duplikasi suite id.
// Nilai id identik kata-per-kata dijaga suite lama yang tak diubah.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});
vi.mock('./utils/clipboard', () => ({ copyTextToClipboard: vi.fn() }));
vi.mock('recharts', async () => {
  const original = await vi.importActual<Record<string, unknown>>('recharts');
  return {
    ...original,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 800, height: 400 }}>{children}</div>
    ),
  };
});

const summary = {
  window: '24h',
  total_requests: 1250,
  success_requests: 1230,
  error_requests: 20,
  error_rate: 1.6,
  total_tokens: 450000,
  prompt_tokens: 300000,
  completion_tokens: 150000,
  total_cost_usd: '0.04500000',
  avg_latency_ms: 180,
  p95_latency_ms: 320,
  active_providers: 2,
  circuit_breakers_open: 0,
  unpriced_requests: 1,
};
const series = {
  points: [
    { timestamp: '2026-12-14T12:00:00Z', requests: 50, errors: 1, tokens: 10000, cost_usd: '0.001', p95_latency_ms: 250 },
  ],
};
const providers = {
  items: [
    {
      id: 'p1', name: 'openai-main', display_name: 'OpenAI Production', kind: 'openai',
      base_url: 'https://api.openai.com/v1', enabled: true, priority: 1, weight: 100,
      timeout_ms: 30000, max_retries: 3, consecutive_failures: 0,
      last_health_status: 'healthy', last_latency_ms: 145,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    },
  ],
};
const overview = {
  pid: 4321, os_arch: 'linux/amd64', uptime_seconds: 93600, go_version: 'go1.22.4',
  in_flight_requests: 3, process_rss_bytes: 47185920, host_ram_total_bytes: 17179869184,
  host_ram_used_bytes: 4294967296, container_ram_bytes: 62914560, go_heap_bytes: 29360128,
  go_sys_bytes: 52428800, stack_inuse_bytes: 2097152, num_gc: 18, net_total_bytes: 262144000,
  net_recv_bytes: 104857600, net_sent_bytes: 157286400, net_rate_mb_s: 2.5,
  net_recv_rate_mb_s: 1, net_sent_rate_mb_s: 1.5, egress_total_routes: 2, egress_http_count: 2,
  egress_active_mode: 'DIRECT', container_cpu_cap: 4, proxy_cpu_pct: 3.2, host_cpu_pct: 12.5,
  num_goroutine: 42,
};
const requests = {
  items: [
    {
      id: 'r1', request_id: 'r1', api_key_id: 'k1', endpoint: '/v1/chat/completions', status_code: 200, requested_model: 'gpt-4o', model_id: 'gpt-4o',
      provider_name: 'openai-main', duration_ms: 180, total_tokens: 350, prompt_tokens: 150,
      completion_tokens: 200, cost_usd: '0.0007', client_ip: '127.0.0.1', is_stream: false,
      created_at: new Date(Date.now() - 10000).toISOString(),
    },
  ],
};

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      observability: {
        summary: vi.fn(async () => summary),
        series: vi.fn(async () => series),
        breakdown: vi.fn(async () => ({ items: [{ id: 'p1', name: 'openai-main', requests: 10, percentage: 100 }] })),
        health: vi.fn(async () => ({ providers: [] })),
      },
      providers: { list: vi.fn(async () => providers), listAll: vi.fn(async () => providers) },
      apiKeys: { list: vi.fn(async () => ({ items: [] })), listAll: vi.fn(async () => ({ items: [{ id: 'k1', enabled: true }] })) },
      system: {
        overview: vi.fn(async () => overview),
        cacheStats: vi.fn(async () => ({ enabled: true, total_entries: 5, hits: 3, misses: 1 })),
        diagnostics: vi.fn(async () => ({
          version: 'v-test', go_version: 'go1.22.4', num_goroutine: 42,
          db_pool: { total_conns: 5, max_conns: 10, idle_conns: 3, acquired_conns: 2 },
          memory: { alloc_bytes: 1048576 },
        })),
        jobs: vi.fn(async () => ({
          items: [{
            name: 'session_cleanup', interval: 'every 12h', last_status: 'ok',
            last_run_at: '2026-12-14T10:00:00Z', last_duration_ms: 12,
          }],
        })),
        triggerJob: vi.fn(),
      },
      requests: { list: vi.fn(async () => requests) },
      models: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({
          items: [{
            id: 'm1', model_id: 'gpt-4o', display_name: 'GPT-4o', capabilities: [],
            enabled: true, routing_priority: 1,
            created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
            providers: [{ provider_id: 'p1', provider_name: 'openai-main', display_name: 'OpenAI Production', upstream_model_name: 'gpt-4o' }],
          }],
        })),
      },
      breakers: { list: vi.fn(async () => ({ items: [] })) },
      // Refaktor UI/UX Des 2026: halaman Kesehatan Sistem memuat aturan
      // perutean untuk gema konfigurasi panel pemutus sirkuit.
      routing: { listAll: vi.fn(async () => ({ items: [] })) },
    },
  };
});

beforeEach(() => aturBahasaAktif('en'));
afterEach(() => aturBahasaAktif('id'));

describe('i18n PR-I2: render en Dasbor + Observabilitas', () => {
  it('Dasbor en: hero, KPI, grafik, umpan, matriks tampil Inggris', async () => {
    render(
      <ToastProvider>
        <Dashboard onNavigate={vi.fn()} />
      </ToastProvider>,
    );
    expect(await screen.findByText('Operational')).toBeInTheDocument();
    expect(screen.getByText('Route-X Gateway Control')).toBeInTheDocument();
    expect(screen.getByText(/upstream healthy/)).toBeInTheDocument();
    expect(screen.getByText('Total Requests')).toBeInTheDocument();
    expect(screen.getByText('Total Tokens')).toBeInTheDocument();
    expect(screen.getByText('Estimated Cost')).toBeInTheDocument();
    // Label KPI (span) dibedakan dari tombol metrik grafik "Latency"
    // yang dimuat malas (pola Dashboard.spec).
    expect(screen.getByText('Latency', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText(/1 request not yet priced/)).toBeInTheDocument();
    expect(await screen.findByText('Traffic Volume & Dynamics')).toBeInTheDocument();
    expect(screen.getByText('Live Requests Feed')).toBeInTheDocument();
    expect(screen.getByText('Upstream Provider Health Status')).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh dashboard metrics' })).toBeInTheDocument();
    expect(screen.queryByText('Total Permintaan')).not.toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
  });

  it('Observabilitas en: KPI, deret, komposisi, kesehatan sistem tampil Inggris', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );
    // Refaktor UI/UX Des 2026: kesehatan sistem, server/pool, dan Uji
    // Latensi pindah ke halaman Kesehatan Sistem (diuji di bawah);
    // Analitik tinggal KPI, deret, dan komposisi.
    expect(await screen.findByText('Traffic Composition')).toBeInTheDocument();
    expect(screen.getByText(/Gateway traffic analytics/)).toBeInTheDocument();
    expect(screen.getAllByText('Error Rate').length).toBeGreaterThan(0);
    expect(screen.getByText('Token & Cost Consumption')).toBeInTheDocument();
    expect(screen.getByText('Cache Hit Ratio')).toBeInTheDocument();
    expect(screen.getByText('Telemetry Time Series & Analytics')).toBeInTheDocument();
    expect(screen.queryByText('Active Server & Connection Pool')).not.toBeInTheDocument();
    expect(screen.queryByText('Live Test Gateway')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh observability data' })).toBeInTheDocument();
    expect(screen.queryByText('Kesehatan Sistem')).not.toBeInTheDocument();
    expect(screen.queryByText('Tingkat Kesalahan')).not.toBeInTheDocument();
  });

  it('Kesehatan Sistem en: pemeriksaan, pekerja latar, runtime tampil Inggris', async () => {
    render(
      <ToastProvider>
        <SystemHealth onNavigate={vi.fn()} />
      </ToastProvider>,
    );
    expect(await screen.findByText('Session Cleanup')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Checks' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Background Workers' })).toBeInTheDocument();
    expect(screen.getByText('Live Test Gateway')).toBeInTheDocument();
    expect(screen.getByText('Gateway Core & HTTP Proxy')).toBeInTheDocument();
    expect(screen.getAllByText('NOT TESTED').length).toBeGreaterThan(0);
    expect(screen.getByText('every 12 hours')).toBeInTheDocument();
    expect(await screen.findByText('Gateway Version')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test gateway latency' })).toBeInTheDocument();
    expect(screen.queryByText('Pekerja Latar')).not.toBeInTheDocument();
  });
});
