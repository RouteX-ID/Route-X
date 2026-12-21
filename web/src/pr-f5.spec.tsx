import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
// Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
// Runtime Kesehatan Sistem (diag null = hanya sumber overview).
import { PanelRuntime } from './components/health/PanelRuntime';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import { ProviderHealthMatrix } from './components/dashboard/ProviderHealthMatrix';
import { TrafficChart } from './components/dashboard/TrafficChart';
import { RequestTableRow } from './components/requests/RequestTableRow';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import { Observability } from './pages/Observability';
import { ToastProvider } from './context/ToastContext';
import type { ObservabilitySummary, Provider, RequestLog, SystemOverview, TimeSeriesPoint } from './types';

// Spec pengunci PR-F5 (FE-29/30/36/39, issue #49): kejujuran "nol vs
// tidak terukur" — status mengikuti mode aktif (bukan hitungan rute),
// latensi null tampil "—" (bukan "0 ms"), summary terikat jendelanya,
// dan nilai 0 ms yang SAH tidak lagi disembunyikan pemeriksaan truthy.

const OVERVIEW_DASAR: SystemOverview = {
  pid: 4242,
  os_arch: 'linux/amd64',
  uptime_seconds: 3600,
  go_version: 'go1.27',
  in_flight_requests: 0,
  process_rss_bytes: 1024,
  host_ram_total_bytes: 2048,
  host_ram_used_bytes: 1024,
  container_ram_bytes: 1024,
  go_heap_bytes: 512,
  go_sys_bytes: 512,
  stack_inuse_bytes: 128,
  num_gc: 10,
  net_total_bytes: 100,
  net_recv_bytes: 50,
  net_sent_bytes: 50,
  net_rate_mb_s: 0.1,
  net_recv_rate_mb_s: 0.05,
  net_sent_rate_mb_s: 0.05,
  egress_total_routes: 3,
  egress_http_count: 3,
  egress_active_mode: 'DIRECT',
  container_cpu_cap: 2,
  proxy_cpu_pct: 1,
  host_cpu_pct: 5,
  num_goroutine: 42,
};

describe('PR-F5 FE-29 — Status Tunnel mengikuti mode aktif, bukan hitungan rute', () => {
  it('mode DIRECT walau 3 rute terdaftar → "Perutean Langsung", BUKAN "Beroperasi"', () => {
    render(<PanelRuntime diag={null} overview={OVERVIEW_DASAR} />);
    expect(screen.getByText('Perutean Langsung')).toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
  });

  it('mode PROXIES on walau 0 rute terdaftar → "Beroperasi"', () => {
    render(
      <PanelRuntime diag={null}
        overview={{ ...OVERVIEW_DASAR, egress_total_routes: 0, egress_http_count: 0, egress_active_mode: 'PROXIES on' }}
      />,
    );
    expect(screen.getByText('Beroperasi')).toBeInTheDocument();
    expect(screen.queryByText('Perutean Langsung')).not.toBeInTheDocument();
  });

  it('mode kosong/tak dikenal (ronde 1 Neon PR #72, temuan 4) → "—", BUKAN "Beroperasi"', () => {
    const { rerender } = render(
      <PanelRuntime diag={null} overview={{ ...OVERVIEW_DASAR, egress_active_mode: '' }} />,
    );
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
    expect(screen.queryByText('Perutean Langsung')).not.toBeInTheDocument();

    rerender(
      <PanelRuntime diag={null} overview={{ ...OVERVIEW_DASAR, egress_active_mode: 'langsung' }} />,
    );
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
    expect(screen.queryByText('Perutean Langsung')).not.toBeInTheDocument();
  });
});

const RINGKASAN_DASAR: ObservabilitySummary = {
  window: '24h',
  total_requests: 500,
  success_requests: 495,
  error_requests: 5,
  error_rate: 1,
  total_tokens: 1000,
  prompt_tokens: 600,
  completion_tokens: 400,
  total_cost_usd: '0.01000000',
  avg_latency_ms: 120,
  p95_latency_ms: 300,
  active_providers: 1,
  circuit_breakers_open: 0,
};

describe('PR-F5 FE-30 — latensi null tampil "—", latensi terukur 0 tampil "0 ms"', () => {
  it('ada permintaan tetapi p95/avg null (tanpa sampel) → "—", BUKAN "0 ms"', () => {
    render(
      <PerformanceMetricsRibbon
        summary={{ ...RINGKASAN_DASAR, avg_latency_ms: null, p95_latency_ms: null }}
      />,
    );
    expect(screen.getByText(/Rata-rata: —/)).toBeInTheDocument();
    expect(screen.queryByText('0 ms')).not.toBeInTheDocument();
  });

  it('kontrol: p95/avg terukur → nilai tampil; terukur tepat 0 → "0 ms" tampil', () => {
    const { rerender } = render(<PerformanceMetricsRibbon summary={RINGKASAN_DASAR} />);
    expect(screen.getByText('300 ms')).toBeInTheDocument();
    expect(screen.getByText(/Rata-rata: 120 ms/)).toBeInTheDocument();

    rerender(
      <PerformanceMetricsRibbon
        summary={{ ...RINGKASAN_DASAR, avg_latency_ms: 0, p95_latency_ms: 0 }}
      />,
    );
    expect(screen.getAllByText('0 ms').length).toBeGreaterThan(0);
    expect(screen.getByText(/Rata-rata: 0 ms/)).toBeInTheDocument();
  });
});

const PERMINTAAN_DASAR: RequestLog = {
  id: 'req-1',
  request_id: 'req-1',
  provider_name: 'OpenAI Utama',
  requested_model: 'gpt-uji',
  api_key_name: 'Kunci Uji',
  status_code: 200,
  duration_ms: 120,
  prompt_tokens: 10,
  completion_tokens: 5,
  total_tokens: 15,
  cost_usd: '0.001',
  client_ip: '127.0.0.1',
  is_stream: false,
  created_at: '2026-12-08T00:00:00Z',
};

describe('PR-F5 FE-39 — TTFT 0 ms sah tampil, TTFT tak tercatat tampil penanda kosong', () => {
  // Refaktor UI/UX Des 2026: TTFT di tabel padat punya KOLOM sendiri
  // (kepala "TTFT", sel tanpa awalan); kartu ponsel tenang tidak lagi
  // memuatnya — permukaan TTFT ponsel kini drawer detail. Maksud FE-39
  // tetap: 0 ms sah tampil, tak tercatat tampil penanda kosong.
  it('RequestTableRow: ttft_ms 0 → sel TTFT "0 ms"; tanpa ttft_ms → "—"', () => {
    const { rerender } = render(
      <table>
        <tbody>
          <RequestTableRow request={{ ...PERMINTAAN_DASAR, ttft_ms: 0 }} onInspect={vi.fn()} />
        </tbody>
      </table>,
    );
    expect(screen.getByText('0 ms')).toBeInTheDocument();

    rerender(
      <table>
        <tbody>
          <RequestTableRow request={PERMINTAAN_DASAR} onInspect={vi.fn()} />
        </tbody>
      </table>,
    );
    expect(screen.queryByText('0 ms')).not.toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('drawer detail: ttft_ms 0 → "0 ms"; tanpa ttft_ms → "—" (kartu ponsel tanpa TTFT)', () => {
    const { rerender } = render(
      <ToastProvider>
        <RequestInspectorModal isOpen onClose={vi.fn()} request={{ ...PERMINTAAN_DASAR, ttft_ms: 0 }} events={[]} payload={null} />
      </ToastProvider>,
    );
    const dtTtft = screen.getByText('TTFT', { selector: 'dt' });
    expect(dtTtft.nextElementSibling?.textContent).toBe('0 ms');

    rerender(
      <ToastProvider>
        <RequestInspectorModal isOpen onClose={vi.fn()} request={PERMINTAAN_DASAR} events={[]} payload={null} />
      </ToastProvider>,
    );
    expect(screen.getByText('TTFT', { selector: 'dt' }).nextElementSibling?.textContent).toBe('—');
    render(<RequestCardMobile request={{ ...PERMINTAAN_DASAR, ttft_ms: 0 }} onInspect={vi.fn()} />);
    expect(screen.queryByText(/TTFT/, { selector: '[data-testid^="request-card-mobile"] *' })).toBeNull();
  });

  it('ProviderHealthMatrix: last_latency_ms 0 terukur → "· 0 ms"; null → tanpa akhiran (B-1841)', () => {
    const penyedia: Provider = {
      id: 'p-1', name: 'openai-utama', display_name: 'OpenAI Utama', kind: 'openai',
      base_url: 'https://api.openai.com', enabled: true, priority: 1, weight: 100,
      timeout_ms: 30000, max_retries: 3, consecutive_failures: 0, last_health_status: 'healthy',
      last_latency_ms: 0,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };
    const { rerender } = render(
      <ProviderHealthMatrix providers={[penyedia]} onNavigate={vi.fn()} providersTerukur />,
    );
    // B-1841: backend kini menulis LatencyMS: nil saat probe gagal
    // menyiapkan adapter — 0 di sini latensi terukur yang sah dan
    // tampil "· 0 ms"; hanya null (belum terukur) tanpa akhiran.
    expect(screen.getByText(/· 0 ms/)).toBeInTheDocument();

    rerender(
      <ProviderHealthMatrix
        providers={[{ ...penyedia, last_latency_ms: 12 }]}
        onNavigate={vi.fn()}
        providersTerukur
      />,
    );
    expect(screen.getByText(/· 12 ms/)).toBeInTheDocument();

    // B-1841 ronde 1 Neon: null eksplisit dari API (DTO *int tanpa
    // omitempty) juga tanpa akhiran — jangan hanya menguji properti
    // yang hilang (undefined).
    rerender(
      <ProviderHealthMatrix
        providers={[{ ...penyedia, last_latency_ms: null }]}
        onNavigate={vi.fn()}
        providersTerukur
      />,
    );
    expect(screen.queryByText(/· .* ms/)).not.toBeInTheDocument();

    const { last_latency_ms: _buang, ...tanpaLatensi } = penyedia;
    rerender(
      <ProviderHealthMatrix providers={[tanpaLatensi]} onNavigate={vi.fn()} providersTerukur />,
    );
    expect(screen.queryByText(/· .* ms/)).not.toBeInTheDocument();
  });
});

describe('PR-F5 ronde 1 Neon (3) — TrafficChart latensi null bukan 0', () => {
  const SERI_NULL: TimeSeriesPoint[] = [
    { timestamp: '2026-12-08T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: '0.1', p50_latency_ms: null, p95_latency_ms: null },
    { timestamp: '2026-12-08T01:00:00Z', requests: 20, errors: 0, tokens: 200, cost_usd: '0.2', p50_latency_ms: null, p95_latency_ms: null },
  ];

  it('seluruh bucket p95 null → label grafik "nilai terakhir —, puncak —"', () => {
    render(
      <TrafficChart
        series={SERI_NULL}
        metricType="latency"
        setMetricType={vi.fn()}
        timeWindow="24h"
        setTimeWindow={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('img', { name: /Grafik Latensi.*nilai terakhir —, puncak —/ }),
    ).toBeInTheDocument();
  });

  it('kontrol: satu bucket terukur → nilai terakhir/puncak dari bucket terukur itu', () => {
    render(
      <TrafficChart
        series={[
          ...SERI_NULL,
          { timestamp: '2026-12-08T02:00:00Z', requests: 30, errors: 0, tokens: 300, cost_usd: '0.3', p50_latency_ms: 40, p95_latency_ms: 80 },
        ]}
        metricType="latency"
        setMetricType={vi.fn()}
        timeWindow="24h"
        setTimeWindow={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('img', { name: /Grafik Latensi.*nilai terakhir 80, puncak 80/ }),
    ).toBeInTheDocument();
  });
});

// --- FE-36: Observability — summary terikat jendela ---

vi.mock('recharts', async () => {
  const original = await vi.importActual<Record<string, unknown>>('recharts');
  return {
    ...original,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-container" style={{ width: 800, height: 400 }}>
        {children}
      </div>
    ),
  };
});

const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();
const cacheMock = vi.fn();
const diagMock = vi.fn();
const jobsMock = vi.fn();
const healthMock = vi.fn();

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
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
  };
});

const titik = (requests: number) => ({
  timestamp: '2026-12-08T00:00:00Z',
  requests,
  errors: 0,
  tokens: requests * 10,
  cost_usd: '0.1',
  p50_latency_ms: 10,
  p95_latency_ms: 20,
});

describe('PR-F5 FE-36 — summary jendela lama tidak mencemari jendela baru', () => {
  beforeEach(() => {
    seriesMock.mockReset().mockImplementation((_metrik: unknown, jendela: unknown) =>
      Promise.resolve({
        points: jendela === '1h' ? [titik(1800), titik(1800)] : [titik(3600), titik(3600)],
      }),
    );
    breakdownMock.mockReset().mockResolvedValue({
      items: [{ id: 'prov-1', name: 'penyedia-uji', requests: 40, tokens: 400, cost_usd: '0.4', percentage: 40 }],
    });
    summaryMock.mockReset().mockImplementation((jendela: unknown) =>
      jendela === '1h'
        ? Promise.reject(new Error('summary 1 jam gagal'))
        : Promise.resolve({
            total_requests: 7200, error_requests: 0, error_rate: 0,
            total_tokens: 72000, total_cost_usd: '0.7', unpriced_requests: 0,
          }),
    );
    cacheMock.mockReset().mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
    diagMock.mockReset().mockResolvedValue({ version: 'v-test', num_goroutine: 42, db_pool: { max_conns: 10, acquired_conns: 2 } });
    jobsMock.mockReset().mockResolvedValue({ items: [] });
    healthMock.mockReset().mockResolvedValue({ providers: [] });
  });

  it('summary 1h gagal → laju dihitung dari deret 1h (3.600/3.600 = 1,00), BUKAN summary 24h basi (7.200/3.600 = 2,00)', async () => {
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    // Jendela awal 24h: 7.200 / 86.400 = 0,08 permintaan/dtk.
    expect(await screen.findByText(/Rata-rata: 0,08 permintaan\/dtk/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Rentang waktu 1 Jam/ }));

    // Deret 1h berhasil (3.600), summary 1h gagal: angka wajib dari
    // deret jendela yang sama, bukan summary basi jendela sebelumnya.
    expect(await screen.findByText(/Rata-rata: 1,00 permintaan\/dtk/)).toBeInTheDocument();
    expect(screen.queryByText(/Rata-rata: 2,00 permintaan\/dtk/)).not.toBeInTheDocument();
    expect(screen.getByText('3.600')).toBeInTheDocument();
    expect(screen.queryByText('7.200')).not.toBeInTheDocument();
  });

  it('summary DAN series 1h sama-sama gagal → strip KPI "belum ada data terukur", tanpa angka basi jendela lama', async () => {
    seriesMock.mockImplementation((_metrik: unknown, jendela: unknown) =>
      jendela === '1h'
        ? Promise.reject(new Error('deret 1 jam gagal'))
        : Promise.resolve({ points: [titik(3600), titik(3600)] }),
    );
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    expect(await screen.findByText(/Rata-rata: 0,08 permintaan\/dtk/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Rentang waktu 1 Jam/ }));

    // Kedua sumber jendela baru gagal: summaryAktif null DAN seriesAktif
    // kosong → kpiTerukur false; tidak ada angka jendela lama yang
    // bertahan di strip mana pun.
    expect(await screen.findAllByText('belum ada data terukur')).not.toHaveLength(0);
    expect(screen.queryByText('7.200')).not.toBeInTheDocument();
    expect(screen.queryByText(/Rata-rata: 2,00 permintaan\/dtk/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rata-rata: 0,08 permintaan\/dtk/)).not.toBeInTheDocument();
  });

  it('metrik Latensi + seluruh bucket p95 null → label grafik "nilai terakhir —, puncak —", BUKAN "0"', async () => {
    seriesMock.mockImplementation(() =>
      Promise.resolve({
        points: [
          { ...titik(100), p50_latency_ms: null, p95_latency_ms: null },
          { ...titik(200), p50_latency_ms: null, p95_latency_ms: null },
        ],
      }),
    );
    render(
      <ToastProvider>
        <Observability />
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Metrik Latensi' }));

    expect(
      await screen.findByRole('img', { name: /Latensi.*nilai terakhir —, puncak —/ }),
    ).toBeInTheDocument();
  });
});
