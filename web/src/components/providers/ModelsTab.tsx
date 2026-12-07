import React, { useEffect, useState, useMemo, useRef } from 'react';
import type { Provider, ProviderModel } from '../../types';
import type { ModelTestResult } from './types';
import { Button } from '../common/Button';
import { Tooltip } from '../common/Tooltip';
import {
  Plus,
  RefreshCw,
  Trash2,
  CheckCircle2,
  DownloadCloud,
  Copy,
  Check,
  Bot,
  Search,
  FlaskConical,
  AlertTriangle,
  DollarSign,
} from 'lucide-react';
import { PricingDrawer } from './PricingDrawer';

export interface ModelsTabProps {
  models: ProviderModel[];
  selectedProvider: Provider;
  syncingId: string | null;
  testingModelId: string | null;
  modelTestResults: Record<string, ModelTestResult>;
  handleSyncModels: (provider: Provider) => void | Promise<void>;
  handleTestModel: (model: ProviderModel) => void | Promise<void>;
  handleDeleteModel: (model: ProviderModel) => void | Promise<void>;
  // B-1072 (Putaran #20 K-02): model yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — diteruskan induk (Providers)
  // yang memiliki handler-nya; tombol Hapus model itu nonaktif
  // selama pending, mengikuti pola testingModelId.
  deletingModelId?: string | null;
  onOpenAddModelModal: () => void;
  copyWithFeedback: (text: string, message: string, onCopied?: () => void) => Promise<void> | void;
  // B-414: muatan rincian provider GAGAL — daftar kosong berarti
  // belum terukur, bukan "belum ada model". Pemanggil (Providers)
  // sudah menampilkan QueryError-nya di drawer; tab hanya wajib
  // berhenti mengklaim kosong.
  gagalMuat?: boolean;
}

export const ModelsTab: React.FC<ModelsTabProps> = ({
  models,
  selectedProvider,
  syncingId,
  testingModelId,
  modelTestResults,
  handleSyncModels,
  handleTestModel,
  handleDeleteModel,
  deletingModelId = null,
  onOpenAddModelModal,
  copyWithFeedback,
  gagalMuat = false,
}) => {
  const [modelSearch, setModelSearch] = useState('');
  // Pemetaan yang drawer harganya sedang dibuka; null = drawer tertutup.
  const [pricingModel, setPricingModel] = useState<ProviderModel | null>(null);
  const [copiedModelId, setCopiedModelId] = useState<string | null>(null);
  // B-921: SATU timer umpan-balik salin (state copiedModelId tunggal)
  // dengan clear-before-set — lihat CredentialsTab.
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const tandaiTersalinModel = (id: string) => {
    setCopiedModelId(id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedModelId(null), 2000);
  };

  const getModelBadges = (modelName: string, providerKind: string) => {
    const lower = modelName.toLowerCase();
    let brand = 'Upstream';
    let context = 'Standar';
    if (lower.includes('claude')) { brand = 'Anthropic'; context = '200K'; }
    else if (lower.includes('gpt-4') || lower.includes('o1') || lower.includes('o3')) { brand = 'OpenAI'; context = '128K'; }
    else if (lower.includes('deepseek')) { brand = 'DeepSeek'; context = lower.includes('r1') ? '128K' : '64K'; }
    else if (lower.includes('gemini')) { brand = 'Google'; context = '1M'; }
    else if (lower.includes('llama')) { brand = 'Meta'; context = '128K'; }
    else if (lower.includes('mistral') || lower.includes('codestral')) { brand = 'Mistral'; context = '32K'; }
    else if (providerKind === 'ollama') { brand = 'Lokal'; context = 'Host Lokal'; }
    return { brand, context };
  };

  const filteredModels = useMemo(() => {
    if (!modelSearch.trim()) return models;
    const term = modelSearch.toLowerCase();
    return models.filter((m) => m.upstream_model_name.toLowerCase().includes(term));
  }, [models, modelSearch]);

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            aria-label="Cari model upstream"
            placeholder="Cari model…"
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
            className="input-ringkas w-full min-h-[34px] pl-8 pr-2 py-1.5 text-xs bg-bg-surface-2 border border-border rounded-lg text-text-primary font-mono placeholder:text-text-muted outline-none focus:border-accent"
          />
        </div>
        <Tooltip content="Tarik model dari upstream" position="top">
          <button
            type="button"
            onClick={() => handleSyncModels(selectedProvider)}
            disabled={syncingId === selectedProvider.id}
            aria-label="Tarik daftar model dari upstream"
            className="p-1.5 sm:p-2 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] rounded-lg bg-bg-surface-2 text-text-primary border border-border hover:bg-border/60 hover:text-white transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0 inline-flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            {syncingId === selectedProvider.id ? <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" /> : <DownloadCloud className="w-4 h-4" aria-hidden="true" />}
          </button>
        </Tooltip>
        {/* B-983: hideOnMobile (keluarga B-874/B-825) — tombol paling
            kanan bilah alat; gelembung terpusat meluber ke x ≥386px
            pada viewport 375px dan terpotong overflow-hidden panel
            Drawer (ekor "manual" tak terbaca). */}
        <Tooltip content="Tambah model manual" position="top" hideOnMobile>
          <button
            type="button"
            onClick={onOpenAddModelModal}
            aria-label="Tambah model manual"
            className="p-1.5 sm:p-2 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] rounded-lg bg-accent text-white hover:bg-accent-hover transition-colors cursor-pointer flex-shrink-0 inline-flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>

      {/* B-1003: pengumum live sopan JUMLAH hasil pencarian model
          — pola B-970 (Requests/CommandPalette): role="status" +
          aria-live="polite" sr-only, hanya hitungannya yang
          diumumkan, bukan seluruh daftar model. */}
      <span role="status" aria-live="polite" className="sr-only">
        {`${filteredModels.length} model ditampilkan.`}
      </span>

      {filteredModels.length > 0 ? (
        <div className="space-y-2.5 min-h-0 max-h-[45dvh] sm:max-h-[40dvh] overflow-y-auto overscroll-contain pr-0.5 scrollbar-thin">
          {filteredModels.map((model) => {
            const { brand, context } = getModelBadges(model.upstream_model_name, selectedProvider.kind);
            const isTesting = testingModelId === model.id;
            const testResult = modelTestResults[model.id];

            return (
              <div key={model.id} className="px-3 py-2 sm:p-3 rounded-xl border border-border bg-bg-surface-2/40 hover:border-border/80 transition-all space-y-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-400 flex-shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-mono text-xs sm:text-sm font-bold text-text-primary truncate min-w-0 flex-1" title={model.upstream_model_name}>{model.upstream_model_name}</span>
                  <span className="hidden md:inline px-1.5 py-0.5 text-[11px] rounded bg-bg-surface-1 text-text-secondary border border-border font-mono flex-shrink-0">{brand}</span>
                  <span className="hidden sm:inline px-1.5 py-0.5 text-[11px] rounded bg-accent/10 text-status-info border border-status-info/20 font-mono flex-shrink-0">{context}</span>
                  <button
                    type="button"
                    onClick={() => void copyWithFeedback(model.upstream_model_name, `Model ID "${model.upstream_model_name}" disalin`, () => tandaiTersalinModel(model.id))}
                    aria-label={`Salin ID model ${model.upstream_model_name}`}
                    className="p-1.5 rounded-md text-text-muted hover:text-white hover:bg-bg-surface transition-colors cursor-pointer flex-shrink-0 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center"
                  >
                    {copiedModelId === model.id ? <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTestModel(model)}
                    disabled={isTesting}
                    aria-label={`Uji inferensi model ${model.upstream_model_name}`}
                    className="p-1.5 rounded-md text-text-muted hover:text-white hover:bg-bg-surface transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center"
                  >
                    {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-text" aria-hidden="true" /> : <FlaskConical className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPricingModel(model)}
                    aria-label={`Atur harga model ${model.upstream_model_name}`}
                    className="p-1.5 rounded-md text-text-muted hover:text-white hover:bg-bg-surface transition-colors cursor-pointer flex-shrink-0 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center"
                  >
                    <DollarSign className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteModel(model)}
                    disabled={deletingModelId === model.id}
                    aria-label={`Hapus model ${model.upstream_model_name}`}
                    className="p-1.5 rounded-md text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer flex-shrink-0 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {testResult && (
                  // B-968: hasil uji tiba asinkron — wadahnya live
                  // region sopan (role="status" + aria-live="polite",
                  // pola DashboardHero/BackupTab) agar terumumkan.
                  <div role="status" aria-live="polite" className={`px-2 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 animate-fade-in ${testResult.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
                    <span className="flex items-center gap-1.5 min-w-0 font-bold truncate">
                      {testResult.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" aria-hidden="true" /> : <AlertTriangle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" aria-hidden="true" />}
                      <span className="truncate">{testResult.ok ? 'Uji ok' : 'Uji gagal'}{testResult.latency_ms > 0 && ` · ${testResult.latency_ms} ms`}</span>
                    </span>
                    <span className="opacity-70 font-mono flex-shrink-0 text-[11px]">{testResult.timestamp}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-5 rounded-xl border border-dashed border-border text-center space-y-2">
          <Bot className="w-8 h-8 text-text-muted mx-auto" aria-hidden="true" />
          <p className="text-xs text-text-secondary">{gagalMuat ? 'Model belum dapat dimuat.' : modelSearch ? 'Tidak ada model yang cocok dengan kata kunci.' : 'Belum ada model upstream yang terhubung.'}</p>
          {!gagalMuat && (
            <div className="pt-2 flex justify-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => handleSyncModels(selectedProvider)} disabled={syncingId === selectedProvider.id} icon={<DownloadCloud className="w-3.5 h-3.5" aria-hidden="true" />}>Tarik Model Upstream</Button>
              <Button variant="primary" size="sm" onClick={onOpenAddModelModal} icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}>Tambah Manual</Button>
            </div>
          )}
        </div>
      )}
      <PricingDrawer mapping={pricingModel} provider={selectedProvider} onClose={() => setPricingModel(null)} />
    </div>
  );
};
