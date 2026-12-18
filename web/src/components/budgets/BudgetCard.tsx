import React from 'react';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Tooltip } from '../common/Tooltip';
import { Coins, RotateCcw, Power, Trash2, CalendarClock } from 'lucide-react';
import { formatUSD, percentageOfDecimal, persenMentahMencapai, selisihAnggaranUsd } from '../../utils/money';
import { labelAksiAnggaran } from '../../lib/labelStatus';
import type { BudgetCardProps } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export const BudgetCard: React.FC<BudgetCardProps> = ({
  budget,
  scopeDisplay,
  onToggle,
  onReset,
  onDelete,
  toggleTerkunci = false,
  aksiTerkunci = false,
  isToggling = false,
  isDeleting = false,
  isResetting = false,
}) => {
  const { t } = useBahasa();
  const pct = percentageOfDecimal(budget.spent_usd || '0', budget.max_spend_usd || '0');
  const threshold = budget.alert_threshold ?? budget.alert_threshold_pct ?? 80;
  // PR-8 (Blacksmith P2): warna/lencana dinilai dari nilai MENTAH
  // seperti backend, bukan persen tampilan yang terbulat — 79,6%
  // tampil 80% tetapi belum mencapai ambang 80; 99,6% tampil 100%
  // tetapi belum terlampaui.
  const terlampaui = persenMentahMencapai(budget.spent_usd || '0', budget.max_spend_usd || '0', 100);
  const mencapaiAmbang = persenMentahMencapai(
    budget.spent_usd || '0',
    budget.max_spend_usd || '0',
    threshold,
  );
  // D12: sisa/kelebihan sebagai teks (bukan hanya persen berwarna),
  // selisih desimal eksak; batas 0/tidak sah = null, baris disembunyikan.
  const selisih = selisihAnggaranUsd(budget.spent_usd || '0', budget.max_spend_usd || '0');

  /**
   * Isian batang kuota POLOS (W2-05): sampel Calm Console memakai
   * isian aksen polos dan warna hangat hanya untuk masalah —
   * gradien + glow berwarna pada keadaan sehat dihapus.
   * - di bawah ambang peringatan anggaran ini: aksen
   * - mencapai/melewati ambang: amber-400 polos
   * - >=100%: status-error polos
   * Ambang dibaca dari anggaran (B-1901) — bukan hardcode 70/90
   * yang membuat anggaran berambang 50% tetap hijau di 60%.
   */
  const getProgressFill = () => {
    if (terlampaui) return 'bg-rose-400';
    if (mencapaiAmbang) return 'bg-amber-400';
    return 'bg-accent';
  };

  const getResetLabel = (period: string) => {
    switch (period?.toLowerCase()) {
      case 'daily':
        return t('anggaran.setelUlangHarian');
      case 'weekly':
        return t('anggaran.setelUlangMingguan');
      // FE-24: period 'total' (PeriodTotal backend) tidak pernah
      // direset worker — label "Setel Ulang Bulanan" dari cabang
      // default adalah kebohongan label.
      case 'total':
        return t('anggaran.tanpaSetelUlangOtomatis');
      case 'monthly':
      default:
        return t('anggaran.setelUlangBulanan');
    }
  };

  // B-1147: nilai periode mentah (daily/weekly/monthly) tidak boleh
  // tampil apa adanya — dipetakan ke label Indonesia, mengikuti
  // pemetaan yang sudah dipakai halaman APIKeys (Harian/Mingguan/
  // Bulanan) dan pola getResetLabel di atas.
  const getPeriodLabel = (period: string) => {
    switch (period?.toLowerCase()) {
      case 'daily':
        return t('anggaran.periodeHarian');
      case 'weekly':
        return t('anggaran.periodeMingguan');
      // FE-24: 'total' = pagu seumur anggaran, bukan bulanan.
      case 'total':
        return t('anggaran.periodeTotal');
      case 'monthly':
      default:
        return t('anggaran.periodeBulanan');
    }
  };

  return (
    <Card bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between" data-testid={`budget-card-${budget.id}`}>
      <div>
        {/* B-1673: lencana pindah ke baris sendiri di bawah judul.
            Pola Q-02 lama (lencana sebaris judul) menekan judul
            hingga 98px ("Anggaran D...") dan target hingga 30px
            sehingga kartu-kartu tak dapat dibedakan; kini judul +
            cakupan memakai lebar penuh kartu. */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Coins className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-text-primary leading-tight truncate">{budget.name}</h3>
            <div className="flex items-center gap-1.5 text-label text-text-muted font-mono mt-0.5">
              {/* Polesan Q-03: cakupan adalah nilai pasif, bukan
                  tautan — warna teks sekunder, bukan aksen. */}
              <span className="text-text-secondary font-semibold truncate">{scopeDisplay.label}</span>
              <span className="shrink-0">•</span>
              <span className="whitespace-nowrap shrink-0">{getPeriodLabel(budget.period)}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 mt-3">
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-label font-mono font-medium bg-bg-surface-3/80 text-text-secondary border border-border/60 whitespace-nowrap shrink-0"
            // Ronde 1 Neon PR #71 (5): untuk 'total' tidak ada siklus —
            // "Frekuensi siklus setel ulang: Total" bertentangan dengan
            // lencana "Tanpa Setel Ulang Otomatis".
            title={
              budget.period?.toLowerCase() === 'total'
                ? t('anggaran.tanpaSiklusSetelUlang')
                : t('anggaran.frekuensiSiklus', { periode: getPeriodLabel(budget.period) })
            }
          >
            <CalendarClock className="w-3 h-3 text-accent-text" aria-hidden="true" />
            <span>{getResetLabel(budget.period)}</span>
          </span>
          <Badge variant={terlampaui ? 'error' : mencapaiAmbang ? 'warn' : 'success'}>
            {pct}%
          </Badge>
        </div>

        {/* Progress Bar Kuota Visual dengan Gradien Dinamis */}
        <div className="mt-4">
          <div className="flex justify-between text-xs mb-1.5">
            <span className="text-text-muted">{t('anggaran.terpakai')}</span>
            <span className="font-mono text-text-primary font-semibold">
              {formatUSD(budget.spent_usd, 4)} / {formatUSD(budget.max_spend_usd, 2)}
            </span>
          </div>
          {/* W2-17: semantik progressbar — nilai yang sama juga
              tersedia sebagai teks di atas batang ini. */}
          <div
            role="progressbar"
            aria-label={t('anggaran.pemakaianAria', { nama: budget.name })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(pct, 100))}
            className="w-full h-2.5 bg-bg-surface-2 rounded-full overflow-hidden border border-border/40 p-0.5"
          >
            <div
              className={`h-full transition-all duration-500 rounded-full ${getProgressFill()}`}
              style={{ width: `${Math.min(pct, 100)}%` }}
            />
          </div>
          {selisih && (
            <div
              className={`mt-1.5 text-xs font-mono tabular-nums ${
                selisih.jenis === 'melebihi' ? 'text-status-error' : 'text-text-muted'
              }`}
            >
              {t(selisih.jenis === 'melebihi' ? 'anggaran.melebihiBatas' : 'anggaran.sisa', {
                nilai: formatUSD(selisih.nilai, 6),
              })}
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between text-xs text-text-muted font-mono pt-2 border-t border-border/40">
          <div className="flex items-center gap-1.5">
            <span>{t('anggaran.ambangLabel')}</span>
            <span className="text-text-primary font-medium">{threshold}%</span>
          </div>
          <span className="text-border">•</span>
          <div className="flex items-center gap-1.5">
            <span>{t('anggaran.aksiLabel')}</span>
            <span className="text-text-primary font-semibold uppercase">{labelAksiAnggaran(budget.action || budget.action_on_exceed || 'block')}</span>
          </div>
        </div>
      </div>

      <div className="mt-5 pt-3 border-t border-border flex items-center justify-between">
        <button
          type="button"
          onClick={() => void onToggle(budget)}
          disabled={toggleTerkunci || isToggling}
          className={`min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            budget.enabled
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20'
              : 'bg-bg-surface-2 text-text-muted border-border hover:text-white'
          }`}
          title={budget.enabled ? t('anggaran.klikNonaktifkan') : t('anggaran.klikAktifkan')}
          aria-label={budget.enabled ? t('anggaran.nonaktifkanAria') : t('anggaran.aktifkanAria')}
        >
          <Power className="w-3 h-3" aria-hidden="true" />
          <span>{budget.enabled ? t('umum.statusAktif') : t('umum.statusNonaktif')}</span>
        </button>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onReset(budget.id)}
            disabled={aksiTerkunci || isResetting}
            aria-busy={isResetting}
            icon={<RotateCcw className="w-3 h-3 text-text-muted" aria-hidden="true" />}
            className="text-xs text-text-secondary hover:text-white"
          >
            {t('anggaran.setelUlangPeriode')}
          </Button>
          <Tooltip content={t('anggaran.hapusAnggaran')} position="top">
            <button
              type="button"
              onClick={() => void onDelete(budget.id)}
              disabled={aksiTerkunci || isDeleting}
              aria-busy={isDeleting}
              className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-md text-text-muted hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label={t('anggaran.hapusAnggaranAria')}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </div>
    </Card>
  );
};
