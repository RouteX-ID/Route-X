import React, { useState } from 'react';
import type { Model, Provider, RoutingRule } from '../../types';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { InputBilangan } from '../common/InputBilangan';
import { Select } from '../common/Select';
import { ComboBuilder } from './ComboBuilder';
import { GalatField } from '../common/GalatField';
import { BannerSumberGagal } from './BannerSumberGagal';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { api } from '../../api/client';
import {
  Zap,
  Layers,
  Settings,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  LABEL_STRATEGI,
  pipelineKosong,
  bangunPipeline,
  validasiPipeline,
  validasiAlias,
  type ComboPipeline,
} from '../../lib/rulePipeline';
import { bangunDeskripsiAutoModelOnly } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { getErrorMessage } from '../../utils/error';
import { useEntitasTerhapus } from '../../lib/entitasTerhapus';
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { identitasSesiKini } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';

export interface CreateRuleDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  models: Model[];
  providers: Provider[];
  onReconcile: (sesiAsal?: string | null) => void;
  // B-449: nama sumber (model/provider) yang gagal dimuat di halaman
  // induk — daftar kosong di drawer berarti belum terukur.
  sumberGagal?: string | null;
  // B-679: keadaan per sumber dari halaman induk untuk banner
  // drawer yang sadar-keadaan (basi vs kosong), sejajar banner
  // halaman B-674.
  sumberBasi?: string | null;
  sumberKosong?: string | null;
}

interface NewRuleState {
  name: string;
  description: string;
  priority: number;
  strategy: string;
  max_attempts: number;
  backoff_ms: number;
  failure_threshold: number;
  open_duration_ms: number;
  half_open_probes: number;
}

const INITIAL_RULE_STATE: NewRuleState = {
  name: '',
  description: '',
  priority: 100,
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
};

export const CreateRuleDrawer: React.FC<CreateRuleDrawerProps> = ({
  isOpen,
  onClose,
  models,
  providers,
  onReconcile,
  sumberGagal,
  sumberBasi,
  sumberKosong,
}) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [mode, setMode] = useState<'model_only' | 'combo_routing'>('model_only');
  const [targetModelId, setTargetModelId] = useState('');
  const [targetProviderId, setTargetProviderId] = useState('');
  const [virtualAlias, setVirtualAlias] = useState('');
  // B-926: galat validasi kirim terhubung ke field pemiliknya
  // (aria-invalid + aria-describedby via prop error Select / GalatField),
  // bukan toast-saja. Toast dipertahankan sebagai pengumuman tambahan.
  // PR-I4: galat inline sebagai kunci+nilai agar tampil
  // mengikuti bahasa aktif (pola InputBilangan PR-I3).
  type GalatKunci = { kunci: KunciBahasa; nilai?: Record<string, string> };
  const [galatModel, setGalatModel] = useState<GalatKunci | null>(null);
  const [galatProvider, setGalatProvider] = useState<GalatKunci | null>(null);
  const [galatRegistry, setGalatRegistry] = useState<GalatKunci | null>(null);
  const [createPipeline, setCreatePipeline] = useState<ComboPipeline>(pipelineKosong());
  const [newRule, setNewRule] = useState<NewRuleState>(INITIAL_RULE_STATE);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // FE-21 (issue #49): nama kolom angka yang teksnya sedang tak
  // sah, dilaporkan tiap InputBilangan lewat onValidityChange.
  // Selama himpunan ini tak kosong, submit ditahan — tanpa ini
  // simpan berhasil memakai nilai lama selagi kolom menampilkan
  // galat (nilai yang operator lihat ≠ nilai yang tersimpan).
  const [kolomTakSah, setKolomTakSah] = useState<ReadonlySet<string>>(new Set());
  const catatValiditas = (nama: string) => (sah: boolean) => {
    setKolomTakSah((prev) => {
      if (sah === !prev.has(nama)) return prev;
      const next = new Set(prev);
      if (sah) next.delete(nama);
      else next.add(nama);
      return next;
    });
  };

  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 1: penyedia target yang DELETE-nya
  // terkonfirmasi selagi drawer terbuka dibersihkan dari
  // pilihan + daftar lokal — payload tidak mengirim ID
  // terhapus, draf lain bertahan.
  const [penyediaTerhapus, setPenyediaTerhapus] = useState<ReadonlySet<string>>(
    new Set(),
  );
  useEntitasTerhapus('penyedia', (id) => {
    setPenyediaTerhapus((prev) =>
      prev.has(id) ? prev : new Set(prev).add(id),
    );
    setTargetProviderId((prev) => (prev === id ? '' : prev));
  });
  const providersTampil = providers.filter(
    (prov) => !penyediaTerhapus.has(prov.id),
  );
  const modelsTampil = models.map((m) =>
    m.providers?.some((mp) => penyediaTerhapus.has(mp.provider_id))
      ? {
          ...m,
          providers: m.providers.filter(
            (mp) => !penyediaTerhapus.has(mp.provider_id),
          ),
        }
      : m,
  );
  // Sapuan ronde 5 temuan 4: generasi sesi drawer.
  const generasiLapisan = useGenerasiLapisan(isOpen, null, () =>
    setIsSubmitting(false),
  );
  const pendingBuat = usePendingOperasiModul();

  // Catatan PR #140: tidak ada filter per-mode atas kolomTakSah —
  // InputBilangan melaporkan sah saat dilepas (cleanup FE-21),
  // jadi entri maxAttempts/attemptsCombo terhapus sendiri begitu
  // mode berganti dan kolomnya unmount.

  const resetForm = () => {
    setNewRule(INITIAL_RULE_STATE);
    setMode('model_only');
    setTargetModelId('');
    setTargetProviderId('');
    setVirtualAlias('');
    setCreatePipeline(pipelineKosong());
    setShowAdvanced(false);
    // Sapuan review 6451829319: galat validasi upaya kirim
    // sebelumnya ikut direset — form yang dibuka lagi bersih
    // tidak boleh menampilkan galat lama tanpa penanda umur
    // di atas isian yang sudah dikosongkan.
    setGalatModel(null);
    setGalatProvider(null);
    setGalatRegistry(null);
  };

  // B-1053 (Putaran #19 K-12): penjaga perubahan belum tersimpan —
  // resep combo bisa panjang; menutup saat form kotor (mode/target/
  // alias/pipeline/field aturan berubah dari awal) wajib konfirmasi
  // buang lewat penjaga bersama, bukan reset senyap.
  const formKotor =
    JSON.stringify(newRule) !== JSON.stringify(INITIAL_RULE_STATE) ||
    mode !== 'model_only' ||
    targetModelId !== '' ||
    targetProviderId !== '' ||
    virtualAlias !== '' ||
    JSON.stringify(createPipeline) !== JSON.stringify(pipelineKosong()) ||
    // FE-21 (ronde 2 PR #62): kolom angka tak sah tidak mengubah
    // state form (onChange tidak dipanggil), jadi tanpa ini menutup
    // drawer membuang suntingan tanpa konfirmasi.
    kolomTakSah.size > 0;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  // B-1234 (Putaran #27): daftarkan kekotoran ke penjaga navigasi
  // global selama drawer terbuka — penahan hashchange/navigate
  // App ikut menahan draf ini, bukan hanya penjaga tutup lokal.
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(() => {
      resetForm();
      onClose();
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    setGalatModel(null);
    setGalatProvider(null);
    setGalatRegistry(null);
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSubmitting) return;
    // B-490: penjaga simpan yang sama seperti drawer edit —
    // membuat aturan dari pemilih model/provider yang belum
    // terukur (daftar gagal-muat) dilarang.
    if (sumberGagal) {
      toast.error(
        t('perutean.belumDapatSimpanPilihan', { sumber: sumberGagal }),
        t('perutean.daftarGagalDimuat'),
      );
      return;
    }
    // FE-21: tahan submit selama ada kolom angka tak sah —
    // kolom itu menampilkan galat tetapi nilainya tidak pernah
    // sampai ke state, jadi menyimpan sekarang akan menulis
    // nilai lama yang tidak lagi operator lihat.
    if (kolomTakSah.size > 0) {
      toast.error(
        t('perutean.kolomAngkaTidakSah'),
        t('perutean.dataAturanTidakLengkap')
      );
      return;
    }
    // Sapuan ronde 6 temuan 6: ikatan ke penyedia yang
    // DELETE-nya berjalan tidak diterbitkan lewat
    // select target drawer buat.
    if (
      mode === 'model_only' &&
      targetProviderId &&
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusPenyedia',
          identitasSesiKini(),
          targetProviderId,
        ),
      )
    ) {
      return;
    }
    setIsSubmitting(true);
    const generasi = generasiLapisan.tangkap();
    try {
      let payload: Partial<RoutingRule> = {
        priority: newRule.priority,
        failure_threshold: newRule.failure_threshold,
        open_duration_ms: newRule.open_duration_ms,
        half_open_probes: newRule.half_open_probes,
        backoff_ms: newRule.backoff_ms,
      };

      if (mode === 'model_only') {
        if (!targetModelId) {
          setGalatModel({ kunci: 'perutean.pilihModelTargetDulu' });
          toast.error(t('perutean.pilihModelTargetDulu'), t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }
        const selModel = modelsTampil.find((m) => m.id === targetModelId);
        const selProv = providersTampil.find((p) => p.id === targetProviderId);
        const modelName = selModel?.model_id || targetModelId;
        // Cermin penolakan server (V-FF-11): provider yang diikat wajib
        // memetakan model target. Daftar pemetaan model diketahui dari
        // data registry yang sudah dimuat; bila datanya tidak tersedia,
        // server tetap menegakkan aturan yang sama.
        if (
          targetProviderId &&
          selModel?.providers &&
          !selModel.providers.some((mp) => mp.provider_id === targetProviderId)
        ) {
          const galat: GalatKunci = {
            kunci: 'perutean.penyediaTidakMemetakan',
            nilai: { penyedia: selProv?.display_name || selProv?.name || targetProviderId, model: modelName },
          };
          setGalatProvider(galat);
          toast.error(t(galat.kunci, galat.nilai), t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }
        payload = {
          ...payload,
          name: newRule.name || `direct-${modelName.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
          strategy: 'priority',
          // V-FF-10: hormati isian "Maksimal Percobaan" operator. Versi lama
          // menimpanya menjadi 1 secara diam-diam untuk mode model_only,
          // padahal field-nya bisa diedit dan server menerima nilai lain.
          max_attempts: newRule.max_attempts,
          match_model_id: targetModelId,
          provider_ids: targetProviderId ? [targetProviderId] : undefined,
          pipeline: null,
          virtual_alias: '',
          description: newRule.description?.trim()
            ? `[model_only] ${newRule.description.trim()}`
            : `[model_only] ${bangunDeskripsiAutoModelOnly(modelName, selProv?.name)}`,
        };
      } else {
        // mode === 'combo_routing' (Failover & Combo Cascade terpadu)
        const bersih = bangunPipeline(createPipeline);
        // Model hantu dinilai LEBIH DULU daripada validasiPipeline —
        // alasan yang sama dengan EditRuleDrawer (FE-06 menaikkan
        // MODELS_MIN ke 2; galat registry lebih spesifik dan bisa
        // ditindak daripada galat jumlah minimum).
        const modelPertama =
          bersih.models.length > 0
            ? models.find((m) => m.model_id === bersih.models[0])
            : undefined;
        if (bersih.models.length > 0 && !modelPertama) {
          const galat: GalatKunci = { kunci: 'perutean.modelTidakTerdaftar', nilai: { model: bersih.models[0] } };
          setGalatRegistry(galat);
          toast.error(t(galat.kunci, galat.nilai), t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }
        const errors = [
          ...validasiPipeline(createPipeline),
          validasiAlias(virtualAlias, createPipeline),
        ].filter((errItem): errItem is string => typeof errItem === 'string');
        if (errors.length > 0) {
          toast.error(errors[0], t('perutean.dataAturanTidakLengkap'));
          setIsSubmitting(false);
          return;
        }

        // FE-06 (temuan Neon ronde 2 PR #53): pencarian model utama
        // kedua di sini dulu dead code — validasiPipeline yang lolos
        // mensyaratkan models.length >= 2, jadi modelPertama di atas
        // pasti ada. Sisa penjaga ini hanya penyempitan tipe.
        if (!modelPertama) {
          setIsSubmitting(false);
          return;
        }
        const modelUtama = modelPertama;

        const cleanAlias = virtualAlias.trim().toLowerCase();
        const namaModel = bersih.models.map(
          (id) => models.find((m) => m.model_id === id)?.display_name || id,
        );

        payload = {
          ...payload,
          name:
            newRule.name ||
            cleanAlias ||
            `combo-${bersih.models[0].replace(/[^a-zA-Z0-9_-]/g, '-')}`,
          strategy: bersih.strategy,
          max_attempts: bersih.attempts,
          match_model_id: modelUtama.id,
          description: newRule.description?.trim()
            ? newRule.description.trim()
            : t('perutean.deskripsiComboAuto', { strategi: t(LABEL_STRATEGI[bersih.strategy].label), model: namaModel.join(' -> ') }),
          pipeline: bersih,
          virtual_alias: cleanAlias,
        };
      }

      // Ronde 7 temuan 6: dedup POST buat identik di
      // registry modul — Batal + buka lagi mereset
      // indikator sesi baru, payload yang sama persis
      // tidak diterbitkan kedua selagi POST pertama
      // berjalan (payload aturan nonrahasia).
      const sesiAsalBuat = identitasSesiKini();
      const kunciBuat = kunciPendingOperasi(
        'buatAturan',
        sesiAsalBuat,
        JSON.stringify(payload),
      );
      if (!pendingBuat.mulai(kunciBuat)) {
        // Ronde 8 temuan 10 (sapuan): submit identik yang
        // ditolak dedup dijelaskan, bukan senyap.
        toast.warn(t('perutean.aturanSedangDibuat'));
        setIsSubmitting(false);
        return;
      }
      try {
        await api.routing.create(payload);
        if (identitasSesiKini() === sesiAsalBuat) {
          toast.success(t('perutean.aturanDibuatPesan'), t('perutean.aturanDibuatJudul'));
        }
        // Ronde 6 temuan 4: seluruh perubahan lokal form
        // masuk penjaga generasi — penyelesaian buat lama
        // tidak mengosongkan draf drawer berikutnya.
        if (generasiLapisan.masihAktif(generasi) && identitasSesiKini() === sesiAsalBuat) {
          resetForm();
          onClose();
        }
      } catch (err: unknown) {
        if (identitasSesiKini() === sesiAsalBuat) {
          toast.error(t('perutean.gagalMembuatAturan', { pesan: getErrorMessage(err) }));
        }
      } finally {
        pendingBuat.selesai(kunciBuat);
        // Ronde 8 temuan 7: permintaan tulis yang sudah
        // diterbitkan merekonsiliasi tepat sekali, sukses
        // maupun galat transport ambigu (aturan bisa sudah
        // terapan di server) — daftar + simulasi halaman
        // aktif disegarkan lewat penerima sesi asal.
        onReconcile(sesiAsalBuat);
        if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
      }
    } catch (err: unknown) {
      // Galat validasi lokal sebelum permintaan diterbitkan:
      // tidak ada rekonsiliasi.
      toast.error(t('perutean.gagalMembuatAturan', { pesan: getErrorMessage(err) }));
      if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
    }
  };

  return (
    <Drawer
      fokusAwalPadaTutup
      isOpen={isOpen}
      onClose={handleClose}
      title={t('perutean.buatAturanJudul')}
      lebar="lebar"
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <Button type="button" variant="ghost" size="md" onClick={handleClose}>
            {t('umum.batal')}
          </Button>
          <Button
            type="submit"
            form="create-routing-rule-form"
            variant="primary"
            size="md"
            isLoading={isSubmitting}
            disabled={!!sumberGagal}
            className="flex-1 sm:flex-initial"
          >
            {mode === 'combo_routing' ? t('perutean.simpanAturanCombo') : t('perutean.simpanAturan')}
          </Button>
        </div>
      }
    >
      <div className="space-y-5 text-xs">
<BannerSumberGagal sumberBasi={sumberBasi} sumberKosong={sumberKosong} sumberGagal={sumberGagal} />
                {/* Mode Selector */}
        <div>
          <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
            {t('perutean.pilihMode')}
          </span>
          <div className="grid grid-cols-2 gap-2 p-1 bg-bg-surface-2/40 border border-border rounded-xl">
            <button
              type="button"
              disabled={isSubmitting}
              aria-pressed={mode === 'model_only'}
              onClick={() => setMode('model_only')}
              className={`py-2 px-2 text-center rounded-lg text-xs font-semibold transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                mode === 'model_only'
                  ? 'bg-sky-500/15 border border-sky-400/60 text-sky-300 shadow-sm shadow-sky-500/10'
                  : 'text-text-muted hover:text-white hover:bg-bg-surface border border-transparent'
              }`}
            >
              <Zap
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  mode === 'model_only' ? 'text-sky-400' : 'text-text-muted'
                }`}
              />
              <span className="text-label sm:text-xs">{t('perutean.modeModelSaja')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              aria-pressed={mode === 'combo_routing'}
              onClick={() => setMode('combo_routing')}
              className={`py-2 px-2 text-center rounded-lg text-xs font-semibold transition-all flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                mode === 'combo_routing'
                  ? 'bg-accent/15 border border-accent/60 text-accent-text shadow-sm shadow-accent/10'
                  : 'text-text-muted hover:text-white hover:bg-bg-surface border border-transparent'
              }`}
            >
              <Layers
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                  mode === 'combo_routing' ? 'text-accent-text' : 'text-text-muted'
                }`}
              />
              <span className="text-label sm:text-xs">{t('perutean.modeCombo')}</span>
            </button>
          </div>
        </div>

        <form id="create-routing-rule-form" noValidate onSubmit={handleCreate}>
          {/* Ronde 7 temuan 7: kontrol pembentuk payload beku selama simpan sesi ini. */}
          <fieldset disabled={isSubmitting} className="min-w-0 border-0 p-0 m-0 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="create-rule-nama" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                {t('perutean.namaAturan')}
              </label>
              <input
                id="create-rule-nama"
                type="text"
                aria-describedby="create-rule-nama-hint"
                placeholder={mode === 'model_only' ? 'direct-gpt4o' : 'combo-gpt4o'}
                value={newRule.name}
                onChange={(e) => setNewRule({ ...newRule, name: e.target.value })}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary text-xs placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
              />
              <span id="create-rule-nama-hint" className="text-label text-text-muted mt-0.5 block">
                {t('perutean.petunjukNamaOtomatis')}
              </span>
            </div>
            <div>
              <label htmlFor="create-rule-deskripsi" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                {t('perutean.deskripsiOpsional')}
              </label>
              <input
                id="create-rule-deskripsi"
                type="text"
                placeholder={t('perutean.deskripsiPlaceholder')}
                value={newRule.description}
                onChange={(e) => setNewRule({ ...newRule, description: e.target.value })}
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary text-xs placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
              />
            </div>
          </div>

          {/* Mode 1: Model Only Form Fields */}
          {mode === 'model_only' && (
            <div className="space-y-3 pt-1 border-t border-border/40">
              <Select
                disabled={isSubmitting}
                label={t('perutean.targetModel')}
                required
                error={galatModel ? t(galatModel.kunci, galatModel.nilai) : undefined}
                value={targetModelId}
                onChange={(val) => {
                  setTargetModelId(val);
                  setTargetProviderId('');
                  setGalatModel(null);
                  setGalatProvider(null);
                }}
                placeholder={t('perutean.pilihModelTargetPlaceholder')}
                options={modelsTampil.map((m) => {
                  const provNames = m.providers
                    ?.map((p) => p.display_name || p.provider_name)
                    .join(', ');
                  return {
                    value: m.id,
                    label: `${m.display_name} (${m.model_id})`,
                    description: provNames
                      ? t('perutean.tersediaDi', { penyedia: provNames })
                      : m.family
                      ? t('perutean.keluarga', { keluarga: m.family })
                      : undefined,
                  };
                })}
              />
              <Select
                disabled={isSubmitting}
                label={t('perutean.targetPenyediaOpsional')}
                error={galatProvider ? t(galatProvider.kunci, galatProvider.nilai) : undefined}
                value={targetProviderId}
                onChange={(val) => {
                  setTargetProviderId(val);
                  setGalatProvider(null);
                }}
                placeholder={t('perutean.bawaanSemuaPenyedia')}
                options={[
                  { value: '', label: t('perutean.bawaanSemuaPenyedia') },
                  ...providersTampil.map((p) => {
                    const selModel = modelsTampil.find((m) => m.id === targetModelId);
                    const matched = selModel?.providers?.find((mp) => mp.provider_id === p.id);
                    return {
                      value: p.id,
                      label: `${p.display_name || p.name} (${p.kind})${
                        matched ? t('perutean.menyediakanModel') : ''
                      }`,
                      description: matched
                        ? t('perutean.modelUpstream', { model: matched.upstream_model_name })
                        : undefined,
                    };
                  }),
                ]}
              />
            </div>
          )}

          {/* Mode 2: Failover & Combo Cascade Form Fields */}
          {mode === 'combo_routing' && (
            <div className="space-y-4 pt-1 border-t border-border/40">
              <ComboBuilder
                idPrefix="create-combo"
                value={createPipeline}
                onChange={(v) => {
                  setCreatePipeline(v);
                  setGalatRegistry(null);
                }}
                alias={virtualAlias}
                onAliasChange={setVirtualAlias}
                models={models}
                onAttemptsValidityChange={catatValiditas('attemptsCombo')}
              />
              {galatRegistry && (
                <GalatField id="create-combo-registry-galat">{t(galatRegistry.kunci, galatRegistry.nilai)}</GalatField>
              )}
            </div>
          )}

          {/* Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit) - Collapsible Accordion */}
          <div className="pt-2 border-t border-border/40">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
              className="flex items-center justify-between w-full py-1.5 px-2 text-xs font-semibold text-text-secondary hover:text-white rounded-lg hover:bg-bg-surface-2 transition-colors cursor-pointer min-h-[44px] sm:min-h-[38px]"
            >
              <span className="flex items-center gap-1.5">
                <Settings className="w-3.5 h-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                {t('perutean.pengaturanLanjutan')}
              </span>
              {showAdvanced ? (
                <ChevronUp className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0 text-text-muted" aria-hidden="true" />
              )}
            </button>

            {showAdvanced && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                {/* B-1893: di mode combo anggaran percobaan diatur
                    ComboBuilder dan payload menimpa max_attempts —
                    field ini disembunyikan agar tidak ada dua
                    field percobaan yang satu diam-diam dibuang. */}
                {mode !== 'combo_routing' && (
                <div>
                  <label htmlFor="create-rule-max-attempts" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.maksimalPercobaan')}
                  </label>
                  <InputBilangan
                    id="create-rule-max-attempts"
                    ariaLabel={t('perutean.maksimalPercobaan')}
                    value={newRule.max_attempts}
                    onChange={(n) => setNewRule({ ...newRule, max_attempts: n })}
                    onValidityChange={catatValiditas('maxAttempts')}
                    min={1}
                    max={10}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                )}
                <div>
                  <label htmlFor="create-rule-backoff" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.jedaBackoffMs')}
                  </label>
                  <InputBilangan
                    id="create-rule-backoff"
                    ariaLabel={t('perutean.jedaBackoffMs')}
                    value={newRule.backoff_ms}
                    onChange={(n) => setNewRule({ ...newRule, backoff_ms: n })}
                    onValidityChange={catatValiditas('backoff')}
                    min={0}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="create-rule-priority" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.prioritasEvaluasi')}
                  </label>
                  <InputBilangan
                    id="create-rule-priority"
                    ariaLabel={t('perutean.prioritasEvaluasi')}
                    value={newRule.priority}
                    onChange={(n) => setNewRule({ ...newRule, priority: n })}
                    onValidityChange={catatValiditas('prioritas')}
                    min={0}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="create-rule-threshold" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1">
                    {t('perutean.ambangPemutusSirkuit')}
                  </label>
                  <InputBilangan
                    id="create-rule-threshold"
                    ariaLabel={t('perutean.ambangPemutusSirkuit')}
                    value={newRule.failure_threshold}
                    onChange={(n) => setNewRule({ ...newRule, failure_threshold: n })}
                    onValidityChange={catatValiditas('ambang')}
                    min={1}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono text-xs focus:outline-none focus:border-accent transition-colors"
                  />
                </div>
              </div>
            )}
          </div>
          </fieldset>
        </form>
      </div>
    </Drawer>
  );
};
