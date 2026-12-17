import React from 'react';
import { Button } from '../common/Button';
import { PageHeader } from '../common/PageHeader';
import {
  Plus,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Shield,
} from 'lucide-react';
import {
  KNOWN_PROVIDERS,
  ProviderBrandIcon,
  type KnownProviderPreset,
} from './ProviderIcons';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface ShowcasePresetProps {
  isCatalogExpanded: boolean;
  onToggleCatalog: () => void;
  onSelectPreset: (preset: KnownProviderPreset) => void;
  onOpenCustomCreate: () => void;
  stripProviderTerukur: boolean;
  totalProvider: number;
  healthyCount: number;
  jumlahProviderAktif: number;
  stripPoolTerukur: boolean;
  jumlahPoolEgress: number;
}

// B-1904 R7 tahap 1: kepala halaman + katalog preset showcase + strip
// statistik dipindah utuh dari pages/Providers.tsx (baris 698-809).
// State dan handler tetap di induk; komponen ini murni tampilan dengan
// props eksplisit, nol perubahan perilaku.
export const ShowcasePreset: React.FC<ShowcasePresetProps> = ({
  isCatalogExpanded,
  onToggleCatalog,
  onSelectPreset,
  onOpenCustomCreate,
  stripProviderTerukur,
  totalProvider,
  healthyCount,
  jumlahProviderAktif,
  stripPoolTerukur,
  jumlahPoolEgress,
}) => {
  const { t } = useBahasa();

  return (
    <>
      {/* ------------------------------------------------------------------- */}
      {/* 1. HEADER HALAMAN & KATALOG PRESET SHOWCASE                         */}
      {/* ------------------------------------------------------------------- */}
      <PageHeader
        description={t('penyedia.deskripsiHalaman')}
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={onOpenCustomCreate}
            icon={<Plus className="w-4 h-4" />}
          >
            {t('penyedia.tambahPenyediaManual')}
          </Button>
        }
      />

      {/* Preset Showcase Accordion */}
      <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-bg-surface-2 border border-border flex items-center justify-center text-text-secondary">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-text-primary">
                {t('penyedia.katalogPreset')}
              </h3>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onToggleCatalog}
            aria-expanded={isCatalogExpanded}
            icon={isCatalogExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          >
            {isCatalogExpanded ? t('umum.tutup') : t('penyedia.lihatSemua')}
          </Button>
        </div>

        {isCatalogExpanded && (
          <div className="divide-y divide-border/60 mt-2">
            {KNOWN_PROVIDERS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className="w-full py-2.5 hover:bg-bg-surface-1/60 transition-colors flex items-center text-left gap-3 group cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
                  style={{ backgroundColor: preset.bgColor, border: `1px solid ${preset.borderColor}` }}
                >
                  <ProviderBrandIcon providerIdOrKind={preset.kind} name={preset.name} className="w-5 h-5" />
                </div>
                <span className="font-semibold text-xs text-text-primary truncate">{preset.displayName}</span>
                <span className="text-label text-text-muted truncate font-mono">{t(preset.tagKey)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* 2. STATS SUMMARY BAR — Fase 4: strip ringkasan polos, bukan kartu */}
      {/* B-345/B-555: Tampilkan angka hanya jika sumbernya sudah mengembalikan data dan tidak berstatus galat. Jika belum ada data atau pemuatan ulang gagal, tampilkan tanda pisah. */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 bg-bg-surface-1/40 border border-border/60 rounded-xl px-3 py-3 sm:px-5 sm:py-5">
        <span className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-text-muted">{t('penyedia.totalPenyedia')}</span>
          <span className="text-base font-bold text-text-primary">{stripProviderTerukur ? totalProvider : '—'}</span>
        </span>
        <span className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-text-muted">{t('penyedia.statusSehatLabel')}</span>
          {/* B-384: warna hanya untuk nilai yang BENAR-BENAR terukur;
              placeholder "—" selama belum ada data memakai warna
              senyap seperti angka strip lain. Polesan P-06: warna kini
              semantik keadaan — semua sehat emerald, sebagian amber,
              nol sehat rose, daftar kosong terukur netral. */}
          <span
            className={`text-base font-bold ${
              !stripProviderTerukur
                ? 'text-text-muted'
                : jumlahProviderAktif === 0
                  ? 'text-text-primary'
                  : healthyCount === jumlahProviderAktif
                    ? 'text-emerald-400'
                    : healthyCount === 0
                      ? 'text-rose-400'
                      : 'text-amber-400'
            }`}
          >
            {stripProviderTerukur ? `${healthyCount} / ${jumlahProviderAktif}` : '—'}
          </span>
        </span>
        <span className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-text-muted">{t('penyedia.poolEgress')}</span>
          <span className="text-base font-bold text-text-primary">{stripPoolTerukur ? jumlahPoolEgress : '—'}</span>
        </span>
        <span className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-text-muted">{t('penyedia.enkripsiKunci')}</span>
          <span className="text-xs font-bold text-accent-text flex items-center gap-1">
            <Shield className="w-3.5 h-3.5" />
            <span>AES-256-GCM</span>
          </span>
        </span>
      </div>
    </>
  );
};
