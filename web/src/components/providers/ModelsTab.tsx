import React, { useState, useMemo } from 'react';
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
  ArrowUpRight,
} from 'lucide-react';
import { PricingDrawer } from './PricingDrawer';
import { RUTE } from '../../lib/navigasi';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useStatusSalin } from '../../lib/useStatusSalin';

export interface ModelsTabProps {
  models: ProviderModel[];
  selectedProvider: Provider;
  syncingIds: ReadonlySet<string>;
  testingModelIds: ReadonlySet<string>;
  modelTestResults: Record<string, ModelTestResult>;
  handleSyncModels: (provider: Provider) => void | Promise<void>;
  handleTestModel: (model: ProviderModel) => void | Promise<void>;
  handleDeleteModel: (model: ProviderModel) => void | Promise<void>;
  // B-1072 (Putaran #20 K-02): model yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — diteruskan induk (Providers)
  // yang memiliki handler-nya; tombol Hapus model itu nonaktif
  // selama pending.
  deletingModelIds?: ReadonlySet<string>;
  // Sapuan ronde 4 temuan 3: penyedia induk sedang
  // dihapus — aksi tulis tab ini (sinkron/tambah/uji
  // berbayar/harga/hapus model) nonaktif selama pending.
  deletingProviderIds?: ReadonlySet<string>;
  onOpenAddModelModal: () => void;
  copyWithFeedback: (text: string, message: string, onCopied?: () => void) => Promise<void> | void;
  // B-414: muatan rincian provider GAGAL — daftar kosong berarti
  // belum terukur, bukan "belum ada model". Pemanggil (Providers)
  // sudah menampilkan QueryError-nya di drawer; tab hanya wajib
  // berhenti mengklaim kosong.
  gagalMuat?: boolean;
  // Audit tahap 3: rincian penyedia sedang dimuat — spinner +
  // aria-busy, tombol Tarik/Tambah nonaktif selama memuat.
  memuat?: boolean;
  // Review 6450553323: rincian (termasuk sesi OAuth) masih
  // dimuat — tombol uji model nonaktif + penjelasan terlihat.
  // Uji yang dimulai sekarang menangkap snapshot pool null dan
  // penyelesaiannya dibuang sesudah inferensi berbayar berjalan;
  // menahan uji sampai rincian selesai adalah satu-satunya
  // urutan yang tidak membuang biaya itu. Berbeda dari `memuat`
  // di atas: model bisa sudah tampil selagi sesi OAuth dimuat.
  ujiDitahan?: boolean;
  // Review 6450553323: sesi OAuth gagal dimuat — uji tetap boleh
  // dan hasilnya disimpan, tetapi penanda galatnya wajib terlihat
  // di tab yang menampilkan hasil itu, bukan hanya tab kredensial.
  galatSesiOauth?: boolean;
}

export const ModelsTab: React.FC<ModelsTabProps> = ({
  models,
  selectedProvider,
  syncingIds,
  testingModelIds,
  modelTestResults,
  handleSyncModels,
  handleTestModel,
  handleDeleteModel,
  deletingModelIds = new Set<string>(),
  deletingProviderIds = new Set<string>(),
  onOpenAddModelModal,
  copyWithFeedback,
  gagalMuat = false,
  memuat = false,
  ujiDitahan = false,
  galatSesiOauth = false,
}) => {
  const { t, tJamak } = useBahasa();
  const [modelSearch, setModelSearch] = useState('');
  // Pemetaan yang drawer harganya sedang dibuka; null = drawer tertutup.
  const [pricingModel, setPricingModel] = useState<ProviderModel | null>(null);
  const [copiedModelId, tandaiTersalinModel] = useStatusSalin<string | null>(null);

  // B-1901: lencana jendela konteks tebakan substring nama
  // (claude->200K dst.) dihapus — ditampilkan sebagai fakta
  // padahal varian model bisa berbeda. Merek dari nama tetap.
  const getModelBrand = (modelName: string, providerKind: string) => {
    const lower = modelName.toLowerCase();
    if (lower.includes('claude')) return 'Anthropic';
    // Audit tahap 3: o1/o3 hanya sebagai segmen nama utuh
    // (o1-mini, vendor/o3) — substring bebas menebak merek dari
    // nama seperti 'photo1x' dan menampilkannya sebagai fakta.
    if (lower.includes('gpt-') || /(^|[-_/])o[13]([-_.]|$)/.test(lower)) return 'OpenAI';
    if (lower.includes('deepseek')) return 'DeepSeek';
    if (lower.includes('gemini')) return 'Google';
    if (lower.includes('llama')) return 'Meta';
    if (lower.includes('mistral') || lower.includes('codestral')) return 'Mistral';
    if (providerKind === 'ollama') return t('penyedia.merekLokal');
    return 'Upstream';
  };

  const filteredModels = useMemo(() => {
    if (!modelSearch.trim()) return models;
    const term = modelSearch.toLowerCase();
    return models.filter((m) => m.upstream_model_name.toLowerCase().includes(term));
  }, [models, modelSearch]);

  return (
    <div className="space-y-2.5 sm:space-y-3" aria-busy={memuat || undefined}>
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            aria-label={t('penyedia.cariModelAria')}
            placeholder={t('penyedia.cariModelPlaceholder')}
            value={modelSearch}
            onChange={(e) => setModelSearch(e.target.value)}
            className="input-ringkas w-full min-h-[44px] sm:pointer-fine:min-h-[34px] pl-8 pr-2 py-1.5 text-xs bg-bg-surface-2 border border-border rounded-lg text-text-primary font-mono placeholder:text-text-muted outline-none focus:border-accent"
          />
        </div>
        <Tooltip content={t('penyedia.tarikModelTooltip')} position="top">
          <button
            type="button"
            onClick={() => handleSyncModels(selectedProvider)}
            disabled={syncingIds.has(selectedProvider.id) || memuat || deletingProviderIds.has(selectedProvider.id)}
            aria-label={t('penyedia.tarikModelAria')}
            className="p-1.5 sm:p-2 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] rounded-lg bg-bg-surface-2 text-text-primary border border-border hover:bg-border/60 hover:text-white transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0 inline-flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            {syncingIds.has(selectedProvider.id) ? <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" /> : <DownloadCloud className="w-4 h-4" aria-hidden="true" />}
          </button>
        </Tooltip>
        {/* B-983: hideOnMobile (keluarga B-874/B-825) — tombol paling
            kanan bilah alat; gelembung terpusat meluber ke x ≥386px
            pada viewport 375px dan terpotong overflow-hidden panel
            Drawer (ekor "manual" tak terbaca). */}
        <Tooltip content={t('penyedia.tambahModelManual')} position="top" hideOnMobile>
          <button
            type="button"
            onClick={onOpenAddModelModal}
            disabled={memuat || deletingProviderIds.has(selectedProvider.id)}
            aria-label={t('penyedia.tambahModelManual')}
            className="p-1.5 sm:p-2 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] rounded-lg bg-accent text-white hover:bg-accent-hover transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0 inline-flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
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
        {tJamak('penyedia.modelDitampilkanSatu', 'penyedia.modelDitampilkanLain', filteredModels.length)}
      </span>

      {/* Review 6450553323: penjelasan terlihat mengapa tombol uji
          nonaktif / hasil uji berpenanda galat — penahanan tanpa
          alasan terbaca sebagai tombol rusak. */}
      {ujiDitahan && filteredModels.length > 0 && (
        <p role="status" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
          {t('penyedia.ujiDitahanRincianDimuat')}
        </p>
      )}
      {!ujiDitahan && galatSesiOauth && filteredModels.length > 0 && (
        <p role="status" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
          {t('penyedia.ujiSesiOauthGagal')}
        </p>
      )}

      {filteredModels.length > 0 ? (
        <div className="space-y-2.5 min-h-0 max-h-[45dvh] sm:max-h-[40dvh] overflow-y-auto overscroll-contain pr-0.5 scrollbar-thin">
          {filteredModels.map((model) => {
            const brand = getModelBrand(model.upstream_model_name, selectedProvider.kind);
            const isTesting = testingModelIds.has(model.id);
            const testResult = modelTestResults[model.id];

            return (
              <div key={model.id} className="px-3 py-2 sm:p-3 rounded-xl border border-border bg-bg-surface-2/40 hover:border-border/80 transition-all space-y-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  {/* Refaktor UI/UX Des 2026: titik hijau dulu tampil
                      untuk SEMUA pemetaan, termasuk yang nonaktif —
                      klaim status yang tidak jujur. Kini hijau hanya
                      untuk pemetaan aktif; nonaktif netral + teks sr. */}
                  <span
                    className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${model.enabled ? 'bg-emerald-400' : 'bg-text-muted'}`}
                    aria-hidden="true"
                  />
                  {!model.enabled && <span className="sr-only">{t('model.statusPemetaanNonaktif')}</span>}
                  <span className="font-mono text-xs sm:text-sm font-bold text-text-primary truncate min-w-0 flex-1" title={model.upstream_model_name}>{model.upstream_model_name}</span>
                  <span className="hidden md:inline px-1.5 py-0.5 text-label rounded bg-bg-surface-1 text-text-secondary border border-border font-mono flex-shrink-0">{brand}</span>
                  <button
                    type="button"
                    onClick={() => void copyWithFeedback(model.upstream_model_name, t('penyedia.modelIdDisalin', { nama: model.upstream_model_name }), () => tandaiTersalinModel(model.id))}
                    aria-label={t('penyedia.salinIdModelAria', { nama: model.upstream_model_name })}
                    className="p-1.5 rounded-md text-text-muted hover:text-white hover:bg-bg-surface transition-colors cursor-pointer flex-shrink-0 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center"
                  >
                    {copiedModelId === model.id ? <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTestModel(model)}
                    disabled={isTesting || ujiDitahan || deletingModelIds.has(model.id) || deletingProviderIds.has(selectedProvider.id)}
                    aria-label={t('penyedia.ujiInferensiAria', { nama: model.upstream_model_name })}
                    className="p-1.5 rounded-md text-text-muted hover:text-white hover:bg-bg-surface transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center"
                  >
                    {isTesting ? <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-text" aria-hidden="true" /> : <FlaskConical className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPricingModel(model)}
                    disabled={deletingModelIds.has(model.id) || deletingProviderIds.has(selectedProvider.id)}
                    aria-label={t('penyedia.aturHargaAria', { nama: model.upstream_model_name })}
                    className="p-1.5 rounded-md text-text-muted hover:text-white hover:bg-bg-surface transition-colors cursor-pointer flex-shrink-0 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <DollarSign className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteModel(model)}
                    disabled={deletingModelIds.has(model.id) || deletingProviderIds.has(selectedProvider.id)}
                    aria-label={t('penyedia.hapusModelAria', { nama: model.upstream_model_name })}
                    className="p-1.5 rounded-md text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer flex-shrink-0 min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {testResult && (
                  // B-968: hasil uji tiba asinkron — wadahnya live
                  // region sopan (role="status" + aria-live="polite",
                  // pola DashboardHero/BackupTab) agar terumumkan.
                  // Review Blacksmith PR h-black01#1 ronde 1
                  // temuan 5: penanda historis/belum terverifikasi
                  // di ujung pesan tidak boleh terpotong truncate
                  // di drawer sempit — pesan membungkus dan
                  // timestamp turun baris (flex-wrap), bukan
                  // penjelasan kejujurannya yang hilang.
                  <div role="status" aria-live="polite" className={`px-2 py-1.5 rounded-lg border text-label flex flex-wrap items-start justify-between gap-2 animate-fade-in ${testResult.konfigurasiKiniBelumTerverifikasi || testResult.hasilKonfigurasiLama ? 'bg-amber-500/10 border-amber-500/30 text-amber-300' : testResult.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
                    <span className="flex items-start gap-1.5 min-w-0 flex-1 font-bold">
                      {testResult.ok && !testResult.konfigurasiKiniBelumTerverifikasi && !testResult.hasilKonfigurasiLama ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" aria-hidden="true" /> : <AlertTriangle className={`w-3.5 h-3.5 flex-shrink-0 ${testResult.konfigurasiKiniBelumTerverifikasi || testResult.hasilKonfigurasiLama ? 'text-amber-400' : 'text-red-400'}`} aria-hidden="true" />}
                      {/* Review 6453040817: hasil konfigurasi lama
                          awet di baris ini berlabel penuhnya
                          (frasa itu sudah memuat belum
                          terverifikasi) — bukan bukti kini. */}
                      <span className="min-w-0 whitespace-normal break-words">{testResult.ok ? t('penyedia.ujiOk') : t('penyedia.ujiGagalLabel')}{(testResult.ok || testResult.latency_ms > 0) && ` · ${testResult.latency_ms} ms`}{testResult.hasilKonfigurasiLama ? ` · ${t('penyedia.hasilUjiKonfigurasiLama')}` : testResult.konfigurasiKiniBelumTerverifikasi && ` · ${t('penyedia.ujiKonfigurasiKiniBelumTerverifikasi')}`}</span>
                    </span>
                    <span className="font-mono flex-shrink-0 text-label">{testResult.timestamp}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-3 sm:p-5 rounded-xl border border-dashed border-border text-center space-y-2">
          <Bot className="w-8 h-8 text-text-muted mx-auto" aria-hidden="true" />
          {memuat ? (
            <p role="status" aria-busy="true" className="text-xs text-text-secondary inline-flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              {t('penyedia.memuatModel')}
            </p>
          ) : (
            <p className="text-xs text-text-secondary">{gagalMuat ? t('penyedia.modelBelumDimuat') : modelSearch ? t('penyedia.modelTidakCocok') : t('penyedia.belumAdaModel')}</p>
          )}
          {!gagalMuat && !memuat && (
            <div className="pt-2 flex justify-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => handleSyncModels(selectedProvider)} disabled={syncingIds.has(selectedProvider.id) || deletingProviderIds.has(selectedProvider.id)} icon={<DownloadCloud className="w-3.5 h-3.5" aria-hidden="true" />}>{t('penyedia.tarikModelUpstream')}</Button>
              <Button variant="primary" size="sm" onClick={onOpenAddModelModal} disabled={deletingProviderIds.has(selectedProvider.id)} icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}>{t('penyedia.tambahManual')}</Button>
            </div>
          )}
        </div>
      )}
      {/* Refaktor UI/UX Des 2026: tab ini tetap tampilan KONTEKS satu
          penyedia (tarik/uji/hapus/atur harga per pemetaan); katalog
          lintas penyedia hidup di halaman Model & Harga. Keduanya
          membuka PricingDrawer yang sama (satu komponen, dua pintu).
          Laci ini tidak menerima onNavigate, jadi tautannya tautan
          hash biasa — App mengarahkannya lewat penjaga navigasi yang
          sama dengan tombol kembali/maju peramban (B-1222). */}
      <a
        href={`#${RUTE.model}`}
        className="inline-flex items-center gap-1 text-label text-text-secondary hover:text-text-primary transition-colors min-h-[44px] sm:pointer-fine:min-h-[28px] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded"
      >
        {t('model.lihatSemuaDiKatalog')}
        <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
      </a>
      <PricingDrawer mapping={pricingModel} provider={selectedProvider} onClose={() => setPricingModel(null)} />
    </div>
  );
};
