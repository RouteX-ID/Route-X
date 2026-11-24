import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SystemHealthSection } from './components/observability/SystemHealthSection';
import { Card } from './components/common/Card';
import { EmptyState } from './components/common/EmptyState';
import { CircuitBreakersPanel } from './components/routing/CircuitBreakersPanel';
import { ToastProvider } from './context/ToastContext';

// Spec pengunci Batch B-1615 (keputusan Arpay 21 Nov 2026): panel
// tembus pandang samar yang DISUKAI Arpay di Dasbor — pasangan kelas
// `bg-bg-surface-1/40` + `border-border/60` milik wadah grafik
// TrafficChart — diterapkan ke kartu ringkasan Observabilitas yang
// belum memakainya, TANPA menyamaratakan: lantai kerja tetap padat.
//
// Tiga situs diterapkan, semuanya di SystemHealthSection dan semuanya
// lewat prop className Card (cn = tailwind-merge, jadi kelas konflik
// di titik pakai MENGGANTIKAN bawaan Card `bg-bg-surface` /
// `border-border` — komponen Card bersama TIDAK diubah):
//   1. Kartu "Daftar Periksa Kesehatan Gateway & Komponen Inti".
//   2. Kartu worker latar (jobs.map).
//   3. Kartu skeleton worker (kembaran muat situs 2 — preseden
//      TrafficChartSkeleton di Dashboard yang menyamai panel aslinya).
// Di main murni ketiga uji situs itu MERAH oleh asersi (kelas masih
// padat); sesudah penerapan hijau. Dua uji terakhir semula penjaga
// arah sebaliknya (lantai kerja tetap padat) — keduanya kemudian
// DIBALIK oleh keputusan yang lebih baru: B-1648 untuk Card +
// EmptyState, B-1650 untuk panel CircuitBreakers.
//
// PERUBAHAN ARAH B-1648 (keputusan Arpay 24 Nov 2026, opsi C — ubah
// komponen Card bersama secara global): penjaga pertama DIBALIK —
// Card polos dan EmptyState kini WAJIB samar global, menggantikan
// penjaga padat era B-1615. Penjaga kedua (CircuitBreakersPanel)
// saat itu tetap padat sebagai sisa bernama di luar mekanisme
// opsi C — sisa itu kemudian ditutup oleh B-1650 (lihat penjaga
// B-1650 di bawah).

const diagMock = vi.fn();
const jobsMock = vi.fn();
const cacheMock = vi.fn();
const healthMock = vi.fn();

vi.mock('./api/client', () => ({
  // Stub setia ekspor runtime api/client (pola SystemHealthSection.spec).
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
    system: {
      diagnostics: () => diagMock(),
      jobs: () => jobsMock(),
      cacheStats: () => cacheMock(),
      triggerJob: vi.fn(),
    },
    observability: {
      health: () => healthMock(),
    },
  },
}));

const diagOk = {
  version: 'v-test',
  num_goroutine: 42,
  db_pool: { max_conns: 10, acquired_conns: 2 },
};

const JOB_OK = {
  name: 'sync-model',
  interval: '5m',
  last_status: 'ok',
  last_run_at: '2026-11-07T15:00:00Z',
  last_duration_ms: 12,
};

beforeEach(() => {
  diagMock.mockReset().mockResolvedValue(diagOk);
  jobsMock.mockReset().mockResolvedValue({ items: [JOB_OK] });
  cacheMock
    .mockReset()
    .mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1, hit_ratio: 0.75 });
  healthMock.mockReset().mockResolvedValue({ providers: [{ status: 'healthy' }] });
});

function renderSection() {
  return render(
    <ToastProvider>
      <SystemHealthSection />
    </ToastProvider>,
  );
}

// Naik dari elemen isi ke wadah kartu terluar (yang memuat rounded-card).
function wadahKartu(dari: HTMLElement): HTMLElement {
  let el: HTMLElement | null = dari;
  while (el && !el.className.includes('rounded-card')) {
    el = el.parentElement;
  }
  if (!el) throw new Error('wadah kartu (rounded-card) tidak ditemukan');
  return el;
}

function token(el: HTMLElement): string[] {
  return el.className.split(/\s+/).filter(Boolean);
}

// Inti perlakuan B-1615: kedua kelas hadir DAN bg padat bawaan Card
// (`bg-bg-surface` sebagai token utuh) sudah tergantikan.
function expectPanelSamar(el: HTMLElement) {
  const t = token(el);
  expect(t).toContain('bg-bg-surface-1/40');
  expect(t).toContain('border-border/60');
  expect(t).not.toContain('bg-bg-surface');
}

describe('B-1615 — panel samar untuk kartu ringkasan Observabilitas', () => {
  it('kartu Daftar Periksa Kesehatan Gateway memakai panel samar', async () => {
    renderSection();
    const judul = await screen.findByText('Daftar Periksa Kesehatan Gateway & Komponen Inti');
    expectPanelSamar(wadahKartu(judul));
  });

  it('kartu worker latar memakai panel samar', async () => {
    renderSection();
    // Nama internal job tampil sebagai judul (label Indonesia) atau
    // subteks mono di dalam kartu yang sama.
    const nama = await screen.findByText('sync-model');
    expectPanelSamar(wadahKartu(nama));
  });

  it('kartu skeleton worker (keadaan muat) memakai panel samar yang sama', async () => {
    jobsMock.mockReset().mockReturnValue(new Promise(() => {}));
    renderSection();
    const kerangka = Array.from(document.querySelectorAll<HTMLElement>('.animate-pulse')).filter(
      (el) => el.className.includes('rounded-card'),
    );
    expect(kerangka.length).toBe(3);
    for (const el of kerangka) {
      expectPanelSamar(el);
    }
  });

  it('B-1648 opsi C: Card bersama polos + EmptyState kini samar global', () => {
    const { container } = render(
      <>
        <Card>isi kartu kerja</Card>
        <EmptyState icon={<span>i</span>} title="Keadaan kosong uji" />
      </>,
    );
    const kartuPolos = wadahKartu(screen.getByText('isi kartu kerja'));
    expect(token(kartuPolos)).toContain('bg-bg-surface-1/40');
    expect(token(kartuPolos)).toContain('border-border/60');
    expect(token(kartuPolos)).not.toContain('bg-bg-surface');

    const kosong = wadahKartu(screen.getByText('Keadaan kosong uji'));
    expect(token(kosong)).toContain('bg-bg-surface-1/40');
    expect(token(kosong)).toContain('border-border/60');
    expect(container).toBeTruthy();
  });

  // PERUBAHAN ARAH B-1650 (persetujuan Arpay 24 Nov 2026 — paket
  // temuan audit agy dikerjakan semua): penjaga padat panel
  // CircuitBreakers DIBALIK — panel ini kini WAJIB samar seperti
  // permukaan seksi lainnya; sisa bernama era B-1615/B-1648 ditutup.
  it('penjaga B-1650: panel CircuitBreakers (Routing) kini samar', () => {
    render(
      <CircuitBreakersPanel
        breakers={[]}
        providers={[]}
        rules={[]}
        models={[]}
        isBreakersLoading={false}
        breakersError={null}
        loadBreakers={vi.fn(async () => {})}
        handleResetBreaker={vi.fn(async () => {})}
      />,
    );
    const panel = document.querySelector<HTMLElement>('[class*="rounded-card"]');
    if (!panel) throw new Error('panel CircuitBreakers tidak ditemukan');
    expect(token(panel)).toContain('bg-bg-surface-1/40');
    expect(token(panel)).toContain('border-border/60');
  });
});
