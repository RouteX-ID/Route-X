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
  ArrowRight,
  Terminal,
  ShieldCheck,
  Scale,
  Coins,
  RefreshCw,
  ArrowDownNarrowWide,
  AlertTriangle,
} from 'lucide-react';
import { getRuleMode, adalahDeskripsiAutoModelOnly, daftarPenyediaTerhapusDeskripsi } from './types';
import { identitasSesiKini } from '../../lib/identitasSesi';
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
  // Ronde 7 temuan 3: simpan edit/kandidat aturan ini
  // berjalan — tombol buka drawer nonaktif agar
  // snapshot pra-mutasi tidak dibuka.
  isSaving?: boolean;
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
  isSaving = false,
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
    ruleMode.mode === 'model_only' &&
    (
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
    // Ronde 15 temuan 9: deskripsi otomatis penyedia
    // terhapus disembunyikan kartu seperti drawer.
    daftarPenyediaTerhapusDeskripsi(identitasSesiKini()).some((entri) =>
      adalahDeskripsiAutoModelOnly(
        cleanCustomDesc,
        matchedModel?.model_id,
        entri.nama,
      ),
    )) ||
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
          <ArrowDownNarrowWide className="w-3 h-3 text-text-muted" aria-hidden="true" />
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
          <Scale className="w-3 h-3 text-text-muted" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.weighted.label)}</span>
        </span>
      );
    }
    if (s.includes('latency')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <Zap className="w-3 h-3 text-text-muted" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.lowest_latency.label)}</span>
        </span>
      );
    }
    if (s.includes('cost')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <Coins className="w-3 h-3 text-text-muted" aria-hidden="true" />
          <span>{t(LABEL_STRATEGI.lowest_cost.label)}</span>
        </span>
      );
    }
    if (s === 'round_robin' || s === 'round-robin') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-label font-semibold bg-bg-surface-1 text-text-secondary border border-border">
          <RefreshCw className="w-3 h-3 text-text-muted" aria-hidden="true" />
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
        <Shuffle className="w-3 h-3 text-text-muted" aria-hidden="true" />
        <span>{strategy}</span>
      </span>
    );
  };

  // Audit UI/UX Des 2026: satu panel samar per kartu entitas (Calm
  // Console) — dulu kartu aturan tergeletak polos di latar halaman
  // berpemisah garis, beda dengan kartu Penyedia/Webhook.
  return (
    <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {/* Refaktor UI/UX Des 2026: ikon mode netral — warna hanya
                untuk status & aksi, bukan penanda jenis aturan. */}
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 bg-bg-surface-2 border border-border text-text-secondary"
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
              <h3 className="text-sm font-semibold text-text-primary truncate">{rule.name}</h3>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                <Badge variant="neutral">{ruleMode.label}</Badge>
                <span className="text-label text-text-muted font-mono whitespace-nowrap">{t('perutean.prioritasNilai', { prioritas: rule.priority })}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Toggle
              checked={rule.enabled}
              disabled={rulesBasi || isToggling || isDeleting || isSaving}
              onToggle={() => void onToggle(rule)}
              title={rule.enabled ? t('perutean.nonaktifkanAturan') : t('perutean.aktifkanAturan')}
              ariaLabel={
                rule.enabled
                  ? t('perutean.nonaktifkanAturanAria', { nama: rule.name })
                  : t('perutean.aktifkanAturanAria', { nama: rule.name })
              }
            />
          </div>
        </div>

        {/* Refaktor UI/UX Des 2026: deskripsi kustom teks polos —
            dulu kotak berbingkai di dalam panel kartu (panel bersarang). */}
        {cleanCustomDesc && !isAutoDesc && (
          <p className="mt-3 text-xs text-text-secondary leading-relaxed">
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

        {/* 1. Mode Model Saja. Refaktor UI/UX Des 2026: kisi label-di-
            atas-nilai yang sama dengan mode Perutean Cerdas — dulu dua
            kotak bersarang (kotak terusan berisi kotak model→penyedia)
            di dalam panel kartu. */}
        {ruleMode.mode === 'model_only' && (
          <div className="mt-3 space-y-2 text-xs">
            <p className="flex items-center gap-1.5 text-label text-text-muted">
              <Zap className="w-3 h-3" aria-hidden="true" /> {t('perutean.terusanLangsung')}
            </p>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.targetModel')}</dt>
                <dd className="mt-1 font-mono text-text-primary truncate" title={modelDisplayName}>
                  {modelDisplayName}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.penyediaUpstream')}</dt>
                <dd
                  className="mt-1 text-text-primary truncate"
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
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.maksimalPercobaan')}</dt>
                {/* FE-26 (issue #49): jumlah percobaan WAJIB dari
                    rule.max_attempts — literal "1" lama berbohong
                    untuk setiap aturan yang dikonfigurasi selain 1
                    (dan simpan drawer memang menghormati isian
                    operator, V-FF-10). */}
                <dd className="mt-1 font-mono text-text-primary">
                  {tJamak('perutean.percobaanKapitalSatu', 'perutean.percobaanKapitalLain', rule.max_attempts)}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {/* 2. Mode Failover & Kaskade Combo: Interactive Cascade Flow & Fallback Chain Pills */}
        {/* Refaktor UI/UX Des 2026: tanpa kotak bersarang — bagian
            Combo kini baris-baris polos di dalam panel kartu. */}
        {ruleMode.mode === 'combo_routing' && (
          <div className="space-y-2.5 mt-3">
            {ruleMode.alias && (
              <div className="flex items-center justify-between gap-3">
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
                        <span className="px-2 py-0.5 rounded border border-border/70 bg-bg-surface-2 font-mono text-label text-text-primary font-medium">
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

            <div className="flex items-center justify-between text-label text-text-muted font-sans">
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1">
                  <Zap className="w-2.5 h-2.5" aria-hidden="true" /> {t('perutean.lewatKonteks')}
                </span>
                <span aria-hidden="true">•</span>
                <span className="flex items-center gap-1">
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
          <div className="mt-3 space-y-3 text-xs">
            {/* Audit UI/UX Des 2026: rincian sebagai kisi label-di-atas-
                nilai (2 kolom ponsel, 4 kolom sm+) — dulu baris label-kiri/
                nilai-kanan merentang ±1160px di desktop sehingga mata
                harus menyeberang seluruh kartu untuk membaca satu nilai. */}
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3">
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.targetModel')}</dt>
                <dd className="mt-1 font-mono text-text-primary truncate" title={modelDisplayName}>
                  {modelDisplayName}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.strategiPerutean')}</dt>
                <dd className="mt-1">{renderStrategyVisual(rule.strategy)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.maksimalPercobaan')}</dt>
                <dd className="mt-1 font-mono text-text-primary">{tJamak('perutean.percobaanSatu', 'perutean.percobaanLain', rule.max_attempts)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-label text-text-muted">{t('perutean.jedaBackoff')}</dt>
                <dd className="mt-1 font-mono text-text-primary">{rule.backoff_ms} ms</dd>
              </div>
            </dl>
            <div>
              <div className="text-label text-text-muted mb-1 flex items-center justify-between">
                <span>{t('perutean.penyediaTerpilihJumlah', { jumlah: rule.providers?.length || 0 })}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {rule.providers && rule.providers.length > 0 ? (
                  rule.providers.map((rp) => {
                    const p = providers.find((prov) => prov.id === rp.provider_id);
                    // Audit tahap 3: penyedia tak ditemukan memakai
                    // label generik kamus, bukan potongan ID mentah.
                    const pName = p ? p.display_name || p.name : t('perutean.penyediaTerpilih');
                    return (
                      <span
                        key={rp.provider_id}
                        className="px-2 py-0.5 rounded text-label font-medium bg-bg-surface-1 text-text-secondary border border-border"
                      >
                        {pName}
                        {rp.weight != null ? ` (w:${rp.weight})` : ''}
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

      {/* Footer Kartu Aksi. Audit UI/UX Des 2026: "Ubah Aturan" sekunder —
          satu aksi primer per halaman ("Tambah Aturan"); label tidak
          membungkus di ponsel 320px. */}
      <div className="mt-4 pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={rulesBasi || isDeleting || isSaving}
          onClick={() => onEdit(rule)}
          icon={<Edit2 className="w-3.5 h-3.5" aria-hidden="true" />}
          className="text-xs min-h-[44px] sm:pointer-fine:min-h-[34px] whitespace-nowrap"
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
              disabled={rulesBasi || isDeleting || isSaving}
              onClick={() => onConfigureProviders(rule)}
              icon={<Server className="w-3.5 h-3.5" aria-hidden="true" />}
              className="text-xs min-h-[44px] sm:pointer-fine:min-h-[34px]"
              title={t('perutean.kelolaPenyediaJudul')}
              aria-label={t('perutean.kelolaPenyediaAria', { nama: rule.name })}
            >
              {t('perutean.penyedia')}
          </Button>
          )}
          <Button
            variant="danger"
            size="sm"
            disabled={rulesBasi || isDeleting || isSaving}
            isLoading={isDeleting}
            onClick={() => void onDelete(rule.id)}
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            className="text-xs min-h-[44px] sm:pointer-fine:min-h-[34px]"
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
