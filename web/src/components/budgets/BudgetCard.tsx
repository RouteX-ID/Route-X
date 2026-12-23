import React, { useState } from 'react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { Toggle } from '../common/Toggle';
import { RotateCcw, Trash2 } from 'lucide-react';
import { formatUSD, percentageOfDecimal, persenMentahMencapai, persenTanpaBatasAtas, selisihAnggaranUsd } from '../../utils/money';
import { labelAksiAnggaran } from '../../lib/labelStatus';
import type { BudgetCardProps } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// Tahap 4 refaktor UI/UX: anggaran kini satu BARIS di dalam satu panel
// daftar (bukan kartu grid). Baris memuat yang dipindai sehari-hari —
// nama, cakupan, pemakaian, sakelar; ambang, tindakan, siklus, Setel
// Ulang, dan Hapus hidup di drawer Detail.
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
  const [detailTerbuka, setDetailTerbuka] = useState(false);
  const pct = percentageOfDecimal(budget.spent_usd || '0', budget.max_spend_usd || '0');
  // Batang berhenti di 100%, tetapi angkanya jujur: 250% tampil 250%.
  const pctTampil = persenTanpaBatasAtas(budget.spent_usd || '0', budget.max_spend_usd || '0');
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

  // Anggaran nonaktif tidak menegakkan apa pun: persennya netral, bukan
  // vonis sehat/bermasalah.
  const varianPersen = !budget.enabled
    ? 'neutral'
    : terlampaui
      ? 'error'
      : mencapaiAmbang
        ? 'warn'
        : 'success';
  const teksSelisih = selisih
    ? t(selisih.jenis === 'melebihi' ? 'anggaran.melebihiBatas' : 'anggaran.sisa', {
        nilai: formatUSD(selisih.nilai, 6, 2),
      })
    : null;

  return (
    <li
      data-testid={`budget-card-${budget.id}`}
      className="p-3 sm:px-5 sm:py-4 grid gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] lg:items-center"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-text-primary leading-tight truncate min-w-0">{budget.name}</h3>
          <Badge variant="neutral">{budget.enabled ? t('umum.statusAktif') : t('umum.statusNonaktif')}</Badge>
        </div>
        <div className="flex items-center gap-1.5 text-label text-text-muted mt-1 min-w-0">
          <span className="text-text-secondary truncate">{scopeDisplay.label}</span>
          <span className="shrink-0" aria-hidden="true">•</span>
          <span className="whitespace-nowrap shrink-0">{getPeriodLabel(budget.period)}</span>
        </div>
      </div>

      <div className="min-w-0">
        <div className="flex items-center justify-between gap-3 text-xs mb-1.5">
          <span className="font-mono tabular-nums text-text-primary truncate">
            {formatUSD(budget.spent_usd, 4, 2)} / {formatUSD(budget.max_spend_usd, 2, 2)}
          </span>
          <Badge variant={varianPersen}>{pctTampil}%</Badge>
        </div>
        {/* W2-17: semantik progressbar — nilai yang sama juga
            tersedia sebagai teks di atas batang ini. */}
        <div
          role="progressbar"
          aria-label={t('anggaran.pemakaianAria', { nama: budget.name })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(pct, 100))}
          aria-valuetext={`${pctTampil}%`}
          className="w-full h-1.5 bg-bg-surface-3 rounded-full overflow-hidden"
        >
          <div
            className={`h-full transition-all duration-500 rounded-full ${budget.enabled ? getProgressFill() : 'bg-text-muted'}`}
            style={{ width: `${Math.min(pct, 100)}%` }}
          />
        </div>
        {selisih && (
          <div
            className={`mt-1.5 text-label font-mono tabular-nums ${
              selisih.jenis === 'melebihi' ? 'text-status-error' : 'text-text-muted'
            }`}
          >
            {teksSelisih}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between lg:justify-end gap-3">
        <Toggle
          checked={budget.enabled}
          onToggle={() => onToggle(budget)}
          disabled={toggleTerkunci || isToggling}
          ariaLabel={t(budget.enabled ? 'anggaran.nonaktifkanAria' : 'anggaran.aktifkanAria', { nama: budget.name })}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setDetailTerbuka(true)}
          aria-label={t('anggaran.detailAria', { nama: budget.name })}
        >
          {t('umum.detail')}
        </Button>
      </div>

      <Drawer
        isOpen={detailTerbuka}
        onClose={() => setDetailTerbuka(false)}
        title={budget.name}
        subtitle={scopeDisplay.label}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => void onReset(budget.id)}
              disabled={aksiTerkunci || isResetting}
              isLoading={isResetting}
              icon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              {t('anggaran.setelUlangPeriode')}
            </Button>
            <Button
              variant="danger"
              onClick={() => void onDelete(budget.id)}
              disabled={aksiTerkunci || isDeleting}
              isLoading={isDeleting}
              icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
              className="ml-auto"
            >
              {t('anggaran.hapusAnggaran')}
            </Button>
          </>
        }
      >
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-xs">
          <dt className="text-text-muted">{t('anggaran.detailTerpakai')}</dt>
          <dd className="text-text-primary font-mono tabular-nums break-words">
            {formatUSD(budget.spent_usd, 6, 2)} ({pctTampil}%)
          </dd>
          <dt className="text-text-muted">{t('anggaran.detailPlafon')}</dt>
          <dd className="text-text-primary font-mono tabular-nums break-words">{formatUSD(budget.max_spend_usd, 2, 2)}</dd>
          <dt className="text-text-muted">{t('anggaran.detailSelisih')}</dt>
          <dd className="text-text-primary font-mono tabular-nums break-words">{teksSelisih ?? '—'}</dd>
          <dt className="text-text-muted">{t('anggaran.detailAmbang')}</dt>
          <dd className="text-text-primary font-mono tabular-nums">{threshold}%</dd>
          <dt className="text-text-muted">{t('anggaran.tindakanPelanggaranLabel')}</dt>
          <dd className="text-text-primary">{labelAksiAnggaran(budget.action || budget.action_on_exceed || 'block')}</dd>
          <dt className="text-text-muted">{t('anggaran.detailSiklus')}</dt>
          <dd className="text-text-primary">{getResetLabel(budget.period)}</dd>
        </dl>
      </Drawer>
    </li>
  );
};
