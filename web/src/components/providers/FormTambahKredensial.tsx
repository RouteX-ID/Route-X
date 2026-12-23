import React, { useRef } from 'react';
import type { EgressPool } from '../../types';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import {
  RefreshCw,
  Globe,
  Eye,
  EyeOff,
  Check,
  Shield,
  KeyRound,
  ArrowUpRight,
  ExternalLink,
  Lock,
} from 'lucide-react';
import {
  KNOWN_PROVIDERS,
  type KnownProviderPreset,
} from './ProviderIcons';
import type { PetunjukEkstraksi } from '../../utils/authExtractor';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useIdsPoolSedangDihapus } from '../../lib/pendingOperasiModul';

// B-1904 R7 CredentialsTab tahap 1: form tambah kredensial inline
// diekstrak dari CredentialsTab.tsx — isi JSX pindah utuh, handler,
// state, dan potret kotor tetap milik induk, diteruskan sebagai
// props eksplisit dengan nama yang sama seperti closure asalnya.
export interface FormTambahKredensialProps {
  isAntigravity: boolean;
  modeOAuth?: boolean;
  isCustomProvider: boolean;
  inlineAuthTab: 'apikey' | 'authlogin';
  setInlineAuthTab: React.Dispatch<React.SetStateAction<'apikey' | 'authlogin'>>;
  handleCreateKey: (e: React.FormEvent<HTMLFormElement>) => Promise<void>;
  labelTampil: string;
  setLabelEdit: React.Dispatch<React.SetStateAction<string | null>>;
  matchedPreset: KnownProviderPreset | null;
  showNewKeySecret: boolean;
  setShowNewKeySecret: React.Dispatch<React.SetStateAction<boolean>>;
  newKeyForm: { api_key: string };
  setNewKeyForm: React.Dispatch<React.SetStateAction<{ api_key: string }>>;
  galatSecret: boolean;
  authFallbackInput: string;
  handleInlineFallbackChange: (val: string) => void;
  authExtractedToken: string;
  authExtractionHint: PetunjukEkstraksi | null;
  poolsTerkunci: boolean;
  inlineEgressPoolId: string;
  setInlineEgressPoolId: React.Dispatch<React.SetStateAction<string>>;
  egressPools: EgressPool[];
  resetInlineForm: () => void;
  isSavingKey: boolean;
  // Ronde 8 temuan 10: POST tambah kredensial penyedia
  // ini dari pintu lain masih berjalan — submit ditahan
  // registry dedup; tombol nonaktif + alasannya tampil,
  // draf form ini tetap bisa disunting (fieldset hanya
  // beku selama simpan form ini sendiri).
  submitTertahan?: boolean;
  // Ronde 11 temuan 3+5: alasan submit tertahan tampil
  // di form (metode berubah / pool yatim / pool sedang
  // dihapus); pemilih pool tetap aktif untuk koreksi
  // selama sumbernya tidak terkunci.
  metodeBerubah?: boolean;
  portalOAuthTidakDidukung?: boolean;
  poolInlineYatim?: boolean;
  poolInlineDihapus?: boolean;
}

export const FormTambahKredensial: React.FC<FormTambahKredensialProps> = ({
  isAntigravity,
  modeOAuth = false,
  isCustomProvider,
  inlineAuthTab,
  setInlineAuthTab,
  handleCreateKey,
  labelTampil,
  setLabelEdit,
  matchedPreset,
  showNewKeySecret,
  setShowNewKeySecret,
  newKeyForm,
  setNewKeyForm,
  galatSecret,
  authFallbackInput,
  handleInlineFallbackChange,
  authExtractedToken,
  authExtractionHint,
  poolsTerkunci,
  inlineEgressPoolId,
  setInlineEgressPoolId,
  egressPools,
  resetInlineForm,
  isSavingKey,
  submitTertahan = false,
  metodeBerubah = false,
  portalOAuthTidakDidukung = false,
  poolInlineYatim = false,
  poolInlineDihapus = false,
}) => {
  const { t } = useBahasa();
  const idsPoolSedangDihapus = useIdsPoolSedangDihapus();
  // Audit tahap 3: pola APG tablist — roving tabIndex + panah
  // kiri/kanan/Home/End memindah fokus sekaligus seleksi
  // (aktivasi otomatis, panel berganti mengikuti fokus).
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  // Ronde 16 temuan 6: identitas target, metode draf,
  // dan kontrol yang terlihat adalah tiga hal berbeda.
  // Gemini OAuth tetap punya tablist; draf yang metodenya
  // berubah di tengah jalan mempertahankan kontrol asalnya
  // sampai dibuka ulang.
  const targetAntigravityOAuth = isAntigravity && modeOAuth;
  const tampilTablist =
    !isCustomProvider &&
    !isAntigravity &&
    !metodeBerubah &&
    !portalOAuthTidakDidukung;
  const panduanAuth = modeOAuth
    ? (KNOWN_PROVIDERS.find((preset) => preset.id === 'antigravity') ??
      matchedPreset)
    : matchedPreset;
  const TAB_AUTH = ['apikey', 'authlogin'] as const;
  const onTabKeyDown = (e: React.KeyboardEvent, indeks: number) => {
    let tujuan: number | null = null;
    if (e.key === 'ArrowRight') tujuan = (indeks + 1) % TAB_AUTH.length;
    else if (e.key === 'ArrowLeft') tujuan = (indeks - 1 + TAB_AUTH.length) % TAB_AUTH.length;
    else if (e.key === 'Home') tujuan = 0;
    else if (e.key === 'End') tujuan = TAB_AUTH.length - 1;
    if (tujuan === null) return;
    e.preventDefault();
    setInlineAuthTab(TAB_AUTH[tujuan]);
    tabRefs.current[tujuan]?.focus();
  };
  return (
    <div className="p-3 sm:p-5 rounded-xl border border-accent/40 bg-accent/5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">
          {targetAntigravityOAuth ? t('penyedia.hubungkanAntigravityTambahan') : t('penyedia.tambahKredensialBaru')}
        </span>
      </div>

      {/* Mode Switcher Tabs: Hanya untuk Provider Resmi NON-Antigravity */}
      {tampilTablist && (
        <div role="tablist" aria-label={t('penyedia.metodeAutentikasiKredensial')} className="flex border-b border-border/60 gap-3 text-xs">
          {/* B-1878 (supersesi sadar B-952): sub-tab ini tab sejati
              (panel berganti), jadi pola tablist baku repo —
              role=tab + aria-selected + tabpanel terhubung —
              menggantikan aria-pressed keputusan B-952. */}
          <button
            type="button"
            role="tab" id="cred-tab-apikey" aria-controls="cred-tabpanel-apikey" aria-selected={inlineAuthTab === 'apikey'}
            ref={(el) => { tabRefs.current[0] = el; }}
            tabIndex={inlineAuthTab === 'apikey' ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 0)}
            disabled={isSavingKey}
            onClick={() => setInlineAuthTab('apikey')}
            // B-1727 (ronde 1 Neon, UI #4): sub-tab desktop 30px,
            // bukan 28px (tab lokal di dalam drawer ≥ 30px).
            className={`min-h-[44px] sm:pointer-fine:min-h-[30px] font-medium transition-colors flex items-center gap-1 ${
              inlineAuthTab === 'apikey'
                ? 'border-b-2 border-accent text-accent-text font-semibold'
                : 'text-text-muted hover:text-white'
            }`}
          >
            <KeyRound className="w-3 h-3 shrink-0" /> {t('penyedia.masukkanKunciManual')}
          </button>
          <button
            type="button"
            role="tab" id="cred-tab-authlogin" aria-controls="cred-tabpanel-authlogin" aria-selected={inlineAuthTab === 'authlogin'}
            ref={(el) => { tabRefs.current[1] = el; }}
            tabIndex={inlineAuthTab === 'authlogin' ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 1)}
            disabled={isSavingKey}
            onClick={() => setInlineAuthTab('authlogin')}
            // B-1727 (ronde 1 Neon, UI #4): sama seperti sub-tab di
            // atas — lantai desktop 30px.
            className={`min-h-[44px] sm:pointer-fine:min-h-[30px] font-medium transition-colors flex items-center gap-1 ${
              inlineAuthTab === 'authlogin'
                ? 'border-b-2 border-accent text-accent-text font-semibold'
                : 'text-text-muted hover:text-white'
            }`}
          >
            <ArrowUpRight className="w-3 h-3 shrink-0" /> {t('penyedia.masukOauthRedirect')}
          </button>
        </div>
      )}

      {portalOAuthTidakDidukung && (
        <p role="alert" className="text-label text-status-error">
          {t('penyedia.oauthGoogleDitolak')}
        </p>
      )}

      {/* Banner Khusus Google Antigravity */}
      {targetAntigravityOAuth && (
        <div className="p-2.5 rounded-lg bg-accent/10 border border-accent/20 text-xs text-text-secondary flex items-start gap-2">
          <Shield className="w-4 h-4 text-accent-text shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-text-primary block">{t('penyedia.mesinPertukaranToken')}</span>
            <span className="text-label text-text-muted">
              {t('penyedia.mesinPertukaranDeskripsi')}
            </span>
          </div>
        </div>
      )}

      <form
        noValidate
        onSubmit={handleCreateKey}
        {...(tampilTablist
          ? {
              role: 'tabpanel' as const,
              id: `cred-tabpanel-${inlineAuthTab}`,
              'aria-labelledby': `cred-tab-${inlineAuthTab}`,
            }
          : {})}
        className="text-xs"
      >
        {/* Ronde 7 temuan 7 (sapuan): kontrol pembentuk
            payload beku selama simpan sesi form ini;
            Batal di luar fieldset tetap bisa membuka
            draf berikutnya. */}
        <fieldset disabled={isSavingKey} className="min-w-0 border-0 p-0 m-0 space-y-2.5">
        {!modeOAuth && (
          <div>
            {/* B-1024: penanda wajib semu dicabut — label memang
                opsional-oleh-perilaku (handler mengganti kosong
                dengan nama bawaan), jadi '*' dan required dibuang
                dan bawaannya dinyatakan di teks bantu. */}
            <label htmlFor="cred-label" className="block text-label font-medium text-text-secondary mb-1">{t('penyedia.labelKredensial')}</label>
            <input
              id="cred-label"
              type="text"
              placeholder={t('penyedia.placeholderKunciUtama')}
              value={labelTampil}
              onChange={(e) => setLabelEdit(e.target.value)}
              // B-1727 (ronde 1 Neon, UI #4): lantai formulir
              // desktop 38px, bukan sm:min-h-0 (terukur 30px).
              className="w-full px-2.5 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[38px] bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs placeholder:text-text-muted outline-none focus:border-accent"
            />
            <p className="text-label text-text-muted mt-1">
              {t('penyedia.bolehKosongBawaan')}
            </p>
          </div>
        )}

        {inlineAuthTab === 'apikey' ? (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="cred-secret" className="text-label font-medium text-text-secondary">{t('penyedia.kunciRahasiaApi')}</label>
              {matchedPreset?.apiKeyHelpKey && (
                <span className="text-label text-accent-text font-mono">{t(matchedPreset.apiKeyHelpKey)}</span>
              )}
            </div>
            <div className="relative">
              <input
                id="cred-secret"
                type={showNewKeySecret ? 'text' : 'password'}
                required
                autoComplete="off"
                placeholder={
                  // Ronde 11 temuan 12: form inline selalu
                  // menambah kredensial (wajib) — placeholder
                  // preset lokal "bisa dikosongkan" tidak
                  // dipakai di pintu ini.
                  matchedPreset?.authLoginType === 'local_socket'
                    ? t('penyedia.placeholderSecretKey')
                    : matchedPreset?.apiKeyPlaceholderKey
                      ? t(matchedPreset.apiKeyPlaceholderKey)
                      : t('penyedia.placeholderSecretKey')
                }
                value={newKeyForm.api_key}
                onChange={(e) => setNewKeyForm({ ...newKeyForm, api_key: e.target.value })}
                aria-invalid={galatSecret ? true : undefined}
                aria-describedby={galatSecret ? 'cred-secret-galat' : undefined}
                // B-1727 (ronde 1 Neon, UI #4): sama seperti
                // #cred-label di atas — lantai desktop 38px.
                // Ronde 1 Neon PR #83: pr-12 ponsel agar hitbox
                // tombol mata (44px + right-1 = 48px) tidak menimpa
                // area teks; desktop pointer-fine tetap pr-9 (tombol 28px +
                // right-1 = 32px ≤ 36px).
                className="w-full px-2.5 py-1.5 pr-12 sm:pointer-fine:pr-9 min-h-[44px] sm:pointer-fine:min-h-[38px] bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs placeholder:text-text-muted outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => setShowNewKeySecret(!showNewKeySecret)}
                aria-pressed={showNewKeySecret}
                aria-label={showNewKeySecret ? t('penyedia.sembunyikanKunciApi') : t('penyedia.tampilkanKunciApi')}
                // B-1862: samakan ke pola keluarga B-1833 (44px ponsel /
                // 28px desktop). Input pr-12 ponsel: hitbox tombol
                // (44px + right-1 = 48px) pas dengan padding, teks
                // tidak masuk ke bawah tombol; desktop pointer-fine pr-9 cukup
                // (tombol 28px + right-1 = 32px ≤ 36px).
                className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 rounded-md text-text-muted hover:text-white cursor-pointer"
              >
                {showNewKeySecret ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
              </button>
            </div>
            {galatSecret && (
              <GalatField id="cred-secret-galat" className="text-label text-status-error mt-1">
                {t('penyedia.secretWajib')}
              </GalatField>
            )}
          </div>
        ) : (
          <div className="space-y-2 pt-0.5">
            {panduanAuth?.authLoginUrl && (
              <div className="flex items-center justify-between p-2 rounded-lg bg-bg-surface/80 border border-border/60">
                <span className="text-label text-text-secondary truncate">{panduanAuth.authLoginLabelKey ? t(panduanAuth.authLoginLabelKey) : t('penyedia.bukaHalamanMasuk')}</span>
                <a
                  href={panduanAuth.authLoginUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2.5 py-1 min-h-[44px] sm:pointer-fine:min-h-[28px] rounded bg-accent text-white font-semibold text-label flex items-center gap-1 hover:opacity-90 flex-shrink-0"
                >
                  {t('penyedia.bukaPortal')} <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
            <p className="text-label text-text-muted">
              {panduanAuth?.authInstructionsKey ? t(panduanAuth.authInstructionsKey) : t('penyedia.petunjukRedirectBawaan')}
            </p>
            <div>
              <textarea
                rows={2}
                required
                aria-label={t('penyedia.salinRedirectAria')}
                placeholder={t('penyedia.placeholderRedirectKodePendek')}
                value={authFallbackInput}
                onChange={(e) => handleInlineFallbackChange(e.target.value)}
                aria-invalid={galatSecret ? true : undefined}
                aria-describedby={galatSecret ? 'cred-secret-galat' : undefined}
                className="w-full px-2.5 py-1.5 bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs placeholder:text-text-muted outline-none focus:border-accent"
              />
              {galatSecret && (
                <GalatField id="cred-secret-galat" className="text-label text-status-error mt-1">
                  {t('penyedia.secretWajib')}
                </GalatField>
              )}
              {authExtractedToken && (
                <div className="mt-1.5 p-1.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-label font-mono text-emerald-400 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="truncate">
                    {t('penyedia.kodeTerdeteksi', { petunjuk: authExtractionHint ? ('kunci' in authExtractionHint ? t(authExtractionHint.kunci, authExtractionHint.nilai) : authExtractionHint.mentah) : '' })}{' '}
                    <strong className="text-text-primary">
                      {authExtractedToken.length > 20 ? `${authExtractedToken.slice(0, 8)}...${authExtractedToken.slice(-6)}` : authExtractedToken}
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Opsi Jalur Keluar (Egress Proxy) */}
        <div>
          <label htmlFor="cred-egress" className="text-label font-medium text-text-secondary mb-1 flex items-center gap-1">
            <Globe className="w-3 h-3 shrink-0 text-accent-text" />
            {t('penyedia.jalurKeluarEgressOpsional')}
          </label>
          <Select
            id="cred-egress"
            disabled={poolsTerkunci || isSavingKey}
            value={inlineEgressPoolId}
            onChange={(val) => setInlineEgressPoolId(val)}
            placeholder={t('penyedia.ikutiPenyediaLangsung')}
            options={[
              { value: '', label: t('penyedia.ikutiPenyediaLangsung'), description: t('penyedia.ikutiPenyediaDeskripsiKred') },
              ...egressPools.map((ep) => ({
                value: ep.id,
                disabled: idsPoolSedangDihapus.has(ep.id),
                label: `${ep.name} (${ep.kind.toUpperCase()})`,
                description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
              })),
            ]}
          />
        </div>

        </fieldset>
        {submitTertahan && (
          <p role="status" className="text-label text-text-muted pt-1">
            {t('penyedia.kredensialSedangDisimpan')}
          </p>
        )}
        {metodeBerubah && (
          <p role="alert" className="text-label text-status-error pt-1">
            {t('penyedia.metodeAutentikasiBerubah')}
          </p>
        )}
        {poolInlineYatim && (
          <p role="alert" className="text-label text-status-error pt-1">
            {t('penyedia.poolTidakTersedia', { id: inlineEgressPoolId })}
          </p>
        )}
        <div className="flex items-center justify-between pt-1">
          <span className="text-label text-text-muted flex items-center gap-1">
            <Lock className="w-3 h-3 text-accent-text flex-shrink-0" /> {t('penyedia.enkripsiAes')}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={resetInlineForm} className="px-2.5 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[30px] text-xs rounded-lg bg-bg-surface-2 text-text-primary border border-border hover:text-white transition-colors">{t('penyedia.batal')}</button>
            <button type="submit" disabled={isSavingKey || poolsTerkunci || submitTertahan || metodeBerubah || poolInlineYatim || poolInlineDihapus} className="px-2.5 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[38px] text-xs rounded-lg bg-accent text-white font-bold hover:bg-accent-hover transition-colors disabled:opacity-50 flex items-center gap-1">
              {isSavingKey ? <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Check className="w-3.5 h-3.5 shrink-0" />}
              {modeOAuth ? t('penyedia.verifikasiHubungkanAkun') : t('penyedia.simpanKredensial')}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
