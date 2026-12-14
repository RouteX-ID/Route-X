import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Provider, Credential, EgressPool, ProviderModel, OAuthSession } from '../types';
import { Button } from '../components/common/Button';
import { Drawer } from '../components/common/Drawer';
import { Tooltip } from '../components/common/Tooltip';
import { PageHeader } from '../components/common/PageHeader';
import {
  Server,
  Plus,
  ChevronDown,
  ChevronUp,
  Sliders,
  Sparkles,
  Shield,
  KeyRound,
  Bot,
} from 'lucide-react';
import {
  KNOWN_PROVIDERS,
  ProviderBrandIcon,
  type KnownProviderPreset,
} from '../components/providers/ProviderIcons';
import {
  matchPresetForProvider,
  matchExistingProvider,
  pesanHasilSinkron,
} from '../components/providers/providerMatching';
import { ModelsTab } from '../components/providers/ModelsTab';
import { CredentialsTab } from '../components/providers/CredentialsTab';
import { SettingsTab } from '../components/providers/SettingsTab';
import { CreateProviderModal } from '../components/providers/CreateProviderModal';
import { AddModelModal } from '../components/providers/AddModelModal';
import { ProviderCard } from '../components/providers/ProviderCard';
import type { ModelTestResult } from '../components/providers/types';
import { useToast } from '../context/ToastContext';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { Skeleton } from '../components/common/Skeleton';
import { EmptyState } from '../components/common/EmptyState';
import { copyTextToClipboard } from '../utils/clipboard';
import { keadaanMuat, teksHitungKeadaan } from '../lib/keadaanMuat';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import { labelKesehatan } from '../lib/labelStatus';
import { formatWaktu } from '../lib/formatWaktu';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { bahasaAktif } from '../lib/bahasa/inti';

export { matchPresetForProvider, matchExistingProvider };

export const Providers: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();

  const queryClient = useQueryClient();

  // Data Utama (TanStack Query). Penanda `terpotong` dari listAll ikut
  // dipertahankan (sisa V-FF-28): daftar yang tidak terbaca utuh wajib
  // menampilkan peringatan, bukan tampil seolah lengkap.
  const { data: provsData, isLoading: isProvidersLoading, isError: isProvidersError, error: providersError, refetch: refetchProviders } = useQuery({
    queryKey: ['providers'],
    queryFn: async () => {
      const res = await api.providers.listAll();
      const items = Array.isArray(res) ? res : (res as { items?: Provider[] }).items || [];
      return { items, terpotong: !Array.isArray(res) && !!(res as { terpotong?: boolean }).terpotong };
    },
  });
  const providers: Provider[] = provsData?.items ?? [];
  const providersTerpotong = !!provsData?.terpotong;

  const { data: poolsData, isError: isPoolsError } = useQuery({
    queryKey: ['egressPools'],
    queryFn: async () => {
      const res = await api.egress.list();
      return res.items || [];
    },
  });
  const egressPools: EgressPool[] = poolsData ?? [];

  // Ringkasan Pool Terpadu (Kredensial & Sesi OAuth untuk setiap Provider).
  // Kegagalan memuat salah satu sumber TIDAK lagi ditelan menjadi daftar
  // kosong (audit3 B-075): entri ditandai `gagalMuat` dan ProviderCard
  // menampilkan penanda gagal-muat, bukan "Belum ada kredensial".
  const { data: poolsSummary = {}, isLoading: ringkasanMemuat } = useQuery({
    queryKey: ['providersPoolSummary', providers.map((p) => p.id).join(',')],
    enabled: providers.length > 0,
    queryFn: async () => {
      const summaryMap: Record<
        string,
        { credentials: Credential[]; oauthSessions: OAuthSession[]; gagalMuat?: boolean }
      > = {};

      await Promise.all(
        providers.map(async (p) => {
          let gagalMuat = false;
          const [credsRes, oauthRes] = await Promise.all([
            api.credentials.list(p.id).catch(() => {
              gagalMuat = true;
              return { items: [] as Credential[] };
            }),
            api.providers.listOAuthSessions(p.id).catch(() => {
              gagalMuat = true;
              return { items: [] as OAuthSession[] };
            }),
          ]);
          summaryMap[p.id] = {
            credentials: credsRes.items || [],
            oauthSessions: oauthRes.items || [],
            ...(gagalMuat ? { gagalMuat: true } : {}),
          };
        })
      );

      return summaryMap;
    },
    staleTime: 10_000,
  });

  const [selectedProvider, setSelectedProvider] = useState<Provider | null>(null);
  // Penjaga race: abaikan respons basi bila user sudah pindah ke provider lain.
  const providerDetailsReqRef = useRef(0);

  // Data Child untuk Selected Provider
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [models, setModels] = useState<ProviderModel[]>([]);
  const [oauthSessions, setOauthSessions] = useState<OAuthSession[]>([]);
  const [providerDetailsError, setProviderDetailsError] = useState<string | null>(null);
  // B-446/B-448: rincian hanya sah untuk provider yang selesai
  // dimuat; selama berganti provider keadaannya belum terukur.
  const [providerDetailsLoading, setProviderDetailsLoading] = useState(false);
  const [detailsProviderId, setDetailsProviderId] = useState<string | null>(null);
  // Error sesi OAuth TERPISAH dari daftarnya: kegagalan memuat tidak boleh
  // lagi ditelan menjadi daftar kosong (audit3 V-FJ-15).
  const [oauthSessionsError, setOauthSessionsError] = useState<string | null>(null);

  // Status Aksi & Pengujian
  const [probingId, setProbingId] = useState<string | null>(null);
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  // B-984: kredensial yang sedang ditoggle (PUT berjalan) —
  // diteruskan ke CredentialsTab sebagai togglingKeyId.
  const [togglingKeyId, setTogglingKeyId] = useState<string | null>(null);
  // B-1072 (Putaran #20 K-02): provider / kredensial / model
  // yang sedang dihapus — pola B-1050: ref sinkron menahan klik
  // kedua bahkan sebelum render ulang; state-nya menonaktifkan
  // tombol Hapus di tab pemiliknya (diteruskan sebagai prop).
  const [deletingProviderId, setDeletingProviderId] = useState<string | null>(null);
  const deletingProviderIdRef = useRef<string | null>(null);
  const [deletingCredentialId, setDeletingCredentialId] = useState<string | null>(null);
  const deletingCredentialIdRef = useRef<string | null>(null);
  const [deletingModelId, setDeletingModelId] = useState<string | null>(null);
  const deletingModelIdRef = useRef<string | null>(null);
  // B-987: preset jalur egress yang sedang dipilih (PUT berjalan)
  // — id pool, atau 'direct' untuk Direct (Tanpa Proxy);
  // diteruskan ke SettingsTab sebagai selectingProxyPresetId.
  const [selectingProxyPresetId, setSelectingProxyPresetId] = useState<string | null>(null);
  const [modelTestResults, setModelTestResults] = useState<Record<string, ModelTestResult>>({});
  // Timer indikator salin; disimpan agar bisa dibatalkan saat unmount.
  const copyTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Batalkan timer salin yang tersisa saat unmount.
  useEffect(() => {
    return () => {
      copyTimersRef.current.forEach((t) => clearTimeout(t));
      copyTimersRef.current = [];
    };
  }, []);

  // Drawer Konfigurasi & Tab Aktif
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'models' | 'credentials' | 'settings'>('models');
  // B-1053 (Putaran #19 K-12): keadaan kotor form SettingsTab yang
  // dilaporkan tab itu sendiri — penjaga tutup drawer di bawah
  // hanya berlaku saat tab pengaturan aktif dan formnya kotor.
  const [settingsKotor, setSettingsKotor] = useState(false);
  // B-1236 (Putaran #27): keadaan kotor form kunci inline
  // CredentialsTab yang dilaporkan tab itu sendiri — sejajar
  // settingsKotor, penjaga tutup + pindah tab di bawah kini
  // berlaku juga saat tab kredensial aktif dan formnya kotor.
  const [kredensialKotor, setKredensialKotor] = useState(false);
  // B-1234 (Putaran #27): keadaan kotor drawer secara keseluruhan
  // (tab mana pun yang sedang aktif) — satu-satunya rumusan yang
  // dipakai kedua penjaga lokal dan registrasi global di bawah.
  const drawerKotor =
    (drawerTab === 'settings' && settingsKotor) ||
    (drawerTab === 'credentials' && kredensialKotor);
  const mintaTutupDrawer = usePenjagaPerubahan(
    confirmModal,
    drawerKotor,
  );
  const tutupDrawerBerpenjaga = () => {
    void mintaTutupDrawer(() => {
      setIsDrawerOpen(false);
      setSettingsKotor(false);
      setKredensialKotor(false);
    });
  };
  // B-1234: daftarkan drawer ini ke registri navigasi global
  // selama terbuka — penahan hashchange/navigate App kini ikut
  // menahan navigasi saat form drawer (Pengaturan/Kredensial)
  // kotor, bukan hanya draf halaman Settings.
  useDaftarkanPemeriksaKotor(isDrawerOpen, drawerKotor);

  // B-1069 (Putaran #20 K-01): penjaga PINDAH TAB — lubang yang
  // ditinggalkan B-1053: penjaga tutup di atas tidak membungkus
  // tombol tab, padahal tab Pengaturan me-unmount SettingsTab saat
  // ditinggalkan dan state form lokalnya hilang. Jalur yang dipilih
  // adalah konfirmasi yang SAMA dengan penjaga tutup (confirmModal
  // repo, judul + tombol batal identik) — bukan mengangkat state
  // form ke induk drawer: pengangkatan itu perubahan arsitektur
  // yang lebih besar (state form + galat validasi + status simpan
  // SettingsTab harus naik ke Providers, dan semantik "edit bertahan
  // senyap lintas tab" akan berbeda dari penjaga tutup yang sudah
  // disepakati), sementara konfirmasi terbukti konsisten dengan
  // perilaku tutup drawer yang sudah dikunci spec B-1053.
  const mintaPindahTab = usePenjagaPerubahan(
    confirmModal,
    drawerKotor,
    {
      title: t('penyedia.pindahTabJudul'),
      message: t('penyedia.pindahTabPesan'),
      confirmText: t('penyedia.pindahTabKonfirmasi'),
      cancelText: t('penyedia.pindahTabBatal'),
      danger: true,
    },
  );
  const pindahTabBerpenjaga = (tab: 'models' | 'credentials' | 'settings') => {
    // Klik tab yang sudah aktif adalah no-op — tanpa konfirmasi.
    if (tab === drawerTab) return;
    void mintaPindahTab(() => setDrawerTab(tab));
  };

  // Modals & Accordion
  const [isCatalogExpanded, setIsCatalogExpanded] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isAddModelModalOpen, setIsAddModelModalOpen] = useState(false);

  // State Form Create Provider Baru / Preset
  const [selectedPreset, setSelectedPreset] = useState<KnownProviderPreset | null>(null);
  const [createModalTargetOverride, setCreateModalTargetOverride] = useState<Provider | null>(null);

  // ---------------------------------------------------------------------------
  // Helper: Deteksi Custom / Manual Provider
  // ---------------------------------------------------------------------------
  const isCustomProvider = (p: Provider | null | undefined): boolean => {
    if (!p) return false;
    const nameLower = p.name.toLowerCase();
    const displayLower = (p.display_name || '').toLowerCase();
    return !KNOWN_PROVIDERS.some(
      (kp) =>
        nameLower.includes(kp.id.toLowerCase()) ||
        nameLower.includes(kp.name.toLowerCase()) ||
        (displayLower && displayLower.includes(kp.displayName.toLowerCase()))
    );
  };

  const isManualProvider = useMemo(() => isCustomProvider(selectedProvider), [selectedProvider]);

  // ---------------------------------------------------------------------------
  // Load Data Utama
  // ---------------------------------------------------------------------------
  const loadData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['providers'] }),
      queryClient.invalidateQueries({ queryKey: ['providersPoolSummary'] }),
      queryClient.invalidateQueries({ queryKey: ['egressPools'] }),
    ]);
  };

  // Sinkronisasi selectedProvider ketika data query diperbarui.
  // Hanya ganti objek bila isinya benar-benar berubah (audit F7): versi
  // lama mengganti identitas objek pada SETIAP refetch, dan effect di
  // SettingsTab yang bergantung pada identitas itu menginisialisasi
  // ulang form — menghapus edit operator yang belum disimpan.
  useEffect(() => {
    if (selectedProvider) {
      const found = providers.find((p: Provider) => p.id === selectedProvider.id);
      if (found && JSON.stringify(found) !== JSON.stringify(selectedProvider)) {
        setSelectedProvider(found);
      }
    }
  }, [providers]);

  // ---------------------------------------------------------------------------
  // Load Detail Child untuk Provider Terpilih (Credentials, Models, OAuth)
  // ---------------------------------------------------------------------------
  const loadProviderDetails = async (providerId: string) => {
    const reqId = ++providerDetailsReqRef.current;
    setProviderDetailsError(null);
    setOauthSessionsError(null);
    // B-446: bersihkan rincian provider SEBELUMNYA segera — selama
    // muatan provider baru berjalan, baris lama tidak boleh tampil
    // atau dapat diaksi di drawer provider lain (pola Webhooks
    // V-FF-21: bersihkan lebih dulu, baru muat).
    setCredentials([]);
    setModels([]);
    setOauthSessions([]);
    setModelTestResults({});
    setDetailsProviderId(null);
    setProviderDetailsLoading(true);
    try {
      const [credsRes, modsRes] = await Promise.all([
        api.credentials.list(providerId),
        api.providers.models(providerId),
      ]);
      if (providerDetailsReqRef.current !== reqId) return;
      setCredentials(credsRes.items || []);
      setModels(modsRes.items || []);
      setDetailsProviderId(providerId);
    } catch (err) {
      if (providerDetailsReqRef.current !== reqId) return;
      setCredentials([]);
      setModels([]);
      setOauthSessions([]);
      setProviderDetailsError(err instanceof Error ? err.message : String(err));
      setProviderDetailsLoading(false);
      return;
    }
    // Sesi OAuth dimuat terpisah dari kredensial & model: kegagalannya
    // dilaporkan lewat oauthSessionsError, BUKAN ditelan menjadi daftar
    // kosong — "belum ada sesi" dan "gagal memuat sesi" adalah dua keadaan
    // berbeda dan harus terlihat berbeda (audit3 V-FJ-15).
    try {
      const oauthRes = await api.providers.listOAuthSessions(providerId);
      if (providerDetailsReqRef.current !== reqId) return;
      setOauthSessions(oauthRes.items || []);
    } catch (err) {
      if (providerDetailsReqRef.current !== reqId) return;
      setOauthSessions([]);
      setOauthSessionsError(err instanceof Error ? err.message : String(err));
    }
    if (providerDetailsReqRef.current === reqId) setProviderDetailsLoading(false);
  };

  // Buka Drawer Konfigurasi untuk Provider Tertentu
  const handleOpenDrawer = (prov: Provider, tab: 'models' | 'credentials' | 'settings' = 'models') => {
    setSelectedProvider(prov);
    setDrawerTab(tab);
    setIsDrawerOpen(true);
    loadProviderDetails(prov.id);
  };

  // ---------------------------------------------------------------------------
  // Handlers: Aksi Cepat Provider
  // ---------------------------------------------------------------------------
  const handleProbe = async (prov: Provider) => {
    // B-1027 (preseden B-985): pertahanan lapis kedua di belakang
    // tombol Uji Latensi yang nonaktif — tombol probe di header
    // Drawer tidak memiliki lapis pertama itu, jadi guard ini
    // penahan klik gandanya; tidak ada probe kedua atas provider
    // yang sama selama probe pertamanya berjalan.
    if (probingId === prov.id) return;
    setProbingId(prov.id);
    const provName = prov.display_name || prov.name;
    try {
      const res = await api.providers.probe(prov.id);
      if (res.status === 'healthy') {
        toast.success(t('penyedia.probeSehat', { nama: provName, latensi: res.latency_ms }), t('penyedia.probeSelesai'));
      } else {
        const errorDetail = res.error ? `: ${res.error}` : '';
        toast.error(t('penyedia.probeGagalDetail', { nama: provName, status: labelKesehatan(res.status).toUpperCase(), detail: errorDetail }), t('penyedia.probeGagal'));
      }
      await loadData();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.probeGalat', { pesan: errMsg }));
    } finally {
      setProbingId(null);
    }
  };

  // Toggle enable/disable provider (B-086): memakai rute toggle resmi
  // dengan `enabled` eksplisit (kontrak B-088 — klien wajib mengirim
  // nilai tujuan, bukan mengandalkan body kosong).
  const handleToggleProvider = async (prov: Provider) => {
    // B-1026 (pola B-984): pertahanan lapis kedua di belakang
    // Toggle kartu yang nonaktif — tidak ada PUT toggle kedua
    // atas provider yang sama selama PUT pertamanya berjalan.
    if (togglingProviderId === prov.id) return;
    setTogglingProviderId(prov.id);
    try {
      await api.providers.toggle(prov.id, !prov.enabled);
      toast.success(
        t(!prov.enabled ? 'penyedia.penyediaDiaktifkan' : 'penyedia.penyediaDinonaktifkan', { nama: prov.display_name || prov.name }),
        t('penyedia.statusPenyediaDiubah')
      );
      await loadData();
    } catch (err) {
      toast.error(
        t('penyedia.gagalUbahStatusPenyedia', { pesan: err instanceof Error ? err.message : String(err) })
      );
    } finally {
      setTogglingProviderId(null);
    }
  };

  const handleSyncModels = async (prov: Provider) => {
    // B-986: pertahanan lapis kedua di belakang tombol sinkronisasi
    // yang nonaktif — tidak ada sinkronisasi kedua atas provider
    // yang sama selama sinkronisasi pertamanya berjalan.
    if (syncingId === prov.id) return;
    setSyncingId(prov.id);
    try {
      const res = await api.providers.syncModels(prov.id);
      // Bahasa dibaca SESUDAH await: bahasa bisa diganti dari tab
      // lain selagi sinkron berjalan — judul t() dan isi pesan
      // wajib satu bahasa (temuan Blacksmith ronde 2 PR #167).
      const msg = pesanHasilSinkron(res, prov.display_name || prov.name, bahasaAktif());
      toast.success(msg, t('penyedia.modelDisinkronkan'));
      await loadProviderDetails(prov.id);
      // Catatan FE-22 (PR-F1, ronde 1 Neon): daftar model global TIDAK
      // lagi dikonsumsi lewat TanStack Query — halaman APIKeys lama
      // dilebur ke Client pada konsolidasi 6 Des 2026 dan seluruh
      // konsumen kini memanggil api.models.listAll() ke state lokal
      // saat halaman terpasang, jadi tidak ada query ['models'] yang
      // perlu (atau bisa) diinvalidasi dari sini.
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.gagalTarikModel', { pesan: errMsg }));
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteProvider = async (prov: Provider) => {
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingProviderIdRef.current !== null) return;
    deletingProviderIdRef.current = prov.id;
    setDeletingProviderId(prov.id);
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusPenyediaJudul', { nama: prov.display_name || prov.name }),
        message: t('penyedia.hapusPenyediaPesan'),
        confirmText: t('penyedia.hapusPermanenKonfirmasi'),
        danger: true,
      });
      if (!confirmed) return;

      await api.providers.delete(prov.id);
      toast.success(t('penyedia.penyediaDihapusPesan', { nama: prov.display_name || prov.name }), t('penyedia.penyediaDihapus'));
      setIsDrawerOpen(false);
      setSelectedProvider(null);
      await loadData();
    } catch (err) {
      toast.error(t('penyedia.gagalHapusPenyedia', { pesan: err instanceof Error ? err.message : String(err) }));
    } finally {
      deletingProviderIdRef.current = null;
      setDeletingProviderId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Kunci API
  // ---------------------------------------------------------------------------

  const handleToggleKey = async (cred: Credential) => {
    if (!selectedProvider) return;
    // B-984: pertahanan lapis kedua di belakang tombol kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas kredensial yang
    // sama selama PUT pertamanya berjalan.
    if (togglingKeyId === cred.id) return;
    setTogglingKeyId(cred.id);
    try {
      await api.credentials.toggle(selectedProvider.id, cred.id, !cred.enabled);
      toast.success(t(!cred.enabled ? 'penyedia.kunciDiaktifkan' : 'penyedia.kunciDinonaktifkan', { label: cred.label }), t('penyedia.statusKredensialDiubah'));
      await loadProviderDetails(selectedProvider.id);
      // FE-22 (issue #49): toggle kredensial mengubah hitungan
      // ringkasan pool — loadProviderDetails hanya menyegarkan state
      // lokal drawer, jadi ['providersPoolSummary'] wajib diinvalidasi
      // eksplisit agar kartu pool tidak basi sampai staleTime lewat.
      await queryClient.invalidateQueries({ queryKey: ['providersPoolSummary'] });
    } catch (err) {
      toast.error(t('penyedia.gagalUbahStatusKunci', { pesan: err instanceof Error ? err.message : String(err) }));
    } finally {
      setTogglingKeyId(null);
    }
  };

  const handleDeleteKey = async (cred: Credential) => {
    if (!selectedProvider) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteProvider.
    if (deletingCredentialIdRef.current !== null) return;
    deletingCredentialIdRef.current = cred.id;
    setDeletingCredentialId(cred.id);
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusKunciJudul', { label: cred.label }),
        message: t('penyedia.hapusKunciPesan'),
        confirmText: t('penyedia.yaHapus'),
        danger: true,
      });
      if (!confirmed) return;

      await api.credentials.delete(selectedProvider.id, cred.id);
      toast.success(t('penyedia.kunciDihapusPesan', { label: cred.label }), t('penyedia.kredensialDihapus'));
      await loadProviderDetails(selectedProvider.id);
      // FE-22 (issue #49): hapus kredensial mengubah hitungan
      // ringkasan pool — invalidasi ['providersPoolSummary'] eksplisit,
      // sama seperti toggle di atas.
      await queryClient.invalidateQueries({ queryKey: ['providersPoolSummary'] });
    } catch (err) {
      toast.error(t('penyedia.gagalHapusKunci', { pesan: err instanceof Error ? err.message : String(err) }));
    } finally {
      deletingCredentialIdRef.current = null;
      setDeletingCredentialId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Model Upstream Terhubung
  // ---------------------------------------------------------------------------
  const handleTestModel = async (modelMapping: ProviderModel) => {
    if (!selectedProvider) return;
    // B-1027 (preseden B-985): uji model menjalankan inferensi
    // upstream nyata berbayar — pertahanan lapis kedua di belakang
    // tombol uji yang nonaktif, agar aktivasi ganda tidak memicu
    // inferensi (dan biaya) kedua atas model yang sama.
    if (testingModelId === modelMapping.id) return;
    setTestingModelId(modelMapping.id);
    try {
      const res = await api.providers.testModel(
        selectedProvider.id,
        modelMapping.upstream_model_name
      );
      const isOk = res.status === 'healthy' || res.status === 'ok' || res.status === 'success';

      setModelTestResults((prev) => ({
        ...prev,
        [modelMapping.id]: {
          ok: isOk,
          latency_ms: res.latency_ms,
          timestamp: formatWaktu(new Date()),
          error: res.error,
          message: res.message,
        },
      }));

      if (isOk) {
        toast.success(t('penyedia.modelAktifUji', { nama: modelMapping.upstream_model_name, latensi: res.latency_ms }), t('penyedia.ujiModelSelesai'));
      } else {
        toast.error(t('penyedia.modelGagalUji', { nama: modelMapping.upstream_model_name, pesan: res.error || t('penyedia.galatInferensi') }));
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setModelTestResults((prev) => ({
        ...prev,
        [modelMapping.id]: {
          ok: false,
          latency_ms: 0,
          timestamp: formatWaktu(new Date()),
          error: errMsg,
        },
      }));
      toast.error(t('penyedia.gagalUjiModel', { pesan: errMsg }));
    } finally {
      setTestingModelId(null);
    }
  };

  const handleDeleteModel = async (modelMapping: ProviderModel) => {
    if (!selectedProvider) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteProvider.
    if (deletingModelIdRef.current !== null) return;
    deletingModelIdRef.current = modelMapping.id;
    setDeletingModelId(modelMapping.id);
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusModelJudul', { nama: modelMapping.upstream_model_name }),
        message: t('penyedia.hapusModelPesan', { nama: selectedProvider.display_name || selectedProvider.name }),
        confirmText: t('penyedia.yaHapus'),
        danger: true,
      });
      if (!confirmed) return;

      await api.providers.deleteModel(selectedProvider.id, modelMapping.id);
      toast.success(t('penyedia.modelDicopotPesan', { nama: modelMapping.upstream_model_name }), t('penyedia.modelDicopot'));
      await loadProviderDetails(selectedProvider.id);
      // Tanpa invalidasi ['models']: tidak ada konsumen TanStack
      // Query untuk daftar model global (lihat catatan di
      // handleSyncModels).
    } catch (err) {
      toast.error(t('penyedia.gagalHapusModel', { pesan: err instanceof Error ? err.message : String(err) }));
    } finally {
      deletingModelIdRef.current = null;
      setDeletingModelId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Katalog Proxy & Konfigurasi Teknis
  // ---------------------------------------------------------------------------
  const handleSelectProxyPreset = async (poolId: string | null, poolName: string) => {
    if (!selectedProvider) return;
    // B-987: pertahanan lapis kedua di belakang ubin preset yang
    // ber-aria-disabled — tidak ada PUT update kedua selama PUT
    // pemilihan preset pertamanya berjalan (jalur klik maupun
    // keyboard Enter/Spasi).
    if (selectingProxyPresetId != null) return;
    setSelectingProxyPresetId(poolId ?? 'direct');
    try {
      await api.providers.update(selectedProvider.id, {
        egress_pool_id: poolId === null ? "" : poolId,
      });
      toast.success(t('penyedia.jalurProxyDiubahPesan', { nama: poolName }), t('penyedia.jalurProxyDiubah'));
      await loadData();
    } catch (err) {
      toast.error(t('penyedia.gagalUbahJalurProxy', { pesan: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSelectingProxyPresetId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Form Tambah Provider Baru / Preset
  // ---------------------------------------------------------------------------
  const handleSelectPreset = (preset: KnownProviderPreset) => {
    setSelectedPreset(preset);
    setCreateModalTargetOverride(null);
    setIsCreateModalOpen(true);
  };

  const handleOpenCustomCreate = () => {
    setSelectedPreset(null);
    setCreateModalTargetOverride(null);
    setIsCreateModalOpen(true);
  };

  const handleQuickAddAccount = (p: Provider) => {
    const matchedPreset = matchPresetForProvider(p);
    setSelectedPreset(matchedPreset);
    setCreateModalTargetOverride(p);
    setIsCreateModalOpen(true);
  };

  const copyWithFeedback = async (text: string, successMessage: string, onSuccess?: () => void) => {
    try {
      await copyTextToClipboard(text);
      onSuccess?.();
      toast.success(successMessage, t('penyedia.disalin'));
    } catch (err) {
      toast.error(t('umum.gagalMenyalin', { pesan: err instanceof Error ? err.message : String(err) }));
    }
  };

  // FE-14 (ronde 1 Neon PR #53): rasio sehat hanya menilai penyedia
  // AKTIF — selaras Dasbor; penyedia nonaktif tidak ikut pembilang
  // maupun penyebut.
  const healthyCount = useMemo(
    () => providers.filter((p) => p.enabled && p.last_health_status === 'healthy').length,
    [providers]
  );
  const jumlahProviderAktif = useMemo(
    () => providers.filter((p) => p.enabled).length,
    [providers]
  );

  // B-555: strip ringkasan hanya terukur bila query sumbernya
  // TIDAK sedang berstatus galat — saat refetch gagal, React Query
  // mempertahankan data lama (daftar di bawah bertukar ke
  // QueryError), tetapi angka strip yang tetap definitif +
  // berwarna sehat akan dibaca sebagai keadaan saat ini. Pada
  // keadaan galat strip menampilkan '—' seperti cabang
  // belum-terukur B-345.
  const stripProviderTerukur = !!provsData && !isProvidersError;
  const stripPoolTerukur = !!poolsData && !isPoolsError;

  // B-448: hitungan tab & header drawer lewat keadaanMuat bersama —
  // selama rincian belum terukur untuk provider terpilih (memuat
  // atau gagal), tampilkan '—', bukan angka provider lain atau '0'.
  const rincianMilikTerpilih =
    detailsProviderId !== null && detailsProviderId === selectedProvider?.id;
  const keadaanRincian = keadaanMuat({
    memuat: providerDetailsLoading,
    // B-487: kegagalan sesi OAuth ikut menentukan keadaan rincian.
    // Dulu hanya providerDetailsError yang dihitung, jadi bila
    // kredensial/model berhasil tetapi sesi OAuth GAGAL, keadaan
    // terbaca 'ada' dan CredentialsTab mengklaim "Belum ada akun
    // Google Antigravity yang terhubung" + CTA hubungkan —
    // padahal sesi belum terukur sama sekali.
    gagal: providerDetailsError != null || oauthSessionsError != null,
    jumlah: rincianMilikTerpilih ? 1 : 0,
  });
  const teksJumlahModel = teksHitungKeadaan(keadaanRincian, models.length);
  const teksJumlahKredensial = teksHitungKeadaan(keadaanRincian, credentials.length);

  return (
    <div className="space-y-6">
      {/* ------------------------------------------------------------------- */}
      {/* 1. HEADER HALAMAN & KATALOG PRESET SHOWCASE                         */}
      {/* ------------------------------------------------------------------- */}
      <PageHeader
        description={t('penyedia.deskripsiHalaman')}
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={handleOpenCustomCreate}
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
            onClick={() => setIsCatalogExpanded(!isCatalogExpanded)}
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
                onClick={() => handleSelectPreset(preset)}
                className="w-full py-2.5 hover:bg-bg-surface-1/60 transition-colors flex items-center text-left gap-3 group cursor-pointer"
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
                  style={{ backgroundColor: preset.bgColor, border: `1px solid ${preset.borderColor}` }}
                >
                  <ProviderBrandIcon providerIdOrKind={preset.kind} name={preset.name} className="w-5 h-5" />
                </div>
                <span className="font-semibold text-xs text-text-primary truncate">{preset.displayName}</span>
                <span className="text-[11px] text-text-muted truncate font-mono">{t(preset.tagKey)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* 2. STATS SUMMARY BAR — Fase 4: strip ringkasan polos, bukan kartu */}
      {/* B-345: angka strip hanya dari data yang benar-benar tiba.
          Selama query berjalan — atau gagal — daftar di atas masih
          hasil `?? []`, jadi menghitungnya menampilkan "0" karangan
          persis pola yang ditutup B-284 di Observability. Cabang
          belum-terukur menampilkan "—" sampai query-nya ber-data. */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 bg-bg-surface-1/40 border border-border/60 rounded-xl px-3 py-3 sm:px-5 sm:py-5">
        <span className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-text-muted">{t('penyedia.totalPenyedia')}</span>
          <span className="text-base font-bold text-text-primary">{stripProviderTerukur ? providers.length : '—'}</span>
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
          <span className="text-base font-bold text-text-primary">{stripPoolTerukur ? egressPools.length : '—'}</span>
        </span>
        <span className="flex items-baseline gap-2">
          <span className="text-xs font-medium text-text-muted">{t('penyedia.enkripsiKunci')}</span>
          <span className="text-xs font-bold text-accent-text flex items-center gap-1">
            <Shield className="w-3.5 h-3.5" />
            <span>AES-256-GCM</span>
          </span>
        </span>
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* 3. DAFTAR KARTU PROVIDER (RINGKAS & BERSIH)                         */}
      {/* ------------------------------------------------------------------- */}
      {providersTerpotong && <PeringatanDaftarTerpotong sumber={t('penyedia.sumberTerpotong')} />}

      {/* B-667: penanda tingkat daftar standar B-650/B-668 untuk
          label egress per kartu — saat refetch egressPools gagal,
          React Query mempertahankan poolsData lama dan label nama
          pool pada kartu tampil definitif, sementara strip sudah
          "—" (B-555) dan peringatan poolsError hanya hidup di
          dalam drawer. Penanda ini mengaitkan label-label itu
          sebagai data terakhir di permukaan daftar itu sendiri. */}
      {isPoolsError && poolsData != null && providers.length > 0 && (
        <PenandaDataTerakhir pesan={t('penyedia.penandaEgressBasi')} />
      )}
      {isProvidersError ? (
        <QueryError
          message={providersError instanceof Error ? providersError.message : t('penyedia.daftarTidakTersedia')}
          onRetry={() => void refetchProviders()}
        />
      ) : isProvidersLoading ? (
        <div className="divide-y divide-border/60 animate-pulse" role="status" aria-label={t('penyedia.memuatDaftar')}>
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 py-4">
              <Skeleton className="w-9 h-9 rounded-lg shrink-0" />
              <div className="space-y-1.5 flex-1">
                <Skeleton className="h-4 w-1/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-8 w-20" />
            </div>
          ))}
        </div>
      ) : providers.length > 0 ? (
        // B-1631: setiap kartu provider adalah box samar sendiri
        // (per provider), jadi wadah daftarnya tumpukan berjarak,
        // bukan deret berpemisah garis.
        <div className="space-y-4">
          {providers.map((p) => {
            const isCustom = isCustomProvider(p);
            const egress = egressPools.find((ep) => ep.id === p.egress_pool_id);
            // B-377: entri ringkasan yang belum ada selama query-nya
            // masih berjalan BUKAN ringkasan kosong — tandai memuat
            // supaya kartu menampilkan keadaan memuat, bukan klaim
            // "Belum ada kredensial" (pasangan gerbang B-075).
            const pool = poolsSummary[p.id] || {
              credentials: [],
              oauthSessions: [],
              ...(ringkasanMemuat ? { memuat: true } : {}),
            };

            return (
              <ProviderCard
                key={p.id}
                provider={p}
                egressPool={egress}
                poolSummary={pool}
                isCustom={isCustom}
                onOpenDrawer={handleOpenDrawer}
                onProbe={handleProbe}
                onQuickAddAccount={handleQuickAddAccount}
                onCopyBaseUrl={(url) => void copyWithFeedback(url, t('penyedia.urlDasarDisalin'))}
                onToggle={handleToggleProvider}
                isProbing={probingId === p.id}
                isToggling={togglingProviderId === p.id}
              />
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={<Server className="w-5 h-5" />}
          title={t('penyedia.kosongJudul')}
          description={t('penyedia.kosongDeskripsi')}
          action={
            <Button variant="primary" size="md" onClick={handleOpenCustomCreate} icon={<Plus className="w-4 h-4" />}>
              {t('penyedia.daftarkanPenyedia')}
            </Button>
          }
        />
      )}

      {/* ------------------------------------------------------------------- */}
      {/* 4. PROVIDER CONFIGURATION DRAWER (SLIDE-OVER DARI SISI KANAN)       */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        isOpen={isDrawerOpen && !!selectedProvider}
        onClose={tutupDrawerBerpenjaga}
        lebar="lebar"
        footer={
          <div className="flex items-center justify-between w-full">
            <span className="text-xs text-text-muted truncate max-w-[200px]">
              {selectedProvider?.display_name || selectedProvider?.name}
            </span>
            <Button variant="ghost" onClick={tutupDrawerBerpenjaga}>
              {t('umum.tutup')}
            </Button>
          </div>
        }
        title={
          <div className="flex items-center gap-2 min-w-0">
            {/* Icon Provider di Drawer Header: Klik untuk trigger probe */}
            {/* B-982: hideOnMobile (keluarga B-874/B-825) — tombol di
                tepi kiri header Drawer; gelembung terpusat 31 karakter
                meluber ke x ≈ −37 s.d. −60px pada viewport 375px dan
                terpotong overflow-hidden panel Drawer. */}
            <Tooltip content={t('penyedia.ujiKesehatanTooltip')} position="bottom" hideOnMobile>
              <button
                type="button"
                onClick={() => selectedProvider && handleProbe(selectedProvider)}
                disabled={probingId === selectedProvider?.id}
                aria-label={t('penyedia.periksaKesehatanAria')}
                className={`w-11 h-11 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center flex-shrink-0 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-wait shadow-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
                  isManualProvider
                    ? 'bg-bg-surface border border-border text-text-secondary hover:scale-105 hover:border-border-hover'
                    : 'bg-bg-surface border border-border text-accent-text hover:scale-105 hover:border-accent'
                }`}
              >
                {selectedProvider && (
                  <ProviderBrandIcon
                    providerIdOrKind={selectedProvider.kind}
                    name={selectedProvider.name}
                    className="w-5 h-5"
                    isCustom={isManualProvider}
                  />
                )}
              </button>
            </Tooltip>
            <div className="truncate min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate font-bold text-text-primary text-sm">
                  {selectedProvider?.display_name || selectedProvider?.name}
                </span>
                {isManualProvider && (
                  <span className="px-1.5 py-0.5 text-[11px] font-mono rounded bg-bg-surface-1 text-text-secondary border border-border flex-shrink-0">
                    {t('penyedia.penyediaKustom')}
                  </span>
                )}
              </div>
              {/* Polesan P-09: subteks kind disembunyikan saat ia
                  menduplikasi badge "Penyedia Kustom". */}
              {!(
                isManualProvider &&
                (selectedProvider?.kind === 'custom' || selectedProvider?.kind === 'manual')
              ) && (
                <span className="text-[11px] font-mono text-text-muted block truncate font-normal" title={selectedProvider?.kind}>
                  {selectedProvider?.kind}
                </span>
              )}
            </div>
          </div>
        }
        headerExtra={
          selectedProvider && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {/* B-406: badge kesehatan drawer memakai semantik
                  yang sama dengan ProviderCard — versi lama biner
                  healthy→HEALTHY / selainnya→UNHEALTHY merah,
                  sehingga provider yang belum pernah diuji,
                  terdegradasi, atau nonaktif tampil sebagai
                  UNHEALTHY yang definitif. */}
              {(() => {
                // B-959: teks badge dari helper lokalisasi kesehatan
                // (gaya kapital badge dipertahankan lewat toUpperCase)
                // agar tidak campur bahasa dalam satu lencana.
                // B-1841: gerbang latensi badge sehat kembali ke
                // `!= null` — backend kini menulis nil bila probe
                // tidak pernah berjalan, jadi 0 adalah latensi
                // terukur dan tampil "(0 ms)".
                const s = !selectedProvider.enabled
                  ? { kelas: 'bg-bg-surface-2 text-text-muted border-border', titik: 'bg-text-muted', teks: labelKesehatan('disabled').toUpperCase() }
                  : selectedProvider.last_health_status === 'healthy'
                    ? {
                        kelas: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
                        titik: 'bg-emerald-400 animate-pulse',
                        teks: `${labelKesehatan('healthy').toUpperCase()}${selectedProvider.last_latency_ms != null ? ` (${selectedProvider.last_latency_ms} ms)` : ''}`,
                      }
                    : selectedProvider.last_health_status === 'degraded'
                      ? { kelas: 'bg-amber-500/10 text-amber-400 border-amber-500/20', titik: 'bg-amber-400', teks: labelKesehatan('degraded').toUpperCase() }
                      : selectedProvider.last_health_status === 'unhealthy'
                        ? { kelas: 'bg-red-500/10 text-red-400 border-red-500/20', titik: 'bg-red-400', teks: labelKesehatan('unhealthy').toUpperCase() }
                        : { kelas: 'bg-bg-surface-2 text-text-muted border-border', titik: 'bg-text-muted', teks: labelKesehatan('unknown').toUpperCase() };
                return (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border flex items-center gap-1.5 flex-shrink-0 ${s.kelas}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${s.titik}`} />
                    <span>{s.teks}</span>
                  </span>
                );
              })()}
              <span className="text-[11px] text-text-muted font-mono">
                {`${teksJumlahModel} ${t(teksJumlahModel === '1' ? 'penyedia.modelSatu' : 'penyedia.tabModel')} • ${teksJumlahKredensial} ${t(teksJumlahKredensial === '1' ? 'penyedia.kunciSatu' : 'penyedia.tabKunci')}`}
              </span>
            </div>
          )
        }
      >
        {selectedProvider && (
          <div className="space-y-4 sm:space-y-6">
            {providerDetailsError && (
              <QueryError
                message={providerDetailsError}
                onRetry={() => void loadProviderDetails(selectedProvider.id)}
              />
            )}
            {/* B-682 (Fase 34): rumusan alert drawer kini sadar
                keadaan per sumber seperti penanda B-667 di daftar —
                cabang basi (daftar lama masih ada) menyebut data
                terakhir; cabang kosong menyebut belum terukur.
                Keduanya menyatakan aksi jalur egress NONAKTIF
                selama sumber pools gagal, sejajar gerbang B-488
                pada modal buat provider: operator tidak boleh
                menulis jalur egress di atas daftar yang oleh
                standar halaman sendiri belum boleh diaksi. */}
            {isPoolsError && (
              <div role="alert" className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3">
                {poolsData != null
                  ? t('penyedia.alertEgressBasi')
                  : t('penyedia.alertEgressGagal')}
              </div>
            )}
            {/* Navigasi Tab di Dalam Drawer */}
            <div role="tablist" aria-label={t('penyedia.tabKonfigurasiAria')} className="grid grid-cols-3 gap-1 p-1 bg-bg-surface-2/80 rounded-xl border border-border">
              <button
                type="button"
                role="tab"
                id="provider-tab-models"
                aria-selected={drawerTab === 'models'}
                aria-controls="provider-tabpanel-models"
                onClick={() => pindahTabBerpenjaga('models')}
                className={`flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-1 min-h-[44px] sm:min-h-[38px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer ${
                  drawerTab === 'models'
                    ? 'bg-bg-surface-3 text-white'
                    : 'text-text-secondary hover:text-white hover:bg-bg-surface/50'
                }`}
              >
                <Bot className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">
                  <span className="sm:inline hidden">{t('penyedia.tabModelUpstream')}</span>
                  <span className="sm:hidden inline">{t('penyedia.tabModel')}</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono flex-shrink-0 ${
                    'bg-bg-surface-1 text-text-secondary border border-border'
                  }`}
                >
                  {teksJumlahModel}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                id="provider-tab-credentials"
                aria-selected={drawerTab === 'credentials'}
                aria-controls="provider-tabpanel-credentials"
                onClick={() => pindahTabBerpenjaga('credentials')}
                className={`flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-1 min-h-[44px] sm:min-h-[38px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer ${
                  drawerTab === 'credentials'
                    ? 'bg-bg-surface-3 text-white'
                    : 'text-text-secondary hover:text-white hover:bg-bg-surface/50'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">
                  <span className="sm:inline hidden">{t('penyedia.tabKunciApi')}</span>
                  <span className="sm:hidden inline">{t('penyedia.tabKunci')}</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono flex-shrink-0 ${
                    'bg-bg-surface-1 text-text-secondary border border-border'
                  }`}
                >
                  {teksJumlahKredensial}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                id="provider-tab-settings"
                aria-selected={drawerTab === 'settings'}
                aria-controls="provider-tabpanel-settings"
                onClick={() => pindahTabBerpenjaga('settings')}
                className={`flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-1 min-h-[44px] sm:min-h-[38px] rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer ${
                  drawerTab === 'settings'
                    ? 'bg-bg-surface-3 text-white'
                    : 'text-text-secondary hover:text-white hover:bg-bg-surface/50'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                <span className="truncate">
                  <span className="sm:inline hidden">{t('penyedia.tabPengaturanProksi')}</span>
                  <span className="sm:hidden inline">{t('penyedia.tabSetelan')}</span>
                </span>
              </button>
            </div>

            {/* TAB 1: MODEL UPSTREAM & DIAGNOSTIK */}
            {/* B-860: panel tab kini elemen sungguhan (id + role
                tabpanel + aria-labelledby timbal-balik) yang dirujuk
                aria-controls ketiga tab — pola tab autentikasi
                CreateProviderModal. */}
            {drawerTab === 'models' && (
              <div id="provider-tabpanel-models" role="tabpanel" aria-labelledby="provider-tab-models">
                <ModelsTab
                  models={models}
                  selectedProvider={selectedProvider}
                  syncingId={syncingId}
                  testingModelId={testingModelId}
                  modelTestResults={modelTestResults}
                  handleSyncModels={handleSyncModels}
                  handleTestModel={handleTestModel}
                  handleDeleteModel={handleDeleteModel}
                  deletingModelId={deletingModelId}
                  onOpenAddModelModal={() => setIsAddModelModalOpen(true)}
                  copyWithFeedback={copyWithFeedback}
                  gagalMuat={keadaanRincian === 'gagal' || keadaanRincian === 'memuat'}
                />
              </div>
            )}

            {/* TAB 2: KREDENSIAL API KEY & OAUTH POOL */}
            {drawerTab === 'credentials' && (
              <div
                id="provider-tabpanel-credentials"
                role="tabpanel"
                aria-labelledby="provider-tab-credentials"
                className="space-y-4 sm:space-y-6"
              >
                {oauthSessionsError && (
                  <QueryError
                    message={t('penyedia.sesiOauthGagal', { pesan: oauthSessionsError })}
                    onRetry={() => void loadProviderDetails(selectedProvider.id)}
                  />
                )}
                <CredentialsTab
                  selectedProvider={selectedProvider}
                  credentials={credentials}
                  oauthSessions={oauthSessions}
                  egressPools={egressPools}
                  poolsTerkunci={isPoolsError}
                  gagalMuat={
                    keadaanRincian === 'gagal' ||
                    keadaanRincian === 'memuat' ||
                    // B-487: sesi OAuth adalah sumber tab ini —
                    // kegagalannya membuat klaim kosong tab belum
                    // terukur walau kredensial/model berhasil dimuat
                    // (keadaanMuat memberi kemenangan pada data yang
                    // ada, jadi gerbang tab harus menyebutnya sendiri).
                    oauthSessionsError != null
                  }
                  handleToggleKey={handleToggleKey}
                  handleDeleteKey={handleDeleteKey}
                  onMutasiKredensial={() =>
                    queryClient.invalidateQueries({ queryKey: ['providersPoolSummary'] })
                  }
                  onKotorChange={setKredensialKotor}
                  togglingKeyId={togglingKeyId}
                  deletingKeyId={deletingCredentialId}
                  loadProviderDetails={loadProviderDetails}
                  toast={toast}
                  confirmModal={confirmModal}
                  api={api}
                  copyWithFeedback={copyWithFeedback}
                  onUpdateProvider={(updated: Provider) => {
                    setSelectedProvider(updated);
                    loadData();
                  }}
                />
              </div>
            )}

            {/* TAB 3: PENGATURAN TEKNIS & JALUR PROXY */}
            {drawerTab === 'settings' && (
              <div id="provider-tabpanel-settings" role="tabpanel" aria-labelledby="provider-tab-settings">
                <SettingsTab
                  selectedProvider={selectedProvider}
                  isManualProvider={isManualProvider}
                  egressPools={egressPools}
                  poolsTerkunci={isPoolsError}
                  selectingProxyPresetId={selectingProxyPresetId}
                  handleSelectProxyPreset={handleSelectProxyPreset}
                  handleDeleteProvider={handleDeleteProvider}
                  deletingProviderId={deletingProviderId}
                  loadData={loadData}
                  handleOpenDrawer={handleOpenDrawer}
                  toast={toast}
                  api={api}
                  onKotorChange={setSettingsKotor}
                />
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 5. MODAL CREATE PROVIDER BARU / PRESET / ADD TO POOL */}
      <CreateProviderModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setCreateModalTargetOverride(null);
        }}
        selectedPreset={selectedPreset}
        providers={providers}
        egressPools={egressPools}
        isProvidersError={isProvidersError}
        isPoolsError={isPoolsError}
        loadData={loadData}
        handleOpenDrawer={handleOpenDrawer}
        toast={toast}
        api={api}
        targetProviderOverride={createModalTargetOverride}
      />

      {/* ------------------------------------------------------------------- */}
      <AddModelModal
        isOpen={isAddModelModalOpen}
        onClose={() => setIsAddModelModalOpen(false)}
        selectedProvider={selectedProvider}
        loadProviderDetails={loadProviderDetails}
        toast={toast}
        api={api}
      />
    </div>
  );
};
