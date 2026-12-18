import React from 'react';
import type { RoutingRule, Model, Provider } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Toggle } from '../common/Toggle';
import {
  Zap,
  Layers,
  Shuffle,
  Edit2,
  Server,
  Trash2,
  CheckCircle2,
  ArrowRight,
  Terminal,
  ShieldCheck,
  Scale,
  Coins,
  RefreshCw,
  ArrowDownNarrowWide,
  AlertTriangle,
} from 'lucide-react';
import { getRuleMode, adalahDeskripsiAutoModelOnly } from './types';
import { parsePipeline, parsePipelineDariTag, LABEL_STRATEGI } from '../../lib/rulePipeline';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface RuleCardProps {
  rule: RoutingRule;
  models: Model[];
  providers: Provider[];
  // B-674: sumber nama (model/provider) basi — refetch sumber itu
  // gagal sementara daftar lamanya masih dipakai menurunkan nama
  // pada kartu ini. Nama lama wajib berpenanda, bukan definitif.
  modelsBasi?: boolean;
  providersBasi?: boolean;
  // B-691 (Fase 35): sumber UTAMA halaman (daftar aturan itu
  // sendiri) basi — switch toggle pada kartu data terakhir ini
  // dinonaktifkan.
  rulesBasi?: boolean;
  // B-984: aturan ini sedang ditoggle (PUT berjalan) — switch
  // nonaktif selama pending, mengikuti pola isToggling
  // ProviderCard.
  isToggling?: boolean;
  // B-1072 (Putaran #20 K-02): aturan ini sedang dihapus
  // (konfirmasi/DELETE berjalan) — tombol Hapus nonaktif selama
  // pending, mengikuti pola isToggling di kartu yang sama.
  isDeleting?: boolean;
  onEdit: (rule: RoutingRule) => void;
  onConfigureProviders: (rule: RoutingRule) => void;
  onToggle: (rule: RoutingRule) => void | Promise<void>;
  onDelete: (id: string) => void | Promise<void>;
}

export const RuleCard: React.FC<RuleCardProps> = ({
  rule,
  models,
  providers,
  modelsBasi,
  providersBasi,
  rulesBasi = false,
  isToggling = false,
  isDeleting = false,
  onEdit,
  onConfigureProviders,
  onToggle,
  onDelete,
}) => {
  const { t, tJamak } = useBahasa();
  const ruleMode = getRuleMode(rule, models);
  const matchedModel = rule.match_model_id
    ? models.find((m) => m.id === rule.match_model_id || m.model_id === rule.match_model_id)
    : null;

  const cleanCustomDesc = rule.description
    ? rule.description
        .replace(/\[combo:alias=[^\]]+\]\s*/g, '')
        .replace(/\[combo:pipeline=\[[\s\S]*?\}\]\s*/g, '')
        .replace(/\[combo:tier2=[^\]]+\]\s*/g, '')
        .replace(/^\[(model_only|routing)\]\s*/, '')
        .trim()
    : '';

  const isAutoDesc =
    // Deskripsi auto Model Saja (lama/Indonesia/Inggris) hanya
    // disembunyikan bila cocok persis bentuk generator untuk
    // model aturan ini — catatan kustom berawalan sama tetap tampil.
    adalahDeskripsiAutoModelOnly(cleanCustomDesc, matchedModel?.model_id) ||
    (rule.providers ?? []).some((rp) =>
      adalahDeskripsiAutoModelOnly(
        cleanCustomDesc,
        matchedModel?.model_id,
        providers.find((prov) => prov.id === rp.provider_id)?.name,
      ),
    ) ||
    cleanCustomDesc.startsWith('Smart Tiered Cascade:') ||
    cleanCustomDesc.startsWith('Failover multi-penyedia') ||
    // Aturan lama di basis data masih berawalan Inggris — tetap dikenali
    // sebagai deskripsi auto (pola yang sama dengan 'Direct 1:1 passthrough').
    cleanCustomDesc.startsWith('Failover multi-provider') ||
    cleanCustomDesc.startsWith('Combo ');

  const modelDisplayName = matchedModel
    ? matchedModel.display_name && matchedModel.display_name !== matchedModel.model_id
      ? `${matchedModel.display_name} (${matchedModel.model_id})`
      : matchedModel.model_id
    : rule.match_model_id || t('perutean.semuaModel');

  // FE-26 (ronde 2 PR #62): nama penyedia ikatan aturan dihitung
  // SEKALI untuk cabang model_only — dipakai teks baris ("Nama
  // pertama +N lainnya") dan title tooltip daftar lengkap.
  const namaPenyedia = (rule.providers ?? []).map((rp) => {
    const p = providers.find((prov) => prov.id === rp.provider_id);
    return p?.display_name || p?.name || t('perutean.penyediaTerpilih');
  });

  // Helper untuk visualisasi strategi routing
  const renderStrategyVisual = (strategy: string) => {
    const s = strategy.toLowerCase();
    if (s === 'priority') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <ArrowDownNarrowWide className="w-3 h-3 text-accent-text" aria-hidden="true" />
          {/* B-1084: strategi priority memakai LABEL_STRATEGI
              (lib/rulePipeline.ts) — satu-satunya sumber label
              strategi, sama seperti weighted/latency/cost di bawah. */}
          <span>{t(LABEL_STRATEGI.priority.label)}</span>
        </span>
      );
    }
    if (s === 'weighted') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <Scale className="w-3 h-3 text-accent-text" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.weighted.label)}</span>
        </span>
      );
    }
    if (s.includes('latency')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <Zap className="w-3 h-3 text-accent-text" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.lowest_latency.label)}</span>
        </span>
      );
    }
    if (s.includes('cost')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <Coins className="w-3 h-3 text-accent-text" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.lowest_cost.label)}</span>
        </span>
      );
    }
    if (s === 'round_robin' || s === 'round-robin') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <RefreshCw className="w-3 h-3 text-accent-text" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.round_robin.label)}</span>
        </span>
      );
    }
    // B-1517 O-5: fallback lama menampilkan "Round Robin" untuk
    // SEMUA strategi tak dikenal — label konkret yang berbohong.
    // Strategi di luar peta label kini tampil dengan nama
    // mentahnya, apa adanya.
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
        <Shuffle className="w-3 h-3 text-accent-text" aria-hidden="true" />
        <span>{strategy}</span>
      </span>
    );
  };

  return (
    <div className="py-4 sm:py-5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 bg-bg-surface-2 border border-border text-accent-text"
            >
              {ruleMode.mode === 'model_only' ? (
                <Zap className="w-5 h-5" aria-hidden="true" />
              ) : ruleMode.mode === 'combo_routing' ? (
                <Layers className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Shuffle className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-text-primary truncate">{rule.name}</h3>
              <div className="flex items-center gap-2 mt-1">
                <Badge variant="neutral">{ruleMode.label}</Badge>
                <span className="text-label text-text-muted font-mono">{t('perutean.prioritasNilai', { prioritas: rule.priority })}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Toggle
              checked={rule.enabled}
              disabled={rulesBasi || isToggling}
              onToggle={() => void onToggle(rule)}
              title={rule.enabled ? t('perutean.nonaktifkanAturan') : t('perutean.aktifkanAturan')}
              ariaLabel={rule.enabled ? t('perutean.nonaktifkanAturan') : t('perutean.aktifkanAturan')}
            />
          </div>
        </div>

        {cleanCustomDesc && !isAutoDesc && (
          <p className="mt-3 text-xs text-text-secondary leading-relaxed bg-bg-surface-2/50 p-2 rounded border border-border/40">
            {cleanCustomDesc}
          </p>
        )}

        {/* B-674: penanda nama basi per sumber — nama model/provider
            di kartu ini diturunkan dari daftar yang refetch-nya
            gagal; tampilkan sebagai data terakhir, bukan mutlak. */}
        {(modelsBasi || providersBasi) && (
          <p role="status" className="mt-3 text-label text-amber-300 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
            <span>
              {t(
                modelsBasi && providersBasi
                  ? 'perutean.namaBasiModelPenyedia'
                  : modelsBasi
                    ? 'perutean.namaBasiModel'
                    : 'perutean.namaBasiPenyedia',
              )}
            </span>
          </p>
        )}

        {/* 1. Mode Model Saja: Visual Passthrough Streamlined */}
        {ruleMode.mode === 'model_only' && (
          <div className="mt-3 p-3 rounded-lg bg-bg-surface-2/60 border border-border space-y-2.5">
            <div className="flex items-center justify-between text-label text-text-muted font-mono">
              <span className="flex items-center gap-1 text-accent-text font-semibold">
                <Zap className="w-3 h-3" aria-hidden="true" /> {t('perutean.terusanLangsung')}
              </span>
              <span className="text-emerald-400 flex items-center gap-1 font-sans">
                {/* FE-26 (issue #49): jumlah percobaan WAJIB dari
                    rule.max_attempts — literal "1" lama berbohong
                    untuk setiap aturan yang dikonfigurasi selain 1
                    (dan simpan drawer memang menghormati isian
                    operator, V-FF-10). */}
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> {tJamak('perutean.percobaanKapitalSatu', 'perutean.percobaanKapitalLain', rule.max_attempts)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 p-2.5 rounded bg-bg-surface-1/40 border border-border/50 text-xs">
              <div className="min-w-0 flex-1">
                <span className="text-label text-text-muted block font-sans">{t('perutean.targetModel')}</span>
                <span className="font-mono font-bold text-text-primary truncate block">
                  {modelDisplayName}
                </span>
              </div>
              <div className="p-1 rounded bg-accent/10 text-accent-text flex-shrink-0">
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 text-right">
                <span className="text-label text-text-muted block font-sans">{t('perutean.penyediaUpstream')}</span>
                <span
                  className="font-medium text-accent-text truncate block"
                  title={namaPenyedia.length > 0 ? namaPenyedia.join(', ') : undefined}
                >
                  {/* FE-26: tampilkan SELURUH ikatan penyedia —
                      versi lama hanya menyebut penyedia pertama
                      sehingga kartu aturan multi-penyedia tampak
                      terikat ke satu penyedia saja. Nama pertama
                      disebut penuh, sisanya diringkas "+N lainnya"
                      agar baris tetap satu baris. */}
                  {namaPenyedia.length > 0 ? (
                    <>
                      {namaPenyedia[0]}
                      {namaPenyedia.length > 1 && t('perutean.lainnyaNilai', { jumlah: namaPenyedia.length - 1 })}
                    </>
                  ) : (
                    t('perutean.semuaPenyediaBawaan')
                  )}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 2. Mode Failover & Kaskade Combo: Interactive Cascade Flow & Fallback Chain Pills */}
        {ruleMode.mode === 'combo_routing' && (
          <div className="p-3 rounded-lg bg-bg-surface-1 border border-border/70 space-y-2.5 mt-3">
            {ruleMode.alias && (
              <div className="flex items-center justify-between pb-1.5 border-b border-border/40">
                <span className="text-label text-text-muted flex items-center gap-1 font-sans">
                  <Terminal className="w-3 h-3 text-text-secondary" aria-hidden="true" /> {t('perutean.endpointVirtual')}
                </span>
                <code className="text-label font-mono font-semibold text-text-primary bg-bg-surface-2 px-1.5 py-0.5 rounded border border-border/60">
                  {ruleMode.alias}
                </code>
              </div>
            )}

            {/* Fallback chain tag pills */}
            <div className="space-y-1">
              <span className="text-label text-text-muted uppercase tracking-wider block font-medium">
                {t('perutean.rantaiCadangan')}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap text-label">
                {(() => {
                  const modelUtama = models.find((m) => m.id === rule.match_model_id);
                  const pipeline =
                    parsePipeline(rule) ?? parsePipelineDariTag(rule.description, modelUtama?.model_id);

                  if (!pipeline) {
                    return (
                      <span className="text-label text-text-muted italic">{t('perutean.resepTidakTerbaca')}</span>
                    );
                  }
                  return pipeline.models.map((modelId, i) => {
                    const mObj = models.find((m) => m.model_id === modelId);
                    return (
                      <React.Fragment key={`${modelId}-${i}`}>
                        {i > 0 && <ArrowRight className="w-3 h-3 text-text-muted/60 shrink-0" aria-hidden="true" />}
                        <span className="px-2 py-0.5 rounded border border-border/70 bg-bg-surface-2 font-mono text-label text-text-primary font-medium hover:border-accent/40 transition-colors shadow-sm">
                          {/* D09: label peran teks dari kamus yang sudah
                              ada, bukan jargon T1:/T2: — urutan panah saja
                              tidak menyatakan peran langkah. */}
                          {`${i === 0 ? t('penyedia.utama') : t('penyedia.cadanganNomor', { nomor: i })}: ${mObj?.display_name || modelId}`}
                        </span>
                      </React.Fragment>
                    );
                  });
                })()}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 text-label text-text-muted font-sans border-t border-border/30">
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1 text-emerald-400">
                  <Zap className="w-2.5 h-2.5" aria-hidden="true" /> {t('perutean.lewatKonteks')}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1 text-accent-text">
                  <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" /> 429/5xx Failover
                </span>
              </div>
              <span className="font-mono text-text-secondary">
                {tJamak('perutean.percobaanSatu', 'perutean.percobaanLain', rule.max_attempts)}
              </span>
            </div>
          </div>
        )}

        {/* 3. Mode Perutean Cerdas (Multi-Provider Failover) Detail Table */}
        {ruleMode.mode === 'routing' && (
          <div className="mt-3 space-y-1.5 text-xs">
            <div className="flex justify-between py-1">
              <span className="text-text-muted">{t('perutean.targetModel')}</span>
              <span className="font-mono text-text-primary truncate max-w-[180px]">
                {modelDisplayName}
              </span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-text-muted">{t('perutean.strategiPerutean')}</span>
              {renderStrategyVisual(rule.strategy)}
            </div>
            <div className="flex justify-between py-1">
              <span className="text-text-muted">{t('perutean.maksimalPercobaan')}</span>
              <span className="font-mono text-text-primary">{tJamak('perutean.percobaanSatu', 'perutean.percobaanLain', rule.max_attempts)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-text-muted">{t('perutean.jedaBackoff')}</span>
              <span className="font-mono text-text-primary">{rule.backoff_ms} ms</span>
            </div>
            <div className="pt-1.5">
              <div className="text-xs font-semibold text-text-muted mb-1 flex items-center justify-between">
                <span>{t('perutean.penyediaTerpilihJumlah', { jumlah: rule.providers?.length || 0 })}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {rule.providers && rule.providers.length > 0 ? (
                  rule.providers.map((rp) => {
                    const p = providers.find((prov) => prov.id === rp.provider_id);
                    const pName = p ? p.display_name || p.name : rp.provider_id.slice(0, 8);
                    return (
                      <span
                        key={rp.provider_id}
                        className="px-2 py-0.5 rounded text-label font-medium bg-bg-surface-1 text-text-secondary border border-border"
                      >
                        {pName}
                        {rp.weight ? ` (w:${rp.weight})` : ''}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-label text-text-muted italic">{t('perutean.semuaPenyediaBawaan')}</span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Kartu Aksi: Tombol Primer Edit & Opsi Sekunder Ergonomis */}
      <div className="mt-4 flex items-center justify-between gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={rulesBasi}
          onClick={() => onEdit(rule)}
          icon={<Edit2 className="w-3.5 h-3.5" aria-hidden="true" />}
          className="text-xs min-h-[44px] sm:min-h-[34px] font-semibold"
          aria-label={t('perutean.ubahAturanAria', { nama: rule.name })}
        >
          {t('perutean.ubahAturan')}
        </Button>
        <div className="flex items-center gap-2">
          {/* FE-37 (issue #49, ronde 2 PR #62): backend menolak
              ikatan penyedia hanya pada aturan Combo yang
              pipeline JSONB-nya terisi (400,
              tolakIkatanProviderCombo: len(pipeline) > 0) —
              tombol "Penyedia" pada kartu Combo ber-pipeline
              tanpa ikatan adalah aksi yang pasti gagal, jadi
              disembunyikan. Pengecualian: (a) kartu Combo yang
              MASIH memuat ikatan tetap menampilkannya agar
              operator bisa membuka panelnya dan melepas ikatan
              itu; (b) Combo WARISAN berbasis tag
              ([combo:pipeline=...] di description, tanpa kolom
              pipeline JSONB) tetap menampilkannya — server
              menerima ikatan untuk aturan itu karena
              Pipeline-nya kosong. */}
          {!(
            ruleMode.mode === 'combo_routing' &&
            parsePipeline(rule) != null &&
            (rule.providers?.length ?? 0) === 0
          ) && (
            <Button
              variant="secondary"
              size="sm"
              disabled={rulesBasi}
              onClick={() => onConfigureProviders(rule)}
              icon={<Server className="w-3.5 h-3.5" aria-hidden="true" />}
              className="text-xs min-h-[44px] sm:min-h-[34px]"
              title={t('perutean.kelolaPenyediaJudul')}
              aria-label={t('perutean.kelolaPenyediaAria', { nama: rule.name })}
            >
              {t('perutean.penyedia')}
          </Button>
          )}
          <Button
            variant="danger"
            size="sm"
            disabled={rulesBasi || isDeleting}
            isLoading={isDeleting}
            onClick={() => void onDelete(rule.id)}
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            className="text-xs min-h-[44px] sm:min-h-[34px]"
            title={t('perutean.hapusAturan')}
            aria-label={t('perutean.hapusAturanAria', { nama: rule.name })}
          >
            {t('perutean.hapus')}
          </Button>
        </div>
      </div>
    </div>
  );
};
