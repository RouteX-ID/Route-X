import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { SystemHealth } from './SystemHealth';
import { Observability } from './Observability';
import { ToastProvider } from '../context/ToastContext';
import type { BackgroundJob, CircuitBreakerStatus, SystemOverview } from '../types';

// Spec pengunci halaman Kesehatan Sistem (Refaktor UI/UX Des 2026).
// Isi kesehatan dulu tercecer di empat tempat (SystemHealthSection di
// dasar Observabilitas, kartu "Server Aktif & Pool Koneksi" + tombol
// Uji Latensi di kepala Observabilitas, runtime telemetri terlipat di
// Dasbor, panel pemutus sirkuit di Perutean); kini satu halaman:
// strip KPI → Pemeriksaan → Pemutus Sirkuit → Pekerja Latar → Runtime.
// Spec ini mengunci struktur itu (empat seksi, satu panel per seksi,
// pekerja = baris di SATU panel, tautan cache ke tab Cache Pengaturan,
// Uji Latensi di sini dan tidak di Analitik) dan memindahkan asersi
// Uji Latensi Observability.spec (B-225/B-1066) dan
// Observability.uiux19.spec (B-1051) ke rumah barunya.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const diagMock = vi.fn();
const jobsMock = vi.fn();
const overviewMock = vi.fn();
const cacheMock = vi.fn();
const healthMock = vi.fn();
const breakersMock = vi.fn();
const resetMock = vi.fn();
const triggerMock = vi.fn();
const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      system: {
        diagnostics: () => diagMock(),
        jobs: () => jobsMock(),
        overview: () => overviewMock(),
        cacheStats: () => cacheMock(),
        triggerJob: (nama: string) => triggerMock(nama),
      },
      observability: {
        health: () => healthMock(),
        series: (...a: unknown[]) => seriesMock(...a),
        breakdown: (...a: unknown[]) => breakdownMock(...a),
        summary: (...a: unknown[]) => summaryMock(...a),
      },
      breakers: {
        list: () => breakersMock(),
        reset: (p: string, m: string) => resetMock(p, m),
      },
      providers: { listAll: () => Promise.resolve({ items: [] }) },
      routing: { listAll: () => Promise.resolve({ items: [] }) },
      models: { listAll: () => Promise.resolve({ items: [] }) },
    },
  };
});

const diagOk = {
  version: 'v-uji-1',
  go_version: 'go1.27',
  uptime_seconds: 120,
  num_goroutine: 42,
  memory: { alloc_bytes: 10 * 1048576 },
  db_pool: { total_conns: 3, idle_conns: 1, acquired_conns: 2, max_conns: 10 },
};

const OVERVIEW: SystemOverview = {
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
  egress_active_mode: 'PROXIES on',
  container_cpu_cap: 2,
  proxy_cpu_pct: 1,
  host_cpu_pct: 5,
  num_goroutine: 42,
};

// Sebelas pekerja nyata gateway (jumlah yang dulu menjadi sebelas
// kartu "Jalankan Sekarang" selebar kartu).
const NAMA_PEKERJA = [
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

const JOBS: BackgroundJob[] = NAMA_PEKERJA.map((name, i) => ({
  name,
  interval: 'every 1m',
  last_status: i === 2 ? 'failed' : 'ok',
  last_run_at: '2026-12-20T01:00:00Z',
  last_duration_ms: 10 + i,
  last_error: i === 2 ? 'retensi: relasi request_logs terkunci' : undefined,
}));

const BREAKER_OPEN: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'open',
  failure_count: 7,
};

beforeEach(() => {
  vi.clearAllMocks();
  diagMock.mockResolvedValue(diagOk);
  jobsMock.mockResolvedValue({ items: JOBS });
  overviewMock.mockResolvedValue(OVERVIEW);
  cacheMock.mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
  healthMock.mockResolvedValue({ providers: [{ status: 'healthy' }] });
  breakersMock.mockResolvedValue({ items: [] });
  resetMock.mockResolvedValue({});
  triggerMock.mockResolvedValue({ message: 'Pekerja dipicu' });
  seriesMock.mockResolvedValue({
    points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }],
  });
  breakdownMock.mockResolvedValue({ items: [] });
  summaryMock.mockResolvedValue({
    total_requests: 10, error_requests: 0, error_rate: 0, total_tokens: 100, total_cost_usd: 0.1,
  });
});

function renderHalaman(onNavigate = vi.fn()) {
  return render(
    <ToastProvider>
      <SystemHealth onNavigate={onNavigate} />
    </ToastProvider>,
  );
}

const KELAS_PANEL = ['rounded-xl', 'bg-bg-surface-1/40', 'border', 'border-border/60'];

function seksi(judul: string): HTMLElement {
  const h2 = screen.getByRole('heading', { level: 2, name: judul });
  const el = h2.closest('section');
  if (!el) throw new Error(`seksi "${judul}" tidak ditemukan`);
  return el as HTMLElement;
}

describe('SystemHealth — struktur halaman (Refaktor UI/UX Des 2026)', () => {
  it('merender keempat seksi berurutan Pemeriksaan → Pemutus Sirkuit → Pekerja Latar → Runtime', async () => {
    renderHalaman();
    await screen.findByText('GAGAL');

    const judul = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(judul).toEqual(['Pemeriksaan', 'Pemutus Sirkuit', 'Pekerja Latar', 'Runtime']);
  });

  it('SATU panel samar per seksi dan TANPA panel di dalam panel', async () => {
    renderHalaman();
    await screen.findByText('GAGAL');

    for (const judul of ['Pemeriksaan', 'Pemutus Sirkuit', 'Pekerja Latar', 'Runtime']) {
      const el = seksi(judul);
      for (const k of KELAS_PANEL) expect(el.classList.contains(k), `${judul}: ${k}`).toBe(true);
      // Tidak ada keturunan yang berbentuk panel/kartu lagi.
      const bersarang = Array.from(el.querySelectorAll<HTMLElement>('*')).filter(
        (d) =>
          (d.classList.contains('rounded-xl') || d.classList.contains('rounded-card')) &&
          Array.from(d.classList).some((c) => c.startsWith('border')),
      );
      expect(bersarang, judul).toHaveLength(0);
    }
  });

  it('strip KPI tampil dengan empat sel jujur — sebelum uji: "Belum diuji" + "—" (bukan 0/5)', async () => {
    renderHalaman();
    const strip = await screen.findByLabelText('Ringkasan kesehatan sistem');
    for (const label of ['Status Keseluruhan', 'Pemeriksaan Lulus', 'Sirkuit Terbuka', 'Pekerja Gagal']) {
      expect(within(strip).getByText(label)).toBeInTheDocument();
    }
    expect(within(strip).getByText('Belum diuji')).toBeInTheDocument();
    expect(within(strip).queryByText('0/5')).toBeNull();
    // Angka dari data API nyata: 1 pekerja gagal dari 11, 0 sirkuit terbuka.
    await waitFor(() => expect(within(strip).getByText('dari 11 pekerja terdaftar')).toBeInTheDocument());
    expect(within(strip).getByText('1')).toBeInTheDocument();
    expect(within(strip).getByText('dari 0 sirkuit dipantau')).toBeInTheDocument();
  });

  it('strip KPI sesudah Uji Langsung sehat: "Sehat" + "5/5"', async () => {
    jobsMock.mockResolvedValue({ items: JOBS.map((j) => ({ ...j, last_status: 'ok' as const })) });
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: /uji langsung gateway/i }));
    const strip = screen.getByLabelText('Ringkasan kesehatan sistem');
    expect(await within(strip).findByText('5/5')).toBeInTheDocument();
    expect(within(strip).getByText('Sehat')).toBeInTheDocument();
  });

  it('sirkuit terbuka terhitung di strip KPI dan panel pemutus memakai baris, bukan kartu', async () => {
    breakersMock.mockResolvedValue({ items: [BREAKER_OPEN] });
    renderHalaman();
    const baris = await screen.findByTestId('breaker-prov-1-gpt-5');
    expect(baris.tagName).toBe('LI');
    const strip = screen.getByLabelText('Ringkasan kesehatan sistem');
    expect(within(strip).getByText('dari 1 sirkuit dipantau')).toBeInTheDocument();
  });

  it('Pulihkan sirkuit dari halaman ini: konfirmasi danger lalu api.breakers.reset', async () => {
    breakersMock.mockResolvedValue({ items: [BREAKER_OPEN] });
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: /Pulihkan sirkuit untuk penyedia prov-1/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Setel Ulang Pemutus Sirkuit' }));
    await waitFor(() => expect(resetMock).toHaveBeenCalledWith('prov-1', 'gpt-5'));
  });
});

describe('SystemHealth — pekerja latar sebagai baris padat di SATU panel', () => {
  it('sebelas pekerja = sebelas baris di satu daftar, masing-masing satu tombol Jalankan ringkas', async () => {
    renderHalaman();
    const panel = seksi('Pekerja Latar');
    await within(panel).findByText('Pemeriksa Kesehatan Penyedia');

    const baris = within(panel).getAllByTestId(/^pekerja-/);
    expect(baris).toHaveLength(11);
    const induk = new Set(baris.map((b) => b.parentElement));
    expect(induk.size).toBe(1);
    expect(baris[0].tagName).toBe('LI');
    // Tidak ada kartu per pekerja (Card ber-rounded-card) lagi.
    expect(panel.querySelector('.rounded-card')).toBeNull();
    // Tombol ringkas per baris: nama aksesibel menyebut pekerjanya.
    expect(within(panel).getAllByRole('button', { name: /^Jalankan .+ sekarang$/ })).toHaveLength(11);
    expect(within(panel).queryByText('Jalankan Sekarang')).toBeNull();
  });

  it('rincian eksekusi + galat terakhir ada di Drawer yang dibuka dari baris', async () => {
    renderHalaman();
    const panel = seksi('Pekerja Latar');
    // Galat terakhir TIDAK dibentangkan di baris.
    await within(panel).findByText('Pembersih Retensi');
    expect(screen.queryByText('retensi: relasi request_logs terkunci')).toBeNull();

    fireEvent.click(within(screen.getByTestId('pekerja-retention_cleaner')).getByRole('button', { name: /^Pembersih Retensi/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('retensi: relasi request_logs terkunci')).toBeInTheDocument();
    expect(within(dialog).getByText('retention_cleaner')).toBeInTheDocument();
    // Footer drawer membawa aksi lengkap "Jalankan Sekarang".
    fireEvent.click(within(dialog).getByRole('button', { name: /Jalankan Pembersih Retensi sekarang/ }));
    await waitFor(() => expect(triggerMock).toHaveBeenCalledWith('retention_cleaner'));
  });
});

describe('SystemHealth — tautan Pemeriksaan', () => {
  it('tautan di baris cache membuka tab Cache Pengaturan lewat onNavigate; tautan pemutus lama hilang', async () => {
    const onNavigate = vi.fn();
    renderHalaman(onNavigate);
    const barisCache = await screen.findByTestId('pemeriksaan-response-cache');
    fireEvent.click(within(barisCache).getByRole('button', { name: /Atur cache/ }));
    expect(onNavigate).toHaveBeenCalledWith('/system/settings?tab=cache');
    // Pemutus sirkuit kini di halaman yang sama — tautan silang
    // "… ada di Perutean & Failover" tidak boleh kembali.
    expect(screen.queryByText(/ada di Perutean & Failover/)).toBeNull();
    expect(screen.queryByText(/Kontrol cache respons ada di Pengaturan/)).toBeNull();
  });
});

describe('SystemHealth — Uji Latensi pindah dari Analitik ke sini', () => {
  it('tombol Uji Latensi ada di kepala halaman (sekunder) dan hasil suksesnya terumumkan (B-1066)', async () => {
    renderHalaman();
    const tombol = await screen.findByRole('button', { name: /uji latensi gateway/i });
    expect(tombol.className).not.toContain('bg-accent');
    await waitFor(() => expect(tombol).not.toBeDisabled());
    fireEvent.click(tombol);
    const hasil = await screen.findByText(/Uji latensi berhasil: latensi \d+ ms\./);
    expect(hasil).toHaveAttribute('role', 'status');
  });

  it('Uji Latensi gagal → pesan galat eksplisit tampil (B-225, dari Observability.spec)', async () => {
    renderHalaman();
    const tombol = await screen.findByRole('button', { name: /uji latensi gateway/i });
    await waitFor(() => expect(tombol).not.toBeDisabled());
    diagMock.mockRejectedValue(new Error('diagnostik tidak terjangkau'));
    fireEvent.click(tombol);
    expect(await screen.findByText(/Uji latensi gagal: diagnostik tidak terjangkau/)).toBeInTheDocument();
  });

  it('lapis 1: klik kedua selama uji berjalan tidak memanggil diagnostik kedua (B-1051, dari Observability.uiux19.spec)', async () => {
    renderHalaman();
    const tombol = await screen.findByRole('button', { name: /uji latensi gateway/i });
    await waitFor(() => expect(diagMock).toHaveBeenCalledTimes(1));
    const panggilanAwal = diagMock.mock.calls.length;

    let resolve!: (v: typeof diagOk) => void;
    const promise = new Promise<typeof diagOk>((r) => {
      resolve = r;
    });
    diagMock.mockImplementation(() => promise);
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(diagMock.mock.calls.length).toBe(panggilanAwal + 1);
    fireEvent.click(tombol);
    expect(diagMock.mock.calls.length).toBe(panggilanAwal + 1);

    await act(async () => {
      resolve(diagOk);
    });
    await waitFor(() => expect(tombol).not.toBeDisabled());
  });

  it('halaman Analitik tidak lagi memuat Uji Latensi, Uji Langsung, maupun kartu Server Aktif', async () => {
    render(
      <ToastProvider>
        <Observability onNavigate={vi.fn()} />
      </ToastProvider>,
    );
    expect(await screen.findByText('Komposisi Lalu Lintas')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /uji latensi gateway/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /uji langsung gateway/i })).toBeNull();
    expect(screen.queryByText('Server Aktif & Pool Koneksi')).toBeNull();
    expect(diagMock).not.toHaveBeenCalled();
    expect(jobsMock).not.toHaveBeenCalled();
  });
});

describe('SystemHealth — panel Runtime menggabungkan overview + diagnostik', () => {
  it('satu daftar definisi memuat butir dari /system/overview dan /system/diagnostics', async () => {
    renderHalaman();
    const panel = seksi('Runtime');
    expect(await within(panel).findByText('v-uji-1')).toBeInTheDocument();
    expect(within(panel).getAllByRole('definition').length).toBeGreaterThan(10);
    expect(panel.querySelectorAll('dl')).toHaveLength(1);
    // Dari overview: status tunnel mengikuti mode aktif (FE-29).
    expect(within(panel).getByText('Beroperasi')).toBeInTheDocument();
    // Dari diagnostik: pool PostgreSQL terukur.
    expect(within(panel).getByText('3 / 10')).toBeInTheDocument();
  });
});
