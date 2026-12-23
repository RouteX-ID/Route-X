import React, { useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { GalatField } from '../common/GalatField';
import { Checkbox } from '../common/Checkbox';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { copyTextToClipboard } from '../../utils/clipboard';
import {
  Cloud,
  Zap,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Eye,
  EyeOff,
  Sparkles,
} from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { getErrorMessage, pesanGalatMentah } from '../../utils/error';
import { useStatusSalin } from '../../lib/useStatusSalin';
import { useGenerasiLapisan } from '../../lib/useGenerasiLapisan';
import { identitasSesiKini, useIdentitasSesi } from '../../lib/identitasSesi';
import {
  kunciPendingOperasi,
  usePendingOperasiModul,
} from '../../lib/pendingOperasiModul';

interface CloudProvisionDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (sesiAsal?: string | null) => void;
}

type TabType = 'cloudflare' | 'deno';

export const CloudProvisionDrawer: React.FC<CloudProvisionDrawerProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { toast } = useToast();
  const { t } = useBahasa();
  const [activeTab, setActiveTab] = useState<TabType>('cloudflare');

  // Cloudflare state
  const [cfAccountId, setCfAccountId] = useState('');
  const [cfApiToken, setCfApiToken] = useState('');
  const [cfGatewayId, setCfGatewayId] = useState('routex-ai-gateway');
  const [cfPoolName, setCfPoolName] = useState('');
  const [cfCollectLogs, setCfCollectLogs] = useState(true);
  const [cfEnableCache, setCfEnableCache] = useState(true);
  const [showCfToken, setShowCfToken] = useState(false);

  // Deno state
  const [denoToken, setDenoToken] = useState('');
  const [denoProjectName, setDenoProjectName] = useState(() => `routex-relay-${Math.random().toString(36).substring(2, 7)}`);
  const [denoPoolName, setDenoPoolName] = useState('');
  const [showDenoToken, setShowDenoToken] = useState(false);

  // Execution state
  const [isLoading, setIsLoading] = useState(false);
  // Sapuan review Blacksmith PR h-black01#1 ronde 5
  // temuan 4: generasi sesi lapisan — penyelesaian simpan
  // lama tidak menutup lapisan berikutnya dan finally-nya
  // tidak mematikan indikator sesi baru; toast +
  // rekonsiliasi mutasi terkirim tetap berjalan.
  const generasiLapisan = useGenerasiLapisan(isOpen, null, () =>
    setIsLoading(false),
  );
  const pendingSebar = usePendingOperasiModul();
  // PR-I4: progres + galat disimpan sebagai kunci kamus (galat
  // API mentah apa adanya) agar tampil mengikuti bahasa aktif,
  // bukan teks terterjemah sebelum await selesai.
  const [progressMsg, setProgressMsg] = useState<KunciBahasa | null>(null);
  const [errorMsg, setErrorMsg] = useState<{ kunci: KunciBahasa } | { mentah: string } | { galat: unknown } | null>(null);
  // B-840: pola GalatField (B-812) — banner galat ber-id dirujuk
  // aria-describedby field penyebabnya; errorField mencatat field mana
  // yang ditarget pesan saat ini (null untuk galat API umum).
  const idGalat = `provision-galat-${useId().replace(/:/g, '')}`;
  const [errorField, setErrorField] = useState<string | null>(null);
  const setGalat = (
    msg: { kunci: KunciBahasa } | { mentah: string } | { galat: unknown } | null,
    field: string | null = null,
  ) => {
    setErrorMsg(msg);
    setErrorField(field);
  };
  const [successResult, setSuccessResult] = useState<{
    provider: string;
    url: string;
    name: string;
    alreadyExist?: boolean;
  } | null>(null);
  const [isCopied, tandaiIsCopied, aturIsCopied] = useStatusSalin(false);

  // B-1234 (Putaran Bersih UI/UX #27): daftarkan kekotoran drawer ke
  // penjaga navigasi global selama drawer terbuka. Kotor = field
  // form/token mana pun berbeda dari keadaan awalnya: Cloudflare —
  // cfAccountId/cfApiToken/cfPoolName tak-kosong, cfGatewayId ≠
  // bawaan 'routex-ai-gateway', cfCollectLogs/cfEnableCache ≠ true;
  // Deno — denoToken/denoPoolName tak-kosong, denoProjectName ≠ nama
  // acak awalnya (ditangkap ref pada render pertama). Tab aktif dan
  // sakelar tampil-token BUKAN field, jadi tidak dihitung. Perilaku
  // draf-bertahan (resetForm/retensi token, temuan T-10) TIDAK
  // diubah — pendaftaran ini hanya membuat navigasi eksternal
  // bertanya sebelum membuang draf itu.
  const denoProjectAwalRef = useRef(denoProjectName);
  useDaftarkanPemeriksaKotor(
    isOpen,
    cfAccountId !== '' ||
      cfApiToken !== '' ||
      cfGatewayId !== 'routex-ai-gateway' ||
      cfPoolName !== '' ||
      cfCollectLogs !== true ||
      cfEnableCache !== true ||
      denoToken !== '' ||
      denoProjectName !== denoProjectAwalRef.current ||
      denoPoolName !== '',
  );

  const resetForm = () => {
    setIsLoading(false);
    setProgressMsg(null);
    setGalat(null);
    setSuccessResult(null);
    aturIsCopied(false);
  };

  const handleClose = () => {
    generasiLapisan.batalkan();
    resetForm();
    onClose();
  };

  // Ronde 11 temuan 7: identitas berganti selagi drawer
  // terbuka/tertutup — generasi lama dibatalkan dan
  // seluruh draf autentikasi + hasil + indikator sesi
  // lama dibersihkan, bukan hanya guard finally (yang
  // bisa meninggalkan isLoading=true). Refresh sesi
  // sama tidak memicu.
  const sesiKiniDrawer = useIdentitasSesi();
  const sesiSebelumnyaRef = useRef(sesiKiniDrawer);
  useEffect(() => {
    if (sesiSebelumnyaRef.current === sesiKiniDrawer) return;
    sesiSebelumnyaRef.current = sesiKiniDrawer;
    generasiLapisan.batalkan();
    resetForm();
    setActiveTab('cloudflare');
    setCfAccountId('');
    setCfApiToken('');
    setCfGatewayId('routex-ai-gateway');
    setCfPoolName('');
    setCfCollectLogs(true);
    setCfEnableCache(true);
    setShowCfToken(false);
    setDenoToken('');
    const proyekDenoBaru = `routex-relay-${Math.random().toString(36).substring(2, 7)}`;
    denoProjectAwalRef.current = proyekDenoBaru;
    setDenoProjectName(proyekDenoBaru);
    setDenoPoolName('');
    setShowDenoToken(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesiKiniDrawer]);

  // B-1082 (Putaran #20 K-01, pola B-1067): klaim "Tersalin"
  // WAJIB menunggu hasil clipboard — state tersalin + toast
  // sukses hanya disetel SESUDAH salin berhasil; kegagalan
  // dilaporkan jujur lewat toast galat, tanpa klaim tersalin
  // dan tanpa unhandled rejection. Timer reset label 2 detik
  // tetap clear-before-set (pola B-921).
  const handleCopy = async (text: string) => {
    const sesiAsalSalin = identitasSesiKini();
    try {
      await copyTextToClipboard(text);
      if (identitasSesiKini() !== sesiAsalSalin) return;
      tandaiIsCopied(true);
      toast.success(t('egress.urlProksiDisalin'), t('egress.disalin'));
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsalSalin) return;
      toast.error(
        t('egress.gagalMenyalin', { pesan: getErrorMessage(err) }),
      );
    }
  };

  // Ronde 8 temuan 10 (sapuan): penyebaran identik dari
  // sesi drawer sebelumnya masih berjalan — tombol tab
  // itu nonaktif + alasannya tampil; token tidak masuk
  // identitas kunci/status.
  const sebarCfBerjalan =
    !isLoading &&
    cfAccountId.trim() !== '' &&
    pendingSebar.kunci.has(
      kunciPendingOperasi(
        'sebarkanPoolEgress',
        identitasSesiKini(),
        'cloudflare',
        cfAccountId.trim(),
        cfGatewayId.trim() || 'routex-ai-gateway',
        cfPoolName.trim(),
      ),
    );
  const sebarDenoBerjalan =
    !isLoading &&
    pendingSebar.kunci.has(
      kunciPendingOperasi(
        'sebarkanPoolEgress',
        identitasSesiKini(),
        'deno',
        denoProjectName.trim(),
        denoPoolName.trim(),
      ),
    );

  const handleProvisionCloudflare = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — state isLoading dipakai
    // bersama dua form di drawer ini; submit kedua ditolak di handler.
    if (isLoading) return;
    if (!cfAccountId.trim()) {
      setGalat({ kunci: 'egress.cfAccountIdWajib' }, 'cf-account-id');
      return;
    }
    if (!cfApiToken.trim()) {
      setGalat({ kunci: 'egress.cfApiTokenWajib' }, 'cf-api-token');
      return;
    }

    // Ronde 7 temuan 6 (sapuan): dedup sebar identik
    // di registry modul per identitas nonrahasia —
    // tutup + buka lagi mereset indikator, POST yang
    // sama tidak diterbitkan kedua. Token tidak masuk
    // kunci.
    const sesiAsalSebar = identitasSesiKini();
    const kunciSebar = kunciPendingOperasi(
      'sebarkanPoolEgress',
      sesiAsalSebar,
      'cloudflare',
      cfAccountId.trim(),
      cfGatewayId.trim() || 'routex-ai-gateway',
      cfPoolName.trim(),
    );
    if (!pendingSebar.mulai(kunciSebar)) {
      toast.warn(t('egress.operasiSedangBerjalan'));
      return;
    }
    setIsLoading(true);
    const generasi = generasiLapisan.tangkap();
    setGalat(null);
    setProgressMsg('egress.progresCfApi');

    try {
      setProgressMsg('egress.progresCfGateway');
      let res;
      try {
        res = await api.egress.provisionCloudflare({
        account_id: cfAccountId.trim(),
        api_token: cfApiToken.trim(),
        gateway_id: cfGatewayId.trim() || 'routex-ai-gateway',
        name: cfPoolName.trim() || undefined,
        collect_logs: cfCollectLogs,
          enable_cache: cfEnableCache,
        });
      } finally {
        pendingSebar.selesai(kunciSebar);
      }

      if (
        generasiLapisan.masihAktif(generasi) &&
        identitasSesiKini() === sesiAsalSebar
      ) {
        setProgressMsg('egress.progresSimpanPool');
        setSuccessResult({
          provider: 'Cloudflare AI Gateway',
        url: res.target_url,
          name: res.pool.name,
          alreadyExist: res.already_exist,
        });
      }
      if (identitasSesiKini() === sesiAsalSebar) {
        toast.success(
          t(res.already_exist ? 'egress.cfGatewaySudahAda' : 'egress.cfGatewayBaru'),
          t('egress.cloudflareTerhubung'),
        );
      }
      onSuccess(sesiAsalSebar);
    } catch (err: unknown) {
      const message = pesanGalatMentah(err);
      if (identitasSesiKini() === sesiAsalSebar) {
        if (generasiLapisan.masihAktif(generasi)) {
          setGalat(message ? { galat: err } : { kunci: 'egress.gagalCfGateway' });
        } else {
          toast.error(t('egress.gagalCfGateway'));
        }
      }
      // Sapuan review 6463615657: penyebaran yang gagal bisa
      // terapan sebagian di server — daftar disegarkan lewat
      // callback induk; galat di atas tetap tampil.
      onSuccess(sesiAsalSebar);
    } finally {
      if (generasiLapisan.masihAktif(generasi)) setIsLoading(false);
    }
  };

  const handleProvisionDeno = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 (state bersama Cloudflare).
    if (isLoading) return;
    if (!denoToken.trim()) {
      setGalat({ kunci: 'egress.denoTokenWajib' }, 'deno-token');
      return;
    }

    const sesiAsalSebar = identitasSesiKini();
    const kunciSebar = kunciPendingOperasi(
      'sebarkanPoolEgress',
      sesiAsalSebar,
      'deno',
      denoProjectName.trim(),
      denoPoolName.trim(),
    );
    if (!pendingSebar.mulai(kunciSebar)) {
      toast.warn(t('egress.operasiSedangBerjalan'));
      return;
    }
    setIsLoading(true);
    const generasi = generasiLapisan.tangkap();
    setGalat(null);
    setProgressMsg('egress.progresDenoApi');

    try {
      setProgressMsg('egress.progresDenoUnggah');
      let res;
      try {
        res = await api.egress.provisionDeno({
        access_token: denoToken.trim(),
        project_name: denoProjectName.trim() || undefined,
          name: denoPoolName.trim() || undefined,
        });
      } finally {
        pendingSebar.selesai(kunciSebar);
      }

      if (
        generasiLapisan.masihAktif(generasi) &&
        identitasSesiKini() === sesiAsalSebar
      ) {
        setProgressMsg('egress.progresSimpanPool');
        setSuccessResult({
          provider: 'Deno Deploy Streaming Relay',
          url: res.target_url,
          name: res.pool.name,
        });
      }
      if (identitasSesiKini() === sesiAsalSebar) {
        toast.success(t('egress.denoDisebarkan'), t('egress.denoTerhubung'));
      }
      onSuccess(sesiAsalSebar);
    } catch (err: unknown) {
      const message = pesanGalatMentah(err);
      if (identitasSesiKini() === sesiAsalSebar) {
        if (generasiLapisan.masihAktif(generasi)) {
          setGalat(message ? { galat: err } : { kunci: 'egress.gagalDeno' });
        } else {
          toast.error(t('egress.gagalDeno'));
        }
      }
      // Sapuan review 6463615657: sama seperti Cloudflare di
      // atas — daftar disegarkan membaca keadaan sebenarnya.
      onSuccess(sesiAsalSebar);
    } finally {
      if (generasiLapisan.masihAktif(generasi)) setIsLoading(false);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleClose}
      lebar="lebar"
      title={
        <div className="flex items-center gap-2">
          <Zap className="w-5 h-5 text-accent-text" />
          <span>{t('egress.sebarkanOtomatis')}</span>
        </div>
      }
    >
      {/* Jika Berhasil (Success View) */}
      {successResult ? (
        <div className="space-y-5 py-4">
          <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-nav text-emerald-300 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              <span>{t('egress.berhasilDikonfigurasi', { penyedia: successResult.provider })}</span>
            </div>
            <p className="text-xs text-emerald-400/90 leading-relaxed">
              {t('egress.jalurBaruAwal')}
              <strong>{successResult.name}</strong>
              {t('egress.jalurBaruAkhir')}
              {successResult.alreadyExist && t('egress.menggunakanGatewayTerdaftar')}
            </p>
          </div>

          <div className="p-3 sm:p-5 bg-bg-surface-2/40 border border-border rounded-nav space-y-2">
            {/* B-940: judul keluaran, BUKAN <label> — <code> di bawah
                bukan elemen labelable, jadi htmlFor semu; <span>
                berkelas identik (pola B-831). */}
            <span className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
              {t('egress.urlEndpointProksi')}
            </span>
            <div className="flex items-center gap-2">
              <code id="cloud-success-url" className="flex-1 px-3 py-2 bg-bg-surface-1 border border-border rounded text-xs text-accent-text font-mono break-all select-all">
                {successResult.url}
              </code>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => handleCopy(successResult.url)}
                icon={isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              >
                {isCopied ? t('egress.tersalin') : t('egress.salin')}
              </Button>
            </div>
          </div>

          <div className="p-3 sm:p-5 bg-bg-surface-1/40 border border-border rounded-nav text-xs text-text-muted space-y-2">
            {/* B-865: judul seksi di dalam Drawer (judul dialog h2) = h3. */}
            <h3 className="font-semibold text-text-primary flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-accent-text" /> {t('egress.langkahSelanjutnya')}
            </h3>
            <p>
              {t('egress.langkahAwal')}
              <strong>{t('egress.langkahPenyedia')}</strong>
              {t('egress.langkahTengah')}
              <strong>{successResult.name}</strong>
              {t('egress.langkahAkhirAwal')}
              <em>{t('penyedia.jalurEgressKeluar')}</em>
              {t('egress.langkahAkhir')}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="secondary" onClick={resetForm}>
              {t('egress.tambahLagi')}
            </Button>
            <Button variant="primary" onClick={handleClose}>
              {t('egress.selesaiTutup')}
            </Button>
          </div>
        </div>
      ) : (
        /* Form View */
        <div className="space-y-6">
          {/* B-1068: langkah progres provisioning terumumkan lewat
              live region sopan (role="status", pola savingStep
              CreateProviderModal) — sebelumnya langkah multi-langkah
              ini hanya hidup sebagai label tombol submit, sehingga
              pengguna teknologi bantu tidak mendengar langkah yang
              sedang berjalan selama deploy belasan detik. */}
          {isLoading && progressMsg && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-lg bg-accent/10 border border-accent/20 text-accent-text text-xs flex items-center gap-2"
            >
              <Zap className="w-4 h-4 animate-pulse flex-shrink-0" aria-hidden="true" />
              <span>{t(progressMsg)}</span>
            </div>
          )}

          {/* Tab Selector */}
          <div role="tablist" aria-label={t('egress.penyediaRelayCloudAria')} className="flex border-b border-border gap-1 sm:gap-2 overflow-x-auto">
            <button
              type="button"
              role="tab" id="cloud-tab-cloudflare" aria-controls="cloud-tabpanel-cloudflare" aria-selected={activeTab === 'cloudflare'}
              disabled={isLoading}
              onClick={() => { setActiveTab('cloudflare'); setGalat(null); }}
              className={`py-2 px-2 sm:px-3 min-h-[44px] sm:min-h-[38px] text-xs font-semibold flex items-center gap-1.5 sm:gap-2 border-b-2 shrink-0 whitespace-nowrap transition-colors ${
                activeTab === 'cloudflare'
                  ? 'border-accent text-text-primary'
                  : 'border-transparent text-text-muted hover:text-white'
              }`}
            >
              <Cloud className="w-4 h-4 text-amber-400" />
              <span>Cloudflare AI Gateway</span>
              <span className="hidden sm:inline-block text-label font-normal px-1.5 py-0.5 bg-emerald-500/20 text-emerald-300 rounded">
                {t('egress.rekomendasi')}
              </span>
            </button>
            <button
              type="button"
              role="tab" id="cloud-tab-deno" aria-controls="cloud-tabpanel-deno" aria-selected={activeTab === 'deno'}
              disabled={isLoading}
              onClick={() => { setActiveTab('deno'); setGalat(null); }}
              className={`py-2 px-2 sm:px-3 min-h-[44px] sm:min-h-[38px] text-xs font-semibold flex items-center gap-1.5 sm:gap-2 border-b-2 shrink-0 whitespace-nowrap transition-colors ${
                activeTab === 'deno'
                  ? 'border-accent text-text-primary'
                  : 'border-transparent text-text-muted hover:text-white'
              }`}
            >
              <span>Deno Deploy Relay</span>
              <span className="hidden sm:inline-block text-label font-normal px-1.5 py-0.5 bg-accent/20 text-status-info rounded">
                Streaming V8
              </span>
            </button>
          </div>

          {/* Error Banner — B-840: pesan kini komponen GalatField ber-id
              (role="alert") yang dirujuk aria-describedby field penyebabnya */}
          {errorMsg && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-nav text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <GalatField id={idGalat} className="flex-1">
                {'mentah' in errorMsg ? errorMsg.mentah : 'galat' in errorMsg ? getErrorMessage(errorMsg.galat) : t(errorMsg.kunci)}
              </GalatField>
            </div>
          )}

          {/* Tab Content: Cloudflare */}
          {activeTab === 'cloudflare' && (
            // noValidate (B-847): validasi kosong adalah milik handler
            // (pesan rancangan yang terhubung ke field oleh B-840);
            // tanpa ini validasi native peramban menghentikan klik/Enter
            // pada field required sebelum handler berjalan — sejajar
            // CreateEgressDrawer dan formulir lain.
            <form noValidate onSubmit={handleProvisionCloudflare} role="tabpanel" id="cloud-tabpanel-cloudflare" aria-labelledby="cloud-tab-cloudflare">
              <fieldset disabled={isLoading} className="min-w-0 border-0 p-0 m-0 space-y-4 text-xs">
              <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-nav text-amber-200/90 text-xs space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5 text-amber-300">
                  <Cloud className="w-4 h-4" />
                  <span>{t('egress.keunggulanCf')}</span>
                </div>
                <p className="text-label leading-relaxed text-amber-200/80">
                  {t('egress.keunggulanCfIsi')}
                </p>
              </div>

              <div>
                <label htmlFor="cf-account-id" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                  Cloudflare Account ID *
                </label>
                <input
                  id="cf-account-id"
                  type="text"
                  required
                  aria-invalid={errorField === 'cf-account-id' ? true : undefined}
                  aria-describedby={errorField === 'cf-account-id' ? idGalat : undefined}
                  placeholder={t('egress.cfAccountIdPlaceholder')}
                  value={cfAccountId}
                  onChange={(e) => setCfAccountId(e.target.value)}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                />
                <span className="text-label text-text-muted mt-1 block">
                  {t('egress.cfAccountIdPetunjuk')}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="cf-api-token" className="text-label font-medium uppercase tracking-wider text-text-muted">
                    Cloudflare API Token *
                  </label>
                  <a
                    href="https://dash.cloudflare.com/profile/api-tokens"
                    target="_blank"
                    rel="noreferrer"
                    className="text-label text-accent-text hover:underline flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 sm:-my-1"
                  >
                    <span>{t('egress.buatTokenCf')}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="relative">
                  <input
                    id="cf-api-token"
                    type={showCfToken ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    aria-invalid={errorField === 'cf-api-token' ? true : undefined}
                    aria-describedby={errorField === 'cf-api-token' ? idGalat : undefined}
                    placeholder={t('egress.cfTokenPlaceholder')}
                    value={cfApiToken}
                    onChange={(e) => setCfApiToken(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCfToken(!showCfToken)}
                    aria-pressed={showCfToken}
                    aria-label={showCfToken ? t('egress.sembunyikanTokenCfAria') : t('egress.tampilkanTokenCfAria')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center cursor-pointer"
                  >
                    {showCfToken ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cf-gateway-id" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                    Gateway ID (Cloudflare)
                  </label>
                  <input
                    id="cf-gateway-id"
                    type="text"
                    placeholder="routex-ai-gateway"
                    value={cfGatewayId}
                    onChange={(e) => setCfGatewayId(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label htmlFor="cf-pool-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                    {t('egress.namaPoolRoutexOpsional')}
                  </label>
                  <input
                    id="cf-pool-name"
                    type="text"
                    placeholder="Cloudflare AI Gateway"
                    value={cfPoolName}
                    onChange={(e) => setCfPoolName(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div className="p-3 sm:p-5 bg-bg-surface-1/40 border border-border rounded-nav space-y-2">
                <Checkbox
                  id="cf-cache"
                  label={t('egress.aktifkanEdgeCache')}
                  checked={cfEnableCache}
                  onChange={(e) => setCfEnableCache(e.target.checked)}
                />
                <span className="text-label text-text-muted block pl-6">
                  {t('egress.edgeCachePetunjuk')}
                </span>

                <div className="pt-1">
                  <Checkbox
                    id="cf-logs"
                    label={t('egress.kumpulkanLogCf')}
                    checked={cfCollectLogs}
                    onChange={(e) => setCfCollectLogs(e.target.checked)}
                  />
                </div>
              </div>

              <div className="pt-2">
                {sebarCfBerjalan && (
                  <p role="status" className="text-label text-text-muted mb-2">
                    {t('egress.operasiSedangBerjalan')}
                  </p>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full justify-center"
                  isLoading={isLoading}
                  disabled={sebarCfBerjalan}
                  icon={<Zap className="w-4 h-4" />}
                >
                  {isLoading && progressMsg ? t(progressMsg) : t('egress.sebarkanCf')}
                </Button>
              </div>
              </fieldset>
            </form>
          )}

          {/* Tab Content: Deno */}
          {activeTab === 'deno' && (
            // noValidate (B-847): alasan yang sama seperti tab Cloudflare.
            <form noValidate onSubmit={handleProvisionDeno} role="tabpanel" id="cloud-tabpanel-deno" aria-labelledby="cloud-tab-deno">
              <fieldset disabled={isLoading} className="min-w-0 border-0 p-0 m-0 space-y-4 text-xs">
              <div className="p-4 bg-accent/10 border border-status-info/20 rounded-nav text-status-info/90 text-xs space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5 text-status-info">
                  <span>{t('egress.keunggulanDeno')}</span>
                </div>
                <p className="text-label leading-relaxed text-status-info/80">
                  {t('egress.keunggulanDenoIsi')}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="deno-token" className="text-label font-medium uppercase tracking-wider text-text-muted">
                    Deno Deploy Access Token *
                  </label>
                  <a
                    href="https://dash.deno.com/account#access-tokens"
                    target="_blank"
                    rel="noreferrer"
                    className="text-label text-accent-text hover:underline flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 sm:-my-1"
                  >
                    <span>{t('egress.dapatkanTokenDeno')}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="relative">
                  <input
                    id="deno-token"
                    type={showDenoToken ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    aria-invalid={errorField === 'deno-token' ? true : undefined}
                    aria-describedby={errorField === 'deno-token' ? idGalat : undefined}
                    placeholder="ddp_xxxxxxxxxxxxxxxxxxxxxxxx"
                    value={denoToken}
                    onChange={(e) => setDenoToken(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10 bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDenoToken(!showDenoToken)}
                    aria-pressed={showDenoToken}
                    aria-label={showDenoToken ? t('egress.sembunyikanTokenDenoAria') : t('egress.tampilkanTokenDenoAria')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-white p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 inline-flex items-center justify-center cursor-pointer"
                  >
                    {showDenoToken ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="deno-project-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                    {t('egress.namaProyekDeno')}
                  </label>
                  <input
                    id="deno-project-name"
                    type="text"
                    placeholder="routex-relay-xxxx"
                    value={denoProjectName}
                    onChange={(e) => setDenoProjectName(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                  />
                  <span className="text-label text-text-muted mt-1 block">
                    {t('egress.domainAkhir', { nama: denoProjectName || 'project' })}
                  </span>
                </div>
                <div>
                  <label htmlFor="deno-pool-name" className="block text-label font-medium uppercase tracking-wider text-text-muted mb-1.5">
                    {t('egress.namaPoolRoutexOpsional')}
                  </label>
                  <input
                    id="deno-pool-name"
                    type="text"
                    placeholder="Deno Relay"
                    value={denoPoolName}
                    onChange={(e) => setDenoPoolName(e.target.value)}
                    className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div className="pt-2">
                {sebarDenoBerjalan && (
                  <p role="status" className="text-label text-text-muted mb-2">
                    {t('egress.operasiSedangBerjalan')}
                  </p>
                )}
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full justify-center"
                  isLoading={isLoading}
                  disabled={sebarDenoBerjalan}
                  icon={<Zap className="w-4 h-4" />}
                >
                  {isLoading && progressMsg ? t(progressMsg) : t('egress.sebarkanDeno')}
                </Button>
              </div>
              </fieldset>
            </form>
          )}
        </div>
      )}
    </Drawer>
  );
};
