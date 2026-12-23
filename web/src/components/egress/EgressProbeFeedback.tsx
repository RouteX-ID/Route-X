import React from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import type { EgressProbeResult } from '../../types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface EgressProbeFeedbackData {
  poolId: string;
  // Audit tahap 3: banner menyebut pool pemilik hasil agar
  // tidak salah atribusi saat beberapa pool diuji berurutan.
  poolName?: string;
  // Review 6454452066: bukti probe (IP/negara/PoP) yang sudah
  // tidak dapat diklaim sebagai jalur kini — konfigurasi pool
  // berubah sejak probe, atau reload biasa yang tidak dapat
  // membedakan rotasi kredensial tertopeng — dipertahankan
  // berlabel historis, bukan dihapus.
  historis?: boolean;
  // Review 6455343332: hasil sehat probe yang pool-nya diubah
  // lokal selagi probe berjalan disimpan sebagai entri
  // historis berlabel konfigurasi lama dengan telemetri penuh
  // (IP keluar/negara/PoP), bukan hanya toast nama+latensi.
  konfigurasiLama?: boolean;
  result: EgressProbeResult;
}

export interface EgressProbeFeedbackProps {
  feedback: EgressProbeFeedbackData | null;
  onDismiss: () => void;
}

export const EgressProbeFeedback: React.FC<EgressProbeFeedbackProps> = ({
  feedback,
  onDismiss,
}) => {
  const { t, bahasa } = useBahasa();
  if (!feedback) return null;

  const { result } = feedback;
  const isHealthy = result.status === 'healthy';

  return (
    <div
      role={isHealthy ? 'status' : 'alert'}
      // Audit tahap 3: role=alert sudah assertive — aria-live
      // polite yang bertentangan dicabut dari cabang gagal.
      aria-live={isHealthy ? 'polite' : undefined}
      className={`p-4 rounded-xl text-xs border flex items-start gap-3 transition-all ${
        isHealthy
          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
          : 'bg-red-500/10 text-red-300 border-red-500/30'
      }`}
    >
      {isHealthy ? (
        <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
      ) : (
        <AlertCircle className="w-5 h-5 shrink-0 text-red-400 mt-0.5" />
      )}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="font-bold uppercase tracking-wider [overflow-wrap:anywhere]">
            {feedback.poolName
              ? t(isHealthy ? 'egress.ujiBerhasilPool' : 'egress.ujiGagalPool', { nama: feedback.poolName })
              : isHealthy
                ? t('egress.ujiBerhasil')
                : t('egress.ujiGagal')}
          </span>
          {result.latency_ms !== undefined && (
            <span
              className={`font-mono text-label bg-bg-surface-2 px-2 py-0.5 rounded border border-border ${
                // Audit tahap 3: latensi cabang gagal bukan
                // keberhasilan — jangan emerald.
                isHealthy ? 'text-emerald-400' : 'text-red-300'
              }`}
            >
              {result.latency_ms} ms
            </span>
          )}
        </div>
        {/* Pesan sukses backend berbahasa Indonesia; dalam mode
            Inggris ringkasan dirender dari telemetri terstruktur
            (latensi/IP/wilayah tampil di bawah). Galat backend
            tetap apa adanya (keputusan Arpay). */}
        <p>
          {!isHealthy || bahasa === 'id'
            ? result.message
            : result.http_status != null
              ? t('egress.gatewayMerespons', { status: result.http_status })
              : t('egress.koneksiBerhasil')}
        </p>
        {(feedback.konfigurasiLama || feedback.historis) && (
          <p className="font-medium">
            {t(
              feedback.konfigurasiLama
                ? 'egress.hasilProbeKonfigurasiLamaPanel'
                : 'egress.hasilProbeHistoris',
            )}
          </p>
        )}
        {result.exit_ip && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-label text-text-secondary font-mono">
            <span>
              Exit IP: <strong className="text-text-primary">{result.exit_ip}</strong>
            </span>
            {result.country && (
              <span>
                {t('egress.wilayahNilai')} <strong className="text-text-primary">{result.country}</strong>
              </span>
            )}
            {result.datacenter && (
              <span>
                Edge PoP: <strong className="text-text-primary">{result.datacenter}</strong>
              </span>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="text-text-muted hover:text-white text-xs font-bold px-1 cursor-pointer min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center shrink-0"
        aria-label={t('egress.tutupNotifikasiAria')}
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
};
