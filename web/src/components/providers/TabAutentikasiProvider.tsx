import React from 'react';
import {
  Server,
  CheckCircle2,
  Activity,
  Eye,
  EyeOff,
  Check,
  Shield,
  KeyRound,
  ArrowUpRight,
  ExternalLink,
  Lock,
  XCircle,
} from 'lucide-react';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { KNOWN_PROVIDERS, type KnownProviderPreset } from './ProviderIcons';
import type { PetunjukEkstraksi } from '../../utils/authExtractor';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

// Tab autentikasi API key vs OAuth (B-1904 R7 CreateProviderModal
// tahap 1): JSX dipindah utuh dari CreateProviderModal.tsx; state
// dan handler tetap di induk, diteruskan sebagai props eksplisit.
// Mode tab (authTab) satu sumber kebenaran dari induk — anak tidak
// menghitung ulang mode. Slot children menampung blok egress yang
// masih di induk (tahap 3) di dalam kartu yang sama.

export interface TabAutentikasiProviderProps {
  authTab: 'apikey' | 'oauth';
  setAuthTab: React.Dispatch<React.SetStateAction<'apikey' | 'oauth'>>;
  // Ronde 13 temuan 1: tab Google OAuth hanya aktif
  // untuk target Google aktual; target lain yang
  // menukar token Google dikonversi backend ke Gemini.
  bolehOAuthGoogle?: boolean;
  currentPreset: KnownProviderPreset | null;
  baseUrl: string;
  accountLabel: string;
  setAccountLabelEdit: React.Dispatch<React.SetStateAction<string | null>>;
  quickApiKey: string;
  setQuickApiKey: React.Dispatch<React.SetStateAction<string>>;
  showApiKey: boolean;
  setShowApiKey: React.Dispatch<React.SetStateAction<boolean>>;
  galatToken: boolean;
  // Ronde 10 temuan 11: placeholder "boleh kosong"
  // preset lokal hanya pembuatan penyedia; tambah
  // akun existing wajib kunci.
  kunciWajibTambahAkun?: boolean;
  // Ronde 11 temuan 12: kewajiban kunci mengikuti
  // perilaku submit — create_new boleh tanpa
  // kredensial (label opsional, tanpa required),
  // add_to_pool wajib.
  kunciWajib?: boolean;
  handleTestSocket: () => Promise<void>;
  // Review 6446646794: hasil dan pending uji socket terpisah —
  // tombol nonaktif dari pending, bukan dari objek hasil yang
  // terhapus saat base_url berubah selagi uji berjalan.
  socketPingStatus: { latency: number; ok: boolean } | null;
  socketTesting: boolean;
  authFallbackInput: string;
  handleFallbackInputChange: (val: string) => void;
  authExtractedToken: string;
  authExtractionHint: PetunjukEkstraksi | null;
  children?: React.ReactNode;
}

// Ronde 12 temuan 10: host loopback dinilai dari hostname
// URL terurai — tulisan localhost di query/path host
// remote bukan socket lokal.
const merupakanHostLoopback = (url: string): boolean => {
  try {
    const host = new URL(url.trim()).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      host === '0.0.0.0' ||
      /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
    );
  } catch {
    return false;
  }
};

export const TabAutentikasiProvider: React.FC<TabAutentikasiProviderProps> = ({
  authTab,
  setAuthTab,
  bolehOAuthGoogle = true,
  currentPreset,
  baseUrl,
  accountLabel,
  setAccountLabelEdit,
  quickApiKey,
  setQuickApiKey,
  showApiKey,
  setShowApiKey,
  galatToken,
  kunciWajibTambahAkun = false,
  kunciWajib = false,
  handleTestSocket,
  socketPingStatus,
  socketTesting,
  authFallbackInput,
  handleFallbackInputChange,
  authExtractedToken,
  authExtractionHint,
  children,
}) => {
  const { t } = useBahasa();
  // Ronde 12 temuan 5: panel Google OAuth hanya memakai
  // panduan preset OAuth Google (Antigravity); preset
  // console_token/local_socket lain tidak menyuruh
  // membuat API key konsol di panel yang submit-nya
  // oauthExchange. Petunjuk konsol tetap di panel API key
  // lewat apiKeyHelpKey.
  const panduanOAuth =
    currentPreset?.id === 'antigravity'
      ? currentPreset
      : KNOWN_PROVIDERS.find((preset) => preset.id === 'antigravity');
  // Ronde 12 temuan 10: satu keputusan socket lokal untuk
  // banner + kewajiban kunci — penyedia kustom loopback
  // tambah akun sama wajibnya dengan preset lokal.
  const socketLokal =
    currentPreset?.authLoginType === 'local_socket' ||
    merupakanHostLoopback(baseUrl);
  const wajibLokal = kunciWajibTambahAkun && socketLokal;
  return (
    <>
    {/* TAB AUTENTIKASI: API KEY VS GOOGLE OAUTH */}
    <div className="rounded-xl border border-border bg-bg-surface-2/60 p-3 sm:p-5 space-y-3">
      <div role="tablist" aria-label={t('penyedia.metodeAutentikasi')} className="flex border-b border-border/80 gap-2 pb-2 text-xs">
        <button
          type="button"
          role="tab"
          id="auth-tab-apikey"
          aria-selected={authTab === 'apikey'}
          aria-controls="auth-tabpanel-apikey"
          onClick={() => setAuthTab('apikey')}
          className={`py-1 font-medium transition-colors flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2 rounded-t cursor-pointer ${
            authTab === 'apikey'
              ? 'border-b-2 border-accent text-accent-text font-bold bg-accent/5'
              : 'text-text-muted hover:text-white'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
          {t('penyedia.kunciApiToken')}
        </button>
        <button
          type="button"
          role="tab"
          id="auth-tab-oauth"
          aria-selected={authTab === 'oauth'}
          aria-controls="auth-tabpanel-oauth"
          disabled={!bolehOAuthGoogle}
          aria-describedby={!bolehOAuthGoogle ? 'oauth-google-tidak-didukung' : undefined}
          onClick={() => setAuthTab('oauth')}
          className={`py-1 font-medium transition-colors flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2 rounded-t cursor-pointer ${
            !bolehOAuthGoogle
              ? 'text-text-muted opacity-50 cursor-not-allowed'
              : authTab === 'oauth'
                ? 'border-b-2 border-accent text-accent-text font-bold bg-accent/5'
                : 'text-text-muted hover:text-white'
          }`}
        >
          <Shield className="w-3.5 h-3.5" aria-hidden="true" />
          {t('penyedia.tabOauthGoogle')}
        </button>
      </div>

      {!bolehOAuthGoogle && (
        <p id="oauth-google-tidak-didukung" className="text-label text-text-muted">
          {t('penyedia.oauthGoogleTidakDidukung')}
        </p>
      )}

      {/* TAB 1: API KEY */}
      {authTab === 'apikey' && (
        <div id="auth-tabpanel-apikey" role="tabpanel" aria-labelledby="auth-tab-apikey" className="space-y-3 pt-1">
          <div>
            {/* B-1024: penanda wajib semu dicabut — kedua jalur
                simpan modal ini mengganti label kosong dengan nama
                bawaan, jadi '*' dan required dibuang dan bawaannya
                dinyatakan di teks bantu. */}
            <label className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-account-label">
              {t('penyedia.namaAkunLabel')}
            </label>
            <input
              id="provider-account-label"
              type="text"
              placeholder={
                currentPreset?.accountLabelPlaceholderKey ? t(currentPreset.accountLabelPlaceholderKey) : t('penyedia.placeholderAkunKantor')
              }
              value={accountLabel}
              onChange={(e) => setAccountLabelEdit(e.target.value)}
              className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-nav text-text-primary text-xs focus:outline-none focus:border-accent"
            />
            <p className="text-label text-text-muted mt-1">
              {t('penyedia.petunjukLabelAkun')}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="quick-api-key" className="block text-label font-medium uppercase tracking-wider text-text-muted">
                {t(kunciWajib ? 'penyedia.kunciRahasiaApi' : 'penyedia.kunciApiOpsional')}
              </label>
              {currentPreset?.apiKeyHelpKey && (
                <span className="text-label text-accent-text font-mono flex items-center gap-1">
                  <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                  {t(currentPreset.apiKeyHelpKey)}
                </span>
              )}
            </div>

            <div className="relative">
              <input
                id="quick-api-key"
                type={showApiKey ? 'text' : 'password'}
                required={kunciWajib}
                autoComplete="off"
                placeholder={!wajibLokal && currentPreset?.apiKeyPlaceholderKey ? t(currentPreset.apiKeyPlaceholderKey) : t('penyedia.placeholderKunciRahasia')}
                value={quickApiKey}
                onChange={(e) => setQuickApiKey(e.target.value)}
                aria-invalid={galatToken ? true : undefined}
                aria-describedby={galatToken ? 'quick-api-key-galat' : undefined}
                // B-1862 (keluarga B-1781): pr-14 ponsel menampung tombol
                // mata 44px + right-3 = 56px; desktop kembali pr-10
                // (tombol 28px + right-3 = 40px). Sebelumnya pr-10
                // semua lebar — ikon 16px ponsel menutupi 2px tepi
                // kanan teks.
                className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                aria-pressed={showApiKey}
                aria-label={showApiKey ? t('penyedia.sembunyikanKunciApi') : t('penyedia.tampilkanKunciApi')}
                // B-1862: samakan ke pola keluarga B-1833 (44px ponsel /
                // 28px desktop); sebelumnya 36px semua lebar.
                className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-white cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 flex items-center justify-center"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
            {galatToken && (
              <GalatField id="quick-api-key-galat" className="text-label text-status-error">
                {t('penyedia.tokenWajib')}
              </GalatField>
            )}
            {wajibLokal && (
              <p className="text-label text-text-muted">
                {t('penyedia.kunciWajibTambahAkun')}
              </p>
            )}
            <p className="text-label text-text-muted flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-accent-text flex-shrink-0" aria-hidden="true" />
              {t('penyedia.enkripsiAmplop')}
            </p>
          </div>

          {/* Local Socket Zero-Config Hint */}
          {socketLokal && (
            <div className="pt-2 border-t border-border/50 space-y-2">
              <div className="flex items-center gap-2 text-text-primary font-semibold text-xs">
                <Server className="w-4 h-4 text-accent-text" aria-hidden="true" />
                <span>{t('penyedia.socketLokalJudul')}</span>
              </div>
              <p className="text-label text-text-muted">
                {wajibLokal
                  ? t('penyedia.petunjukSocketLokalTambahAkun')
                  : currentPreset?.authLoginType === 'local_socket' &&
                      currentPreset.authInstructionsKey
                    ? t(currentPreset.authInstructionsKey)
                    : t('penyedia.petunjukSocketLokal')}
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleTestSocket}
                  isLoading={socketTesting}
                  icon={<Activity className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />}
                  className="min-h-[44px] sm:min-h-[38px] text-xs"
                  aria-label={t('penyedia.ujiSocketAria')}
                >
                  {t('penyedia.ujiResponsSocket', { url: baseUrl })}
                </Button>
                {socketPingStatus && (
                  // B-1001: hasil uji socket tiba asinkron dan
                  // handleTestSocket tidak memakai toast — wadah
                  // hasil adalah live region sopan (role="status"
                  // + aria-live="polite", pola B-968) agar hasil
                  // terumumkan ke teknologi bantu.
                  <span
                    role="status"
                    aria-live="polite"
                    className={`text-xs font-mono font-semibold flex items-center gap-1 ${
                      socketPingStatus.ok ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {socketPingStatus.ok ? <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> : <XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                    {socketPingStatus.ok
                      ? t('penyedia.tersambungMs', { latensi: socketPingStatus.latency })
                      : t('penyedia.gagalTersambungSocket')}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: GOOGLE OAUTH */}
      {authTab === 'oauth' && (
        <div id="auth-tabpanel-oauth" role="tabpanel" aria-labelledby="auth-tab-oauth" className="space-y-3 pt-1">
          <div className="p-2.5 rounded-lg bg-accent/10 border border-accent/20 text-xs text-text-secondary flex items-start gap-2">
            <Shield className="w-4 h-4 text-accent-text shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <span className="font-semibold text-text-primary block">{t('penyedia.oauthMultiAkun')}</span>
              <span className="text-label text-text-muted">
                {t('penyedia.oauthMultiAkunDeskripsi')}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-text-secondary">
              <span className="w-5 h-5 rounded-full bg-accent/20 text-accent-text font-bold flex items-center justify-center flex-shrink-0 text-label">
                1
              </span>
              <div>
                <p className="font-semibold text-text-primary">{t('penyedia.bukaOtorisasiGoogle')}</p>
                <p className="text-label text-text-muted mt-0.5">
                  {panduanOAuth?.authInstructionsKey
                    ? t(panduanOAuth.authInstructionsKey)
                    : t('penyedia.petunjukOtorisasiGoogle')}
                </p>
                <a
                  href={
                    panduanOAuth?.authLoginUrl ||
                    'https://accounts.google.com/o/oauth2/v2/auth?client_id=1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com&redirect_uri=http://localhost:4567&response_type=code&scope=https://www.googleapis.com/auth/cloud-platform%20https://www.googleapis.com/auth/userinfo.email%20https://www.googleapis.com/auth/userinfo.profile%20openid&access_type=offline&prompt=consent'
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 mt-2 px-3 py-2 rounded-lg bg-accent text-white font-semibold text-xs hover:opacity-90 transition-opacity min-h-[44px] sm:min-h-[38px]"
                  aria-label={t('penyedia.masukGoogleAria')}
                >
                  <span>{panduanOAuth?.authLoginLabelKey ? t(panduanOAuth.authLoginLabelKey) : t('penyedia.masukGoogle')}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>

            <div className="flex items-start gap-2.5 text-xs text-text-secondary pt-2 border-t border-border/50">
              <span className="w-5 h-5 rounded-full bg-accent/20 text-accent-text font-bold flex items-center justify-center flex-shrink-0 text-label">
                2
              </span>
              <div className="flex-1 space-y-1.5">
                <label className="block text-label font-medium uppercase tracking-wider text-text-muted" htmlFor="oauth-fallback-input">
                  {t('penyedia.salinUrlRedirectLabel')}
                  {kunciWajib ? ' *' : ''}
                </label>
                <textarea
                  id="oauth-fallback-input"
                  rows={2}
                  required={kunciWajib}
                  value={authFallbackInput}
                  onChange={(e) => handleFallbackInputChange(e.target.value)}
                  aria-invalid={galatToken ? true : undefined}
                  aria-describedby={galatToken ? 'oauth-fallback-input-galat' : undefined}
                  placeholder={t('penyedia.placeholderRedirectKode')}
                  className="w-full px-3 py-2 bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs focus:border-accent focus:outline-none"
                />
                {galatToken && (
                  <GalatField id="oauth-fallback-input-galat" className="text-label text-status-error">
                    {t('penyedia.tokenWajib')}
                  </GalatField>
                )}
                {authExtractedToken && (
                  <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-label font-mono text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
                    <span>
                      {t('penyedia.kodeOtorisasiTerdeteksi', { petunjuk: authExtractionHint ? ('kunci' in authExtractionHint ? t(authExtractionHint.kunci, authExtractionHint.nilai) : authExtractionHint.mentah) : '' })}{' '}
                      <strong className="text-text-primary">
                        {authExtractedToken.length > 25
                          ? `${authExtractedToken.slice(0, 12)}...${authExtractedToken.slice(-6)}`
                          : authExtractedToken}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {children}
    </div>
    </>
  );
};
