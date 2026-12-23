import React from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { api as apiClient } from '../../api/client';
import type { Provider, Credential, EgressPool, ProviderModel, OAuthSession } from '../../types';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { Tooltip } from '../common/Tooltip';
import { QueryError } from '../common/QueryError';
import {
  Sliders,
  KeyRound,
  Bot,
} from 'lucide-react';
import { ProviderBrandIcon } from './ProviderIcons';
import { ModelsTab } from './ModelsTab';
import { CredentialsTab, type CredentialsTabProps } from './CredentialsTab';
import { SettingsTab } from './SettingsTab';
import type { FieldProviderTermutasi, KeadaanKuotaSesi, ModelTestResult, MuatKuotaBerjalan } from './types';
import type { KeadaanMuat } from '../../lib/keadaanMuat';
import { labelKesehatan } from '../../lib/labelStatus';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { segarkanRingkasanPool } from '../../lib/useDataProviders';

export interface DrawerProviderProps {
  isDrawerOpen: boolean;
  selectedProvider: Provider | null;
  tutupDrawerBerpenjaga: () => void;
  probingIds: ReadonlySet<string>;
  handleProbe: (prov: Provider) => Promise<void>;
  isManualProvider: boolean;
  teksJumlahModel: string;
  teksJumlahKredensial: string;
  providerDetailsError: string | null;
  loadProviderDetails: (providerId: string) => Promise<void>;
  isPoolsError: boolean;
  poolsData: EgressPool[] | undefined;
  drawerTab: 'models' | 'credentials' | 'settings';
  pindahTabBerpenjaga: (tab: 'models' | 'credentials' | 'settings') => void;
  models: ProviderModel[];
  syncingIds: ReadonlySet<string>;
  testingModelIds: ReadonlySet<string>;
  modelTestResults: Record<string, ModelTestResult>;
  // Sapuan review 6444390123: kuota sesi milik halaman (awet
  // lintas tutup laci/pindah tab), diteruskan ke CredentialsTab.
  kuotaPerSesi: Record<string, KeadaanKuotaSesi>;
  setKuotaPerSesi: React.Dispatch<
    React.SetStateAction<Record<string, KeadaanKuotaSesi>>
  >;
  // Review 6446646794: generasi kuota milik halaman, diteruskan
  // ke CredentialsTab agar semua instance tab berbagi generasi.
  generasiKuotaRef: React.RefObject<Map<string, number>>;
  // Review 6451829319: epoch reload rincian per provider milik
  // halaman — muat kuota yang dimulai sebelum reload rincian
  // providernya dibuang penyelesaiannya di CredentialsTab.
  epochReloadKuotaRef: React.RefObject<Map<string, number>>;
  // Review 6453040817: registri muat kuota berjalan milik
  // halaman — muat epoch baru menahan fetch sampai muat lama
  // selesai agar tidak meminjam hasil pra-reload dedup backend.
  kuotaBerjalanRef: React.RefObject<Map<string, MuatKuotaBerjalan>>;
  handleSyncModels: (prov: Provider) => Promise<void>;
  handleTestModel: (modelMapping: ProviderModel) => Promise<void>;
  handleDeleteModel: (modelMapping: ProviderModel) => Promise<void>;
  deletingModelIds: ReadonlySet<string>;
  setIsAddModelModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  copyWithFeedback: (text: string, successMessage: string, onSuccess?: () => void) => Promise<void>;
  keadaanRincian: KeadaanMuat;
  // Review 6450553323: rincian masih dimuat (termasuk fase sesi
  // OAuth sesudah model tampil) — diteruskan ke ModelsTab untuk
  // menahan tombol uji model. keadaanRincian tidak cukup: ia
  // membaca 'ada' begitu rincian milik provider terpilih.
  providerDetailsLoading: boolean;
  oauthSessionsError: string | null;
  credentials: Credential[];
  oauthSessions: OAuthSession[];
  egressPools: EgressPool[];
  handleToggleKey: (cred: Credential) => Promise<void>;
  handleDeleteKey: (cred: Credential) => Promise<void>;
  queryClient: QueryClient;
  setKredensialKotor: React.Dispatch<React.SetStateAction<boolean>>;
  togglingKeyIds: ReadonlySet<string>;
  deletingCredentialIds: ReadonlySet<string>;
  toast: CredentialsTabProps['toast'];
  confirmModal: CredentialsTabProps['confirmModal'];
  api: typeof apiClient;
  setSelectedProvider: React.Dispatch<React.SetStateAction<Provider | null>>;
  loadData: () => Promise<void>;
  selectingProxyPresetId: string | null;
  handleSelectProxyPreset: (poolId: string | null, poolName: string) => Promise<void>;
  handleDeleteProvider: (prov: Provider) => Promise<void>;
  deletingProviderIds: ReadonlySet<string>;
  setSettingsKotor: React.Dispatch<React.SetStateAction<boolean>>;
  // Review 6445528173: mutasi pool kredensial menginvalidasi
  // hasil uji model provider pemrakarsa di halaman.
  onKonfigurasiProviderBerubah: (providerId: string) => void;
  // Sapuan review 6446646794: mutasi sidik konfigurasi dari tab
  // (SettingsTab/strategi) dicatat halaman segera sesudah API
  // berhasil, sebelum muat ulang. Review 6447791558: kontraknya
  // ID + hanya field termutasi, digabung halaman ke state
  // terbaru — snapshot objek lama tidak pernah menimpa field
  // lain yang berubah bersamaan.
  onSidikKonfigurasiBerubah: (
    providerId: string,
    field: FieldProviderTermutasi,
  ) => void;
  // Review Blacksmith ronde 2 temuan 1: segarkan daftar
  // penyedia saja sesudah penolakan no_changes di
  // SettingsTab (pola refetchProviders halaman).
  refetchProviders: () => Promise<unknown>;
}

// B-1904 R7 Providers tahap 2: cangkang drawer konfigurasi + header +
// navigasi tab dipindah utuh dari pages/Providers.tsx (asal baris
// 893-1207 pada 6f12ef9; isi tab tetap ModelsTab/CredentialsTab/
// SettingsTab lama). State, handler, dan penjaga tutup/pindah tab
// tetap di induk; komponen ini murni tampilan dengan keadaan tab
// sebagai props, nol perubahan perilaku. AddModelModal dan modal
// buat provider tetap di induk.
export const DrawerProvider: React.FC<DrawerProviderProps> = ({
  isDrawerOpen,
  selectedProvider,
  tutupDrawerBerpenjaga,
  probingIds,
  handleProbe,
  isManualProvider,
  teksJumlahModel,
  teksJumlahKredensial,
  providerDetailsError,
  loadProviderDetails,
  isPoolsError,
  poolsData,
  drawerTab,
  pindahTabBerpenjaga,
  models,
  syncingIds,
  testingModelIds,
  modelTestResults,
  kuotaPerSesi,
  setKuotaPerSesi,
  generasiKuotaRef,
  epochReloadKuotaRef,
  kuotaBerjalanRef,
  handleSyncModels,
  handleTestModel,
  handleDeleteModel,
  deletingModelIds,
  setIsAddModelModalOpen,
  copyWithFeedback,
  keadaanRincian,
  providerDetailsLoading,
  oauthSessionsError,
  credentials,
  oauthSessions,
  egressPools,
  handleToggleKey,
  handleDeleteKey,
  queryClient,
  setKredensialKotor,
  togglingKeyIds,
  deletingCredentialIds,
  toast,
  confirmModal,
  api,
  setSelectedProvider,
  loadData,
  selectingProxyPresetId,
  handleSelectProxyPreset,
  handleDeleteProvider,
  deletingProviderIds,
  setSettingsKotor,
  onKonfigurasiProviderBerubah,
  onSidikKonfigurasiBerubah,
  refetchProviders,
}) => {
  const { t } = useBahasa();

  return (
    <>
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
                disabled={selectedProvider != null && probingIds.has(selectedProvider.id)}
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
                  <span className="px-1.5 py-0.5 text-label font-mono rounded bg-bg-surface-1 text-text-secondary border border-border flex-shrink-0">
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
                <span className="text-label font-mono text-text-muted block truncate font-normal" title={selectedProvider?.kind}>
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
                    className={`px-2 py-0.5 rounded-full text-label font-bold border flex items-center gap-1.5 flex-shrink-0 ${s.kelas}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${s.titik}`} />
                    <span>{s.teks}</span>
                  </span>
                );
              })()}
              <span className="text-label text-text-muted font-mono">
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
                className={`flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-1 min-h-[44px] sm:min-h-[38px] rounded-lg text-label sm:text-xs font-semibold transition-all cursor-pointer ${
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
                  className={`px-1.5 py-0.5 rounded-full text-label font-mono flex-shrink-0 ${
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
                className={`flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-1 min-h-[44px] sm:min-h-[38px] rounded-lg text-label sm:text-xs font-semibold transition-all cursor-pointer ${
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
                  className={`px-1.5 py-0.5 rounded-full text-label font-mono flex-shrink-0 ${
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
                className={`flex items-center justify-center gap-1 sm:gap-1.5 py-1.5 sm:py-2 px-1 min-h-[44px] sm:min-h-[38px] rounded-lg text-label sm:text-xs font-semibold transition-all cursor-pointer ${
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
                  syncingIds={syncingIds}
                  testingModelIds={testingModelIds}
                  modelTestResults={modelTestResults}
                  handleSyncModels={handleSyncModels}
                  handleTestModel={handleTestModel}
                  handleDeleteModel={handleDeleteModel}
                  deletingModelIds={deletingModelIds}
                  deletingProviderIds={deletingProviderIds}
                  onOpenAddModelModal={() => setIsAddModelModalOpen(true)}
                  copyWithFeedback={copyWithFeedback}
                  gagalMuat={keadaanRincian === 'gagal' || keadaanRincian === 'memuat'}
                  memuat={keadaanRincian === 'memuat'}
                  ujiDitahan={providerDetailsLoading}
                  galatSesiOauth={oauthSessionsError != null}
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
                  onMutasiKredensial={(providerId, idTerhapus) => {
                    // ID pemrakarsa diteruskan tab: penyelesaian
                    // mutasi A sesudah B dibuka menginvalidasi
                    // hasil uji A, bukan B.
                    onKonfigurasiProviderBerubah(providerId);
                    // Ronde 2 temuan 5: ringkasan agregat
                    // cancel+invalidate, bukan invalidasi biasa.
                    return segarkanRingkasanPool(queryClient, idTerhapus);
                  }}
                  onKotorChange={setKredensialKotor}
                  togglingKeyIds={togglingKeyIds}
                  deletingKeyIds={deletingCredentialIds}
                  deletingProviderIds={deletingProviderIds}
                  loadProviderDetails={loadProviderDetails}
                  toast={toast}
                  confirmModal={confirmModal}
                  api={api}
                  copyWithFeedback={copyWithFeedback}
                  kuotaPerSesi={kuotaPerSesi}
                  setKuotaPerSesi={setKuotaPerSesi}
                  generasiKuotaRef={generasiKuotaRef}
                  epochReloadKuotaRef={epochReloadKuotaRef}
                  kuotaBerjalanRef={kuotaBerjalanRef}
                  onSidikKonfigurasiBerubah={onSidikKonfigurasiBerubah}
                  onUpdateProvider={(providerId, field) => {
                    // Sapuan review 6444390123 + 6447791558:
                    // penyelesaian ubah strategi provider A yang
                    // tiba sesudah operator membuka B tidak boleh
                    // menimpa seleksi B, dan field termutasi
                    // digabung ke objek terpilih terbaru — bukan
                    // snapshot A yang menimpa field lain yang
                    // berubah bersamaan.
                    setSelectedProvider((prev) =>
                      prev?.id === providerId ? { ...prev, ...field } : prev,
                    );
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
                  deletingProviderIds={deletingProviderIds}
                  loadData={loadData}
                  toast={toast}
                  api={api}
                  onKotorChange={setSettingsKotor}
                  refetchProviders={refetchProviders}
                  onSidikKonfigurasiBerubah={onSidikKonfigurasiBerubah}
                  onGalatMutasiKonfigurasi={(providerId) => {
                    // Sapuan review 6447791558: simpan yang gagal
                    // bisa saja terapan di server — invalidasi
                    // hasil uji provider itu + muat ulang membaca
                    // konfigurasi sebenarnya.
                    onKonfigurasiProviderBerubah(providerId);
                    void loadData();
                  }}
                />
              </div>
            )}
          </div>
        )}
      </Drawer>
    </>
  );
};
