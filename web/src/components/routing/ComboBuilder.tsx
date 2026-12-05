import React, { useEffect, useId, useRef, useState } from 'react';
import { Plus, Trash2, Zap, Scale, Activity, Coins, Layers, ArrowRight, ShieldCheck } from 'lucide-react';
import { Select } from '../common/Select';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import {
  LABEL_STRATEGI,
  STRATEGI_COMBO,
  ATTEMPTS_MIN,
  ATTEMPTS_MAX,
  MODELS_MAX,
  validasiPipeline,
  validasiAlias,
  type ComboPipeline,
  type StrategiCombo,
} from '../../lib/rulePipeline';
import type { Model } from '../../types';
import { formatPersen } from '../../lib/formatToken';

export interface ComboBuilderProps {
  value: ComboPipeline;
  onChange: (p: ComboPipeline) => void;
  alias: string;
  onAliasChange: (a: string) => void;
  models: Model[];
  errors?: string[];
  disabled?: boolean;
  idPrefix?: string;
}

const OPSI_STRATEGI = STRATEGI_COMBO.map((s) => ({
  value: s,
  label: LABEL_STRATEGI[s].label,
  description: LABEL_STRATEGI[s].ringkas,
}));


export const ComboBuilder: React.FC<ComboBuilderProps> = ({
  value,
  onChange,
  alias,
  onAliasChange,
  models,
  errors,
  disabled = false,
  idPrefix,
}) => {
  const uid = useId();
  const prefix = idPrefix || uid;

  const errorsInline = errors ?? [
    ...validasiPipeline(value),
    ...(validasiAlias(alias, value) ? [validasiAlias(alias, value) as string] : []),
  ];
  const tampilkanError = errorsInline.length > 0;

  const modelOptions = models
    .filter((m) => m.enabled)
    .map((m) => ({ value: m.model_id, label: m.display_name, description: m.model_id }));

  const dipakaiDiLain = (index: number, modelId: string) =>
    value.models.some((m, i) => i !== index && m === modelId);

  const ubahStrategi = (s: string) => {
    onChange({ ...value, strategy: s as StrategiCombo });
  };

  const ubahModel = (index: number, modelId: string) => {
    const nextModels = value.models.map((m, i) => (i === index ? modelId : m));
    onChange({ ...value, models: nextModels });
  };

  const tambahModel = () => {
    if (value.models.length >= MODELS_MAX || disabled) return;
    onChange({ ...value, models: [...value.models, ''] });
  };

  const hapusModel = (index: number) => {
    onChange({ ...value, models: value.models.filter((_, i) => i !== index) });
  };

  // B-1048 (Putaran #19): attempts mengikuti pola InputBilangan —
  // TEKS MENTAH dipegang lokal, jadi kolom boleh dikosongkan saat
  // mengetik; nilai hanya diteruskan ke induk bila bilangan bulat sah
  // di dalam rentang, dan teks tak sah menampilkan galat per-field
  // tanpa mengubah state induk. Pola lama mengkoersi teks kosong/NaN
  // menjadi ATTEMPTS_MIN secara diam-diam.
  const [teksAttempts, setTeksAttempts] = useState<string>(() => String(value.attempts));
  const [galatAttempts, setGalatAttempts] = useState<string | null>(null);
  const attemptsSepakatRef = useRef<number>(value.attempts);
  useEffect(() => {
    if (value.attempts !== attemptsSepakatRef.current) {
      attemptsSepakatRef.current = value.attempts;
      setTeksAttempts(String(value.attempts));
      setGalatAttempts(null);
    }
  }, [value.attempts]);

  const ubahAttempts = (e: React.ChangeEvent<HTMLInputElement>) => {
    const mentah = e.target.value;
    setTeksAttempts(mentah);
    const t = mentah.trim();
    if (t === '') {
      setGalatAttempts('Kolom angka tidak boleh kosong.');
      return;
    }
    if (!/^-?\d+$/.test(t)) {
      setGalatAttempts('Masukkan bilangan bulat yang sah (tanpa desimal).');
      return;
    }
    const n = Number(t);
    if (n < ATTEMPTS_MIN) {
      setGalatAttempts(`Nilai minimal ${ATTEMPTS_MIN}.`);
      return;
    }
    if (n > ATTEMPTS_MAX) {
      setGalatAttempts(`Nilai maksimal ${ATTEMPTS_MAX}.`);
      return;
    }
    setGalatAttempts(null);
    attemptsSepakatRef.current = n;
    onChange({ ...value, attempts: n });
  };

  const idStrategi = `${prefix}-strategi`;
  const idAttempts = `${prefix}-attempts`;
  const idAlias = `${prefix}-alias`;
  // B-840: blok galat validasi ber-id stabil per instans; field-field
  // pembangun merujuknya lewat aria-describedby selama galat tampil
  // (pola GalatField B-812 — blok ini daftar banyak pesan, jadi bloknya
  // sendiri yang menjadi elemen rujukan, bukan GalatField tunggal).
  const idGalat = `${prefix}-galat`;

  // Hitung bobot probabilitas visual. B-652: batang segmentasi dan
  // label persen memakai SATU sumber yang sama — model VALID
  // (terisi). Sebelumnya batang membagi 100 dengan jumlah SEMUA
  // slot (termasuk yang kosong) sementara label membagi dengan
  // model valid, jadi keduanya bertentangan begitu ada slot kosong
  // (batang 50%/50% vs label ~100%/~0%; PB17-11).
  const validModelsCount = value.models.filter((m) => Boolean(m.trim())).length;
  // Polesan Q-04: persen id-ID terpusat ("33,3%", bukan "33.3%").
  const equalPercent = validModelsCount > 0 ? formatPersen(100 / validModelsCount) : '0%';
  const slotPercent = validModelsCount > 0 ? 100 / validModelsCount : 0;

  return (
    <div className="space-y-4" data-testid="combo-builder">
      {/* 1. Pemilihan Strategi Perutean */}
      <div>
        <Select
          id={idStrategi}
          label="Strategi"
          options={OPSI_STRATEGI}
          value={value.strategy}
          onChange={ubahStrategi}
          disabled={disabled}
          aria-describedby={tampilkanError ? idGalat : undefined}
        />
        <p className="mt-1 text-[11px] text-text-muted">
          {LABEL_STRATEGI[value.strategy].ringkas}
        </p>
      </div>

      {/* 2. Visualisasi Bobot Probabilitas & Distribusi Trafik */}
      {value.models.length > 0 && (
        <div className="p-3 sm:p-5 rounded-xl bg-bg-surface-2/60 border border-border space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-text-primary flex items-center gap-1.5">
              {value.strategy === 'round_robin' ? (
                <Scale className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              ) : value.strategy === 'lowest_latency' ? (
                <Activity className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : value.strategy === 'lowest_cost' ? (
                <Coins className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              ) : (
                <Layers className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              )}
              <span>Visualisasi Distribusi &amp; Probabilitas</span>
            </span>
            <span className="text-[11px] font-mono text-text-muted">
              Anggaran: {value.attempts} percobaan
            </span>
          </div>

          {/* Bar Segmentasi Proporsi */}
          {value.strategy === 'round_robin' ? (
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-bg-surface overflow-hidden flex">
                {value.models.map((m, i) => (
                  <div
                    key={i}
                    style={{ width: `${m.trim() ? slotPercent : 0}%` }}
                    className={`h-full ${
                      i === 0
                        ? 'bg-accent'
                        : i === 1
                        ? 'bg-bg-surface-3'
                        : i === 2
                        ? 'bg-accent/60'
                        : i === 3
                        ? 'bg-amber-500'
                        : 'bg-text-muted'
                    }`}
                  />
                ))}
              </div>
              {validModelsCount > 0 ? (
                <div className="flex items-center justify-between text-[11px] font-mono text-text-muted">
                  <span>Pembagian Rata Beban:</span>
                  {/* Polesan Q-03: nilai statis, bukan tautan — teks utama. */}
                  <span className="text-text-primary font-semibold">~{equalPercent} per model</span>
                </div>
              ) : (
                // B-652: belum ada model valid — jangan render
                // "~0% per model" (keadaan belum terkonfigurasi
                // menyamar sebagai nilai terukur).
                <p className="text-[11px] font-mono text-text-muted">
                  Belum ada model terpilih — distribusi belum terbentuk.
                </p>
              )}
            </div>
          ) : value.strategy === 'lowest_latency' ? (
            <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300 flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Prioritas inferensi dinamis otomatis dialirkan ke model dengan latensi terukur terendah saat permintaan tiba.</span>
            </div>
          ) : value.strategy === 'lowest_cost' ? (
            <div className="p-2 rounded-lg bg-accent/10 border border-accent/20 text-[11px] text-accent-text flex items-center gap-2">
              <Coins className="w-3.5 h-3.5 text-accent-text shrink-0" aria-hidden="true" />
              <span>Gateway otomatis mengutamakan model dengan tarif per 1M token terhemat dari katalog harga.</span>
            </div>
          ) : (
            /* Priority Cascade */
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px]">
                {value.models.map((mId, i) => {
                  const mObj = models.find((m) => m.model_id === mId);
                  const name = mObj?.display_name || mId || `Pilih Model ${i + 1}`;
                  return (
                    <React.Fragment key={i}>
                      {i > 0 && <ArrowRight className="w-3 h-3 text-text-muted shrink-0" aria-hidden="true" />}
                      <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium truncate max-w-[140px] ${
                        i === 0
                          ? 'bg-accent/20 text-status-info border border-status-info/40'
                          : 'bg-bg-surface text-text-secondary border border-border'
                      }`}>
                        T{i + 1}: {name}
                      </span>
                    </React.Fragment>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[11px] text-text-muted font-sans">
                <span className="flex items-center gap-1 text-status-info">
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" /> Tier 1 Utama
                </span>
                <span className="font-mono">Failover bertahap jika timeout / 429</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Daftar Model dalam Resep Combo */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-semibold text-text-secondary uppercase">
            Model ({value.models.length}/{MODELS_MAX})
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
            onClick={tambahModel}
            disabled={disabled || value.models.length >= MODELS_MAX}
            aria-label="Tambah Model"
            className="min-h-[44px] sm:min-h-[38px] font-semibold"
          >
            Tambah Model
          </Button>
        </div>

        <div className="space-y-2">
          {value.models.map((modelId, index) => {
            const options = modelOptions.map((o) => ({
              ...o,
              disabled: dipakaiDiLain(index, o.value),
            }));
            return (
              <div key={index} className="flex items-center gap-2">
                <span className="flex-shrink-0 w-6 text-center text-xs font-mono font-bold text-accent-text bg-accent/10 py-1.5 rounded border border-accent/20">
                  {index + 1}
                </span>
                <div className="flex-1">
                  <Select
                    id={`${prefix}-model-${index}`}
                    options={options}
                    value={modelId}
                    onChange={(v) => ubahModel(index, v)}
                    placeholder="-- Pilih Model --"
                    disabled={disabled}
                    searchable
                    aria-label={`Model urutan ${index + 1}`}
                    aria-describedby={tampilkanError ? idGalat : undefined}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  onClick={() => hapusModel(index)}
                  disabled={disabled}
                  aria-label={`Hapus model urutan ${index + 1}`}
                  className="min-h-[44px] sm:min-h-[38px] min-w-[44px] sm:min-w-[38px] flex items-center justify-center text-text-muted hover:text-red-400 hover:bg-red-500/10"
                />
              </div>
            );
          })}
          {value.models.length === 0 && (
            <p className="text-[11px] text-text-muted italic p-3 rounded-lg border border-dashed border-border text-center">
              Belum ada model — tambahkan minimal dua model untuk resep combo.
            </p>
          )}
        </div>
        <p className="mt-1 text-[11px] text-text-muted">
          Urutan adalah preferensi cadangan. Strategi Prioritas dapat menggeser urutan
          ini karena mengurutkan per prioritas penyedia.
        </p>
      </div>

      {/* 4. Anggaran Total Percobaan */}
      <div>
        <label
          htmlFor={idAttempts}
          className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1"
        >
          Anggaran Percobaan
        </label>
        <input
          id={idAttempts}
          type="number"
          min={ATTEMPTS_MIN}
          max={ATTEMPTS_MAX}
          step={1}
          value={teksAttempts}
          onChange={ubahAttempts}
          disabled={disabled}
          aria-invalid={galatAttempts || tampilkanError ? true : undefined}
          aria-describedby={
            [galatAttempts ? `${idAttempts}-galat` : null, tampilkanError ? idGalat : null]
              .filter(Boolean)
              .join(' ') || undefined
          }
          className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary focus:outline-none font-mono"
        />
        {galatAttempts && (
          <GalatField id={`${idAttempts}-galat`} className="text-[11px] text-status-error mt-1">
            {galatAttempts}
          </GalatField>
        )}
        <p className="mt-1 text-[11px] text-text-muted">
          Anggaran TOTAL percobaan lintas seluruh model, bukan per model. Contoh:
          anggaran {value.attempts} dengan {value.models.length} model berarti maksimal{' '}
          {value.attempts} permintaan upstream, lalu berhenti.
        </p>
      </div>

      {/* 5. Endpoint Virtual (Alias) */}
      <div>
        <label
          htmlFor={idAlias}
          className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1"
        >
          Endpoint Virtual (Alias)
        </label>
        <input
          id={idAlias}
          type="text"
          value={alias}
          onChange={(e) => onAliasChange(e.target.value)}
          disabled={disabled}
          aria-invalid={tampilkanError ? true : undefined}
          aria-describedby={tampilkanError ? idGalat : undefined}
          placeholder="contoh: murah-cerdas"
          className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary focus:outline-none font-mono"
        />
        <p className="mt-1 text-[11px] text-text-muted flex items-center gap-1">
          <Zap className="w-3 h-3 flex-shrink-0 text-accent-text" aria-hidden="true" />
          Opsional. Klien memanggil pengenal ini alih-alih nama model. Wajib ada resep
          pipeline yang sah.
        </p>
      </div>

      {/* 6. Pesan Error Validasi */}
      {tampilkanError && (
        <div
          id={idGalat}
          role="alert"
          className="p-2.5 rounded-lg border border-status-error/40 bg-status-error/5 text-xs text-status-error space-y-1"
          data-testid="combo-builder-errors"
        >
          {errorsInline.map((e, i) => (
            <p key={i}>• {e}</p>
          ))}
        </div>
      )}
    </div>
  );
};
