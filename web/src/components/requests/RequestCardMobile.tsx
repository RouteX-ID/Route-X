import React from 'react';
import { formatTanggal, formatWaktu, formatDurasiMs } from '../../lib/formatWaktu';
import { ChevronRight } from 'lucide-react';
import { StatusDot } from '../common/StatusDot';
import { formatUSD } from '../../utils/money';
import { labelStatusBiaya, labelModel } from '../../lib/labelStatus';
import { formatAngka } from '../../lib/formatToken';
import type { RequestLog } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import {
  getHttpStatusDotVariant,
  getLatencyPillStyle,
  getHttpStatusColor,
} from './utils';

export interface RequestCardMobileProps {
  request: RequestLog;
  onInspect: (req: RequestLog) => void;
}

export const RequestCardMobile: React.FC<RequestCardMobileProps> = ({
  request,
  onInspect,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onInspect(request);
    }
  };

  const { t } = useBahasa();
  const latencyStyle = getLatencyPillStyle(request.duration_ms);
  const statusColor = getHttpStatusColor(request.status_code);

  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onClick={() => onInspect(request)}
      aria-label={t('permintaan.bukaDetailAria', { id: request.request_id })}
      className="p-3 hover:bg-bg-surface-2/60 active:bg-bg-surface-2 cursor-pointer transition-colors space-y-2.5 focus:outline-none focus-visible:bg-bg-surface-2 focus-visible:ring-1 focus-visible:ring-accent min-h-[44px]"
      data-testid={`request-card-mobile-${request.request_id}`}
    >
      {/* Baris 1: Status Code Pill, Model, & Waktu */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {/* P-03: kode status tampil SATU kali — badge di bawah.
              Titik berdiri sendiri tanpa teks kode polos pendamping. */}
          <StatusDot
            status={getHttpStatusDotVariant(request.status_code)}
            label=""
          />
          <span
            className={`font-mono font-bold text-xs px-1.5 py-0.5 rounded border ${statusColor.bg} ${statusColor.text} ${statusColor.border}`}
          >
            {request.status_code}
          </span>
          {/* B-1063: nilai penuh pada title elemen terpotong (pola
              B-890/B-963); nilai yang sama juga tampil PENUH di
              inspektor sebagai baris detail Model. */}
          <span
            className="font-mono text-xs font-semibold text-text-primary truncate max-w-[130px]"
            title={labelModel(request.requested_model || request.model_id)}
          >
            {labelModel(request.requested_model || request.model_id)}
          </span>
        </div>
        <span className="text-[11px] text-text-muted font-mono whitespace-nowrap">
          {/* Tanggal + jam (audit3 V-FF-35): dulu hanya jam, sehingga
              permintaan kemarin dan hari ini tak bisa dibedakan. */}
          {/* S-01: kini lewat formatter TERPUSAT (formatTanggal +
              formatWaktu) seperti permukaan lain — bentuk sebaris
              toLocaleString lama melewati lib/formatWaktu. */}
          {formatTanggal(request.created_at)}, {formatWaktu(request.created_at)}
        </span>
      </div>

      {/* Baris 2: Provider, Latency Pill, dan Token */}
      <div className="flex items-center justify-between text-[11px] font-mono text-text-secondary gap-2">
        <span className="text-text-muted truncate max-w-[140px] flex items-center gap-1">
          {/* B-1063: title nilai penuh pada nama provider terpotong;
              nilai PENUH juga tampil di inspektor (baris Provider). */}
          <span title={request.provider_name || request.provider_id || undefined}>
            {request.provider_name || request.provider_id || '-'}
          </span>
          {request.is_stream && (
            <span className="text-[11px] px-1 py-0.5 rounded bg-bg-surface-3 text-accent-text border border-border/50">
              SSE
            </span>
          )}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {/* Latency Pill */}
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-chip text-[11px] font-mono font-bold border ${latencyStyle.bg} ${latencyStyle.text} ${latencyStyle.border}`}
          >
            <span className={`w-1 h-1 rounded-full ${latencyStyle.dot}`} aria-hidden="true" />
            <span>{formatDurasiMs(request.duration_ms)}</span>
          </span>
          <span className="text-text-muted">·</span>
          {/* Monospaced Token Count — format sama dengan tabel
              desktop (W2-12; kini formatAngka id-ID, Polesan Q-04)
              + penanda lantai W2-01 */}
          <span className="text-emerald-400 font-semibold font-mono">
            {request.total_tokens != null ? `${formatAngka(request.total_tokens)} tok` : '-'}
            {request.usage_source === 'lantai' && (
              <span
                className="ml-1.5 font-mono text-[11px] font-normal text-text-muted"
                title={t('permintaan.tokenLantaiJudul')}
              >
                {t('permintaan.lantai')}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* Baris 3: Biaya, TTFT, & Klien — kolom yang dulu hanya ada di tabel
          desktop (V-FF-35), padahal kartu ini satu-satunya tampilan mobile. */}
      <div className="flex items-center justify-between text-[11px] font-mono text-text-secondary gap-2">
        <span className="text-text-primary font-semibold">
          {request.unpriced ? (
            <span className="text-amber-400" title={t('permintaan.belumAdaHargaJudul')}>
              {labelStatusBiaya('UNPRICED')}
            </span>
          ) : (
            formatUSD(request.cost_usd, 6)
          )}
        </span>
        <span className="text-text-muted">
          {request.ttft_ms != null ? `TTFT ${formatDurasiMs(request.ttft_ms)}` : 'TTFT -'}
        </span>
        {/* B-963: nilai penuh pada title elemen terpotong (pola B-890). */}
        <span className="text-text-muted truncate max-w-[110px]" title={request.client_ip || undefined}>{request.client_ip || '-'}</span>
      </div>

      {/* Baris 4: ID Request & Tombol Aksi */}
      <div className="flex items-center justify-between text-[11px] text-text-muted font-mono pt-1.5 border-t border-border/60">
        {/* B-963: nilai penuh pada title elemen terpotong (pola B-890). */}
        <span className="truncate max-w-[200px]" title={request.request_id}>ID: {request.request_id}</span>
        <span className="text-accent-text flex items-center gap-0.5 font-medium min-h-[32px] items-center">
          {t('permintaan.detail')} <ChevronRight className="w-3 h-3" aria-hidden="true" />
        </span>
      </div>
    </div>
  );
};
