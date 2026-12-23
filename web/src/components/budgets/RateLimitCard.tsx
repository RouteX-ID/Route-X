import React from 'react';
import { Badge } from '../common/Badge';
import { Tooltip } from '../common/Tooltip';
import { Trash2 } from 'lucide-react';
import type { RateLimitCardProps } from './types';
import { getScopeTypeLabel } from './utils';
import { formatAngka } from '../../lib/formatToken';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// Tahap 4 refaktor UI/UX: aturan kini satu BARIS di dalam satu panel
// daftar, tanpa kotak metrik bersarang dan tanpa klaim "Pelindung Token"
// yang mengulang lencana status.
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
  // konfigurasi nyata.

  const jenis = getScopeTypeLabel(limit.scope);
  // Q-08 (pola P-09): subteks disembunyikan bila isinya menduplikasi
  // jenis cakupan (kasusnya cakupan global).
  const target = scopeDisplay.label.toLowerCase() !== jenis.toLowerCase() ? scopeDisplay.label : null;
  const metrik = [
    { kunci: 'rpm', label: t('anggaran.permintaanPerMenitSingkat'), nilai: rpm > 0 ? formatAngka(rpm) : '∞' },
    { kunci: 'tpm', label: t('anggaran.tokenPerMenitSingkat'), nilai: tpm > 0 ? formatAngka(tpm) : '∞' },
    { kunci: 'rps', label: t('anggaran.burstPerDetikSingkat'), nilai: rps > 0 ? t('anggaran.burstPerDetikNilai', { nilai: rps }) : '∞' },
  ];

  return (
    <li
      data-testid={`rate-limit-card-${limit.id}`}
      className="p-3 sm:px-5 sm:py-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 items-center lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] lg:gap-x-6"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-text-primary leading-tight truncate min-w-0">{target ?? jenis}</h3>
          {/* W2-03: lencana mengikuti limit.enabled — aturan
              nonaktif tidak boleh tampil berstatus aktif. */}
          <Badge variant="neutral">{limit.enabled ? t('umum.statusAktif') : t('umum.statusNonaktif')}</Badge>
        </div>
        {target && <div className="text-label text-text-muted mt-1 truncate">{jenis}</div>}
      </div>

      {/* items-end: label yang membungkus di layar sempit tidak menggeser
          sejajarnya nilai antar-kolom. */}
      <dl className="grid grid-cols-3 items-end gap-x-4 max-lg:col-span-2 max-lg:row-start-2">
        {metrik.map((m) => (
          <div key={m.kunci} className="min-w-0">
            <dt className="text-label text-text-muted break-words">{m.label}</dt>
            <dd className="font-mono tabular-nums text-sm font-semibold text-text-primary mt-0.5 truncate">{m.nilai}</dd>
          </div>
        ))}
      </dl>

      <Tooltip content={t('anggaran.hapusAturanBatas')} position="left" hideOnMobile>
        <button
          type="button"
          onClick={() => void onDelete(limit.id)}
          disabled={hapusTerkunci || isDeleting}
          aria-busy={isDeleting}
          className="min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-[32px] sm:pointer-fine:min-w-[32px] flex items-center justify-center rounded-nav text-text-muted hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          aria-label={t('anggaran.hapusBatasAria', { target: scopeDisplay.label })}
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      </Tooltip>
    </li>
  );
};
