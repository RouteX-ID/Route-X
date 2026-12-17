import React from 'react';
import {
  Server,
  ChevronDown,
  ChevronUp,
  Users,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { Provider } from '../../types';
import {
  KNOWN_PROVIDERS,
  ProviderBrandIcon,
  type KnownProviderPreset,
} from './ProviderIcons';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

const ID_PRESET_POPULER = ['openai', 'anthropic', 'google', 'deepseek', 'groq', 'ollama', 'antigravity'];
const popularPresets = KNOWN_PROVIDERS.filter((p) => ID_PRESET_POPULER.includes(p.id));
const presetLainnya = KNOWN_PROVIDERS.filter((p) => !ID_PRESET_POPULER.includes(p.id));

// Pemilih preset + banner brand + banner mode (B-1904 R7
// CreateProviderModal tahap 2): JSX dipindah utuh dari
// CreateProviderModal.tsx; state dan handler tetap di induk,
// diteruskan sebagai props eksplisit. Mode pool satu sumber
// kebenaran dari induk (isAddToPoolMode) — anak tidak menghitung
// ulang dari modalMode. Satu-satunya penyesuaian teks: kondisi
// banner mode 1 menambah `&& targetExistingProvider` agar
// penyempitan tipe tetap berlaku lewat props (semantik sama:
// isAddToPoolMode di induk sudah mensyaratkan target ada).

export interface PemilihPresetProviderProps {
  currentPreset: KnownProviderPreset | null;
  showPresetPicker: boolean;
  setShowPresetPicker: React.Dispatch<React.SetStateAction<boolean>>;
  pilihPreset: (preset: KnownProviderPreset | null) => Promise<void>;
  isAddToPoolMode: boolean;
  targetExistingProvider: Provider | null;
  switchToCreateNew: () => void;
  switchAddToPool: () => void;
}

export const PemilihPresetProvider: React.FC<PemilihPresetProviderProps> = ({
  currentPreset,
  showPresetPicker,
  setShowPresetPicker,
  pilihPreset,
  isAddToPoolMode,
  targetExistingProvider,
  switchToCreateNew,
  switchAddToPool,
}) => {
  const { t } = useBahasa();

  return (
    <>
    {/* 1-KLIK PRESET CARDS SELECTOR */}
    <div className="rounded-xl border border-border/80 bg-bg-surface-2/40 p-3 sm:p-5 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-label font-semibold text-text-secondary flex items-center gap-1.5 uppercase tracking-wide">
          <Sparkles className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
          {t('penyedia.pilihPresetResmi')}
        </span>
        <button
          type="button"
          onClick={() => setShowPresetPicker(!showPresetPicker)}
          className="text-label text-accent-text hover:underline cursor-pointer flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-1"
          aria-label={showPresetPicker ? t('penyedia.sembunyikanPreset') : t('penyedia.lihatSemuaPreset')}
          aria-expanded={showPresetPicker}
        >
          <span>{showPresetPicker ? t('penyedia.kecilkan') : t('penyedia.lihatPreset')}</span>
          {showPresetPicker ? <ChevronUp className="w-3 h-3" aria-hidden="true" /> : <ChevronDown className="w-3 h-3" aria-hidden="true" />}
        </button>
      </div>

      {/* Quick preset chips bar — 3 kolom di layar kecil (B-825):
          pada 4 kolom, label "Google Gemini" dan "Google
          Antigravity" sama-sama terpotong menjadi "Google ..." dan
          tidak dapat dibedakan selain dari ikon (terbukti di
          peramban perangkat); 3 kolom memberi ruang label hingga
          keduanya terbedakan, nama penuh tetap pada aria-label dan
          banner preset terpilih. Lanjutan B-825 (Putaran Bersih
          UI/UX #1): render desktop 1920px membuktikan 7 kolom di
          sm+ tetap memotong label yang sama, karena lebar modal
          tetap — kini sm+ memakai 4 kolom dan label chip membungkus
          sampai dua baris (line-clamp-2), bukan dipotong truncate. */}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {popularPresets.map((preset) => {
          const isSelected = currentPreset?.id === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => void pilihPreset(preset)}
              className={`p-2 rounded-lg border flex flex-col items-center justify-center text-center gap-1 transition-all cursor-pointer min-h-[50px] ${
                isSelected
                  ? 'bg-accent/15 border-accent text-text-primary shadow-sm ring-1 ring-accent'
                  : 'bg-bg-surface border-border/70 text-text-muted hover:border-accent/50 hover:text-white'
              }`}
              aria-label={t('penyedia.pilihPresetAria', { nama: preset.displayName })}
            >
              <ProviderBrandIcon providerIdOrKind={preset.kind} name={preset.name} className="w-4 h-4 shrink-0" />
              <span className="text-label font-medium leading-tight line-clamp-2 break-words w-full">{preset.displayName}</span>
            </button>
          );
        })}
      </div>

      {showPresetPicker && (
        <div className="pt-2 border-t border-border/50 grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-36 overflow-y-auto scrollbar-thin">
          {presetLainnya.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={currentPreset?.id === preset.id}
              onClick={() => void pilihPreset(preset)}
              className={`p-1.5 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer min-h-[44px] ${
                currentPreset?.id === preset.id
                  ? 'bg-accent/15 border-accent text-text-primary'
                  : 'bg-bg-surface border-border/60 text-text-secondary hover:text-white hover:border-border'
              }`}
              aria-label={t('penyedia.pilihPresetAria', { nama: preset.displayName })}
            >
              <ProviderBrandIcon providerIdOrKind={preset.kind} name={preset.name} className="w-3.5 h-3.5 shrink-0" />
              <span className="text-label font-medium line-clamp-2 break-words min-w-0">{preset.displayName}</span>
            </button>
          ))}
          <button
            type="button"
            aria-pressed={currentPreset === null}
            onClick={() => void pilihPreset(null)}
            className={`p-1.5 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer min-h-[44px] ${
              currentPreset === null
                ? 'bg-accent/10 border-accent text-accent-text'
                : 'bg-bg-surface border-border/60 text-text-muted hover:text-white'
            }`}
            aria-label={t('penyedia.pilihKustomManualAria')}
          >
            <Server className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="text-label font-medium line-clamp-2 break-words min-w-0">{t('penyedia.kustomManual')}</span>
          </button>
        </div>
      )}
    </div>

    {/* Preset Brand Banner */}
    {currentPreset && (
      <div
        className="p-3 sm:p-5 rounded-xl border flex items-center justify-between gap-3 shadow-inner"
        style={{
          backgroundColor: currentPreset.bgColor,
          borderColor: currentPreset.borderColor,
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shadow-sm"
            style={{
              backgroundColor: currentPreset.color,
              color: '#000',
            }}
          >
            <ProviderBrandIcon providerIdOrKind={currentPreset.id} className="w-5 h-5" />
          </div>
          <div>
            {/* B-865: judul blok ringkasan di dalam Modal (judul dialog h2) = h3. */}
            <h3 className="font-bold text-text-primary text-sm">{currentPreset.displayName}</h3>
            <span className="text-label text-text-secondary font-mono">
              {t('penyedia.dialek', { jenis: currentPreset.kind, tag: t(currentPreset.tagKey) })}
            </span>
          </div>
        </div>

        {currentPreset.highlightModels && currentPreset.highlightModels.length > 0 && (
          <div className="hidden sm:block text-right">
            <span className="text-label text-text-muted block font-mono uppercase">{t('penyedia.modelUnggulan')}</span>
            <span className="text-label font-mono text-text-primary font-semibold">
              {currentPreset.highlightModels.slice(0, 2).join(', ')}
            </span>
          </div>
        )}
      </div>
    )}

    {/* BANNER MODE 1: Add to Pool Terdeteksi */}
    {isAddToPoolMode && targetExistingProvider && (
      <div className="p-3 sm:p-5 rounded-xl border border-accent/40 bg-accent/10 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-4 h-4 text-accent-text shrink-0" aria-hidden="true" />
            <span className="font-bold text-text-primary text-xs truncate" title={t('penyedia.penyediaSudahTerdaftar', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}>
              {t('penyedia.penyediaSudahTerdaftar', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}
            </span>
          </div>
          <button
            type="button"
            onClick={switchToCreateNew}
            className="text-label text-accent-text hover:underline font-medium shrink-0 cursor-pointer min-h-[44px] sm:min-h-[36px] flex items-center"
            title={t('penyedia.buatPenyediaTerpisahTitle')}
            aria-label={t('penyedia.buatPenyediaTerpisahAria')}
          >
            {t('penyedia.buatPenyediaBaruTerpisah')}
          </button>
        </div>
        <p className="text-label text-text-secondary leading-relaxed">
          {t('penyedia.gabungPoolAwal')}{' '}
          <strong className="text-text-primary">{targetExistingProvider.display_name || targetExistingProvider.name}</strong>{' '}
          {t('penyedia.gabungPoolStrategi')}{' '}
          <strong className="text-accent-text font-mono">
            {targetExistingProvider.credential_strategy === 'priority'
              ? t('penyedia.priorityFailoverUtama')
              : t('penyedia.roundRobinSeimbang')}
          </strong>{t('penyedia.gabungPoolAkhir')}
        </p>
      </div>
    )}

    {/* BANNER MODE 2: Create New (Jika ada existing provider yang cocok) */}
    {!isAddToPoolMode && targetExistingProvider && (
      <div className="p-3 sm:p-5 rounded-xl bg-bg-surface-2/40 border border-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-text-muted truncate" title={t('penyedia.penyediaSudahAda', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}>
          {t('penyedia.penyediaSudahAda', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}
        </span>
        <button
          type="button"
          onClick={switchAddToPool}
          className="text-accent-text hover:underline font-semibold flex items-center gap-1 shrink-0 cursor-pointer min-h-[44px] sm:min-h-[36px]"
          aria-label={t('penyedia.gabungkanPoolAria')}
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          {t('penyedia.gabungkanKePool')}
        </button>
      </div>
    )}
    </>
  );
};
