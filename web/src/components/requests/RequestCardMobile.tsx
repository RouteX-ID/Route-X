import React from 'react';
import { formatTanggal, formatWaktu, formatDurasiMs } from '../../lib/formatWaktu';
import { ChevronRight } from 'lucide-react';
import { StatusDot } from '../common/StatusDot';
import { formatUSD } from '../../utils/money';
import { labelStatusBiaya, labelModel } from '../../lib/labelStatus';
import { formatAngka } from '../../lib/formatToken';
import type { RequestLog } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { getRequestDotVariant, getHttpStatusTextClass } from './utils';

export interface RequestCardMobileProps {
  request: RequestLog;
  onInspect: (req: RequestLog) => void;
}

// Refaktor UI/UX Des 2026 — kartu ponsel TENANG: dua baris teks di
// dalam panel hasil (baris berpemisah, bukan kotak per kartu). Dulu
// empat baris dengan badge kode berbingkai, chip SSE berbingkai, pil
// latensi berwarna, token hijau, dan garis pemisah ID di dalam kartu —
// lima permukaan kecil bersarang dalam satu entri. Kini:
//   1) titik status + kode + model ............ tanggal, jam
//   2) penyedia · latensi · token · biaya (redup, angka tabular)
// TTFT, IP klien, dan ID PENUH pindah ke drawer detail (satu ketuk),
// yang sejak refaktor ini memuat seluruh bidang tersebut.
export const RequestCardMobile: React.FC<RequestCardMobileProps> = ({
  request,
  onInspect,
}) => {
  const { t } = useBahasa();
  const namaModel = labelModel(request.requested_model || request.model_id);
  const namaPenyedia = request.provider_name || request.provider_id || '-';

  // Butir 13: kartu adalah <button> asli berlabel ringkasan nilai
  // (bukan div role=button berlabel id saja); isi di dalamnya span
  // (div di dalam tombol tidak sah).
  return (
    <button
      type="button"
      onClick={() => onInspect(request)}
      aria-label={t('permintaan.bukaDetailRingkasanAria', {
        id: request.request_id,
        model: namaModel,
        status: request.status_code,
        durasi: formatDurasiMs(request.duration_ms),
        token: request.total_tokens != null ? formatAngka(request.total_tokens) : '—',
        waktu: `${formatTanggal(request.created_at)}, ${formatWaktu(request.created_at)}`,
      })}
      className="block w-full text-left p-3 hover:bg-bg-surface-2/60 active:bg-bg-surface-2 cursor-pointer transition-colors space-y-1 focus:outline-none focus-visible:bg-bg-surface-2 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent min-h-[44px]"
      data-testid={`request-card-mobile-${request.request_id}`}
    >
      {/* Baris 1: status (P-03: kode SATU kali) + model, waktu di kanan. */}
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 min-w-0">
          <StatusDot status={getRequestDotVariant(request)} label="" />
          <span className={`font-mono text-xs font-medium tabular-nums ${getHttpStatusTextClass(request.status_code)}`}>
            {request.status_code}
          </span>
          {/* B-1063: nilai penuh pada title elemen terpotong; nilai yang
              sama tampil PENUH di drawer detail (baris Model). */}
          <span className="text-xs font-medium text-text-primary truncate" title={namaModel}>
            {namaModel}
          </span>
          {request.is_stream && (
            <span className="shrink-0 font-mono text-label text-text-muted">SSE</span>
          )}
        </span>
        {/* Tanggal + jam (audit3 V-FF-35, S-01: formatter TERPUSAT). */}
        <span className="text-label text-text-muted tabular-nums whitespace-nowrap">
          {formatTanggal(request.created_at)}, {formatWaktu(request.created_at)}
        </span>
      </span>

      {/* Baris 2: penyedia lalu angka-angka redup; chevron = affordance. */}
      <span className="flex items-center justify-between gap-2 text-label text-text-muted">
        {/* flex-wrap: di 320px angka-angka turun ke baris berikut alih-
            alih memeras nama penyedia menjadi elipsis kosong. */}
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
          <span className="max-w-full truncate text-text-secondary" title={namaPenyedia}>{namaPenyedia}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums whitespace-nowrap">{formatDurasiMs(request.duration_ms)}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums whitespace-nowrap">
            {request.total_tokens != null ? `${formatAngka(request.total_tokens)} tok` : '-'}
            {/* W2-01: penanda lantai tetap terlihat di ponsel. */}
            {request.usage_source === 'lantai' && (
              <span className="ml-1 font-mono" title={t('permintaan.tokenLantaiJudul')}>
                {t('permintaan.lantai')}
              </span>
            )}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums whitespace-nowrap">
            {request.unpriced ? (
              <span className="text-amber-400" title={t('permintaan.belumAdaHargaJudul')}>
                {labelStatusBiaya('UNPRICED')}
              </span>
            ) : (
              formatUSD(request.cost_usd, 6)
            )}
          </span>
        </span>
        <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      </span>
    </button>
  );
};
