import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { RoutingRule, CircuitBreakerStatus, Model, Provider } from '../types';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { Plus, Layers } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { keadaanMuat } from '../lib/keadaanMuat';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import {
  CircuitBreakersPanel,
  RuleCard,
  CreateRuleDrawer,
  EditRuleDrawer,
  RuleProvidersDrawer,
} from '../components/routing';
import { EmptyState } from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';

export const RoutingRules: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const [rules, setRules] = useState<RoutingRule[]>([]);
  const [breakers, setBreakers] = useState<CircuitBreakerStatus[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [isRulesLoading, setIsRulesLoading] = useState(true);
  const [isBreakersLoading, setIsBreakersLoading] = useState(false);

  // Drawer Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RoutingRule | null>(null);
  const [isProvidersDrawerOpen, setIsProvidersDrawerOpen] = useState(false);
  const [selectedRuleForProviders, setSelectedRuleForProviders] = useState<RoutingRule | null>(null);

  const [rulesError, setRulesError] = useState<string | null>(null);
  const [breakersError, setBreakersError] = useState<string | null>(null);
  // B-984: aturan yang sedang ditoggle (PUT berjalan) — switch
  // kartu itu nonaktif selama pending, mengikuti pola
  // togglingProviderId di Providers.
  const [togglingRuleId, setTogglingRuleId] = useState<string | null>(null);
  // B-1072 (Putaran #20 K-02): aturan yang sedang dihapus — pola
  // B-1050: ref sinkron menahan klik kedua bahkan sebelum render
  // ulang; state-nya menonaktifkan tombol Hapus kartu.
  const [deletingRuleId, setDeletingRuleId] = useState<string | null>(null);
  const deletingRuleIdRef = useRef<string | null>(null);
  // B-1090 (Putaran #21 K-01): breaker yang sedang direset —
  // pola B-1050/B-1072: ref sinkron = lapis 1, state menonaktifkan
  // tombol "Pulihkan Sirkuit" kartu breaker itu. Kunci per pasangan
  // provider+model karena satu provider bisa punya beberapa breaker.
  const [resettingBreakerKey, setResettingBreakerKey] = useState<string | null>(null);
  const resettingBreakerKeyRef = useRef<string | null>(null);
  // B-449: kegagalan sumber sekunder (model/provider) dicatat
  // sebagai keadaan tersendiri — dulu ditelan sehingga daftar
  // kosongnya terbaca sebagai "0 Terhubung"/pilihan kosong.
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [providersError, setProvidersError] = useState<string | null>(null);
  // Sumber daftar yang terpotong saat dimuat (sisa V-FF-28): nama sumber
  // yang hasil listAll-nya bertanda `terpotong`, untuk peringatan visual.
  const [sumberTerpotong, setSumberTerpotong] = useState<string[]>([]);

  const loadRules = async () => {
    setIsRulesLoading(true);
    try {
      const [resRules, resModels, resProv] = await Promise.allSettled([
        api.routing.listAll(),
        api.models.listAll(),
        api.providers.listAll(),
      ]);

      if (resRules.status === 'fulfilled') {
        setRules(resRules.value?.items || []);
        setRulesError(null);
      } else {
        const err = resRules.reason;
        setRulesError(err instanceof Error ? err.message : String(err));
      }

      if (resModels.status === 'fulfilled') {
        setModels(resModels.value?.items || []);
        setModelsError(null);
      } else {
        const err = resModels.reason;
        setModelsError(err instanceof Error ? err.message : String(err));
      }

      if (resProv.status === 'fulfilled') {
        const pItems = Array.isArray(resProv.value) ? resProv.value : resProv.value?.items;
        setProviders(pItems || []);
        setProvidersError(null);
      } else {
        const err = resProv.reason;
        setProvidersError(err instanceof Error ? err.message : String(err));
      }

      // Penanda terpotong per sumber (sisa V-FF-28): daftar yang tidak
      // terbaca utuh tidak boleh tampil seolah lengkap.
      const terpotong: string[] = [];
      if (resRules.status === 'fulfilled' && resRules.value?.terpotong) terpotong.push('aturan routing');
      if (resModels.status === 'fulfilled' && resModels.value?.terpotong) terpotong.push('model');
      if (resProv.status === 'fulfilled' && !Array.isArray(resProv.value) && resProv.value?.terpotong) terpotong.push('provider');
      setSumberTerpotong(terpotong);
    } catch (err: unknown) {
      setRulesError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRulesLoading(false);
    }
  };

  const loadBreakers = async () => {
    setIsBreakersLoading(true);
    try {
      const res = await api.breakers.list();
      setBreakers(res.items || []);
      setBreakersError(null);
    } catch (err: unknown) {
      setBreakersError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBreakersLoading(false);
    }
  };

  useEffect(() => {
    void loadRules();
    void loadBreakers();
  }, []);

  const handleResetBreaker = async (providerId: string, model: string) => {
    // B-229: reset breaker berdampak operasional nyata — breaker yang
    // sedang open dipaksa closed dan trafik langsung mengalir lagi ke
    // provider yang baru saja berulang kali gagal. Versi lama
    // menjalankannya dari satu klik tanpa konfirmasi, tidak seperti
    // aksi berdampak lain di produk (hapus aturan di halaman ini,
    // reset anggaran di Budgets) yang memakai confirmModal danger.
    // B-1090 (Putaran #21 K-01): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — reset kedua selagi konfirmasi/
    // reset pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan reset kedua.
    if (resettingBreakerKeyRef.current !== null) return;
    const kunci = `${providerId}:${model}`;
    resettingBreakerKeyRef.current = kunci;
    setResettingBreakerKey(kunci);
    try {
      const confirmed = await confirmModal({
        title: 'Setel Ulang Pemutus Sirkuit',
        message: `Setel ulang pemutus sirkuit${model ? ` untuk model ${model}` : ''} pada provider ini? Pemutus sirkuit yang sedang terbuka akan langsung ditutup dan trafik diteruskan kembali ke provider tersebut.`,
        danger: true,
        confirmText: 'Ya, Setel Ulang Pemutus Sirkuit',
      });
      if (!confirmed) return;

      await api.breakers.reset(providerId, model);
      toast.success('Pemutus sirkuit berhasil disetel ulang', 'Pemutus Sirkuit Disetel Ulang');
      void loadBreakers();
    } catch (err: unknown) {
      toast.error(
        'Gagal menyetel ulang pemutus sirkuit: ' + (err instanceof Error ? err.message : String(err)),
      );
    } finally {
      resettingBreakerKeyRef.current = null;
      setResettingBreakerKey(null);
    }
  };

  const handleToggle = async (r: RoutingRule) => {
    // B-691: pertahanan lapis kedua di belakang switch yang
    // nonaktif — tidak ada toggle atas kartu aturan basi.
    // PR-8 (Blacksmith P1): baris lama selama muat ulang juga
    // dikunci — payload/keadaan pra-refresh tidak boleh menulis.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    // B-984: pertahanan lapis kedua di belakang switch kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas aturan yang sama
    // selama PUT pertamanya berjalan.
    if (togglingRuleId === r.id) return;
    setTogglingRuleId(r.id);
    try {
      await api.routing.toggle(r.id, !r.enabled);
      toast.success(`Aturan ${!r.enabled ? 'diaktifkan' : 'dinonaktifkan'}`, 'Status Aturan Diubah');
      void loadRules();
    } catch (err: unknown) {
      toast.error('Gagal mengubah status aturan: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setTogglingRuleId(null);
    }
  };

  const handleDelete = async (id: string) => {
    // B-714 (Fase 36): hapus adalah tulis destruktif atas
    // kartu basi — Fase 35 hanya membekukan toggle.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingRuleIdRef.current !== null) return;
    deletingRuleIdRef.current = id;
    setDeletingRuleId(id);
    try {
      const target = rules.find((r) => r.id === id);
      const confirmed = await confirmModal({
        title: 'Hapus Aturan Perutean?',
        message: target
          ? `Apakah Anda yakin ingin menghapus aturan perutean "${target.name}"? Jalur cadangan akan disesuaikan secara dinamis.`
          : 'Apakah Anda yakin ingin menghapus aturan perutean ini? Jalur cadangan akan disesuaikan secara dinamis.',
        danger: true,
        confirmText: 'Ya, Hapus Aturan',
      });
      if (!confirmed) return;

      await api.routing.delete(id);
      toast.success('Aturan perutean berhasil dihapus', 'Aturan Dihapus');
      void loadRules();
    } catch (err: unknown) {
      toast.error('Gagal menghapus: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      deletingRuleIdRef.current = null;
      setDeletingRuleId(null);
    }
  };

  const handleOpenEdit = (r: RoutingRule) => {
    // B-714: drawer edit membangun payload utuh dari objek
    // aturan — aturan basi tidak boleh dibuka untuk diedit
    // (pola yang ditutup B-691 untuk Edit di halaman Egress).
    // PR-8 (Blacksmith P1): selama refresh sesudah simpan pertama
    // baris lama masih tampil — membuka Ubah darinya membangun
    // payload pra-simpan sehingga simpan kedua membatalkan yang
    // pertama. Dikunci sampai muat ulang selesai.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    setEditingRule(r);
    setIsEditOpen(true);
  };

  const handleOpenProviders = (r: RoutingRule) => {
    // B-714: drawer provider menyimpan bobot untuk objek
    // aturan yang sama — gerbang yang sama.
    if (isRulesLoading) return;
    if (rulesError != null && rules.length > 0) return;
    setSelectedRuleForProviders(r);
    setIsProvidersDrawerOpen(true);
  };

  // B-449: nama + alasan sumber sekunder yang gagal, untuk banner
  // halaman, panel breaker, dan penanda di dalam drawer aturan.
  const sumberGagalBagian: string[] = [];
  if (modelsError) sumberGagalBagian.push(`model (${modelsError})`);
  if (providersError) sumberGagalBagian.push(`penyedia (${providersError})`);
  const sumberGagal = sumberGagalBagian.length > 0 ? sumberGagalBagian.join('; ') : null;

  // B-674: banner halaman sadar keadaan PER SUMBER — sumber yang
  // gagal saat daftar lamanya masih ada berarti nama pada kartu
  // memakai DATA TERAKHIR (pola eksplisit B-554 Budgets), bukan
  // "belum terukur"; rumusan "belum terukur, bukan kosong" hanya
  // sah bila daftar sumber itu memang belum pernah termuat.
  // (Prop sumberGagal ke drawer tidak berubah: drawer menggerbang
  // simpan sepenuhnya apa pun cabangnya.)
  const sumberBasiBagian: string[] = [];
  const sumberKosongBagian: string[] = [];
  if (modelsError) (models.length > 0 ? sumberBasiBagian : sumberKosongBagian).push(`model (${modelsError})`);
  if (providersError) (providers.length > 0 ? sumberBasiBagian : sumberKosongBagian).push(`penyedia (${providersError})`);
  const sumberBasi = sumberBasiBagian.length > 0 ? sumberBasiBagian.join('; ') : null;
  const sumberKosong = sumberKosongBagian.length > 0 ? sumberKosongBagian.join('; ') : null;
  const modelsBasi = modelsError != null && models.length > 0;
  const providersBasi = providersError != null && providers.length > 0;
  // B-691 (Fase 35): sumber UTAMA halaman (daftar aturan)
  // basi — muat ulang aturan gagal sementara daftar lamanya
  // tampil. Toggle kartu dibekukan selama keadaan ini.
  const rulesBasi = rulesError != null && rules.length > 0;
  // PR-8 (Blacksmith P1): kunci kartu yang sama selama muat ulang
  // berjalan (baris lama tampil), bukan hanya sesudahnya gagal.
  const rulesTerkunci = rulesBasi || isRulesLoading;

  // B-714: penjaga simpan drawer Edit/Providers membaca
  // sumberGagal (sumber sekunder) — keadaan rules basi wajib
  // ikut di dalamnya, supaya drawer yang SUDAH terbuka saat
  // muat ulang gagal pun tidak bisa menyimpan payload dari
  // objek aturan basi.
  const sumberGagalDrawer = rulesBasi
    ? sumberGagal
      ? `${sumberGagal}; aturan routing`
      : 'aturan routing'
    : sumberGagal;

  return (
    <div className="space-y-6">
      <PageHeader
        description="Atur aturan pemilihan penyedia per model dan pantau pemutus sirkuit yang memutus rute saat penyedia gagal."
        actions={
          // B-1672/B-1673 (pola B-1665): CTA header disembunyikan
          // pada keadaan kosong yang sudah termuat — EmptyState
          // membawa "Tambah Aturan Pertama" sendiri; dua CTA
          // setara tidak tampil bersamaan. Tetap tampil saat ada
          // data atau muat gagal (anti-kedip).
          rules.length > 0 || (!isRulesLoading && rulesError != null) ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
              className="w-full sm:w-auto justify-center"
            >
              Tambah Aturan
            </Button>
          ) : undefined
        }
      />

      {rulesError && (
        <div className="mb-4">
          <QueryError message={rulesError} onRetry={() => void loadRules()} />
        </div>
      )}

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          QueryError di atas tidak menyatakan daftar aturan di
          bawahnya adalah data terakhir saat muat ulang gagal. */}
      {rulesError != null && rules.length > 0 && <PenandaDataTerakhir />}

      {sumberTerpotong.length > 0 && (
        <PeringatanDaftarTerpotong sumber={sumberTerpotong.join(', ')} className="mb-4" />
      )}

      {sumberGagal && (
        <div role="alert" className="mb-4 text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex items-center justify-between gap-3">
          <span>
            {sumberBasi && (
              <>Daftar gagal dimuat: {sumberBasi} — nama terkait memakai data terakhir yang berhasil dimuat, bukan keadaan terukur saat ini. </>
            )}
            {sumberKosong && (
              <>Daftar gagal dimuat: {sumberKosong} — daftar terkait belum terukur, bukan kosong.</>
            )}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void loadRules()}>
            Coba Lagi
          </Button>
        </div>
      )}

      {isRulesLoading && rules.length === 0 ? (
        <div className="divide-y divide-border/60 animate-pulse" aria-hidden="true">
          {[...Array(3)].map((_, idx) => (
            <div key={idx} className="py-5 space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="w-9 h-9 rounded-full" />
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
              <Skeleton className="h-12" />
            </div>
          ))}
        </div>
      ) : keadaanMuat({ memuat: isRulesLoading, gagal: rulesError != null, jumlah: rules.length }) === 'gagal' ? (
        // B-409: muatan aturan gagal — daftar kosong berarti belum
        // terukur, bukan "belum ada aturan". QueryError di atas
        // membawa rincian + coba lagi.
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Aturan Perutean Belum Dapat Dimuat"
          description="Daftar aturan belum terukur karena muatan gagal. Gunakan tombol coba lagi di pesan galat di atas."
        />
      ) : rules.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Belum Ada Aturan Perutean Aktif"
          description="Konfigurasikan aturan perutean pertama: Terusan langsung 1:1, Failover multi-penyedia otomatis, atau Kaskade hemat biaya."
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" />}
              className="h-9 px-4 text-xs font-semibold"
            >
              Tambah Aturan Pertama
            </Button>
          }
        />
      ) : (
        <div className="divide-y divide-border/60 border-y border-border/60">
          {rules.map((r) => (
            <RuleCard
              key={r.id}
              rule={r}
              models={models}
              providers={providers}
              modelsBasi={modelsBasi}
              providersBasi={providersBasi}
              rulesBasi={rulesTerkunci}
              isToggling={togglingRuleId === r.id}
              isDeleting={deletingRuleId === r.id}
              onEdit={handleOpenEdit}
              onConfigureProviders={handleOpenProviders}
              onToggle={handleToggle}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Integrated Circuit Breakers Panel */}
      <CircuitBreakersPanel
        breakers={breakers}
        providers={providers}
        rules={rules}
        models={models}
        isBreakersLoading={isBreakersLoading}
        breakersError={breakersError}
        loadBreakers={loadBreakers}
        handleResetBreaker={handleResetBreaker}
        resettingBreakerKey={resettingBreakerKey}
        providersGagal={providersError != null}
        rulesGagal={rulesError != null}
        modelsGagal={modelsError != null}
      />

      {/* Drawer Buat Routing Rule */}
      <CreateRuleDrawer
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        models={models}
        providers={providers}
        onSuccess={loadRules}
        sumberGagal={sumberGagal}
        sumberBasi={sumberBasi}
        sumberKosong={sumberKosong}
      />

      {/* Drawer Edit Routing Rule */}
      <EditRuleDrawer
        isOpen={isEditOpen}
        onClose={() => {
          setIsEditOpen(false);
          setEditingRule(null);
        }}
        rule={editingRule}
        models={models}
        providers={providers}
        onSuccess={loadRules}
        sumberGagal={sumberGagalDrawer}
        sumberBasi={sumberBasi}
        sumberKosong={sumberKosong}
      />

      {/* Drawer Edit Penyedia & Bobot */}
      <RuleProvidersDrawer
        isOpen={isProvidersDrawerOpen}
        onClose={() => {
          setIsProvidersDrawerOpen(false);
          setSelectedRuleForProviders(null);
        }}
        rule={selectedRuleForProviders}
        models={models}
        providers={providers}
        onSuccess={loadRules}
        sumberGagal={sumberGagalDrawer}
        sumberBasi={sumberBasi}
        sumberKosong={sumberKosong}
      />
    </div>
  );
};
