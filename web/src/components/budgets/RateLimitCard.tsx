import React from 'react';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { Tooltip } from '../common/Tooltip';
import { Gauge, Trash2, Shield } from 'lucide-react';
import type { RateLimitCardProps } from './types';
import { getScopeTypeLabel } from './utils';
import { formatAngka } from '../../lib/formatToken';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export const RateLimitCard: React.FC<RateLimitCardProps> = ({
  limit,
  scopeDisplay,
  onDelete,
  hapusTerkunci = false,
  isDeleting = false,
}) => {
  const { t } = useBahasa();
  const rpm = limit.requests_per_minute ?? 0;
  const tpm = limit.tokens_per_minute ?? 0;
  const rps = limit.requests_per_second ?? 0;

  // Batang "kapasitas bucket" lama diskalakan ke konstanta karangan
  // (120 RPM / 200rb TPM, dilantai 15%) dan tidak mengukur pemakaian apa
  // pun — API tidak menyediakan sisa kuota jendela berjalan per aturan.
  // Batangnya DIHAPUS (audit3 V-FJ-05): kartu ini hanya menampilkan angka
  // konfigurasi nyata di grid di bawah.

  return (
    <Card bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between" data-testid={`rate-limit-card-${limit.id}`}>
      <div>
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-bg-surface-2 border border-border-hover/60 text-text-secondary flex items-center justify-center shrink-0">
              <Gauge className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">{getScopeTypeLabel(limit.scope)}</h3>
              {/* Q-08 (pola P-09): subteks disembunyikan bila isinya
                  menduplikasi judul jenis cakupan — kasusnya
                  cakupan global ("Gateway Global" di bawah judul
                  "GATEWAY GLOBAL"). Target spesifik (nama kunci /
                  alamat IP) tidak pernah sama dengan label jenis,
                  jadi tetap tampil. */}
              {scopeDisplay.label.toLowerCase() !== getScopeTypeLabel(limit.scope).toLowerCase() && (
                <span className="text-xs text-text-muted font-mono">
                  {scopeDisplay.label}
                </span>
              )}
            </div>
          </div>
          {/* W2-03: lencana mengikuti limit.enabled — aturan
              nonaktif tidak boleh tampil berstatus aktif. */}
          {limit.enabled ? (
            <Badge variant="info">{t('umum.statusAktif')}</Badge>
          ) : (
            <Badge variant="neutral">{t('umum.statusNonaktif')}</Badge>
          )}
        </div>

        {/* 3 Metrik Batas Laju */}
        <div className="mt-5 grid grid-cols-3 gap-2 p-3 bg-bg-surface-2 rounded-lg border border-border/50 text-center">
          <div>
            <span className="block text-[11px] text-text-muted uppercase">{t('anggaran.permintaanPerMenitSingkat')}</span>
            <span className="font-mono text-sm font-bold text-text-primary mt-0.5 block">
              {rpm > 0 ? formatAngka(rpm) : '∞'}
            </span>
          </div>
          <div>
            <span className="block text-[11px] text-text-muted uppercase">{t('anggaran.tokenPerMenitSingkat')}</span>
            {/* Polesan Q-03+Q-04: nilai TOK/MNT dulu biru aksen +
                berformat en-US ("100,000") — kini sewarna nilai
                tetangganya dan berformat id-ID ("100.000"). */}
            <span className="font-mono text-sm font-bold text-text-primary mt-0.5 block">
              {tpm > 0 ? formatAngka(tpm) : '∞'}
            </span>
          </div>
          <div>
            <span className="block text-[11px] text-text-muted uppercase">{t('anggaran.burstPerDetikSingkat')}</span>
            <span className="font-mono text-sm font-bold text-text-primary mt-0.5 block">
              {rps > 0 ? t('anggaran.burstPerDetikNilai', { nilai: rps }) : '∞'}
            </span>
          </div>
        </div>

      </div>

      <div className="mt-5 pt-3 border-t border-border flex items-center justify-between">
        {/* W2-03: klaim guard aktif hanya bila aturan memang aktif;
            nonaktif tampil netral tanpa klaim perlindungan. */}
        {limit.enabled ? (
          <div className="flex items-center gap-1.5 text-[11px] text-text-muted font-mono">
            <Shield className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{t('anggaran.pelindungTokenAktif')}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-[11px] text-text-muted font-mono">
            <Shield className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
            <span>{t('anggaran.pelindungTokenNonaktif')}</span>
          </div>
        )}
        <Tooltip content={t('anggaran.hapusAturanBatas')} position="left">
          <button
            type="button"
            onClick={() => void onDelete(limit.id)}
            disabled={hapusTerkunci || isDeleting}
            aria-busy={isDeleting}
            className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-md text-text-muted hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label={t('anggaran.hapusBatasAria')}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
    </Card>
  );
};
