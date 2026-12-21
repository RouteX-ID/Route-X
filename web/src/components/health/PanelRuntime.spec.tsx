import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { PanelRuntime } from './PanelRuntime';
import type { Diagnostics, SystemOverview } from '../../types';

// Panel Runtime Kesehatan Sistem (Refaktor UI/UX Des 2026) menggabungkan
// dua permukaan lama: SystemTelemetrySection (Dasbor, /system/overview)
// dan kartu "Server Aktif & Pool Koneksi" (Observabilitas,
// /system/diagnostics). Asersi kejujuran keduanya dipindah ke sini:
// - B-313 (dulu SystemTelemetrySection.spec): overview belum tiba →
//   "—", bukan konstanta karangan ("1.0 cores", "0.0 MB/s", "DIRECT").
// - B-615 (dulu Observability.fase28.spec): blok db_pool absen → "—"
//   + "tidak tersedia", bukan "0 / 0".
// - B-1443 (dulu Observability.b1443.spec): memori dari DTO asli
//   memory.alloc_bytes, bukan memory_allocated_mb yang tak pernah ada.

const DIAG_DASAR: Diagnostics = {
  version: 'v-test',
  uptime_seconds: 60,
  go_version: 'go1.27',
  num_goroutine: 42,
  db_pool: { total_conns: 0, idle_conns: 0, acquired_conns: 2, max_conns: 10 },
};

describe('PanelRuntime — overview kosong (B-313, dari SystemTelemetrySection.spec)', () => {
  it('overview null menampilkan penanda belum terukur, bukan angka karangan', () => {
    render(<PanelRuntime overview={null} diag={null} />);

    expect(screen.queryByText('1.0 cores')).not.toBeInTheDocument();
    expect(screen.queryByText('1 inti')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0 MB/s')).not.toBeInTheDocument();
    expect(screen.queryByText('DIRECT')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
    // Penanda jujur yang sama dengan nilai utama panel ini.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('SATU daftar definisi 2 kolom ponsel / 4 kolom desktop (Calm Console)', () => {
    const { container } = render(<PanelRuntime overview={null} diag={DIAG_DASAR} />);
    const dl = container.querySelectorAll('dl');
    expect(dl).toHaveLength(1);
    expect(dl[0].className).toContain('grid-cols-2');
    expect(dl[0].className).toContain('lg:grid-cols-4');
  });
});

describe('PanelRuntime — gerbang db_pool (B-615, dari Observability.fase28.spec)', () => {
  it('diagnostics tanpa db_pool → pool "—" + "tidak tersedia", BUKAN "0 / 0"', () => {
    render(<PanelRuntime overview={null} diag={{ ...DIAG_DASAR, db_pool: undefined }} />);

    const pool = screen.getByTestId('runtime-pool');
    expect(within(pool).getByText('—')).toBeInTheDocument();
    expect(screen.getByText('Blok db_pool tidak tersedia dari endpoint diagnostik')).toBeInTheDocument();
    expect(screen.queryByText('0 / 0')).not.toBeInTheDocument();
    expect(screen.queryByText(/Nganggur: 0/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Terpakai: 0/)).not.toBeInTheDocument();
  });

  it('kontrol: db_pool ada → "0 / 10" + label nganggur/terpakai Indonesia, tanpa pesan tidak-tersedia', () => {
    render(<PanelRuntime overview={null} diag={DIAG_DASAR} />);

    const pool = screen.getByTestId('runtime-pool');
    expect(within(pool).getByText('0 / 10')).toBeInTheDocument();
    expect(within(pool).getByText('Nganggur: 0 · Terpakai: 2')).toBeInTheDocument();
    expect(screen.queryByText('Blok db_pool tidak tersedia dari endpoint diagnostik')).not.toBeInTheDocument();
  });
});

describe('PanelRuntime — Memori Terpakai dari DTO diagnostik asli (B-1443, dari Observability.b1443.spec)', () => {
  it('memori terukur 50 MiB (memory.alloc_bytes) tampil sebagai 50 MB, bukan 0 MB karangan', () => {
    render(
      <PanelRuntime
        overview={null}
        diag={{ ...DIAG_DASAR, version: 'v-test-pb38', memory: { alloc_bytes: 50 * 1048576 } as Diagnostics['memory'] }}
      />,
    );

    // Kontrol positif: bidang diagnostik lain dari DTO yang sama tampil.
    expect(screen.getByText('v-test-pb38')).toBeInTheDocument();
    expect(screen.getByText('Memori Terpakai')).toBeInTheDocument();
    expect(screen.getByText('50 MB')).toBeInTheDocument();
    expect(screen.queryByText('0 MB')).not.toBeInTheDocument();
  });

  it('tanpa blok memory dan tanpa overview → "—", bukan "0 MB"', () => {
    render(<PanelRuntime overview={null} diag={DIAG_DASAR} />);
    const memori = screen.getByTestId('runtime-memori');
    expect(within(memori).getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('0 MB')).not.toBeInTheDocument();
  });
});

describe('PanelRuntime — gabungan overview + diagnostik tanpa angka ganda', () => {
  const OVERVIEW: SystemOverview = {
    pid: 4242, os_arch: 'linux/amd64', uptime_seconds: 3600, go_version: 'go1.27',
    in_flight_requests: 0, process_rss_bytes: 1024, host_ram_total_bytes: 2048,
    host_ram_used_bytes: 1024, container_ram_bytes: 1024, go_heap_bytes: 512,
    go_sys_bytes: 512, stack_inuse_bytes: 128, num_gc: 10, net_total_bytes: 100,
    net_recv_bytes: 50, net_sent_bytes: 50, net_rate_mb_s: 0.1, net_recv_rate_mb_s: 0.05,
    net_sent_rate_mb_s: 0.05, egress_total_routes: 3, egress_http_count: 3,
    egress_active_mode: 'DIRECT', container_cpu_cap: 2.5, proxy_cpu_pct: 96, host_cpu_pct: 5,
    num_goroutine: 42,
  };

  it('versi Go dan goroutine tampil SEKALI walau kedua sumber memuatnya', () => {
    render(<PanelRuntime overview={OVERVIEW} diag={DIAG_DASAR} />);
    expect(screen.getAllByText('go1.27')).toHaveLength(1);
    expect(screen.getAllByText('42')).toHaveLength(1);
    expect(screen.getByText('PID 4242')).toBeInTheDocument();
    // Kuota CPU berlabel "inti" (B-1182), di bawah CPU proksi.
    expect(screen.getByText('2,5 inti')).toBeInTheDocument();
  });

  it('CPU proksi ≥95% berwarna status rose (ambang W2-15); di bawah ambang netral', () => {
    const { rerender } = render(<PanelRuntime overview={OVERVIEW} diag={null} />);
    const nilai = within(screen.getByTestId('runtime-cpu-proksi')).getByText('96,0%');
    expect(nilai.className).toContain('text-rose-400');
    rerender(<PanelRuntime overview={{ ...OVERVIEW, proxy_cpu_pct: 10 }} diag={null} />);
    expect(within(screen.getByTestId('runtime-cpu-proksi')).getByText('10,0%').className).toContain('text-text-primary');
  });
});
