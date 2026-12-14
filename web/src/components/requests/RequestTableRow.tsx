import React from 'react';
import { ChevronRight } from 'lucide-react';
import { StatusDot } from '../common/StatusDot';
import { kelasSelIsi } from '../common/DataTableShell';
import { formatUSD } from '../../utils/money';
import { labelStatusBiaya, labelModel } from '../../lib/labelStatus';
import { formatWaktu, formatTanggalWaktu, formatDurasiMs } from '../../lib/formatWaktu';
import { formatAngka } from '../../lib/formatToken';
import type { RequestLog } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import {
  getHttpStatusDotVariant,
  getLatencyPillStyle,
  getHttpStatusColor,
} from './utils';

export interface RequestTableRowProps {
  request: RequestLog;
  onInspect: (req: RequestLog) => void;
}

export const RequestTableRow: React.FC<RequestTableRowProps> = ({
  request,
  onInspect,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onInspect(request);
    }
  };

  const { t } = useBahasa();
  const latencyStyle = getLatencyPillStyle(request.duration_ms);
  const statusColor = getHttpStatusColor(request.status_code);
  // S-01: baris BUKAN hari ini wajib membawa tanggal — tanpa itu
  // permintaan lama tak bisa dibedakan dari permintaan hari ini
  // (kolom ini hanya menampilkan jam). Penanda dihitung dari
  // tanggal lokal yang sama dengan yang dirender formatter.
  const tanggalPermintaan = new Date(request.created_at);
  const sekarang = new Date();
  const hariIni =
    tanggalPermintaan.getFullYear() === sekarang.getFullYear() &&
    tanggalPermintaan.getMonth() === sekarang.getMonth() &&
    tanggalPermintaan.getDate() === sekarang.getDate();

  return (
    <tr
      role="button"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onClick={() => onInspect(request)}
      aria-label={t('permintaan.lihatDetailAria', { id: request.request_id, status: request.status_code })}
      className="hover:bg-bg-surface-2/60 active:bg-bg-surface-2 cursor-pointer transition-colors group focus:outline-none focus-visible:bg-bg-surface-2 focus-visible:ring-1 focus-visible:ring-accent"
      data-testid={`request-row-${request.request_id}`}
    >
      {/* Kolom 1: Status & Request ID */}
      <td className={kelasSelIsi}>
        <div className="flex items-center gap-2">
          {/* P-03: kode status tampil SATU kali — badge di bawah.
              Titik berdiri sendiri tanpa teks kode polos pendamping
              (label kosong menekan label bawaan StatusDot). */}
          <StatusDot
            status={getHttpStatusDotVariant(request.status_code)}
            label=""
          />
          <span
            className={`font-mono font-bold text-xs px-1.5 py-0.5 rounded border ${statusColor.bg} ${statusColor.text} ${statusColor.border}`}
          >
            {request.status_code}
          </span>
          {/* B-963: nilai penuh pada title elemen terpotong (pola B-890). */}
          <span className="font-mono font-medium text-text-primary truncate max-w-[140px]" title={request.request_id}>
            {request.request_id}
          </span>
        </div>
        <div className="text-[11px] text-text-muted font-mono mt-1 flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded bg-bg-surface-3/60 text-text-secondary border border-border/50 text-[11px]">
            {request.is_stream ? 'Stream (SSE)' : 'Unary HTTP'}
          </span>
        </div>
      </td>

      {/* Kolom 2: Model & Provider */}
      <td className={kelasSelIsi}>
        <div className="font-semibold text-text-primary flex items-center gap-1.5">
          <span>{labelModel(request.requested_model || request.model_id)}</span>
        </div>
        {/* B-1063: title nilai penuh pada nama provider terpotong
            (pola B-890/B-963); nilai PENUH juga tampil di inspektor. */}
        <div
          className="text-[11px] text-text-muted font-mono mt-0.5 truncate max-w-[160px]"
          title={request.provider_name || request.provider_id || undefined}
        >
          {request.provider_name || request.provider_id || '-'}
        </div>
      </td>

      {/* Kolom 3: Token & Biaya */}
      <td className={kelasSelIsi}>
        <div className="font-mono text-text-primary font-medium">
          {request.total_tokens != null ? `${formatAngka(request.total_tokens)} tok` : '-'}
          {/* W2-01: taksiran lantai WAJIB berlabel — teks redup yang
              selalu terlihat (bukan hanya tooltip). 'upstream' dan
              null (tidak tercatat) tampil polos tanpa penanda. */}
          {request.usage_source === 'lantai' && (
            <span
              className="ml-1.5 font-mono text-[11px] text-text-muted"
              title={t('permintaan.tokenLantaiJudul')}
            >
              {t('permintaan.lantai')}
            </span>
          )}
        </div>
        <div className="text-[11px] text-text-primary font-mono mt-0.5">
          {request.unpriced ? (
            <span className="text-amber-400" title={t('permintaan.belumAdaHargaJudul')}>
              {labelStatusBiaya('UNPRICED')}
            </span>
          ) : (
            formatUSD(request.cost_usd, 6)
          )}
        </div>
      </td>

      {/* Kolom 4: Durasi & Latency Pill & TTFT */}
      <td className={kelasSelIsi}>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-text-primary font-semibold">{formatDurasiMs(request.duration_ms)}</span>
          {/* Latency Pill (<100ms hijau, <300ms biru, >500ms kuning) */}
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-chip text-[11px] font-mono font-bold border ${latencyStyle.bg} ${latencyStyle.text} ${latencyStyle.border}`}
            title={t('permintaan.latensiJudul', { durasi: formatDurasiMs(request.duration_ms), label: latencyStyle.label })}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${latencyStyle.dot}`} aria-hidden="true" />
            <span>{latencyStyle.label}</span>
          </span>
        </div>
        <div className="text-[11px] text-text-muted font-mono mt-0.5">
          {request.ttft_ms != null ? `TTFT: ${formatDurasiMs(request.ttft_ms)}` : '-'}
        </div>
      </td>

      {/* Kolom 5: Waktu & Klien */}
      <td className={kelasSelIsi}>
        <div className="text-text-primary font-mono text-[11px]">
          {/* P-01: formatter terpusat id-ID 24 jam (dulu toLocaleTimeString
              locale bawaan — tampil "4:07:24 PM" pada peramban en-US). */}
          {/* S-01: baris bukan-hari-ini memakai formatTanggalWaktu —
              formatter yang sama persis dengan Log Audit
              ("14 Nov 2026, 08.15"); baris hari ini tetap jam saja. */}
          {hariIni ? formatWaktu(request.created_at) : formatTanggalWaktu(request.created_at)}
        </div>
        {/* B-963: nilai penuh pada title elemen terpotong (pola B-890). */}
        <div className="text-[11px] text-text-muted font-mono mt-0.5 truncate max-w-[120px]" title={request.client_ip || undefined}>
          {request.client_ip || '-'}
        </div>
      </td>

      {/* Kolom 6: Aksi */}
      <td className="py-3 px-4 text-right">
        {/* B-1673: "Detail" kini selalu terlihat redup (opacity-60)
            dan menyala penuh saat hover/fokus — sebelumnya
            opacity-0 membuat kolom Aksi tampak kosong dan baris
            tak terlihat dapat diklik. */}
        <span className="inline-flex items-center gap-1 text-accent-text transition-opacity font-medium">
          {t('permintaan.detail')} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </td>
    </tr>
  );
};
