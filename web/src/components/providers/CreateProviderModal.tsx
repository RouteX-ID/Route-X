import React from 'react';
import type { Provider, EgressPool } from '../../types';
import type { api as apiClient } from '../../api/client';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import { Plus, RefreshCw, Check } from 'lucide-react';
import type { KnownProviderPreset } from './ProviderIcons';
import { TabAutentikasiProvider } from './TabAutentikasiProvider';
import { PemilihPresetProvider } from './PemilihPresetProvider';
import { FieldRegistrasiProvider } from './FieldRegistrasiProvider';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useSubmitProviderBaru } from '../../lib/useSubmitProviderBaru';
import { useEntitasTerhapus } from '../../lib/entitasTerhapus';
import {
  NavLangkahTambahProvider,
  SeksiLangkahTambahProvider,
  VerifikasiTambahProvider,
  RingkasanTambahProvider,
  idJudulLangkah,
  type IndeksLangkah,
} from './LangkahTambahProvider';

export interface CreateProviderModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPreset: KnownProviderPreset | null;
  providers?: Provider[];
  egressPools?: EgressPool[];
  // B-488: penanda gagal-muat kedua sumber referensi modal. Tanpa
  // gerbang ini, kegagalan query membuat modal menerima daftar
  // KOSONG dan bekerja seolah dunia memang kosong: validasi nama
  // ganda lolos terhadap daftar yang belum terukur dan pencocokan
  // provider/pool berjalan atas data yang tidak ada.
  isProvidersError?: boolean;
  isPoolsError?: boolean;
  // Ronde 10 temuan 8/10.
  daftarBelumTermuat?: boolean;
  daftarPoolBelumTermuat?: boolean;
  // Ronde 12 temuan 1: metadata daftar penyedia untuk
  // penjaga target berversi di hook submit.
  providersTerpotong?: boolean;
  providersVersiPermintaan?: number;
  loadData: () => Promise<void>;
  handleOpenDrawer: (prov: Provider, tab?: 'models' | 'credentials' | 'settings') => void;
  toast: {
    success: (msg: string, title?: string) => void;
    // R-04 (Polesan #3): judul opsional sejajar tanda tangan
    // ToastContext — validasi formulir meneruskan judul spesifik
    // ("Data Penyedia Tidak Lengkap"), bukan bawaan generik.
    error: (msg: string, title?: string) => void;
    warn: (msg: string) => void;
    info?: (msg: string) => void;
  };
  api: typeof apiClient;
  targetProviderOverride?: Provider | null;
  // Review 6445528173: diteruskan ke useSubmitProviderBaru —
  // tambah kredensial ke provider lama menginvalidasi hasil
  // uji model halaman untuk provider itu.
  onMutasiKonfigurasiProvider?: (providerId: string) => void;
}

// Ronde 12 temuan 7: default daftar stabil — array baru
// tiap render pada pemakaian mandiri tanpa prop memicu
// efek validasi berulang.
const DAFTAR_PROVIDER_KOSONG: Provider[] = [];
const DAFTAR_POOL_KOSONG: EgressPool[] = [];

export const CreateProviderModal: React.FC<CreateProviderModalProps> = ({
  isOpen,
  onClose,
  selectedPreset: initialPreset,
  providers = DAFTAR_PROVIDER_KOSONG,
  egressPools = DAFTAR_POOL_KOSONG,
  isProvidersError = false,
  isPoolsError = false,
  daftarBelumTermuat = false,
  daftarPoolBelumTermuat = false,
  providersTerpotong = false,
  providersVersiPermintaan = 0,
  loadData,
  toast,
  handleOpenDrawer,
  api,
  targetProviderOverride,
  onMutasiKonfigurasiProvider,
}) => {
  const { t, tJamak } = useBahasa();
  const { confirmModal } = useToast();
  // B-1904 R7 tahap 4: state formulir + setupPreset/pilihPreset/
  // handleSubmit hidup di useSubmitProviderBaru. isAddToPoolMode,
  // formKotor, dan penjaga tutup di bawah tetap milik induk —
  // mode pool satu sumber kebenaran dari induk.
  const {
    currentPreset,
    showPresetPicker,
    setShowPresetPicker,
    modalMode,
    targetExistingProvider,
    accountLabel,
    accountLabelEdit,
    labelBawaanTeks,
    setAccountLabelEdit,
    authTab,
    setAuthTab,
    bolehOAuthGoogle,
    quickApiKey,
    setQuickApiKey,
    showApiKey,
    setShowApiKey,
    authFallbackInput,
    authExtractedToken,
    authExtractionHint,
    socketPingStatus,
    socketTesting,
    socketTestingTarget,
    selectedEgressPoolId,
    setSelectedEgressPoolId,
    syncAfterSave,
    setSyncAfterSave,
    showAdvanced,
    setShowAdvanced,
    galatProvider,
    galatToken,
    isSaving,
    savingStep,
    newProv,
    setNewProv,
    potretFormRef,
    pilihPreset,
    handleFallbackInputChange,
    handleTestSocket,
    switchToCreateNew,
    switchAddToPool,
    hapusTargetJikaCocok,
    batalkanGenerasiWisaya,
    effectiveApiKey,
    dapatSinkron,
    akanSinkron,
    poolYatim,
    targetHilang,
    percobaanGagal,
    urlSocket,
    suksesSebagian,
    sumberGagalModal,
    targetAtauPoolSedangDihapus,
    submitTertahan,
    handleSubmit,
  } = useSubmitProviderBaru({
    isOpen,
    onClose,
    initialPreset,
    providers,
    isProvidersError,
    isPoolsError,
    daftarBelumTermuat,
    daftarPoolBelumTermuat,
    providersTerpotong,
    providersVersiPermintaan,
    egressPools,
    loadData,
    handleOpenDrawer,
    toast,
    api,
    targetProviderOverride,
    onMutasiKonfigurasiProvider,
    t,
    tJamak,
    confirmModal,
  });

  const isAddToPoolMode = modalMode === 'add_to_pool' && !!targetExistingProvider;

  // Sapuan review Blacksmith PR h-black01#1 ronde 4
  // temuan 2 + ronde 5 temuan 3/4: wisaya hanya tertutup
  // bila target AKTIFNYA penyedia yang DELETE-nya
  // terkonfirmasi — override awal yang sudah ditinggalkan
  // (berpindah preset/entitas baru) tidak menutup wisaya
  // dan tidak membuang drafnya. Target terhapus selalu
  // dibersihkan agar tombol kembali ke pool itu tidak
  // hidup lagi; generasi dibatalkan sinkron sebelum
  // tutup agar penyelesaian simpan lama tidak membuka
  // drawer penyedia terhapus.
  useEntitasTerhapus('penyedia', (id) => {
    hapusTargetJikaCocok(id);
    if (!isOpen) return;
    if (isAddToPoolMode && targetExistingProvider?.id === id) {
      batalkanGenerasiWisaya();
      onClose();
    }
  });

  // B-1235 (Putaran Bersih UI/UX #27): penjaga tutup keluarga
  // B-1053 — efek baruBuka di useSubmitProviderBaru membersihkan kunci + menimpa
  // form tiap modal dibuka, jadi menutup modal yang kotor membuang
  // draf tanpa tanya. Definisi kotor final: (a) field kunci/input
  // cadangan tak-kosong — quickApiKey, authFallbackInput, atau
  // token terekstrak authExtractedToken; ATAU (b) form provider
  // (mode create_new) menyimpang dari potret preset awal pada
  // name/display_name/base_url/kind; ATAU (c) label akun diedit
  // manual menyimpang dari bawaan preset/mode terakhir; ATAU
  // (d) egress pool dipilih (selectedEgressPoolId tak-kosong, awal
  // selalu ''); ATAU (e) centang sinkronisasi diubah dari bawaan
  // true. Konfirmasi ganti-preset (pilihPreset, V-FF-09) TIDAK
  // diubah. Jalur simpan sukses di handleSubmit memanggil onClose
  // LANGSUNG — tidak melewati penjaga ini.
  const potretForm = potretFormRef.current;
  const formKotor =
    quickApiKey.trim() !== '' ||
    authFallbackInput.trim() !== '' ||
    authExtractedToken.trim() !== '' ||
    (!isAddToPoolMode &&
      potretForm !== null &&
      (potretForm.name !== newProv.name ||
        potretForm.display_name !== newProv.display_name ||
        potretForm.base_url !== newProv.base_url ||
        potretForm.kind !== newProv.kind)) ||
    (accountLabelEdit !== null && accountLabelEdit !== labelBawaanTeks) ||
    selectedEgressPoolId !== '' ||
    syncAfterSave !== true;
  const mintaTutup = usePenjagaPerubahan(confirmModal, formKotor);
  useDaftarkanPemeriksaKotor(isOpen, formKotor);
  const handleClose = () => {
    // B-1918: selama simpan berjalan, tutup (Batal/X/latar —
    // semuanya lewat jalur ini) dicegah: simpan lama yang selesai
    // belakangan memanggil onClose + handleOpenDrawer, dan bila
    // operator sudah membuka modal baru, penutupan itu menutup
    // modal baru tersebut.
    if (isSaving) return;
    void mintaTutup(onClose);
  };

  // D06: penanda langkah aktif alur lima langkah. Hanya penanda +
  // fokus; seluruh seksi tetap terlihat dan Simpan tetap tersedia
  // (bukan wizard pengunci), jadi draf/penjaga kotor tidak berubah.
  const [langkahAktif, setLangkahAktif] = React.useState<IndeksLangkah>(0);
  React.useEffect(() => {
    if (isOpen) setLangkahAktif(0);
  }, [isOpen]);
  // Ronde 12 temuan 7: penanda aktif hanya kembali ke
  // Sambungkan pada percobaan submit yang gagal validasi
  // — penyegaran pesan galat sesudahnya tidak merebut
  // langkah yang dipilih operator.
  React.useEffect(() => {
    if (percobaanGagal > 0) setLangkahAktif(1);
  }, [percobaanGagal]);
  // Ronde 9 temuan 6: sukses sebagian (penyedia tercipta,
  // autentikasi gagal) kembali ke langkah Sambungkan —
  // draf kredensial tetap tampil untuk disimpan ulang ke
  // target baru, bukan dibuang penutupan modal.
  React.useEffect(() => {
    if (suksesSebagian > 0) setLangkahAktif(1);
  }, [suksesSebagian]);
  const keLangkah = (indeks: IndeksLangkah) => {
    setLangkahAktif(indeks);
    const judul = document.getElementById(idJudulLangkah(indeks));
    judul?.scrollIntoView?.({ block: 'start' });
    judul?.focus({ preventScroll: true });
  };

  const modalTitle = isAddToPoolMode
    ? t('penyedia.hubungkanAkunPool', { nama: targetExistingProvider.display_name || targetExistingProvider.name })
    : currentPreset
    ? t('penyedia.hubungkanPreset', { nama: currentPreset.displayName })
    : t('penyedia.tambahPenyediaManualJudul');

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={modalTitle}
      maxWidth="xl"
      footer={
        <>
          {targetHilang && (
            <p role="alert" className="text-label text-status-error mr-auto">
              {t('penyedia.targetTidakTersedia', {
                nama:
                  targetExistingProvider?.display_name ||
                  targetExistingProvider?.name ||
                  '',
              })}
            </p>
          )}
          {submitTertahan && (
            <p role="status" className="text-label text-text-muted mr-auto">
              {t(
                isAddToPoolMode
                  ? 'penyedia.kredensialSedangDisimpan'
                  : 'penyedia.operasiSedangBerjalan',
              )}
            </p>
          )}
          <Button variant="ghost" onClick={handleClose} disabled={isSaving} className="min-h-[44px] sm:min-h-[38px]">
            {t('penyedia.batal')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            form="create-provider-form"
            isLoading={isSaving}
            disabled={sumberGagalModal != null || daftarBelumTermuat || poolYatim || targetHilang || targetAtauPoolSedangDihapus || submitTertahan}
            icon={isAddToPoolMode ? <Plus className="w-4 h-4" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
            title={isAddToPoolMode ? t('penyedia.tambahAkunPoolTitle') : t('penyedia.simpanPenyediaTitle')}
            className="min-h-[44px] sm:min-h-[38px] font-semibold"
          >
            {isAddToPoolMode ? t('penyedia.tambahkanKePool') : t('penyedia.daftarkanPenyediaTombol')}
          </Button>
        </>
      }
    >
      <form id="create-provider-form" noValidate onSubmit={handleSubmit} className="space-y-4 text-xs">
        {sumberGagalModal && (
          <div
            role="alert"
            className="text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3 flex items-center justify-between gap-3"
          >
            <span>
              {t('penyedia.daftarGagalDimuatAlert', { daftar: sumberGagalModal })}
            </span>
            <button
              type="button"
              onClick={() => void loadData()}
              className="underline font-medium shrink-0 cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1"
            >
              {t('penyedia.muatUlang')}
            </button>
          </div>
        )}
        {daftarBelumTermuat && !sumberGagalModal && (
          <div role="status" className="text-xs text-text-secondary border border-border/60 bg-bg-surface-1/40 rounded-lg p-3">
            {t('penyedia.memuatDaftar')}
          </div>
        )}
        <NavLangkahTambahProvider langkahAktif={langkahAktif} keLangkah={keLangkah} />

        <SeksiLangkahTambahProvider indeks={0} langkahAktif={langkahAktif}>
        {/* Ronde 6 temuan 1: kontrol preset/mode nonaktif
            selama simpan (kontrak B-1918) — handler di
            hook juga menolak alih mode/preset. */}
        <fieldset disabled={isSaving || daftarBelumTermuat} className="min-w-0 border-0 p-0 m-0">
        <PemilihPresetProvider
          currentPreset={currentPreset}
          showPresetPicker={showPresetPicker}
          setShowPresetPicker={setShowPresetPicker}
          pilihPreset={pilihPreset}
          isAddToPoolMode={isAddToPoolMode}
          targetExistingProvider={targetExistingProvider}
          switchToCreateNew={switchToCreateNew}
          switchAddToPool={switchAddToPool}
        />
        </fieldset>
        </SeksiLangkahTambahProvider>

        <SeksiLangkahTambahProvider indeks={1} langkahAktif={langkahAktif}>
        {/* Ronde 7 temuan 7: seluruh kontrol pembentuk
            payload seksi Sambungkan beku selama submit
            sesi wisaya ini; Select portal menerima
            disabled eksplisit lewat prop. */}
        <fieldset
          disabled={isSaving}
          className="min-w-0 border-0 p-0 m-0 space-y-4"
        >
        <FieldRegistrasiProvider
          disabled={isSaving}
          bagian="registrasi"
          isAddToPoolMode={isAddToPoolMode}
          currentPreset={currentPreset}
          newProv={newProv}
          setNewProv={setNewProv}
          galatProvider={galatProvider}
        />

        <TabAutentikasiProvider
          authTab={authTab}
          setAuthTab={setAuthTab}
          bolehOAuthGoogle={bolehOAuthGoogle}
          currentPreset={currentPreset}
          baseUrl={urlSocket}
          accountLabel={accountLabel}
          setAccountLabelEdit={setAccountLabelEdit}
          quickApiKey={quickApiKey}
          setQuickApiKey={setQuickApiKey}
          showApiKey={showApiKey}
          setShowApiKey={setShowApiKey}
          galatToken={galatToken}
          kunciWajib={isAddToPoolMode}
          kunciWajibTambahAkun={isAddToPoolMode}
          handleTestSocket={handleTestSocket}
          socketPingStatus={socketPingStatus}
          socketTesting={socketTesting}
          authFallbackInput={authFallbackInput}
          handleFallbackInputChange={handleFallbackInputChange}
          authExtractedToken={authExtractedToken}
          authExtractionHint={authExtractionHint}
        >
          <FieldRegistrasiProvider
            disabled={isSaving}
            bagian="egress"
            egressPools={egressPools}
            selectedEgressPoolId={selectedEgressPoolId}
            setSelectedEgressPoolId={setSelectedEgressPoolId}
          />
        </TabAutentikasiProvider>

        <FieldRegistrasiProvider
          disabled={isSaving}
          bagian="lanjutan"
          isAddToPoolMode={isAddToPoolMode}
          currentPreset={currentPreset}
          newProv={newProv}
          setNewProv={setNewProv}
          galatProvider={galatProvider}
          showAdvanced={showAdvanced}
          setShowAdvanced={setShowAdvanced}
        />
        </fieldset>
        </SeksiLangkahTambahProvider>

        <SeksiLangkahTambahProvider indeks={2} langkahAktif={langkahAktif}>
          {dapatSinkron ? (
            <Checkbox
              id="syncModelsToggle"
              disabled={isSaving}
              checked={syncAfterSave}
              onChange={(e) => setSyncAfterSave(e.target.checked)}
              label={t('penyedia.tarikModelOtomatis')}
            />
          ) : (
            <p className="text-xs text-text-muted">{t('penyedia.langkahModelTanpaKredensial')}</p>
          )}
        </SeksiLangkahTambahProvider>

        <SeksiLangkahTambahProvider indeks={3} langkahAktif={langkahAktif}>
          <VerifikasiTambahProvider
            socketPingStatus={socketPingStatus}
            socketTesting={socketTestingTarget}
            adaGalat={galatProvider != null || galatToken}
            keLangkah={keLangkah}
          />
        </SeksiLangkahTambahProvider>

        <SeksiLangkahTambahProvider indeks={4} langkahAktif={langkahAktif}>
          <RingkasanTambahProvider
            isAddToPoolMode={isAddToPoolMode}
            targetExistingProvider={targetExistingProvider}
            currentPreset={currentPreset}
            newProv={newProv}
            authTab={authTab}
            kredensialTerisi={effectiveApiKey !== ''}
            egressPools={egressPools}
            selectedEgressPoolId={selectedEgressPoolId}
            syncAfterSave={akanSinkron}
            socketPingStatus={socketPingStatus}
            socketTesting={socketTestingTarget}
          />
        </SeksiLangkahTambahProvider>

        <div className="flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            onClick={() => keLangkah(Math.max(0, langkahAktif - 1) as IndeksLangkah)}
            disabled={langkahAktif === 0}
            className="min-h-[44px] sm:min-h-[38px]"
          >
            {t('penyedia.langkahKembali')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => keLangkah(Math.min(4, langkahAktif + 1) as IndeksLangkah)}
            disabled={langkahAktif === 4}
            className="min-h-[44px] sm:min-h-[38px]"
          >
            {t('penyedia.langkahLanjut')}
          </Button>
        </div>

        {isSaving && savingStep && (
          <div className="p-3 rounded-lg bg-accent/10 border border-accent/20 text-accent-text text-xs flex items-center gap-2 animate-pulse" role="status">
            <RefreshCw className="w-4 h-4 animate-spin flex-shrink-0" aria-hidden="true" />
            <span>{savingStep}</span>
          </div>
        )}
      </form>
    </Modal>
  );
};
