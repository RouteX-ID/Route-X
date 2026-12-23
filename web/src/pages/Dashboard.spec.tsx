import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Dashboard } from './Dashboard';
import { ApiError } from '../api/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { umumkanEntitasTerhapus } from '../lib/entitasTerhapus';
import { identitasSesiKini } from '../lib/identitasSesi';
import { umumkanKonfigurasiAktif } from '../lib/penerimaKonfigurasiPenyedia';
import { versiPermintaanDaftarProviderKini } from '../lib/daftarProvider';
import type {
  ObservabilitySummary,
  TimeSeriesPoint,
  Provider,
  SystemOverview,
  RequestLog,
} from '../types';

// Mock focus-trap-react untuk jsdom
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

// Mock clipboard
vi.mock('../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn(),
}));

// Mock recharts ResponsiveContainer untuk jsdom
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

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, error: mockToastError })) };
});

const MOCK_SUMMARY: ObservabilitySummary = {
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
};

const MOCK_SERIES: TimeSeriesPoint[] = [
  {
    timestamp: '12:00',
    requests: 50,
    errors: 1,
    tokens: 10000,
    cost_usd: '0.001',
    p50_latency_ms: 120,
    p95_latency_ms: 250,
  },
  {
    timestamp: '13:00',
    requests: 80,
    errors: 0,
    tokens: 18000,
    cost_usd: '0.002',
    p50_latency_ms: 140,
    p95_latency_ms: 280,
  },
];

const MOCK_PROVIDERS: Provider[] = [
  {
    id: 'prov-openai',
    name: 'openai-main',
    display_name: 'OpenAI Production',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    enabled: true,
    priority: 1,
    weight: 100,
    timeout_ms: 30000,
    max_retries: 3,
    consecutive_failures: 0,
    last_health_status: 'healthy',
    last_latency_ms: 145,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'prov-anthropic',
    name: 'anthropic-backup',
    display_name: 'Claude Anthropic',
    kind: 'anthropic',
    base_url: 'https://api.anthropic.com',
    enabled: true,
    priority: 2,
    weight: 80,
    timeout_ms: 30000,
    max_retries: 3,
    consecutive_failures: 1,
    last_health_status: 'degraded',
    last_latency_ms: 420,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const MOCK_OVERVIEW: SystemOverview = {
  pid: 4321,
  os_arch: 'linux/amd64',
  uptime_seconds: 86400 + 3600 * 2, // 1d 2h 0m
  go_version: 'go1.22.4',
  in_flight_requests: 3,
  process_rss_bytes: 45 * 1024 * 1024,
  host_ram_total_bytes: 16 * 1024 * 1024 * 1024,
  host_ram_used_bytes: 4 * 1024 * 1024 * 1024,
  container_ram_bytes: 60 * 1024 * 1024,
  go_heap_bytes: 28 * 1024 * 1024,
  go_sys_bytes: 50 * 1024 * 1024,
  stack_inuse_bytes: 2 * 1024 * 1024,
  num_gc: 18,
  net_total_bytes: 250 * 1024 * 1024,
  net_recv_bytes: 100 * 1024 * 1024,
  net_sent_bytes: 150 * 1024 * 1024,
  net_rate_mb_s: 2.5,
  net_recv_rate_mb_s: 1.0,
  net_sent_rate_mb_s: 1.5,
  egress_total_routes: 2,
  egress_http_count: 2,
  egress_active_mode: 'DIRECT',
  container_cpu_cap: 4,
  proxy_cpu_pct: 3.2,
  host_cpu_pct: 12.5,
  num_goroutine: 42,
};

const MOCK_REQUESTS: RequestLog[] = [
  {
    id: 'req-1',
    request_id: 'req-uuid-1',
    api_key_id: 'key-1',
    endpoint: '/v1/chat/completions',
    status_code: 200,
    requested_model: 'gpt-4o',
    model_id: 'gpt-4o',
    provider_name: 'openai-main',
    duration_ms: 180,
    total_tokens: 350,
    prompt_tokens: 150,
    completion_tokens: 200,
    cost_usd: '0.0007',
    client_ip: '127.0.0.1',
    is_stream: true,
    created_at: new Date(Date.now() - 10000).toISOString(),
  },
  {
    id: 'req-2',
    request_id: 'req-uuid-2',
    status_code: 500,
    requested_model: 'claude-3-5-sonnet',
    model_id: 'claude-3-5-sonnet',
    provider_name: 'anthropic-backup',
    duration_ms: 850,
    total_tokens: 120,
    prompt_tokens: 100,
    completion_tokens: 20,
    cost_usd: '0.0003',
    client_ip: '127.0.0.1',
    is_stream: false,
    created_at: new Date(Date.now() - 60000).toISOString(),
  },
];

const mockSummaryFn = vi.fn(async (_window?: string) => MOCK_SUMMARY);
const mockSeriesFn = vi.fn(async (_metric?: string, _window?: string) => ({ points: MOCK_SERIES }));
const mockProvidersFn = vi.fn(async () => ({ items: MOCK_PROVIDERS }));
const mockApiKeysFn = vi.fn(async () => ({ items: [] as unknown[] }));
const mockOverviewFn = vi.fn(async () => MOCK_OVERVIEW);
const mockRequestsFn = vi.fn(async (_opts?: unknown) => ({ items: MOCK_REQUESTS }));
const MOCK_MODELS = [
  {
    id: 'model-1',
    model_id: 'gpt-4o',
    display_name: 'GPT-4o',
    capabilities: [],
    enabled: true,
    routing_priority: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    providers: [
      {
        provider_id: 'prov-openai',
        provider_name: 'openai-main',
        display_name: 'OpenAI Production',
        upstream_model_name: 'gpt-4o',
      },
    ],
  },
];
const mockModelsFn = vi.fn(async () => ({ items: MOCK_MODELS }));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    // Tiruan ApiError klien asli (client.ts): Error berstatus HTTP —
    // Dashboard membedakan penolakan 403 dari kegagalan jaringan
    // lewat instanceof + status ini (B-1532).
    ApiError: ApiErrorMock,
    api: {
      observability: {
        summary: (window: string) => mockSummaryFn(window),
        series: (metric: string, window: string) => mockSeriesFn(metric, window),
      },
      providers: {
        list: () => mockProvidersFn(),
        listAll: () => mockProvidersFn(),
      },
      apiKeys: {
        list: () => mockApiKeysFn(),
        listAll: () => mockApiKeysFn(),
      },
      system: {
        overview: () => mockOverviewFn(),
      },
      requests: {
        list: (opts: unknown) => mockRequestsFn(opts),
      },
      models: {
        list: () => mockModelsFn(),
        listAll: () => mockModelsFn(),
      },
    },
  };
});

describe('Dashboard Page — Modularity & Integration Spec', () => {
  const mockNavigate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockSummaryFn.mockImplementation(async () => MOCK_SUMMARY);
    mockSeriesFn.mockImplementation(async () => ({ points: MOCK_SERIES }));
    mockProvidersFn.mockImplementation(async () => ({ items: MOCK_PROVIDERS }));
    mockApiKeysFn.mockImplementation(async () => ({ items: [] }));
    mockOverviewFn.mockImplementation(async () => MOCK_OVERVIEW);
    mockRequestsFn.mockImplementation(async () => ({ items: MOCK_REQUESTS }));
    mockModelsFn.mockImplementation(async () => ({ items: MOCK_MODELS }));
  });

  it('merender seluruh segmen halaman Dashboard secara lengkap', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    // 1. DashboardHero — judul statis ditunggu lebih dulu,
    // tetapi status hero dimuat asinkron dari overview:
    // asersinya menunggu menetap (findByText, pola yang
    // sama dengan grafik lazy di bawah), BUKAN sinkron —
    // asersi sinkron atas status asinkron adalah flake
    // di bawah beban suite paralel (B-785, keluarga B-760).
    await waitFor(() => {
      expect(screen.getByText('Kontrol Gateway Route-X')).toBeInTheDocument();
    });
    expect(
      await screen.findByText(/^Beroperasi$/i, {}, { timeout: 10000 })
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/upstream sehat/i, {}, { timeout: 10000 })
    ).toBeInTheDocument();

    // 2. Onboarding QuickStartGuide
    expect(screen.getByText('Panduan Cepat Memulai Route-X')).toBeInTheDocument();
    expect(screen.getByText('Tambah Penyedia Upstream')).toBeInTheDocument();

    // 3. Refaktor UI/UX Des 2026: runtime telemetri (dulu seksi terlipat
    // di dasar Dasbor) pindah ke Kesehatan Sistem — Dasbor tidak lagi
    // memuatnya; baris status menautkan ke halaman itu.
    expect(screen.queryByText('Runtime Telemetri Gateway')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Kesehatan Sistem/ })).toBeInTheDocument();

    // 4. Performance Metrics Ribbon
    await waitFor(() => {
      expect(screen.getByText('Total Permintaan')).toBeInTheDocument();
      expect(screen.getByText('1.250')).toBeInTheDocument();
    });
    expect(screen.getByText('Total Token')).toBeInTheDocument();
    // Polesan P-07: format token bersama id-ID — 450000 tampil "450,0k"
    // (dulu format lokal Dasbor "450.0k").
    expect(screen.getByText('450,0k')).toBeInTheDocument();
    expect(screen.getByText('Estimasi Biaya')).toBeInTheDocument();
    // Label KPI latensi dipersingkat "Latensi" (instruksi Arpay
    // 22 Nov 2026, nilai tetap p95); selector span membedakan dari
    // tombol pengalih metrik grafik yang juga berteks "Latensi".
    expect(screen.getByText('Latensi', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('320 ms')).toBeInTheDocument();

    // 5. Traffic Chart & Umpan Permintaan Langsung
    // TrafficChart dimuat React.lazy secara dinamis (B-091: tidak lagi
    // ikut modul statis lewat barrel), jadi judulnya ditunggu asinkron
    // dengan batas tunggu longgar: di suite paralel, pemuatan modul
    // grafik bisa melewati batas bawaan findByText (1 detik).
    // B-788 (Fase 43): pada gelombang beban terberat (dua suite
    // bersamaan + tekanan CPU Go paralel) batas 10000 terbukti
    // masih terlampaui sesekali (durasi test teramati 15,7 dtk pada
    // lari gagal) — batas asersi dinaikkan ke 20000 dan batas test
    // ke 30000 di bawah; makna asersi tidak berubah.
    expect(
      await screen.findByText('Volume & Dinamika Lalu Lintas', {}, { timeout: 20000 })
    ).toBeInTheDocument();
    expect(screen.getByText('Umpan Permintaan Langsung')).toBeInTheDocument();
    expect(screen.getByText('gpt-4o')).toBeInTheDocument();
    expect(screen.getByText('claude-3-5-sonnet')).toBeInTheDocument();

    // 6. Penyedia Upstream Health Matrix
    expect(screen.getByText('Status Kesehatan Penyedia Upstream')).toBeInTheDocument();
    expect(screen.getByText('OpenAI Production')).toBeInTheDocument();
    expect(screen.getByText('Claude Anthropic')).toBeInTheDocument();
    // Batas test diperlonggar: test ini menunggu pemuatan dinamis modul
    // grafik yang di suite paralel bisa lambat (lihat langkah 5;
    // dinaikkan 20000 → 30000 oleh B-788 Fase 43).
  }, 30000);

  it('menangani tombol Segarkan (Refresh) dan memicu pembaruan data telemetri', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    await waitFor(() => {
      expect(screen.getByText('Kontrol Gateway Route-X')).toBeInTheDocument();
    });

    const refreshBtn = screen.getByRole('button', { name: /segarkan/i });
    await waitFor(() => {
      expect(refreshBtn).not.toBeDisabled();
    });
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(mockSummaryFn).toHaveBeenCalled();
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Metrik telemetri dashboard berhasil disegarkan'
      );
    });
  });

  it('mendukung pergantian metrik dan rentang waktu grafik lalu lintas', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    await waitFor(() => {
      expect(screen.getByText('Volume & Dinamika Lalu Lintas')).toBeInTheDocument();
    });

    // Switch metric ke Token
    const tokenMetricBtn = screen.getByRole('button', { name: 'Token' });
    fireEvent.click(tokenMetricBtn);

    await waitFor(() => {
      expect(mockSeriesFn).toHaveBeenCalledWith('tokens', '24h');
    });

    // Switch time window ke 7d
    const window7dBtn = screen.getByRole('button', { name: 'Rentang waktu 7 Hari' });
    fireEvent.click(window7dBtn);

    await waitFor(() => {
      expect(mockSeriesFn).toHaveBeenCalledWith('tokens', '7d');
    });
  });

  it('menampilkan modal resep 1-klik dan merespons aksi navigasi resep', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    await waitFor(() => {
      expect(screen.getByText('Panduan Cepat Memulai Route-X')).toBeInTheDocument();
    });

    // Klik resep Asisten Kode
    const codingRecipeBtn = screen.getByRole('button', { name: /Asisten Kode/i });
    fireEvent.click(codingRecipeBtn);

    // Modal terbuka
    expect(
      screen.getByText(/Resep: Hubungkan Asisten Kode/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Dua-Protokol/i)).toBeInTheDocument();

    // Klik tombol aksi di modal
    const actionBtn = screen.getByRole('button', {
      name: /Buka Pengaturan CLI Lengkap/i,
    });
    fireEvent.click(actionBtn);

    // Refaktor UI/UX Des 2026: rute kanonis Integrasi CLI kini
    // /access/cli (alamat lama /cli-integrations hanya dialihkan App).
    expect(mockNavigate).toHaveBeenCalledWith('/access/cli');
  });

  it('Refaktor UI/UX Des 2026: urutan halaman — baris status → panduan (onboarding belum tuntas) → KPI → grafik/umpan → matriks', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    const panduan = await screen.findByText('Panduan Cepat Memulai Route-X');
    const kpi = screen.getByText('Total Permintaan');
    const matriks = screen.getByText('Status Kesehatan Penyedia Upstream');
    const status = screen.getByText('Kontrol Gateway Route-X');
    const sebelum = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(sebelum(status, panduan)).toBe(true);
    expect(sebelum(panduan, kpi)).toBe(true);
    expect(sebelum(kpi, matriks)).toBe(true);
  });

  it('Refaktor UI/UX Des 2026: onboarding tuntas (setup + respons pertama) → panduan turun ke dasar halaman', async () => {
    mockApiKeysFn.mockImplementation(async () => ({ items: [{ id: 'key-1', enabled: true }] }));

    render(<Dashboard onNavigate={mockNavigate} />);

    const panduan = await screen.findByText('Panduan Cepat Memulai Route-X');
    const matriks = screen.getByText('Status Kesehatan Penyedia Upstream');
    expect(Boolean(matriks.compareDocumentPosition(panduan) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it('dapat menutup panduan onboarding cepat secara permanen', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    await waitFor(() => {
      expect(screen.getByText('Panduan Cepat Memulai Route-X')).toBeInTheDocument();
    });

    const closeBtn = screen.getByRole('button', { name: /tutup panduan/i });
    fireEvent.click(closeBtn);

    expect(screen.queryByText('Panduan Cepat Memulai Route-X')).not.toBeInTheDocument();
    // Satu skema persistensi baru (R1 Fase 2): kunci lama dibersihkan.
    const pref = JSON.parse(localStorage.getItem('routex.ui.quickstart') ?? '{}') as {
      dismissed?: boolean;
    };
    expect(pref.dismissed).toBe(true);
    expect(localStorage.getItem('routex-quickstart-dismissed')).toBeNull();
  });

  it('menciutkan panduan secara bawaan bila setup selesai DAN bukti respons pertama tercatat (D05)', async () => {
    mockApiKeysFn.mockImplementation(async () => ({ items: [{ id: 'key-1', enabled: true }] }));

    render(<Dashboard onNavigate={mockNavigate} />);

    // Bar ciut tampil (judul + tombol Buka Panduan), isi langkah tidak tampil.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Buka Panduan' })).toBeInTheDocument();
    });
    expect(screen.queryByText('Tambah Penyedia Upstream')).not.toBeInTheDocument();

    // Operator membuka manual: pilihan manual menang atas bawaan cerdas.
    fireEvent.click(screen.getByRole('button', { name: 'Buka Panduan' }));
    expect(screen.getByText('Tambah Penyedia Upstream')).toBeInTheDocument();
    const pref = JSON.parse(localStorage.getItem('routex.ui.quickstart') ?? '{}') as {
      collapsed?: boolean | null;
    };
    expect(pref.collapsed).toBe(false);
  });

  it('D05: setup selesai tanpa bukti respons pertama: panduan tetap terentang, langkah uji disorot', async () => {
    mockApiKeysFn.mockImplementation(async () => ({ items: [{ id: 'key-1', enabled: true }] }));
    // Hanya baris diagnostik uji-model admin yang sukses — itu
    // BUKAN bukti inferensi klien.
    const diagnostik = {
      ...MOCK_REQUESTS[0],
      id: 'req-diag',
      api_key_id: undefined,
      endpoint: '/api/admin/upstreams/providers/{id}/test-model',
    };
    mockRequestsFn.mockImplementation(async (opts?: unknown) => {
      const o = (opts ?? {}) as { status_class?: string };
      return o.status_class === 'success'
        ? { items: [diagnostik] }
        : { items: [diagnostik, MOCK_REQUESTS[1]] };
    });

    render(<Dashboard onNavigate={mockNavigate} />);

    expect(await screen.findByText('Setup selesai')).toBeInTheDocument();
    expect(screen.getByText('Respons pertama belum tercatat')).toBeInTheDocument();
    // Tidak menciut: isi langkah tampil, satu sorotan di langkah uji.
    expect(screen.getByText('Sambungkan Alat lalu Uji')).toBeInTheDocument();
    const sorotan = document.querySelectorAll('[aria-current="step"]');
    expect(sorotan).toHaveLength(1);
    expect(sorotan[0].textContent).toContain('Sambungkan Alat lalu Uji');
    // Kueri bukti memakai definisi status_class=success tanpa
    // jendela 24 jam bawaan.
    expect(mockRequestsFn).toHaveBeenCalledWith(
      expect.objectContaining({ status_class: 'success', from: '1970-01-01T00:00:00Z' }),
    );
  });

  it('D05: sumber bukti gagal: belum terukur dan panduan tidak menciut', async () => {
    mockApiKeysFn.mockImplementation(async () => ({ items: [{ id: 'key-1', enabled: true }] }));
    mockRequestsFn.mockImplementation(async (opts?: unknown) => {
      const o = (opts ?? {}) as { status_class?: string };
      if (o.status_class === 'success') throw new Error('log tidak terbaca');
      return { items: [MOCK_REQUESTS[1]] };
    });

    render(<Dashboard onNavigate={mockNavigate} />);

    expect(await screen.findByText('Respons pertama belum terukur')).toBeInTheDocument();
    expect(screen.queryByText('Respons pertama belum tercatat')).not.toBeInTheDocument();
    expect(screen.getByText('Sambungkan Alat lalu Uji')).toBeInTheDocument();
  });

  it('menampilkan lagi panduan yang ditutup lewat tombol Panduan di hero', async () => {
    localStorage.setItem(
      'routex.ui.quickstart',
      JSON.stringify({ dismissed: true, collapsed: null }),
    );

    render(<Dashboard onNavigate={mockNavigate} />);

    const tombol = await screen.findByRole('button', { name: 'Buka Panduan Cepat' });
    expect(screen.queryByText('Panduan Cepat Memulai Route-X')).not.toBeInTheDocument();

    fireEvent.click(tombol);

    await waitFor(() => {
      expect(screen.getByText('Tambah Penyedia Upstream')).toBeInTheDocument();
    });
  });

  it('menangani kegagalan pemanggilan API dengan notifikasi error', async () => {
    mockSummaryFn.mockRejectedValue(new Error('Network timeout gateway'));

    render(<Dashboard onNavigate={mockNavigate} />);

    // Audit tahap 2 butir 11: summary gagal saja tidak membuat hero
    // merah — overview segar sukses, jadi status tetap Beroperasi
    // dan kegagalannya dinamai banner polling.
    await waitFor(() => {
      expect(screen.getByText(/Ringkasan Telemetri sedang tidak merespons/)).toBeInTheDocument();
    });
    expect(screen.getByText('Beroperasi')).toBeInTheDocument();
    expect(screen.queryByText(/Gateway Tidak Tersedia/i)).not.toBeInTheDocument();
  });

  it('strip KPI saat ringkasan gagal dimuat: tanda hubung + keterangan gagal, BUKAN nol sehat (B-228)', async () => {
    mockSummaryFn.mockRejectedValue(new Error('Network timeout gateway'));

    render(<Dashboard onNavigate={mockNavigate} />);

    // Butir 11: hero mengikuti overview (sukses) — bukan loadError.
    await waitFor(() => {
      expect(screen.getByText('Beroperasi')).toBeInTheDocument();
    });

    // Versi lama merender "0 permintaan · 0.0% galat" hijau dari summary
    // null — angka karangan yang tampak seperti keadaan sehat.
    expect(screen.queryByText('0.0% galat')).not.toBeInTheDocument();
    expect(screen.getByText(/Gagal dimuat — periksa koneksi lalu muat ulang\./)).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
  });

  it('strip KPI saat ringkasan ditolak 403: keterangan izin, BUKAN nasihat koneksi (B-1532)', async () => {
    // Non-admin (B-102) menerima 403 dari endpoint data dashboard;
    // sebabnya izin, bukan koneksi — keterangan strip wajib jujur
    // tentang sebabnya dan tidak boleh menyuruh memeriksa koneksi.
    mockSummaryFn.mockRejectedValue(
      new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.'),
    );

    render(<Dashboard onNavigate={mockNavigate} />);

    await waitFor(() => {
      // B-1537: frasa izin yang sama kini SAH muncul di dua
      // permukaan (strip KPI + banner polling) — kueri bentuk
      // jamak; maksud asersi tidak berubah.
      expect(
        screen.getAllByText(/tidak memiliki izin untuk melihat data ini/).length,
      ).toBeGreaterThanOrEqual(1);
    });
    expect(screen.queryByText(/periksa koneksi lalu muat ulang/)).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4);
  });

  it('non-admin 403 di semua endpoint: hero "Akses Ditolak" + banner polling izin, BUKAN nada koneksi (B-1537)', async () => {
    // Keadaan non-admin nyata (B-102): SETIAP endpoint data
    // dashboard menolak 403. Gateway-nya hidup — yang kurang
    // adalah izin akun. Hero dan banner polling wajib menyebut
    // sebab itu, bukan menyalahkan koneksi (sisa B-1532).
    const izin = () =>
      new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.');
    mockSummaryFn.mockRejectedValue(izin());
    mockSeriesFn.mockRejectedValue(izin());
    mockProvidersFn.mockRejectedValue(izin());
    mockOverviewFn.mockRejectedValue(izin());
    mockRequestsFn.mockRejectedValue(izin());

    render(<Dashboard onNavigate={mockNavigate} />);

    expect(await screen.findByText('Akses Ditolak')).toBeInTheDocument();
    expect(screen.queryByText(/Gateway Tidak Tersedia/)).not.toBeInTheDocument();
    // Banner polling tampil dengan kalimat izin; frasa izin yang
    // sama muncul di strip KPI (B-1532) DAN banner (B-1537).
    expect(screen.getAllByText(/Pembaruan langsung gagal:/).length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText(/tidak memiliki izin untuk melihat data ini/).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/tidak merespons/)).not.toBeInTheDocument();
  });

  it('kegagalan jaringan di semua endpoint: hero + banner polling tetap nada koneksi, tanpa teks izin (B-1537)', async () => {
    const putus = () => new Error('Network timeout gateway');
    mockSummaryFn.mockRejectedValue(putus());
    mockSeriesFn.mockRejectedValue(putus());
    mockProvidersFn.mockRejectedValue(putus());
    mockOverviewFn.mockRejectedValue(putus());
    mockRequestsFn.mockRejectedValue(putus());

    render(<Dashboard onNavigate={mockNavigate} />);

    expect(await screen.findByText(/Gateway Tidak Tersedia/)).toBeInTheDocument();
    expect(screen.queryByText('Akses Ditolak')).not.toBeInTheDocument();
    expect(screen.getByText(/sedang tidak merespons/)).toBeInTheDocument();
    expect(screen.queryByText(/tidak memiliki izin untuk melihat data ini/)).not.toBeInTheDocument();
  });

  it('banner polling izin: TANPA titik ganda ".." sebelum "Data terakhir" (Putaran UI/UX B-1540)', async () => {
    // Oracle peramban nyata putaran ini: pesan pollError/liveError
    // sudah berakhiran "." dan pembungkus banner menambahkan
    // ". Data terakhir…" — hasil render ".." di semua keadaan.
    const izin = () =>
      new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.');
    mockSummaryFn.mockRejectedValue(izin());
    mockSeriesFn.mockRejectedValue(izin());
    mockProvidersFn.mockRejectedValue(izin());
    mockOverviewFn.mockRejectedValue(izin());
    mockRequestsFn.mockRejectedValue(izin());

    render(<Dashboard onNavigate={mockNavigate} />);

    const banner = await screen.findAllByText(/Pembaruan langsung gagal:/);
    expect(banner.length).toBeGreaterThanOrEqual(1);
    for (const el of banner) {
      expect(el.textContent).not.toContain('..');
      expect(el.textContent).toContain('. Data terakhir tetap ditampilkan.');
    }
  });

  it('banner polling jaringan: TANPA titik ganda ".." sebelum "Data terakhir" (Putaran UI/UX B-1540)', async () => {
    const putus = () => new Error('Network timeout gateway');
    mockSummaryFn.mockRejectedValue(putus());
    mockSeriesFn.mockRejectedValue(putus());
    mockProvidersFn.mockRejectedValue(putus());
    mockOverviewFn.mockRejectedValue(putus());
    mockRequestsFn.mockRejectedValue(putus());

    render(<Dashboard onNavigate={mockNavigate} />);

    const banner = await screen.findAllByText(/Pembaruan langsung gagal:/);
    expect(banner.length).toBeGreaterThanOrEqual(1);
    for (const el of banner) {
      expect(el.textContent).not.toContain('..');
      expect(el.textContent).toContain('. Data terakhir tetap ditampilkan.');
    }
  });

  it('poll 5 detik ditolak 403: banner live menyebut izin, bukan "tidak merespons" (B-1537)', async () => {
    vi.useFakeTimers();
    try {
      render(<Dashboard onNavigate={mockNavigate} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText(/^Beroperasi$/i)).toBeInTheDocument();

      const izin = () =>
        new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.');
      mockOverviewFn.mockRejectedValue(izin());
      mockRequestsFn.mockRejectedValue(izin());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(
        screen.getByText(/Ringkasan gateway dan permintaan terbaru gagal dimuat/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/tidak merespons/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('poll 5 detik gagal jaringan: banner live tetap "tidak merespons" (B-1537)', async () => {
    vi.useFakeTimers();
    try {
      render(<Dashboard onNavigate={mockNavigate} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText(/^Beroperasi$/i)).toBeInTheDocument();

      mockOverviewFn.mockRejectedValue(new Error('overview putus'));
      mockRequestsFn.mockRejectedValue(new Error('requests putus'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(
        screen.getByText(/Ringkasan gateway dan permintaan terbaru tidak merespons/),
      ).toBeInTheDocument();
      expect(screen.queryByText(/tidak memiliki izin untuk melihat data ini/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('strip KPI saat ringkasan masih dimuat: tanda hubung + keterangan memuat (B-228)', async () => {
    mockSummaryFn.mockImplementation(() => new Promise(() => {}));

    render(<Dashboard onNavigate={mockNavigate} />);

    await waitFor(() => {
      expect(screen.getByText('Memuat data…')).toBeInTheDocument();
    });
    expect(screen.queryByText('0.0% galat')).not.toBeInTheDocument();
  });

  it('W2-11: poll gagal sesudah data tampil → PenandaDataTerakhir standar bercap waktu keberhasilan terakhir', async () => {
    render(<Dashboard onNavigate={mockNavigate} />);

    // Muat awal sukses penuh: data tampil dan cap waktu tercatat.
    await waitFor(() => {
      expect(screen.getByText('1.250')).toBeInTheDocument();
    });
    expect(screen.queryByText(/data terakhir yang berhasil dimuat pada/)).not.toBeInTheDocument();

    // Segarkan dengan ringkasan kini gagal: pollError tampil dan
    // penanda standar menyatakan data yang tampil adalah data
    // terakhir + kapan ia berhasil dimuat.
    mockSummaryFn.mockRejectedValue(new Error('ringkasan putus'));
    const refreshBtn = screen.getByRole('button', { name: /segarkan/i });
    await waitFor(() => {
      expect(refreshBtn).not.toBeDisabled();
    });
    fireEvent.click(refreshBtn);

    expect(
      await screen.findByText(/data terakhir yang berhasil dimuat pada/)
    ).toBeInTheDocument();
    expect(screen.getByText(/Pembaruan langsung gagal:/)).toBeInTheDocument();
    // Angka lama tetap tampil di bawah penandanya.
    expect(screen.getByText('1.250')).toBeInTheDocument();
  });

  it('cap KPI tidak dibatalkan refreshOverview yang menyela loadData; penanda basi memakai cap sumber tertua (tinjauan CodeRabbit PR #281)', async () => {
    vi.useFakeTimers();
    try {
      const awal = new Date('2026-01-01T00:00:00Z').getTime();
      const tKlik = awal + 600_000;
      // Poll cepat 5 detik menyela loadData yang ditahan: cap
      // summary hasil loadData itu tercatat pada tCap, bukan waktu
      // muat awal.
      const tCap = tKlik + 5_000;
      const formatCap = (ts: number) =>
        new Date(ts).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'medium' });
      const tunda = <T,>() => {
        let selesaikan!: (v: T) => void;
        const janji = new Promise<T>((r) => {
          selesaikan = r;
        });
        return { janji, selesaikan };
      };

      vi.setSystemTime(awal);
      render(<Dashboard onNavigate={mockNavigate} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText('1.250')).toBeInTheDocument();

      // loadData berikutnya ditahan di kelima sumbernya.
      const dSummary = tunda<ObservabilitySummary>();
      const dSeries = tunda<{ points: TimeSeriesPoint[] }>();
      const dProviders = tunda<{ items: Provider[] }>();
      const dOverview = tunda<SystemOverview>();
      const dRequests = tunda<{ items: RequestLog[] }>();
      mockSummaryFn.mockImplementationOnce(() => dSummary.janji);
      mockSeriesFn.mockImplementationOnce(() => dSeries.janji);
      mockProvidersFn.mockImplementationOnce(() => dProviders.janji);
      mockOverviewFn.mockImplementationOnce(() => dOverview.janji);
      mockRequestsFn.mockImplementationOnce(() => dRequests.janji);

      vi.setSystemTime(tKlik);
      fireEvent.click(screen.getByRole('button', { name: /segarkan/i }));

      // refreshOverview (poll 5 detik) mulai DAN selesai selagi
      // loadData di atas masih berjalan — seq bersama berpindah.
      mockOverviewFn.mockImplementation(async () => MOCK_OVERVIEW);
      mockRequestsFn.mockImplementation(async () => ({ items: MOCK_REQUESTS }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      // loadData selesai sesudahnya: summary/series tersimpan
      // (loadSeqRef pemiliknya) walau bersamaTerkini false.
      await act(async () => {
        dSummary.selesaikan({ ...MOCK_SUMMARY, total_requests: 2500 });
        dSeries.selesaikan({ points: MOCK_SERIES });
        dProviders.selesaikan({ items: MOCK_PROVIDERS });
        dOverview.selesaikan(MOCK_OVERVIEW);
        dRequests.selesaikan({ items: MOCK_REQUESTS });
      });
      expect(screen.getByText('2.500')).toBeInTheDocument();

      // Poll lambat berikutnya: summary gagal, sumber lain berhasil.
      // Penanda basi wajib menyebut cap summary (tCap) — bukan waktu
      // muat awal (cap lama yang dibatalkan selaan di atas) dan
      // bukan waktu poll terakhir (sumber gagal tidak tampak segar).
      mockSummaryFn.mockRejectedValue(new Error('ringkasan putus'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30000);
      });
      const penanda = screen.getByText(/data terakhir yang berhasil dimuat pada/);
      expect(penanda.textContent).toContain(formatCap(tCap));
      expect(penanda.textContent).not.toContain(formatCap(awal));
      expect(screen.getByText('2.500')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('B-322: polling 30 detik tidak mengembalikan hero ke "Memuat Status…"', async () => {
    vi.useFakeTimers();
    try {
      mockSummaryFn
        .mockImplementationOnce(async () => MOCK_SUMMARY)
        .mockImplementation(() => new Promise(() => {}));
      render(<Dashboard onNavigate={mockNavigate} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText(/^Beroperasi$/i)).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30000);
      });
      expect(screen.queryByText('Memuat Status…')).not.toBeInTheDocument();
      expect(screen.getByText(/^Beroperasi$/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

// Blacksmith ronde 20 temuan 3.
describe('Dashboard — GET pra-DELETE tidak menghidupkan penyedia terhapus', () => {
  it('sumber lain tertahan, DELETE terkonfirmasi, lalu sumber dilepas: B tidak muncul lagi', async () => {
    let lepaskanRingkasan!: (v: typeof MOCK_SUMMARY) => void;
    mockSummaryFn.mockImplementation(
      () =>
        new Promise<typeof MOCK_SUMMARY>((resolve) => {
          lepaskanRingkasan = resolve;
        }),
    );
    mockProvidersFn.mockImplementation(async () => ({
      items: MOCK_PROVIDERS,
    }));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['providers'], {
      items: MOCK_PROVIDERS,
      terpotong: false,
      versiPermintaan: 0,
      versiBaris: { 'prov-openai': 0, 'prov-anthropic': 0 },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Dashboard onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    // Daftar penyedia sudah terbaca, ringkasan masih tertahan.
    await waitFor(() => expect(mockProvidersFn).toHaveBeenCalled());
    await act(async () => {});
    act(() => {
      umumkanEntitasTerhapus(
        'penyedia',
        'prov-anthropic',
        identitasSesiKini(),
      );
    });
    await act(async () => {
      lepaskanRingkasan(MOCK_SUMMARY);
    });
    expect(
      await screen.findByText('OpenAI Production', {}, { timeout: 10000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Claude Anthropic')).toBeNull();
    const cache = queryClient.getQueryData<{ items: Provider[] }>([
      'providers',
    ]);
    expect(cache?.items.map((x) => x.id)).toEqual(['prov-openai']);
  });
});

// Blacksmith ronde 20 temuan 4.
describe('Dashboard — daftar terpotong tidak menaikkan versi baris tak teramati', () => {
  it('baris retensi mempertahankan versi observasi lama', async () => {
    // Mock ringkasan uji sebelumnya tertahan selamanya;
    // pulihkan sumber non-penyedia agar loadData selesai.
    mockSummaryFn.mockImplementation(async () => MOCK_SUMMARY);
    mockSeriesFn.mockImplementation(async () => ({ points: MOCK_SERIES }));
    mockOverviewFn.mockImplementation(async () => MOCK_OVERVIEW);
    mockRequestsFn.mockImplementation(async () => ({ items: MOCK_REQUESTS }));
    const qBaru = { ...MOCK_PROVIDERS[1], display_name: 'Claude Baru' };
    mockProvidersFn.mockImplementation(async () => ({
      items: [qBaru],
      terpotong: true,
    }) as never);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['providers'], {
      items: MOCK_PROVIDERS,
      terpotong: false,
      versiPermintaan: 0,
      versiBaris: { 'prov-openai': 0, 'prov-anthropic': 0 },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Dashboard onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    await waitFor(
      () => {
        const cache = queryClient.getQueryData<{
          items: Provider[];
          versiPermintaan: number;
          versiBaris: Record<string, number>;
        }>(['providers']);
        expect(cache?.versiPermintaan).toBeGreaterThan(0);
        // Baris teramati maju, baris retensi tidak.
        expect(cache?.versiBaris['prov-anthropic']).toBe(
          cache?.versiPermintaan,
        );
        expect(cache?.versiBaris['prov-openai']).toBe(0);
        expect(cache?.items.map((x) => x.id).sort()).toEqual([
          'prov-anthropic',
          'prov-openai',
        ]);
      },
      { timeout: 10000 },
    );
  });
});

// Blacksmith ronde 21 temuan 4 + 10.
describe('Dashboard — proyeksi efektif + metadata satu hasil penerimaan', () => {
  it('#4 baris retensi mentah A tampil sebagai overlay B; cache tetap mentah', async () => {
    mockSummaryFn.mockImplementation(async () => MOCK_SUMMARY);
    mockSeriesFn.mockImplementation(async () => ({ points: MOCK_SERIES }));
    mockOverviewFn.mockImplementation(async () => MOCK_OVERVIEW);
    mockRequestsFn.mockImplementation(async () => ({ items: MOCK_REQUESTS }));
    mockProvidersFn.mockImplementation(async () => ({
      items: [MOCK_PROVIDERS[1]],
      terpotong: true,
    }) as never);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['providers'], {
      items: MOCK_PROVIDERS,
      terpotong: false,
      versiPermintaan: 0,
      versiBaris: { 'prov-openai': 0, 'prov-anthropic': 0 },
    });
    act(() => {
      umumkanKonfigurasiAktif(identitasSesiKini(), 'prov-openai', {
        display_name: 'OpenAI Overlay B',
      });
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Dashboard onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText('OpenAI Overlay B', {}, { timeout: 10000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText('OpenAI Production')).toBeNull();
    const cache = queryClient.getQueryData<{
      items: Provider[];
      terpotong: boolean;
      versiBaris: Record<string, number>;
    }>(['providers']);
    expect(cache?.terpotong).toBe(true);
    expect(
      cache?.items.find((x) => x.id === 'prov-openai')?.display_name,
    ).toBe('OpenAI Production');
    expect(cache?.versiBaris['prov-openai']).toBe(0);
  });

  it('#10 cache lebih baru terpotong: metadata dari cache, bukan respons ditolak', async () => {
    mockSummaryFn.mockImplementation(async () => MOCK_SUMMARY);
    mockSeriesFn.mockImplementation(async () => ({ points: MOCK_SERIES }));
    mockOverviewFn.mockImplementation(async () => MOCK_OVERVIEW);
    mockRequestsFn.mockImplementation(async () => ({ items: MOCK_REQUESTS }));
    mockProvidersFn.mockImplementation(async () => ({
      items: [MOCK_PROVIDERS[0]],
      terpotong: false,
    }) as never);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const versiCache = versiPermintaanDaftarProviderKini() + 100;
    queryClient.setQueryData(['providers'], {
      items: MOCK_PROVIDERS,
      terpotong: true,
      versiPermintaan: versiCache,
      versiBaris: { 'prov-openai': versiCache, 'prov-anthropic': versiCache },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Dashboard onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText(/mungkin tidak lengkap/, {}, { timeout: 10000 }),
    ).toBeInTheDocument();
    expect(screen.getByText('Claude Anthropic')).toBeInTheDocument();
    const cache = queryClient.getQueryData<{ terpotong: boolean }>([
      'providers',
    ]);
    expect(cache?.terpotong).toBe(true);
  });
});
