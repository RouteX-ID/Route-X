import React from 'react';
import {
  Cpu,
  Share2,
  ShieldCheck,
  Clock,
  CheckCircle2,
  ArrowDown,
  ArrowUp,
} from 'lucide-react';
import { Badge } from '../common/Badge';
import type { SystemOverview } from '../../types';
import { formatBytes, formatUptime } from './utils';
import { formatPersen, formatDesimal } from '../../lib/formatToken';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface SystemTelemetrySectionProps {
  overview: SystemOverview | null;
}

// Ambang warna batang telemetri (W2-15): di bawah ambang ini batang
// NETRAL (aksen / redup #33608F ala .bar-fill.soft sampel); warna
// hangat hanya tampil di atas ambang yang dinyatakan di sini —
// amber mulai 80%, rose mulai 95%. Batang yang selalu berwarna
// (CPU selalu amber, Rx selalu cyan) melanggar aturan itu.
const AMBANG_BATANG_AMBER = 80;
const AMBANG_BATANG_ROSE = 95;

const warnaBatangPersen = (pct: number): string => {
  if (pct >= AMBANG_BATANG_ROSE) return 'bg-rose-400';
  if (pct >= AMBANG_BATANG_AMBER) return 'bg-amber-400';
  return 'bg-accent';
};

// B-313: selama overview belum tiba, SEMUA angka di seksi ini —
// termasuk sub-angka — memakai penanda "—". Bawaan seperti
// `?? 0`, `|| 'DIRECT'`, dan terutama `?? 1` pada container_cpu_cap
// menampilkan konstanta karangan seolah terukur.
//
// W2-04: seksi ini bukan lagi 4 kartu bertumpuk (bg/border/radius/
// shadow + tile ikon) — bentuknya baris-baris polos berpemisah garis
// tipis meniru ProviderHealthMatrix, sesuai kunci Calm Console.
export const SystemTelemetrySection: React.FC<SystemTelemetrySectionProps> = ({ overview }) => {
  const { t, tJamak } = useBahasa();
  const hostRAMPct =
    overview?.host_ram_total_bytes && overview.host_ram_total_bytes > 0
      ? Math.min(
          100,
          Math.max(0, ((overview.host_ram_used_bytes || 0) / overview.host_ram_total_bytes) * 100)
        )
      : 0;
  const proxyCpuPct = Math.min(100, Math.max(0, overview?.proxy_cpu_pct ?? 0));
  const rxPct =
    overview?.net_total_bytes && overview.net_total_bytes > 0
      ? Math.min(100, Math.round(((overview.net_recv_bytes || 0) / overview.net_total_bytes) * 100))
      : 0;
  const txPct =
    overview?.net_total_bytes && overview.net_total_bytes > 0
      ? Math.min(100, Math.round(((overview.net_sent_bytes || 0) / overview.net_total_bytes) * 100))
      : 0;

  const judulKelas = 'text-xs font-semibold text-text-primary block';
  const subKelas = 'text-[11px] text-text-muted font-mono';
  const nilaiKelas = 'text-lg font-bold text-text-primary font-mono tracking-tight';

  return (
    <div>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-4 h-4 text-accent-text" />
          <h3 className="text-sm font-semibold text-text-primary tracking-tight">
            {t('dasbor.judulTelemetri')}
          </h3>
        </div>
      </div>

      <div className="divide-y divide-border/60">
        {/* Baris 1: Memory */}
        <div className="py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-text-secondary" aria-hidden="true" />
              <div>
                <span className={judulKelas}>{t('dasbor.memoriGateway')}</span>
                <span className={subKelas}>{t('dasbor.rssProses')}</span>
              </div>
            </div>
            <Badge variant="neutral" className="text-[11px] font-mono">
              {overview?.go_version || '-'}
            </Badge>
          </div>

          <div className="mt-3">
            <div className={nilaiKelas}>
              {overview ? formatBytes(overview.process_rss_bytes) : '-'}
            </div>
          </div>

          {/* Progress bar host RAM — netral, hangat hanya ≥ ambang */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-text-secondary mb-1.5 font-mono">
              <span>{overview ? t('dasbor.hostRam', { persen: formatPersen(hostRAMPct) }) : t('dasbor.hostRamKosong')}</span>
              <span className="text-text-muted">
                {overview
                  ? `${formatBytes(overview.host_ram_used_bytes)} / ${formatBytes(overview.host_ram_total_bytes)}`
                  : '-'}
              </span>
            </div>
            <div className="w-full h-1.5 bg-bg-surface-3 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${warnaBatangPersen(hostRAMPct)}`}
                style={{ width: `${hostRAMPct}%` }}
              />
            </div>
          </div>

          {/* Breakdown rows */}
          <div className="mt-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.ramKontainer')}</span>
              <span className="font-mono text-text-secondary">
                {overview ? formatBytes(overview.container_ram_bytes) : '-'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.heapGo')}</span>
              <span className="font-mono text-text-secondary">
                {overview ? formatBytes(overview.go_heap_bytes) : '-'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.siklusGc')}</span>
              <span className="font-mono text-text-secondary font-medium">
                {overview ? overview.num_gc : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Baris 2: Network */}
        <div className="py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-text-secondary" aria-hidden="true" />
              <div>
                <span className={judulKelas}>{t('dasbor.lajuIo')}</span>
                <span className={subKelas}>{t('dasbor.totalTrafikJaringan')}</span>
              </div>
            </div>
            <div className="px-2 py-0.5 rounded-full bg-bg-surface-2 border border-border text-[11px] font-mono text-text-secondary font-medium">
              {overview ? `${formatDesimal(overview.net_rate_mb_s ?? 0)} MB/s` : '—'}
            </div>
          </div>

          <div className="mt-3">
            <div className={nilaiKelas}>
              {overview ? formatBytes(overview.net_total_bytes) : '-'}
            </div>
            <span className="text-[11px] text-text-muted font-mono block mt-0.5">
              {t('dasbor.sejakMulai')}
            </span>
          </div>

          {/* Breakdown rows with indicator bars — keduanya netral:
              Rx aksen, Tx redup #33608F (varian .bar-fill.soft). */}
          <div className="mt-4 space-y-2.5 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-text-muted flex items-center gap-1">
                  <ArrowDown className="w-3 h-3 text-text-muted" /> {t('dasbor.masukRx')}
                </span>
                <span className="font-mono text-text-secondary">
                  {overview
                    ? `${formatBytes(overview.net_recv_bytes)} · ${formatDesimal(overview.net_recv_rate_mb_s ?? 0)} MB/s`
                    : '-'}
                </span>
              </div>
              <div className="w-full h-1 bg-bg-surface-3 rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent rounded-full transition-all duration-500"
                  style={{ width: `${rxPct}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-text-muted flex items-center gap-1">
                  <ArrowUp className="w-3 h-3 text-text-muted" /> {t('dasbor.keluarTx')}
                </span>
                <span className="font-mono text-text-secondary">
                  {overview
                    ? `${formatBytes(overview.net_sent_bytes)} · ${formatDesimal(overview.net_sent_rate_mb_s ?? 0)} MB/s`
                    : '-'}
                </span>
              </div>
              <div className="w-full h-1 bg-bg-surface-3 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#33608F] rounded-full transition-all duration-500"
                  style={{ width: `${txPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Baris 3: Egress Pool */}
        <div className="py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-text-secondary" aria-hidden="true" />
              <div>
                <span className={judulKelas}>
                  {t('dasbor.egressTunnel')}
                </span>
                <span className={subKelas}>{t('dasbor.proxy')}</span>
              </div>
            </div>
            <div className="px-2 py-0.5 rounded-full bg-bg-surface-2 border border-border text-[11px] font-mono text-text-secondary font-medium">
              {overview ? overview.egress_active_mode || '—' : '—'}
            </div>
          </div>

          <div className="mt-3">
            <div className={nilaiKelas}>
              {overview ? overview.egress_total_routes : '—'}
            </div>
            <span className="text-[11px] text-text-muted font-mono block mt-0.5">
              {t('dasbor.jalurKeluar')}
            </span>
          </div>

          {/* Breakdown rows */}
          <div className="mt-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.httpSocks')}</span>
              <span className="font-mono text-text-secondary">
                {overview ? overview.egress_http_count : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.statusTunnel')}</span>
              {!overview ? (
                <span className="font-mono text-text-secondary">—</span>
              ) : overview.egress_active_mode === 'PROXIES on' ? (
                <span className="text-emerald-400 font-mono text-[11px] flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3 h-3" /> {t('dasbor.beroperasi')}
                </span>
              ) : overview.egress_active_mode === 'DIRECT' ? (
                <span className="text-text-muted font-mono text-[11px] flex items-center gap-1">
                  {t('dasbor.peruteanLangsung')}
                </span>
              ) : (
                <span className="font-mono text-text-secondary">—</span>
              )}
            </div>
          </div>
        </div>

        {/* Baris 4: Uptime & CPU */}
        <div className="py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-text-secondary" aria-hidden="true" />
              <div>
                <span className={judulKelas}>{t('dasbor.waktuAktifKomputasi')}</span>
                <span className={subKelas}>
                  {t('dasbor.pid', { pid: overview?.pid || '-' })}
                </span>
              </div>
            </div>
            <Badge variant="neutral" className="text-[11px] font-mono">
              {overview?.container_cpu_cap != null
                ? tJamak('dasbor.intiSatu', 'dasbor.intiLain', overview.container_cpu_cap, { jumlah: formatDesimal(overview.container_cpu_cap) })
                : '—'}
            </Badge>
          </div>

          <div className="mt-3">
            <div className={nilaiKelas}>
              {overview ? formatUptime(overview.uptime_seconds) : '-'}
            </div>
          </div>

          {/* Progress bar Proxy CPU — netral, hangat hanya ≥ ambang */}
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-text-secondary mb-1.5 font-mono">
              <span>{t('dasbor.proxyCpu')}</span>
              <span className="text-text-primary font-medium">
                {overview ? formatPersen(overview.proxy_cpu_pct ?? 0) : '—'}
              </span>
            </div>
            <div className="w-full h-1.5 bg-bg-surface-3 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${warnaBatangPersen(proxyCpuPct)}`}
                style={{ width: `${proxyCpuPct}%` }}
              />
            </div>
          </div>

          {/* Breakdown rows */}
          <div className="mt-4 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.hostCpu')}</span>
              <span className="font-mono text-text-secondary">
                {overview ? formatPersen(overview.host_cpu_pct ?? 0) : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-muted">{t('dasbor.goroutines')}</span>
              <span className="font-mono text-text-secondary font-medium">
                {overview ? overview.num_goroutine : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
