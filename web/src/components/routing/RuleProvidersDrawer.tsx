import React, { useEffect, useRef, useState } from 'react';
import type { RoutingRule, Model, Provider } from '../../types';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { InputBilangan } from '../common/InputBilangan';
import { Checkbox } from '../common/Checkbox';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { api } from '../../api/client';
import { getErrorMessage } from '../../utils/error';
import { BannerSumberGagal } from './BannerSumberGagal';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { useEntitasTerhapus } from '../../lib/entitasTerhapus';
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { identitasSesiKini } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';

// Review Blacksmith PR h-black01#1 ronde 5 temuan 1:
// salin bobot tanpa entri penyedia terhapus — draf +
// potret drawer kandidat disaring tanpa re-init.
const tanpaBobot = (
  bobot: Record<string, number>,
  providerId: string,
): Record<string, number> => {
  if (!(providerId in bobot)) return bobot;
  const berikut = { ...bobot };
  delete berikut[providerId];
  return berikut;
};

export interface RuleProvidersDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  rule: RoutingRule | null;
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

export const RuleProvidersDrawer: React.FC<RuleProvidersDrawerProps> = ({
  isOpen,
  onClose,
  rule,
  models,
  providers,
  onReconcile,
  sumberGagal,
  sumberBasi,
  sumberKosong,
}) => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();
  const [ruleProviders, setRuleProviders] = useState<string[]>([]);
  const [ruleWeights, setRuleWeights] = useState<Record<string, number>>({});
  // B-1235 (Putaran Bersih UI/UX #27): potret pilihan + bobot saat
  // drawer dibuka (diturunkan dari `rule` tersimpan oleh efek
  // resinkron di bawah) — pembanding keadaan kotor penjaga tutup.
  const [potretProviders, setPotretProviders] = useState<string[]>([]);
  const [potretWeights, setPotretWeights] = useState<Record<string, number>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  // B-1022: cermin penolakan V-FF-11 di drawer ini kini inline
  // (setGalatProvider + GalatField), sejajar dua cermin lain di
  // CreateRuleDrawer/EditRuleDrawer — dulu hanya toast, sehingga
  // alasan penolakan hilang bersama toast. Id provider penyebab
  // disimpan agar checkbox-nya membawa aria-invalid/aria-describedby.
  // PR-I4: galat inline sebagai kunci+nilai (pola PR-I3).
  const [galatProvider, setGalatProvider] = useState<{ kunci: KunciBahasa; nilai?: Record<string, string> } | null>(null);
  const [galatProviderIds, setGalatProviderIds] = useState<string[]>([]);
  // FE-21 (issue #49, ronde 2 PR #62): nama kolom bobot yang teksnya
  // sedang tak sah, dilaporkan tiap InputBilangan lewat
  // onValidityChange — pola yang sama dengan CreateRuleDrawer/
  // EditRuleDrawer. Selama himpunan ini tak kosong, simpan ditahan:
  // tanpa ini Simpan Penyedia menyimpan bobot lama diam-diam selagi
  // kolom menampilkan galat.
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

  // Ronde 5 temuan 1: penyedia yang DELETE-nya
  // terkonfirmasi selagi drawer ini terbuka disaring dari
  // pilihan, bobot, potret, galat, dan pemetaan model
  // lokal — tanpa menginisialisasi ulang draf (bobot
  // draf penyedia lain bertahan) dan tanpa ID terhapus
  // terkirim saat simpan walau GET konfirmasi induk
  // tertahan/gagal. Himpunan lokal ini juga menahan
  // pemetaan model prop induk yang belum disegarkan.
  const [penyediaTerhapus, setPenyediaTerhapus] = useState<ReadonlySet<string>>(
    new Set(),
  );
  useEntitasTerhapus('penyedia', (id) => {
    setPenyediaTerhapus((prev) =>
      prev.has(id) ? prev : new Set(prev).add(id),
    );
    setRuleProviders((prev) => prev.filter((pid) => pid !== id));
    setPotretProviders((prev) => prev.filter((pid) => pid !== id));
    setRuleWeights((prev) => tanpaBobot(prev, id));
    setPotretWeights((prev) => tanpaBobot(prev, id));
    setGalatProviderIds((prev) => prev.filter((pid) => pid !== id));
    setKolomTakSah((prev) => {
      if (!prev.has(`bobot-${id}`)) return prev;
      const berikut = new Set(prev);
      berikut.delete(`bobot-${id}`);
      return berikut;
    });
  });
  const modelsTampil = models.map((m) =>
    m.providers?.some((p) => penyediaTerhapus.has(p.provider_id))
      ? {
          ...m,
          providers: m.providers.filter(
            (p) => !penyediaTerhapus.has(p.provider_id),
          ),
        }
      : m,
  );
  const providersTampil = providers.filter(
    (p) => !penyediaTerhapus.has(p.id),
  );
  // Sapuan ronde 5 temuan 4/6: generasi sesi drawer —
  // simpan lama tidak menutup drawer aturan berikutnya;
  // simpan atas aturan yang DELETE-nya berjalan
  // (registry modul, instance mana pun) tidak diterbitkan.
  const generasiLapisan = useGenerasiLapisan(isOpen, rule?.id ?? null, () =>
    setIsSubmitting(false),
  );
  const pendingHapus = usePendingOperasiModul();
  const kunciSimpanAturan = rule
    ? kunciPendingOperasi('simpanAturan', identitasSesiKini(), rule.id)
    : null;
  const simpanAturanBerjalan =
    kunciSimpanAturan !== null &&
    pendingHapus.kunci.has(kunciSimpanAturan);
  const aturanSedangDihapus =
    rule != null &&
    turunkanIdsPendingOperasi(
      pendingHapus.kunci,
      'hapusAturan',
      identitasSesiKini(),
    ).has(rule.id);

  // Sapuan ronde 6 temuan 3: inisialisasi per ID
  // aturan — objek rule baru dari reload tidak
  // menginisialisasi ulang draf bobot.
  const idDiinisialisasiRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rule || !isOpen) {
      idDiinisialisasiRef.current = null;
      return;
    }
    if (idDiinisialisasiRef.current === rule.id) return;
    idDiinisialisasiRef.current = rule.id;
    // Snapshot aturan bisa mendahului DELETE penyedia
    // yang sudah terkonfirmasi selagi drawer tertutup —
    // kandidat terhapus tidak dihidupkan lagi di draf.
    const pIds = rule.providers
      ? rule.providers
          .map((p) => p.provider_id)
          .filter((pid) => !penyediaTerhapus.has(pid))
      : [];
    const pWeights: Record<string, number> = {};
    if (rule.providers) {
      rule.providers.forEach((p) => {
        if (p.weight && !penyediaTerhapus.has(p.provider_id)) {
          pWeights[p.provider_id] = p.weight;
        }
      });
    }
    setRuleProviders(pIds);
    setRuleWeights(pWeights);
    setPotretProviders(pIds);
    setPotretWeights(pWeights);
    setGalatProvider(null);
    setGalatProviderIds([]);
  }, [rule, isOpen]);

  const toggleProvider = (pid: string) => {
    // Mengubah pilihan membersihkan galat cermin — daftar penyebabnya
    // dinilai ulang pada simpan berikutnya.
    setGalatProvider(null);
    setGalatProviderIds([]);
    setRuleProviders((prev) =>
      prev.includes(pid) ? prev.filter((p) => p !== pid) : [...prev, pid],
    );
  };

  const updateWeight = (pid: string, w: number) => {
    setRuleWeights((prev) => ({ ...prev, [pid]: w }));
  };

  const handleSaveProviders = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 di kepala handler.
    if (isSubmitting || simpanAturanBerjalan) return;
    if (!rule) return;
    // Sapuan ronde 6 temuan 6: kandidat terpilih yang
    // DELETE penyedianya berjalan tidak diterbitkan.
    if (
      ruleProviders.some((pid) =>
        pendingOperasiBerjalan(
          kunciPendingOperasi('hapusPenyedia', identitasSesiKini(), pid),
        ),
      )
    ) {
      return;
    }
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi('hapusAturan', identitasSesiKini(), rule.id),
      )
    ) {
      return;
    }
    setGalatProvider(null);
    setGalatProviderIds([]);
    // B-490: banner sumberGagal saja tidak cukup — simpan WAJIB
    // terblokir selama daftar model/provider belum terukur (pola
    // penjaga simpan B-445). Tanpa ini operator bisa menyimpan
    // himpunan provider dari daftar kosong-palsu dan menimpa
    // ikatan aturan yang sebenarnya.
    if (sumberGagal) {
      toast.error(
        t('perutean.belumDapatSimpanPenyedia', { sumber: sumberGagal }),
        t('perutean.daftarGagalDimuat'),
      );
      return;
    }
    // FE-21: tahan simpan selama ada kolom bobot tak sah —
    // kolom itu menampilkan galat tetapi nilainya tidak pernah
    // sampai ke state, jadi menyimpan sekarang akan menulis
    // bobot lama yang tidak lagi operator lihat.
    if (kolomTakSah.size > 0) {
      toast.error(
        t('perutean.kolomAngkaTidakSah'),
        t('perutean.dataAturanTidakLengkap'),
      );
      return;
    }
    // Cermin penolakan server (V-FF-11): provider terpilih yang tidak
    // memetakan model target aturan akan ditolak — sampaikan di sini dengan
    // nama providernya, bukan menunggu error umum dari server. Lencana
    // "Model tidak tersedia" di daftar sudah menunjukkan hal yang sama.
    const targetM = modelsTampil.find(
      (m) => m.id === rule.match_model_id || m.model_id === rule.match_model_id,
    );
    if (targetM?.providers) {
      const tanpaPemetaan = ruleProviders
        .filter((pid) => !penyediaTerhapus.has(pid))
        .map((pid) => providersTampil.find((p) => p.id === pid))
        .filter(
          (p): p is Provider =>
            !!p && !targetM.providers!.some((mp) => mp.provider_id === p.id),
        );
      if (tanpaPemetaan.length > 0) {
        // B-1022: inline (pola setGalatProvider dua cermin lain),
        // bukan lagi hanya toast — pesan menetap di atas daftar dan
        // checkbox provider penyebab terasosiasi ke pesan ini.
        setGalatProvider({
          kunci: 'perutean.penyediaTidakMemetakanDaftar',
          nilai: {
            model: targetM.model_id,
            penyedia: tanpaPemetaan.map((p) => p.display_name || p.name).join(', '),
          },
        });
        setGalatProviderIds(tanpaPemetaan.map((p) => p.id));
        return;
      }
    }
    const sesiAsalSimpan = identitasSesiKini();
    const kunciSimpan = kunciPendingOperasi(
      'simpanAturan',
      sesiAsalSimpan,
      rule.id,
    );
    if (!pendingHapus.mulai(kunciSimpan)) return;
    setIsSubmitting(true);
    const generasi = generasiLapisan.tangkap();
    try {
      await api.routing.setProviders(rule.id, {
        provider_ids: ruleProviders.filter(
          (pid) => !penyediaTerhapus.has(pid),
        ),
        weights: Object.fromEntries(
          Object.entries(ruleWeights).filter(
            ([pid]) => !penyediaTerhapus.has(pid),
          ),
        ),
      });
      if (identitasSesiKini() === sesiAsalSimpan) {
        toast.success(t('perutean.penyediaBobotDiperbarui'), t('perutean.aturanDiperbaruiJudul'));
        if (generasiLapisan.masihAktif(generasi)) onClose();
      }
    } catch (err: unknown) {
      if (identitasSesiKini() === sesiAsalSimpan) {
        toast.error(t('perutean.gagalSimpanPenyedia', { pesan: getErrorMessage(err) }));
      }
    } finally {
      pendingHapus.selesai(kunciSimpan);
      // Ronde 8 temuan 7: rekonsiliasi tepat sekali
      // sesudah permintaan diterbitkan, sukses maupun
      // galat transport ambigu.
      onReconcile(sesiAsalSimpan);
      if (generasiLapisan.masihAktif(generasi)) setIsSubmitting(false);
    }
  };

  // B-1235: efek [rule, isOpen] me-resinkron pilihan/bobot tiap
  // buka, jadi menutup drawer yang kotor membuang edit tanpa
  // tanya. Kotor = pilihan (sebagai himpunan, urutan tak berarti)
  // atau bobot kini berbeda dari potret saat dibuka. Jalur simpan
  // sukses di handleSaveProviders memanggil onClose LANGSUNG —
  // tidak melewati penjaga ini.
  const urutBobot = (bobot: Record<string, number>) =>
    JSON.stringify(
      Object.entries(bobot).sort(([a], [b]) => a.localeCompare(b)),
    );
  const formKotor =
    JSON.stringify([...ruleProviders].sort()) !==
      JSON.stringify([...potretProviders].sort()) ||
    urutBobot(ruleWeights) !== urutBobot(potretWeights) ||
    // FE-21 (ronde 2 PR #62): kolom bobot tak sah tidak mengubah
    // state form (onChange tidak dipanggil), jadi tanpa ini
    // menutup drawer membuang suntingan tanpa konfirmasi.
    kolomTakSah.size > 0;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    void mintaTutup(onClose);
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      title={t('perutean.ubahPenyediaBobotJudul')}
      footer={
        <div className="flex items-center justify-between gap-3 w-full">
          <Button type="button" variant="ghost" size="md" onClick={handleClose}>
            {t('umum.batal')}
          </Button>
          <Button
            type="submit"
            form="providers-routing-rule-form"
            variant="primary"
            size="md"
            isLoading={isSubmitting || simpanAturanBerjalan}
            disabled={!!sumberGagal || aturanSedangDihapus}
            className="flex-1 sm:flex-initial"
          >
            {t('perutean.simpanPenyedia')}
          </Button>
        </div>
      }
    >
      <form
        id="providers-routing-rule-form"
        noValidate
        onSubmit={handleSaveProviders}
      >
        <fieldset disabled={isSubmitting} className="min-w-0 border-0 p-0 m-0 space-y-4 text-xs">
<BannerSumberGagal sumberBasi={sumberBasi} sumberKosong={sumberKosong} sumberGagal={sumberGagal} />
        {galatProvider && (
          <GalatField id="rule-providers-galat" className="text-label text-status-error">
            {t(galatProvider.kunci, galatProvider.nilai)}
          </GalatField>
        )}
                <div className="space-y-2">
          {providersTampil.map((p) => {
            const targetM = modelsTampil.find(
              (m) =>
                m.id === rule?.match_model_id ||
                m.model_id === rule?.match_model_id,
            );
            const matchedUpstream = targetM?.providers?.find((mp) => mp.provider_id === p.id);
            const isChecked = ruleProviders.includes(p.id);
            return (
              <div
                key={p.id}
                className={`p-3 rounded-lg border transition-all ${
                  isChecked
                    ? 'bg-accent/10 border-accent/40'
                    : 'bg-bg-surface-1 border-border/70 hover:border-border'
                }`}
              >
                {/* PR-7/Neon PR-1: pil upstream di baris kedua —
                    sebaris dengan nama, pil shrink-0 max-w-[220px]
                    menekan label nama penyedia hingga 0px di
                    768/1440px (kartu drawer tetap ±323px). Baris
                    pertama utuh untuk checkbox + nama + kind;
                    pil terpotong elipsis selebar kartu. */}
                <div>
                  <div className="flex items-center gap-2 font-semibold text-text-primary cursor-pointer min-w-0">
                    <Checkbox id={`rule-provider-${p.id}`} checked={isChecked} onChange={() => toggleProvider(p.id)} aria-label={t('perutean.pilihPenyediaAria', { nama: p.display_name || p.name })} className="px-2 -mx-2" aria-invalid={galatProviderIds.includes(p.id) ? true : undefined} aria-describedby={galatProviderIds.includes(p.id) ? 'rule-providers-galat' : undefined} />
                    <label htmlFor={`rule-provider-${p.id}`} className="truncate cursor-pointer min-w-0" title={p.display_name || p.name}>{p.display_name || p.name}</label>
                    <span className="text-label text-text-muted font-mono shrink-0 whitespace-nowrap">({p.kind})</span>
                  </div>
                  {targetM ? (
                    <div className="mt-1.5 pl-8 min-w-0">
                      {matchedUpstream ? (
                        <span
                          className="inline-block align-top px-2 py-0.5 rounded-full text-label font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 truncate max-w-full"
                          title={matchedUpstream.upstream_model_name}
                        >
                          ✓ {matchedUpstream.upstream_model_name}
                        </span>
                      ) : (
                        <span className="inline-block align-top px-2 py-0.5 rounded-full text-label font-medium bg-bg-surface-2 text-text-muted border border-border/60">
                          {t('perutean.modelTidakTersedia')}
                        </span>
                      )}
                    </div>
                  ) : null}
                </div>
                {isChecked && (
                  <div className="pl-6 flex items-center gap-2 mt-2 pt-2 border-t border-border/40">
                    {/* B-831: label kini terasosiasi sungguhan — InputBilangan
                        menerima id unik per provider dan label merujuknya
                        lewat htmlFor (sebelumnya label tanpa target). */}
                    <label htmlFor={`bobot-provider-${p.id}`} className="text-label font-medium uppercase tracking-wider text-text-muted">{t('perutean.bobot')}</label>
                    <div className="w-24">
                      <InputBilangan
                        id={`bobot-provider-${p.id}`}
                        ariaLabel={t('perutean.bobotAria', { nama: p.display_name || p.name })}
                        value={ruleWeights[p.id] ?? 1}
                        onChange={(n) => updateWeight(p.id, n)}
                        onValidityChange={catatValiditas(`bobot-${p.id}`)}
                        min={1}
                        className="w-full px-2 py-1.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded text-text-primary text-xs font-mono focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </fieldset>
      </form>
    </Drawer>
  );
};
