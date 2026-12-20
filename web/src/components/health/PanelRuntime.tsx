import React, { useId } from 'react';
import type { Diagnostics, SystemOverview } from '../../types';
import { Skeleton } from '../common/Skeleton';
import { formatByte, formatDesimal, formatPersen } from '../../lib/formatToken';
import { formatDurasi } from '../../lib/formatWaktu';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { kelasPanelKesehatan } from './kelas';

// Panel "Runtime" Kesehatan Sistem (Refaktor UI/UX Des 2026). Dua
// permukaan lama digabung jadi SATU daftar definisi:
// - "Runtime Telemetri Gateway" (SystemTelemetrySection) yang terlipat
//   di dasar Dasbor — empat blok berbatang progres untuk ringkasan
//   sistem /system/overview;
// - kartu "Server Aktif & Pool Koneksi" Observabilitas — versi, Go,
//   pool PostgreSQL, goroutine, memori dari /system/diagnostics.
// Angka yang sama yang dulu tampil dua kali (versi Go, goroutine, heap
// = alloc pada runtime Go) kini satu butir. Kejujuran tetap: sumber
// yang belum tiba → "—" (B-313/B-615), bukan nol atau konstanta;
// status tunnel mengikuti MODE aktif, bukan hitungan rute (FE-29).

// Ambang warna persentase (W2-15): netral di bawah 80%, amber mulai
// 80%, rose mulai 95% — warna hanya untuk status.
function warnaPersen(pct: number): string {
  if (pct >= 95) return 'text-rose-400';
  if (pct >= 80) return 'text-amber-400';
  return 'text-text-primary';
}

interface Butir {
  id: string;
  label: string;
  nilai: React.ReactNode;
  sub?: React.ReactNode;
  kelasNilai?: string;
}

export interface PanelRuntimeProps {
  overview: SystemOverview | null;
  diag: Diagnostics | null;
  memuat?: boolean;
}

export const PanelRuntime: React.FC<PanelRuntimeProps> = ({ overview, diag, memuat = false }) => {
  const { t, tJamak } = useBahasa();
  const idJudul = useId();
  const o = overview;

  const ramHostPct =
    o && o.host_ram_total_bytes > 0
      ? Math.min(100, Math.max(0, ((o.host_ram_used_bytes || 0) / o.host_ram_total_bytes) * 100))
      : null;

  const statusTunnel = !o
    ? '—'
    : o.egress_active_mode === 'PROXIES on'
      ? t('dasbor.beroperasi')
      : o.egress_active_mode === 'DIRECT'
        ? t('dasbor.peruteanLangsung')
        : '—';

  const butir: Butir[] = [
    {
      id: 'versi',
      label: t('observabilitas.versiGateway'),
      nilai: diag ? diag.version || t('observabilitas.tidakTersedia') : '—',
    },
    {
      id: 'go',
      label: t('observabilitas.runtimeGo'),
      nilai: diag?.go_version || o?.go_version || '—',
    },
    {
      id: 'waktu-aktif',
      label: t('kesehatan.waktuAktif'),
      nilai: o ? formatDurasi(o.uptime_seconds) : diag ? formatDurasi(diag.uptime_seconds) : '—',
      sub: o ? t('dasbor.pid', { pid: o.pid }) : undefined,
    },
    {
      id: 'goroutine',
      label: t('dasbor.goroutines'),
      nilai: o ? o.num_goroutine : diag ? diag.num_goroutine : '—',
    },
    {
      id: 'pool',
      label: t('observabilitas.postgresqlPool'),
      // B-615: blok db_pool ABSEN → "—", bukan "0 / 0" karangan.
      nilai: diag?.db_pool ? `${diag.db_pool.total_conns ?? 0} / ${diag.db_pool.max_conns ?? 0}` : '—',
      sub: diag?.db_pool
        ? `${t('observabilitas.nganggur', { jumlah: diag.db_pool.idle_conns ?? 0 })} · ${t('observabilitas.terpakai', { jumlah: diag.db_pool.acquired_conns ?? 0 })}`
        : diag
          ? t('observabilitas.blokDbPool')
          : undefined,
    },
    {
      id: 'memori',
      label: t('observabilitas.memoriTerpakai'),
      // B-1443: sumber nyata DiagnosticsDTO.memory.alloc_bytes (heap
      // teralokasi); backend tidak pernah menerbitkan
      // memory_allocated_mb. Tanpa blok memory → "—", bukan "0 MB".
      nilai: diag?.memory
        ? `${Math.round(diag.memory.alloc_bytes / 1048576)} MB`
        : o
          ? formatByte(o.go_heap_bytes)
          : '—',
      sub: t('dasbor.heapGo'),
    },
    {
      id: 'rss',
      label: t('dasbor.memoriGateway'),
      nilai: o ? formatByte(o.process_rss_bytes) : '—',
      sub: t('dasbor.rssProses'),
    },
    {
      id: 'ram-kontainer',
      label: t('dasbor.ramKontainer'),
      nilai: o ? formatByte(o.container_ram_bytes) : '—',
    },
    {
      id: 'ram-host',
      label: t('kesehatan.ramHost'),
      nilai: ramHostPct !== null ? formatPersen(ramHostPct) : '—',
      kelasNilai: ramHostPct !== null ? warnaPersen(ramHostPct) : undefined,
      sub: o ? `${formatByte(o.host_ram_used_bytes)} / ${formatByte(o.host_ram_total_bytes)}` : undefined,
    },
    {
      id: 'cpu-proksi',
      label: t('dasbor.proxyCpu'),
      nilai: o ? formatPersen(o.proxy_cpu_pct ?? 0) : '—',
      kelasNilai: o ? warnaPersen(o.proxy_cpu_pct ?? 0) : undefined,
      // B-313: tanpa overview, kuota CPU belum terukur — bukan "1 inti".
      sub:
        o?.container_cpu_cap != null
          ? tJamak('dasbor.intiSatu', 'dasbor.intiLain', o.container_cpu_cap, { jumlah: formatDesimal(o.container_cpu_cap) })
          : undefined,
    },
    {
      id: 'cpu-host',
      label: t('dasbor.hostCpu'),
      nilai: o ? formatPersen(o.host_cpu_pct ?? 0) : '—',
      kelasNilai: o ? warnaPersen(o.host_cpu_pct ?? 0) : undefined,
    },
    {
      id: 'gc',
      label: t('dasbor.siklusGc'),
      nilai: o ? o.num_gc : '—',
    },
    {
      id: 'jaringan',
      label: t('dasbor.totalTrafikJaringan'),
      nilai: o ? formatByte(o.net_total_bytes) : '—',
      sub: o ? `${t('dasbor.lajuIo')} ${formatDesimal(o.net_rate_mb_s ?? 0)} MB/s` : undefined,
    },
    {
      id: 'rx',
      label: t('dasbor.masukRx'),
      nilai: o ? formatByte(o.net_recv_bytes) : '—',
      sub: o ? `${formatDesimal(o.net_recv_rate_mb_s ?? 0)} MB/s` : undefined,
    },
    {
      id: 'tx',
      label: t('dasbor.keluarTx'),
      nilai: o ? formatByte(o.net_sent_bytes) : '—',
      sub: o ? `${formatDesimal(o.net_sent_rate_mb_s ?? 0)} MB/s` : undefined,
    },
    {
      id: 'egress',
      label: t('dasbor.statusTunnel'),
      nilai: statusTunnel,
      kelasNilai: o?.egress_active_mode === 'PROXIES on' ? 'text-emerald-400' : undefined,
      sub: o
        ? `${t('dasbor.jalurKeluar')}: ${o.egress_total_routes} · ${t('dasbor.httpSocks')}: ${o.egress_http_count}`
        : undefined,
    },
  ];

  const belumAdaData = !o && !diag;

  return (
    <section aria-labelledby={idJudul} className={kelasPanelKesehatan}>
      <h2 id={idJudul} className="text-sm font-medium text-text-primary tracking-tight">
        {t('kesehatan.runtimeJudul')}
      </h2>
      {belumAdaData && memuat ? (
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 animate-pulse" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-2.5 w-20" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      ) : (
        <dl className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          {butir.map((b) => (
            <div key={b.id} className="min-w-0" data-testid={`runtime-${b.id}`}>
              {/* Ponsel sempit: label & nilai membungkus, bukan terpotong
                  ("2 jam 11 mnt …" di 320px) — Refaktor UI/UX Des 2026. */}
              <dt className="text-label text-text-muted break-words min-[480px]:truncate">{b.label}</dt>
              <dd className={`mt-0.5 text-sm font-mono tabular-nums break-words min-[480px]:truncate ${b.kelasNilai ?? 'text-text-primary'}`}>
                {b.nilai}
              </dd>
              {b.sub !== undefined && (
                <dd className="mt-0.5 text-label text-text-muted font-mono tabular-nums break-words">{b.sub}</dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
};
