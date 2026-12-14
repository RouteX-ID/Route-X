import React, { useEffect, useState, useMemo, useRef } from 'react';
import type { Provider, Credential, EgressPool, OAuthSession, KuotaSesi } from '../../types';
import { KuotaSesiPanel } from './KuotaSesiPanel';
import type { api as apiClient } from '../../api/client';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Select } from '../common/Select';
import { GalatField } from '../common/GalatField';
import {
  Plus,
  Power,
  RefreshCw,
  Trash2,
  Globe,
  Eye,
  EyeOff,
  Copy,
  Check,
  Shield,
  KeyRound,
  Sliders,
  ArrowUpRight,
  ExternalLink,
  Lock,
  Users,
  Layers,
  Clock,
  RotateCcw,
  Gauge,
} from 'lucide-react';
import {
  type KnownProviderPreset,
} from './ProviderIcons';
import { matchPresetForProvider } from './providerMatching';
import { extractAuthTokenFromInput, type PetunjukEkstraksi } from '../../utils/authExtractor';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface CredentialsTabProps {
  selectedProvider: Provider;
  credentials: Credential[];
  oauthSessions?: OAuthSession[];
  egressPools?: EgressPool[];
  handleToggleKey: (cred: Credential) => void | Promise<void>;
  handleDeleteKey: (cred: Credential) => void | Promise<void>;
  loadProviderDetails: (providerId: string) => Promise<void>;
  // FE-22 (PR-F1, ronde 1 Neon): mutasi kredensial/sesi OAuth di tab
  // ini (buat kunci, toggle sesi, hapus sesi) mengubah hitungan
  // ['providersPoolSummary'] yang dibaca ProviderCard. Induk
  // (Providers.tsx, pemilik queryClient) meneruskan callback ini;
  // opsional agar uji unit tab ini tanpa QueryClientProvider tetap
  // sah. Dipanggil sesudah loadProviderDetails pada handler terkait.
  onMutasiKredensial?: () => void | Promise<void>;
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    info?: (msg: string) => void;
  };
  confirmModal: (opts: {
    title: string;
    message: string;
    confirmText?: string;
    danger?: boolean;
  }) => Promise<boolean>;
  api: typeof apiClient;
  copyWithFeedback: (text: string, message: string, onCopied?: () => void) => Promise<void> | void;
  onUpdateProvider?: (updated: Provider) => void;
  // B-414: muatan rincian provider GAGAL — daftar kosong berarti
  // belum terukur, bukan "belum ada kredensial". Pemanggil sudah
  // menampilkan QueryError-nya di drawer; tab hanya wajib berhenti
  // mengklaim kosong.
  gagalMuat?: boolean;
  // B-682 (Fase 34): sumber egressPools sedang gagal dimuat
  // (basi atau belum terukur) — ketiga pemilih jalur egress di
  // tab ini menulis SEKETIKA (credentials.setEgressPool), jadi
  // selama sumber pools gagal ketiganya dinonaktifkan, sejajar
  // gerbang B-488 pada modal buat provider.
  poolsTerkunci?: boolean;
  // B-984: kredensial yang sedang ditoggle (PUT berjalan) —
  // diteruskan induk (Providers) yang memiliki handler-nya;
  // tombol alihkan kredensial itu nonaktif selama pending,
  // mengikuti pola isToggling ProviderCard.
  togglingKeyId?: string | null;
  // B-1072 (Putaran #20 K-02): kredensial yang sedang dihapus
  // (konfirmasi/DELETE berjalan) — diteruskan induk (Providers)
  // yang memiliki handler-nya; tombol Hapus kredensial itu
  // nonaktif selama pending, mengikuti pola togglingKeyId.
  deletingKeyId?: string | null;
  // B-1236 (Putaran #27): laporan keadaan kotor form kunci inline
  // ke induk (Providers) — sejajar onKotorChange SettingsTab
  // (B-1053); drawer yang menaungi tab ini memakai laporan ini
  // untuk penjaga tutup + pindah tabnya, karena tab ini tidak
  // memiliki kendali tutup/pindah sendiri dan pindah tab
  // meng-unmount-nya.
  onKotorChange?: (kotor: boolean) => void;
}

export const CredentialsTab: React.FC<CredentialsTabProps> = ({
  selectedProvider,
  credentials,
  oauthSessions = [],
  egressPools = [],
  handleToggleKey,
  handleDeleteKey,
  loadProviderDetails,
  onMutasiKredensial,
  toast,
  confirmModal,
  api,
  copyWithFeedback,
  onUpdateProvider,
  gagalMuat = false,
  poolsTerkunci = false,
  // B-984: kredensial yang sedang ditoggle oleh induk (Providers)
  // — tombol alihkan kredensial itu nonaktif selama PUT berjalan.
  togglingKeyId = null,
  // B-1072 (Putaran #20 K-02): kredensial yang sedang dihapus
  // oleh induk (Providers) — tombol Hapus kredensial itu
  // nonaktif selama DELETE berjalan.
  deletingKeyId = null,
  // B-1236: pelapor keadaan kotor form kunci inline ke induk.
  onKotorChange,
}) => {
  const { t, tJamak } = useBahasa();
  const [isAddingKeyInline, setIsAddingKeyInline] = useState(false);
  const [inlineAuthTab, setInlineAuthTab] = useState<'apikey' | 'authlogin'>('apikey');
  const [newKeyForm, setNewKeyForm] = useState({ api_key: '' });
  // PR-I3 (temuan Blacksmith #2): label bawaan belum-tersentuh
  // adalah deskriptor kunci (null-state edit) — ganti bahasa saat
  // form terbuka mengubah label bawaan tampil & tersimpan; edit
  // manual dipertahankan apa adanya.
  const [labelEdit, setLabelEdit] = useState<string | null>(null);
  const [labelBawaan, setLabelBawaan] = useState<{ kunci: KunciBahasa; nomor?: number }>({
    kunci: 'penyedia.namaBawaanKunciUtama',
  });
  const labelBawaanTeks = t(labelBawaan.kunci, { nomor: labelBawaan.nomor ?? '' });
  const labelTampil = labelEdit ?? labelBawaanTeks;
  const [authFallbackInput, setAuthFallbackInput] = useState('');
  const [authExtractedToken, setAuthExtractedToken] = useState('');
  const [authExtractionHint, setAuthExtractionHint] = useState<PetunjukEkstraksi | null>(null);
  const [inlineEgressPoolId, setInlineEgressPoolId] = useState<string>('');
  const [showNewKeySecret, setShowNewKeySecret] = useState(false);
  // B-946: galat secret/token wajib tampil inline terasosiasi ke
  // field-nya (GalatField pola B-812); toast dipertahankan (B-926).
  const [galatSecret, setGalatSecret] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);
  const [isUpdatingStrategy, setIsUpdatingStrategy] = useState(false);
  const [isRefreshingOAuth, setIsRefreshingOAuth] = useState<string | null>(null);
  // B-1045 (Putaran #19 K-04): pending PUT jalur egress per target
  // (kredensial/sesi) — sebelumnya handler ini tanpa state pending
  // sama sekali. Nilai state ini id target yang rantainya berjalan;
  // penjaga balapannya ref di bawah.
  const [egressPendingId, setEgressPendingId] = useState<string | null>(null);
  // B-1045: rantai serial per target — PUT yang sedang berjalan per
  // credId + pilihan TERAKHIR yang diminta operator untuk target
  // itu. Penggantian cepat tidak menerbitkan PUT balapan: pilihan
  // terakhir dikirim sesudah PUT berjalan selesai, sehingga yang
  // menang di server selalu pilihan terakhir operator (bukan
  // respons yang kebetulan tiba belakangan).
  const egressBerjalanRef = useRef<Set<string>>(new Set());
  const egressPilihanTerakhirRef = useRef<Map<string, string | null>>(new Map());
  // B-1051 (K-10): ref sinkron penjaga lapis 1 untuk strategi &
  // refresh OAuth — state pending saja tidak menahan klik kedua
  // yang tiba sebelum render ulang menonaktifkan tombolnya.
  const strategiBerjalanRef = useRef(false);
  const refreshBerjalanRef = useRef<string | null>(null);
  const kuotaBerjalanRef = useRef<Set<string>>(new Set());
  // B-984: sesi OAuth yang sedang dialihkan (PUT berjalan) —
  // tombol Siaga/Aktifkan sesi itu nonaktif selama pending,
  // mengikuti pola togglingProviderId di Providers.
  const [togglingSessionId, setTogglingSessionId] = useState<string | null>(null);
  // B-1072 (Putaran #20 K-02): sesi OAuth yang sedang dihapus —
  // pola B-1050: ref sinkron menahan klik kedua bahkan sebelum
  // render ulang; state-nya menonaktifkan tombol Hapus sesi.
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const deletingSessionIdRef = useRef<string | null>(null);
  // B-967: detak waktu kini agar lencana kedaluwarsa sesi/token OAuth
  // dinilai ulang dalam sesi panjang (tab ini tidak memolling data).
  // Interval 60 dtk mengikuti APIKeyCard (B-925) — permukaan lencana
  // kedaluwarsa yang sama: teks kedaluwarsa beresolusi menit dengan
  // ambang "segera" 15 menit, jadi detak semenit menjamin status
  // berbalik paling lambat ±1 menit sesudah batas dilewati.
  const [sekarang, setSekarang] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setSekarang(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  // Kuota per sesi OAuth: diambil SESUAI PERMINTAAN per sesi (klik tombol
  // Kuota), tidak pernah otomatis untuk semua sesi saat tab dibuka —
  // sesuai desain backend dan agar upstream tidak dibebani.
  const [kuotaPerSesi, setKuotaPerSesi] = useState<
    Record<string, { memuat: boolean; data?: KuotaSesi; galat?: boolean }>
  >({});
  // B-921: SATU timer umpan-balik salin (state copiedTokenId tunggal)
  // dengan clear-before-set — larik timer per-klik membiarkan timer
  // milik item A menghapus centang item B.
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // B-1236 (perbaikan presisi): potret keadaan form tepat saat
  // dibuka — {api_key, authFallbackInput, inlineEgressPoolId}
  // (B-1244: pool egress inline ikut payload simpan, jadi wajib
  // ikut dinilai). Kekotoran label dinilai dari null-state edit
  // (PR-I3 #2): label bawaan TIDAK selalu label utama (provider
  // berkredensial 'Akun Cadangan #N', Antigravity 'Token Sesi
  // Antigravity'), dan label belum-tersentuh tidak pernah kotor
  // walau bahasanya berganti di tengah form terbuka.
  const potretFormAwalRef = useRef<{
    api_key: string;
    authFallbackInput: string;
    inlineEgressPoolId: string;
  } | null>(null);
  const formInlineTerbukaRef = useRef(false);
  useEffect(() => {
    if (isAddingKeyInline && !formInlineTerbukaRef.current) {
      // Transisi buka (false → true): tombol pembuka memasang
      // label awal dan isAddingKeyInline dalam satu batch render,
      // jadi pada efek sesudah render ini label awal final sudah
      // terpasang dan aman ditangkap sebagai potret. Efek lanjutan
      // selama form terbuka TIDAK menangkap ulang (penjaga ref
      // terbuka), agar ketikan pengguna tidak menjadi potret baru.
      potretFormAwalRef.current = {
        api_key: newKeyForm.api_key,
        authFallbackInput,
        inlineEgressPoolId,
      };
    }
    formInlineTerbukaRef.current = isAddingKeyInline;
    if (!isAddingKeyInline) potretFormAwalRef.current = null;
  }, [isAddingKeyInline, newKeyForm.api_key, authFallbackInput, inlineEgressPoolId]);

  // Form kotor hanya selama terbuka dan keadaannya menyimpang
  // dari potret saat dibuka; sebelum potret tertangkap (render
  // pembuka itu sendiri) form dinilai bersih. Membatalkan/
  // menyimpan tetap lewat resetInlineForm seperti sebelumnya —
  // perilaku reset itu tidak diubah.
  const potretFormAwal = potretFormAwalRef.current;
  const formKotor =
    isAddingKeyInline &&
    potretFormAwal !== null &&
    ((labelEdit !== null && labelEdit !== labelBawaanTeks) ||
      newKeyForm.api_key !== potretFormAwal.api_key ||
      authFallbackInput !== potretFormAwal.authFallbackInput ||
      inlineEgressPoolId !== potretFormAwal.inlineEgressPoolId);
  useEffect(() => {
    onKotorChange?.(formKotor);
  }, [formKotor, onKotorChange]);

  const tandaiTersalinToken = (id: string) => {
    setCopiedTokenId(id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedTokenId(null), 2000);
  };

  const matchedPreset = useMemo<KnownProviderPreset | null>(() => {
    return matchPresetForProvider(selectedProvider);
  }, [selectedProvider]);

  const isAntigravity =
    matchedPreset?.id === 'antigravity' ||
    (selectedProvider?.name || '').toLowerCase().includes('antigravity') ||
    (selectedProvider?.display_name || '').toLowerCase().includes('antigravity') ||
    (oauthSessions && oauthSessions.length > 0);
  const isCustomProvider = !matchedPreset;

  const directCredentials = useMemo(
    () => (credentials || []).filter(
      (c: Credential) => !c.label.startsWith('oauth:') && !(oauthSessions || []).some((s: OAuthSession) => s.credential_id === c.id)
    ),
    [credentials, oauthSessions]
  );

  // B-1293: nomor "Cadangan #N" mengikuti urutan failover Active()
  // untuk strategi 'priority' — priority asc, auth_failures asc,
  // created_at asc — BUKAN posisi pada daftar tampil. Backend
  // mengirim daftar terbaru-dulu (created_at desc), jadi penomoran
  // dari posisi daftar terbalik dari urutan failover sebenarnya:
  // cadangan yang paling dulu diambil alih justru bernomor besar.
  // Kredensial is_primary tidak dinomori (berlabel "Utama").
  const peringkatCadangan = useMemo(() => {
    const urut = [...(credentials || [])].sort((a, b) =>
      (a.priority ?? 0) - (b.priority ?? 0) ||
      (a.auth_failures ?? 0) - (b.auth_failures ?? 0) ||
      a.created_at.localeCompare(b.created_at));
    const peta = new Map<string, number>();
    let n = 0;
    for (const c of urut) {
      if (c.is_primary) continue;
      n += 1;
      peta.set(c.id, n);
    }
    return peta;
  }, [credentials]);

  const handleInlineFallbackChange = (val: string) => {
    setAuthFallbackInput(val);
    const res = extractAuthTokenFromInput(val);
    setAuthExtractedToken(res.token);
    setAuthExtractionHint(res.petunjuk ?? null);
    // B-1727 (ronde 1 Neon): api_key SELALU diselaraskan dengan token
    // hasil ekstraksi — termasuk saat textarea dikosongkan (res.token
    // ''). Tanpa ini, token lama tetap tersimpan di newKeyForm.api_key
    // dan bisa tersubmit dari textarea kosong.
    setNewKeyForm((prev) => ({ ...prev, api_key: res.token }));
  };

  const resetInlineForm = () => {
    setGalatSecret(false);
    setIsAddingKeyInline(false);
    setInlineAuthTab(isAntigravity ? 'authlogin' : 'apikey');
    setAuthFallbackInput('');
    setAuthExtractedToken('');
    setAuthExtractionHint(null);
    setInlineEgressPoolId('');
    setLabelEdit(null);
    setLabelBawaan(
      isAntigravity
        ? { kunci: 'penyedia.tokenSesiAntigravity' }
        : directCredentials.length === 0
          ? { kunci: 'penyedia.namaBawaanKunciUtama' }
          : { kunci: 'penyedia.akunCadanganNomor', nomor: directCredentials.length + 1 },
    );
    setNewKeyForm({
      api_key: '',
    });
  };

  // B-1727 (ronde 1 Neon): pembuka form inline TUNGGAL — tombol header
  // dan CTA keadaan kosong wajib menjalankan inisialisasi yang sama
  // (tab + label awal + api_key kosong + token tempel bersih). CTA lama
  // hanya memanggil setIsAddingKeyInline(true), sehingga tab/label basi
  // dari interaksi sebelumnya ikut terbuka (untuk Antigravity: tab
  // 'apikey' padahal seharusnya 'authlogin', dan token lama bisa
  // tersubmit lewat cabang 'apikey' handleCreateKey).
  const bukaFormTambahInline = () => {
    resetInlineForm();
    setIsAddingKeyInline(true);
  };

  const handleUpdateAccountEgress = async (credId: string, poolId: string | null) => {
    // B-682: pertahanan lapis kedua di belakang Select yang
    // nonaktif — tidak ada tulis jalur egress di atas daftar
    // pool yang gagal dimuat.
    if (poolsTerkunci) return;
    if (!selectedProvider) return;
    // B-1045: catat pilihan terakhir untuk target ini. Bila rantai
    // PUT target ini sudah berjalan, pilihan ini TIDAK diterbitkan
    // sebagai PUT balapan — rantai yang berjalan mengambilnya
    // sesudah PUT-nya selesai (pilihan terakhir yang menang).
    egressPilihanTerakhirRef.current.set(credId, poolId);
    if (egressBerjalanRef.current.has(credId)) return;
    egressBerjalanRef.current.add(credId);
    setEgressPendingId(credId);
    let galatTerakhir: unknown = null;
    try {
      let target = poolId;
      for (;;) {
        try {
          await api.credentials.setEgressPool(selectedProvider.id, credId, target);
          galatTerakhir = null;
        } catch (err: unknown) {
          galatTerakhir = err;
        }
        const berikutnya = egressPilihanTerakhirRef.current.get(credId);
        if (berikutnya === undefined || berikutnya === target) break;
        target = berikutnya;
      }
      // Hanya penyelesaian rantai terakhir yang mengumumkan hasil
      // dan memuat ulang — penyelesaian PUT usang tidak menimpa
      // keadaan pilihan terakhir.
      if (galatTerakhir) {
        const errMsg = galatTerakhir instanceof Error ? galatTerakhir.message : String(galatTerakhir);
        toast.error(t('penyedia.gagalUbahJalurKeluar', { pesan: errMsg }));
      } else {
        toast.success(t('penyedia.jalurKeluarDiperbaruiPesan'), t('penyedia.jalurKeluarDiperbarui'));
        await loadProviderDetails(selectedProvider.id);
      }
    } finally {
      egressBerjalanRef.current.delete(credId);
      egressPilihanTerakhirRef.current.delete(credId);
      setEgressPendingId((prev) => (prev === credId ? null : prev));
    }
  };

  const handleStrategyChange = async (newStrategy: 'round_robin' | 'priority') => {
    if (!selectedProvider) return;
    // B-1051 (K-10): lapis 1 di belakang tombol strategi yang
    // nonaktif selama pembaruan (pola B-1027) — ref sinkron agar
    // klik kedua sebelum render ulang pun tertahan.
    if (strategiBerjalanRef.current) return;
    strategiBerjalanRef.current = true;
    setIsUpdatingStrategy(true);
    try {
      await api.providers.setCredentialStrategy(selectedProvider.id, newStrategy);
      toast.success(t('penyedia.strategiDiubahPesan', { strategi: newStrategy === 'round_robin' ? t('penyedia.roundRobinBebanSeimbang') : t('penyedia.priorityFailoverUtamaCadangan') }), t('penyedia.strategiDiubah'));
      if (onUpdateProvider) {
        onUpdateProvider({ ...selectedProvider, credential_strategy: newStrategy });
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.gagalPerbaruiStrategi', { pesan: errMsg }));
    } finally {
      strategiBerjalanRef.current = false;
      setIsUpdatingStrategy(false);
    }
  };

  const handleRefreshOAuthSession = async (sessionId: string) => {
    if (!selectedProvider) return;
    // B-1051 (K-10): lapis 1 per sesi di belakang tombol segarkan
    // yang nonaktif selama refresh (pola B-1027, ref sinkron).
    if (refreshBerjalanRef.current === sessionId) return;
    refreshBerjalanRef.current = sessionId;
    setIsRefreshingOAuth(sessionId);
    try {
      await api.providers.refreshOAuth(selectedProvider.id, sessionId);
      toast.success(t('penyedia.tokenDiperbaruiPesan'), t('penyedia.tokenDiperbarui'));
      await loadProviderDetails(selectedProvider.id);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.gagalSegarkanToken', { pesan: errMsg }));
    } finally {
      if (refreshBerjalanRef.current === sessionId) refreshBerjalanRef.current = null;
      setIsRefreshingOAuth(null);
    }
  };

  const handleMuatKuota = async (sessionId: string, refresh: boolean) => {
    if (!selectedProvider) return;
    // B-1051 (keluarga K-10, temuan enumerasi kode): tombol Kuota/
    // Segarkan kuota hanya berpenjaga lapis 2 (disabled saat
    // memuat) — lapis 1 per sesi ditambahkan dengan pola yang sama.
    if (kuotaBerjalanRef.current.has(sessionId)) return;
    kuotaBerjalanRef.current.add(sessionId);
    setKuotaPerSesi((prev) => ({
      ...prev,
      [sessionId]: { ...prev[sessionId], memuat: true, galat: undefined },
    }));
    try {
      const data = await api.providers.oauthSessionQuota(selectedProvider.id, sessionId, refresh);
      setKuotaPerSesi((prev) => ({ ...prev, [sessionId]: { memuat: false, data } }));
    } catch {
      // Kegagalan jaringan/request: DTO kuota tidak tiba sama sekali.
      // Tampilkan galat lokal yang jujur menggantikan panel — status
      // gagal DI DALAM DTO (respons 200) ditangani KuotaSesiPanel.
      setKuotaPerSesi((prev) => ({
        ...prev,
        [sessionId]: { ...prev[sessionId], memuat: false, galat: true },
      }));
    } finally {
      kuotaBerjalanRef.current.delete(sessionId);
    }
  };

  const handleToggleOAuthSession = async (session: OAuthSession) => {
    if (!selectedProvider) return;
    // B-984: pertahanan lapis kedua di belakang tombol sesi yang
    // nonaktif — tidak ada PUT toggle kedua atas sesi yang sama
    // selama PUT pertamanya berjalan.
    if (togglingSessionId === session.id) return;
    setTogglingSessionId(session.id);
    try {
      await api.providers.toggleOAuthSession(selectedProvider.id, session.id, !session.enabled);
      toast.success(!session.enabled ? t('penyedia.akunDiaktifkan', { email: session.account_email }) : t('penyedia.akunDialihkanSiaga', { email: session.account_email }), t('penyedia.statusAkunDiubah'));
      await loadProviderDetails(selectedProvider.id);
      // FE-22: hitungan akun aktif pada ringkasan pool berubah.
      await onMutasiKredensial?.();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.gagalUbahStatusAkun', { pesan: errMsg }));
    } finally {
      setTogglingSessionId(null);
    }
  };

  const handleDeleteOAuthSession = async (session: OAuthSession) => {
    if (!selectedProvider) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingSessionIdRef.current !== null) return;
    deletingSessionIdRef.current = session.id;
    setDeletingSessionId(session.id);
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusAkunJudul', { email: session.account_email }),
        message: t('penyedia.hapusAkunPesan'),
        confirmText: t('penyedia.hapusAkun'),
        danger: true,
      });
      if (!confirmed) return;
      await api.providers.deleteOAuthSession(selectedProvider.id, session.id);
      toast.success(t('penyedia.akunDihapusPesan', { email: session.account_email }), t('penyedia.akunDihapus'));
      await loadProviderDetails(selectedProvider.id);
      // FE-22: hitungan akun pada ringkasan pool berubah.
      await onMutasiKredensial?.();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.gagalHapusAkun', { pesan: errMsg }));
    } finally {
      deletingSessionIdRef.current = null;
      setDeletingSessionId(null);
    }
  };

  const handleCreateKey = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — submit kedua saat
    // penyimpanan kredensial pertama berjalan ditolak di handler.
    if (isSavingKey) return;
    if (!selectedProvider) return;
    // B-690 (Fase 35): pertahanan lapis kedua di belakang tombol
    // submit yang nonaktif — submit formulir inline adalah tulis
    // yang membawa egress_pool_id pilihan operator; selama
    // sumber pools terkunci (B-682), pilihan itu bisa berasal
    // dari daftar basi, jadi tidak ada tulis kredensial dari
    // formulir ini sama sekali. Pilihan TIDAK dikosongkan
    // diam-diam: kredensial tersimpan tanpa pool yang operator
    // kira terpilih adalah sukses yang tidak jujur.
    if (poolsTerkunci) return;
    const keyLabel = labelEdit === null ? labelTampil : labelEdit.trim() || (isAntigravity ? t('penyedia.tokenSesiAntigravity') : inlineAuthTab === 'authlogin' ? t('penyedia.kredensialMasukAuth') : t('penyedia.namaBawaanKunciUtama'));
    const keySecret = inlineAuthTab === 'apikey'
      ? newKeyForm.api_key.trim()
      : (authExtractedToken.trim() || authFallbackInput.trim());

    if (!keySecret) {
      setGalatSecret(true);
      toast.error(t('penyedia.secretWajib'), t('penyedia.dataKredensialTidakLengkap'));
      return;
    }
    setGalatSecret(false);

    setIsSavingKey(true);
    try {
      if (isAntigravity) {
        const oauthRes = await api.providers.oauthExchange(selectedProvider.id, {
          code: keySecret,
          egress_pool_id: inlineEgressPoolId || undefined,
        });
        toast.success(t('penyedia.akunGoogleDihubungkan', { email: oauthRes.account_email || 'Antigravity' }), t('penyedia.akunDihubungkan'));
      } else {
        await api.credentials.create(selectedProvider.id, {
          label: keyLabel,
          api_key: keySecret,
          egress_pool_id: inlineEgressPoolId || undefined,
        });
        toast.success(t('penyedia.kredensialDitambahkanEnkripsi'), t('penyedia.kredensialDitambahkan'));
      }
      resetInlineForm();
      await loadProviderDetails(selectedProvider.id);
      // FE-22: kredensial/sesi baru mengubah hitungan ringkasan pool.
      await onMutasiKredensial?.();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(t('penyedia.gagalTambahKredensial', { pesan: errMsg }));
    } finally {
      setIsSavingKey(false);
    }
  };

  const formatExpiry = (expiresAtStr?: string) => {
    if (!expiresAtStr) return null;
    const expiresAt = new Date(expiresAtStr).getTime();
    // B-967: nilai terhadap state detak `sekarang`, bukan Date.now()
    // sesaat — lencana berubah status saat detak melewati kedaluwarsa.
    const diffMs = expiresAt - sekarang;
    if (diffMs <= 0) {
      return { text: t('penyedia.kedaluwarsaMenunggu'), color: 'text-red-400 bg-red-500/10 border-red-500/30' };
    }
    const diffMins = Math.round(diffMs / 60000);
    if (diffMins <= 15) {
      return { text: t('penyedia.kedaluwarsaDalamMenit', { menit: diffMins }), color: 'text-amber-400 bg-amber-500/10 border-amber-500/30' };
    }
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    return {
      text: hours > 0 ? t('penyedia.aktifDalamJamMenit', { jam: hours, menit: mins }) : t('penyedia.aktifDalamMenit', { menit: mins }),
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    };
  };

  const currentStrategy = selectedProvider?.credential_strategy || 'round_robin';

  return (
    <div className="space-y-3">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-text-primary flex items-center gap-1.5 min-w-0">
          <KeyRound className="w-3.5 h-3.5 text-accent-text flex-shrink-0" />
          <span className="truncate">{t('penyedia.kredensialPoolAkun')}</span>
        </span>
        {!isAddingKeyInline && (gagalMuat || directCredentials.length > 0 || oauthSessions.length > 0) && (
          <button
            type="button"
            onClick={bukaFormTambahInline}
            className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] whitespace-nowrap shrink-0 rounded-lg bg-accent text-white font-bold hover:bg-accent-hover transition-colors flex items-center gap-1 text-xs"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{isAntigravity ? t('penyedia.hubungkanAkunGoogle') : t('penyedia.tambahKunciTombol')}</span>
          </button>
        )}
      </div>

      {/* Universal Credential Strategy Control */}
      <div className="p-3 sm:p-5 rounded-xl border border-border bg-bg-surface-2/60 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-accent-text flex-shrink-0" />
            <div>
              <span className="text-xs font-bold text-text-primary block">{t('penyedia.strategiRotasi')}</span>
              <span className="text-[11px] text-text-muted">
                {t('penyedia.strategiRotasiDeskripsi')}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-bg-surface p-1 rounded-lg border border-border">
            <button
              type="button"
              aria-pressed={currentStrategy === 'round_robin'}
              disabled={isUpdatingStrategy}
              onClick={() => handleStrategyChange('round_robin')}
              className={`px-2 py-1 min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-[11px] font-semibold transition-colors flex items-center gap-1.5 ${
                currentStrategy === 'round_robin'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              {t('penyedia.roundRobin5050')}
            </button>
            <button
              type="button"
              aria-pressed={currentStrategy === 'priority'}
              disabled={isUpdatingStrategy}
              onClick={() => handleStrategyChange('priority')}
              className={`px-2 py-1 min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-[11px] font-semibold transition-colors flex items-center gap-1.5 ${
                currentStrategy === 'priority'
                  ? 'bg-accent text-white shadow-sm'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <Sliders className="w-3 h-3 shrink-0" />
              {t('penyedia.priorityFailover')}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-text-secondary leading-relaxed pl-6">
          {currentStrategy === 'round_robin'
            ? t('penyedia.strategiRoundRobinDeskripsi')
            : t('penyedia.strategiPriorityDeskripsi')}
        </p>
      </div>

      {/* Form Tambah Kredensial / Akun Baru Inline */}
      {isAddingKeyInline && (
        <div className="p-3 sm:p-5 rounded-xl border border-accent/40 bg-accent/5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-text-primary">
              {isAntigravity ? t('penyedia.hubungkanAntigravityTambahan') : t('penyedia.tambahKredensialBaru')}
            </span>
          </div>

          {/* Mode Switcher Tabs: Hanya untuk Provider Resmi NON-Antigravity */}
          {!isAntigravity && !isCustomProvider && (
            <div role="tablist" aria-label={t('penyedia.metodeAutentikasiKredensial')} className="flex border-b border-border/60 gap-3 text-xs">
              {/* B-1878 (supersesi sadar B-952): sub-tab ini tab sejati
                  (panel berganti), jadi pola tablist baku repo —
                  role=tab + aria-selected + tabpanel terhubung —
                  menggantikan aria-pressed keputusan B-952. */}
              <button
                type="button"
                role="tab" id="cred-tab-apikey" aria-controls="cred-tabpanel-apikey" aria-selected={inlineAuthTab === 'apikey'}
                onClick={() => setInlineAuthTab('apikey')}
                // B-1727 (ronde 1 Neon, UI #4): sub-tab desktop 30px,
                // bukan 28px (tab lokal di dalam drawer ≥ 30px).
                className={`min-h-[44px] sm:min-h-[30px] font-medium transition-colors flex items-center gap-1 ${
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
                onClick={() => setInlineAuthTab('authlogin')}
                // B-1727 (ronde 1 Neon, UI #4): sama seperti sub-tab di
                // atas — lantai desktop 30px.
                className={`min-h-[44px] sm:min-h-[30px] font-medium transition-colors flex items-center gap-1 ${
                  inlineAuthTab === 'authlogin'
                    ? 'border-b-2 border-accent text-accent-text font-semibold'
                    : 'text-text-muted hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-3 h-3 shrink-0" /> {t('penyedia.masukOauthRedirect')}
              </button>
            </div>
          )}

          {/* Banner Khusus Google Antigravity */}
          {isAntigravity && (
            <div className="p-2.5 rounded-lg bg-accent/10 border border-accent/20 text-xs text-text-secondary flex items-start gap-2">
              <Shield className="w-4 h-4 text-accent-text shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-text-primary block">{t('penyedia.mesinPertukaranToken')}</span>
                <span className="text-[11px] text-text-muted">
                  {t('penyedia.mesinPertukaranDeskripsi')}
                </span>
              </div>
            </div>
          )}

          <form
            noValidate
            onSubmit={handleCreateKey}
            {...(!isAntigravity && !isCustomProvider
              ? {
                  role: 'tabpanel' as const,
                  id: `cred-tabpanel-${inlineAuthTab}`,
                  'aria-labelledby': `cred-tab-${inlineAuthTab}`,
                }
              : {})}
            className="space-y-2.5 text-xs"
          >
            {!isAntigravity && (
              <div>
                {/* B-1024: penanda wajib semu dicabut — label memang
                    opsional-oleh-perilaku (handler mengganti kosong
                    dengan nama bawaan), jadi '*' dan required dibuang
                    dan bawaannya dinyatakan di teks bantu. */}
                <label htmlFor="cred-label" className="block text-[11px] font-medium text-text-secondary mb-1">{t('penyedia.labelKredensial')}</label>
                <input
                  id="cred-label"
                  type="text"
                  placeholder={t('penyedia.placeholderKunciUtama')}
                  value={labelTampil}
                  onChange={(e) => setLabelEdit(e.target.value)}
                  // B-1727 (ronde 1 Neon, UI #4): lantai formulir
                  // desktop 38px, bukan sm:min-h-0 (terukur 30px).
                  className="w-full px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs placeholder:text-text-muted outline-none focus:border-accent"
                />
                <p className="text-[11px] text-text-muted mt-1">
                  {t('penyedia.bolehKosongBawaan')}
                </p>
              </div>
            )}

            {inlineAuthTab === 'apikey' && !isAntigravity ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="cred-secret" className="text-[11px] font-medium text-text-secondary">{t('penyedia.kunciRahasiaApi')}</label>
                  {matchedPreset?.apiKeyHelpKey && (
                    <span className="text-[11px] text-accent-text font-mono">{t(matchedPreset.apiKeyHelpKey)}</span>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="cred-secret"
                    type={showNewKeySecret ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    placeholder={matchedPreset?.apiKeyPlaceholderKey ? t(matchedPreset.apiKeyPlaceholderKey) : t('penyedia.placeholderSecretKey')}
                    value={newKeyForm.api_key}
                    onChange={(e) => setNewKeyForm({ ...newKeyForm, api_key: e.target.value })}
                    aria-invalid={galatSecret ? true : undefined}
                    aria-describedby={galatSecret ? 'cred-secret-galat' : undefined}
                    // B-1727 (ronde 1 Neon, UI #4): sama seperti
                    // #cred-label di atas — lantai desktop 38px.
                    // Ronde 1 Neon PR #83: pr-12 ponsel agar hitbox
                    // tombol mata (44px + right-1 = 48px) tidak menimpa
                    // area teks; desktop tetap pr-9 (tombol 28px +
                    // right-1 = 32px ≤ 36px).
                    className="w-full px-2.5 py-1.5 pr-12 sm:pr-9 min-h-[44px] sm:min-h-[38px] bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs placeholder:text-text-muted outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewKeySecret(!showNewKeySecret)}
                    aria-pressed={showNewKeySecret}
                    aria-label={showNewKeySecret ? t('penyedia.sembunyikanKunciApi') : t('penyedia.tampilkanKunciApi')}
                    // B-1862: samakan ke pola keluarga B-1833 (44px ponsel /
                    // 28px desktop). Input pr-12 ponsel: hitbox tombol
                    // (44px + right-1 = 48px) pas dengan padding, teks
                    // tidak masuk ke bawah tombol; desktop pr-9 cukup
                    // (tombol 28px + right-1 = 32px ≤ 36px).
                    className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-md text-text-muted hover:text-white cursor-pointer"
                  >
                    {showNewKeySecret ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
                {galatSecret && (
                  <GalatField id="cred-secret-galat" className="text-[11px] text-status-error mt-1">
                    {t('penyedia.secretWajib')}
                  </GalatField>
                )}
              </div>
            ) : (
              <div className="space-y-2 pt-0.5">
                {matchedPreset?.authLoginUrl && (
                  <div className="flex items-center justify-between p-2 rounded-lg bg-bg-surface/80 border border-border/60">
                    <span className="text-[11px] text-text-secondary truncate">{matchedPreset.authLoginLabelKey ? t(matchedPreset.authLoginLabelKey) : t('penyedia.bukaHalamanMasuk')}</span>
                    <a
                      href={matchedPreset.authLoginUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1 min-h-[44px] sm:min-h-[28px] rounded bg-accent text-white font-semibold text-[11px] flex items-center gap-1 hover:opacity-90 flex-shrink-0"
                    >
                      {t('penyedia.bukaPortal')} <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
                <p className="text-[11px] text-text-muted">
                  {matchedPreset?.authInstructionsKey ? t(matchedPreset.authInstructionsKey) : t('penyedia.petunjukRedirectBawaan')}
                </p>
                <div>
                  <textarea
                    rows={2}
                    aria-label={t('penyedia.salinRedirectAria')}
                    placeholder={t('penyedia.placeholderRedirectKodePendek')}
                    value={authFallbackInput}
                    onChange={(e) => handleInlineFallbackChange(e.target.value)}
                    aria-invalid={galatSecret ? true : undefined}
                    aria-describedby={galatSecret ? 'cred-secret-galat' : undefined}
                    className="w-full px-2.5 py-1.5 bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs placeholder:text-text-muted outline-none focus:border-accent"
                  />
                  {galatSecret && (
                    <GalatField id="cred-secret-galat" className="text-[11px] text-status-error mt-1">
                      {t('penyedia.secretWajib')}
                    </GalatField>
                  )}
                  {authExtractedToken && (
                    <div className="mt-1.5 p-1.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-400 flex items-center gap-1.5">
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
              <label htmlFor="cred-egress" className="text-[11px] font-medium text-text-secondary mb-1 flex items-center gap-1">
                <Globe className="w-3 h-3 shrink-0 text-accent-text" />
                {t('penyedia.jalurKeluarEgressOpsional')}
              </label>
              <Select
                id="cred-egress"
                disabled={poolsTerkunci}
                value={inlineEgressPoolId}
                onChange={(val) => setInlineEgressPoolId(val)}
                placeholder={t('penyedia.ikutiPenyediaLangsung')}
                options={[
                  { value: '', label: t('penyedia.ikutiPenyediaLangsung'), description: t('penyedia.ikutiPenyediaDeskripsiKred') },
                  ...egressPools.map((ep) => ({
                    value: ep.id,
                    label: `${ep.name} (${ep.kind.toUpperCase()})`,
                    description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
                  })),
                ]}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-text-muted flex items-center gap-1">
                <Lock className="w-3 h-3 text-accent-text flex-shrink-0" /> {t('penyedia.enkripsiAes')}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={resetInlineForm} className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[30px] text-xs rounded-lg bg-bg-surface-2 text-text-primary border border-border hover:text-white transition-colors">{t('penyedia.batal')}</button>
                <button type="submit" disabled={isSavingKey || poolsTerkunci} className="px-2.5 py-1.5 min-h-[44px] sm:min-h-[38px] text-xs rounded-lg bg-accent text-white font-bold hover:bg-accent-hover transition-colors disabled:opacity-50 flex items-center gap-1">
                  {isSavingKey ? <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Check className="w-3.5 h-3.5 shrink-0" />}
                  {isAntigravity ? t('penyedia.verifikasiHubungkanAkun') : t('penyedia.simpanKredensial')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* POOL 1: OAuth Sessions (Google Antigravity & Multi-Account OAuth) */}
      {oauthSessions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs px-0.5">
            <span className="font-semibold text-text-primary flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-accent-text" />
              {t('penyedia.poolAkunGoogle', { total: oauthSessions.length, aktif: oauthSessions.filter((s) => s.enabled).length })}
            </span>
            <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-mono">
              <Clock className="w-3 h-3" /> {t('penyedia.workerSegarkanOtomatis')}
            </span>
          </div>

          <div className="space-y-2">
            {oauthSessions.map((session, index: number) => {
              const expiry = formatExpiry(session.expires_at);
              const isRefreshing = isRefreshingOAuth === session.id;
              const kuota = kuotaPerSesi[session.id];

              return (
                // B-1064: baris nonaktif TIDAK lagi diredam opacity-70
                // utuh (teks redup efektif gugur ke ±3,5:1 di atas latar
                // drawer). Keadaan nonaktif dikodekan lencana/teks
                // status; teks token PENUH lulus AA di atas latar
                // efektif baris: redup ≥5,64:1, sekunder ≥8,50:1
                // (dikunci kontras-token.spec.ts B-1064). Berlaku juga
                // untuk baris kredensial langsung nonaktif di bawah.
                // Disposisi Neon ronde 1 PR #81 (temuan 6): padding
                // kartu sesi OAuth diselaraskan ke p-3 sm:p-5 seperti
                // kartu kredensial langsung (B-1850) — keduanya kartu
                // panel yang sama.
                <div
                  key={session.id}
                  className={`p-3 sm:p-5 rounded-xl border transition-all ${
                    session.enabled
                      ? 'border-border bg-bg-surface-2/70 shadow-sm'
                      : 'border-border/60 bg-bg-surface-2/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {/* B-1437: backend tidak pernah menerbitkan avatar_url —
                          avatar selalu inisial huruf dari email akun. */}
                      <div className="w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center font-bold text-accent-text text-xs shrink-0">
                        {(session.account_email || 'G')[0].toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {/* B-998: email sesi terpotong tanpa jalur baca
                              penuh — nilai penuhnya tidak tampil di mana
                              pun, jadi span ini membawa title. */}
                          <span className="font-bold text-text-primary text-xs truncate" title={session.account_email || undefined}>
                            {session.account_email || t('penyedia.akunGoogle')}
                          </span>
                          {session.account_name && (
                            <span className="text-[11px] text-text-muted truncate hidden sm:inline" title={session.account_name}>
                              ({session.account_name})
                            </span>
                          )}
                          {currentStrategy === 'priority' && (
                            <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase ${
                              credentials.some((c) => c.id === session.credential_id && c.is_primary) ? 'bg-accent/20 text-accent-text border border-accent/40' : 'bg-bg-surface text-text-muted border border-border'
                            }`}>
                              {/* B-1255: "Utama" dari penanda seleksi server
                                  (is_primary pada kredensial sesi ini),
                                  bukan indeks daftar yang terbaru-dulu.
                                  B-1293: nomor cadangan dari peringkat
                                  failover kredensial sesi ini; cadangan
                                  terakhir adalah hitungan posisional lama,
                                  hanya untuk sesi yang kredensialnya
                                  tidak ada pada daftar termuat. */}
                              {credentials.some((c) => c.id === session.credential_id && c.is_primary)
                                ? t('penyedia.utama')
                                : t('penyedia.cadanganNomor', { nomor: peringkatCadangan.get(session.credential_id) ?? oauthSessions.slice(0, index + 1).filter((s) => !credentials.some((c) => c.id === s.credential_id && c.is_primary)).length })}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-1">
                          {/* Polesan P-14: lencana status memakai Badge
                              bersama (dulu buatan tangan di berkas ini). */}
                          <Badge variant={session.enabled ? 'success' : 'neutral'} dot>
                            {session.enabled ? t('penyedia.aktif') : t('penyedia.siaga')}
                          </Badge>

                          {expiry && (
                            <span className={`px-1.5 py-0.5 rounded text-[11px] font-mono border ${expiry.color}`}>
                              {expiry.text}
                            </span>
                          )}

                          {session.last_refresh_error ? (
                            <span className="px-1.5 py-0.5 rounded text-[11px] bg-red-500/10 text-red-400 border border-red-500/30 truncate max-w-[200px]" title={session.last_refresh_error}>
                              {t('penyedia.gagalRefresh', { pesan: session.last_refresh_error })}
                            </span>
                          ) : (
                            <span className="text-[11px] text-text-muted hidden md:inline">
                              {t('penyedia.segarkanOtomatisAktif')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions: Siaga Toggle, Refresh Now, Delete */}
                    <div className="flex items-center gap-2 shrink-0 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleToggleOAuthSession(session)}
                        disabled={togglingSessionId === session.id}
                        title={session.enabled ? t('penyedia.alihkanSiagaTitle') : t('penyedia.aktifkanAkun')}
                        aria-label={session.enabled ? t('penyedia.nonaktifkanOauthSiagaAria') : t('penyedia.aktifkanOauthAria')}
                        className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${
                          session.enabled
                            ? 'bg-bg-surface border-border text-amber-400 hover:bg-amber-500/10 hover:border-amber-500/30'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="text-[11px] font-medium hidden sm:inline">
                          {session.enabled ? t('penyedia.siaga') : t('penyedia.aktifkan')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRefreshOAuthSession(session.id)}
                        disabled={isRefreshing}
                        title={t('penyedia.segarkanTokenTitle')}
                        aria-label={t('penyedia.segarkanTokenTitle')}
                        className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-accent-text' : ''}`} aria-hidden="true" />
                      </button>

                      {/* Kuota: klik pertama memuat (cache backend), sesudah
                          data tampil tombol yang sama menjadi Segarkan
                          (refresh=true) — satu tombol, bukan dua. */}
                      <button
                        type="button"
                        onClick={() => void handleMuatKuota(session.id, Boolean(kuota?.data))}
                        disabled={kuota?.memuat}
                        title={kuota?.data ? t('penyedia.segarkanKuotaUpstream') : t('penyedia.lihatKuotaAkun')}
                        aria-label={kuota?.data ? t('penyedia.segarkanKuotaAkunAria', { email: session.account_email }) : t('penyedia.lihatKuotaAkunAria', { email: session.account_email })}
                        className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
                      >
                        {kuota?.memuat ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-text" aria-hidden="true" />
                        ) : (
                          <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span className="text-[11px] font-medium hidden sm:inline">
                          {kuota?.data ? t('penyedia.segarkan') : t('penyedia.kuota')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteOAuthSession(session)}
                        disabled={deletingSessionId === session.id}
                        title={t('penyedia.hapusAkunPoolTitle')}
                        aria-label={t('penyedia.hapusOauthPoolAria')}
                        className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-red-400 hover:bg-red-500/10 hover:border-red-500/30 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Selector Jalur Keluar (Egress Proxy) */}
                  <div className="mt-2.5 pt-2 border-t border-border/40 flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1.5 sm:gap-2">
                    <span className="text-text-muted text-[11px] flex items-center gap-1 shrink-0">
                      <Globe className="w-3 h-3 text-accent-text" aria-hidden="true" />
                      {t('penyedia.jalurKeluarProksiLabel')}
                    </span>
                    <div className="w-full sm:w-56 shrink-0" aria-busy={egressPendingId === session.credential_id}>
                      <Select
                        disabled={poolsTerkunci}
                        variant="compact"
                        className="[&>button]:min-h-[44px] [&>button]:sm:min-h-[32px]"
                        aria-label={t('penyedia.jalurKeluarUntukAkunAria', { email: session.account_email || t('penyedia.akunGoogle') })}
                        value={session.egress_pool_id || ''}
                        onChange={(val) => handleUpdateAccountEgress(session.credential_id, val || null)}
                        placeholder={t('penyedia.ikutiPenyediaLangsung')}
                        options={[
                          { value: '', label: t('penyedia.ikutiPenyediaLangsung') },
                          ...egressPools.map((ep) => ({
                            value: ep.id,
                            label: `${ep.name} (${ep.kind.toUpperCase()})`,
                            description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
                          })),
                        ]}
                      />
                    </div>
                  </div>

                  {/* Panel Kuota: seksi di dalam kartu sesi yang sama
                      (tanpa kartu bertumpuk baru), hanya tampil sesudah
                      tombol Kuota diklik untuk sesi ini. */}
                  {kuota && (
                    <div className="mt-2.5 pt-2.5 border-t border-border/40">
                      {kuota.galat ? (
                        <div className="p-2 rounded-lg border text-[11px] leading-relaxed bg-red-500/10 text-red-400 border-red-500/30" role="alert">
                          {t('penyedia.gagalMuatKuotaCoba')}
                        </div>
                      ) : kuota.data ? (
                        // B-1007: hasil kuota sukses tiba asinkron
                        // sesudah klik — bungkus panel dalam live
                        // region sopan (role="status" +
                        // aria-live="polite", pola B-968) agar
                        // terumumkan. Cabang galat di atas SUDAH
                        // role="alert" dan tidak disentuh.
                        <div role="status" aria-live="polite">
                          <KuotaSesiPanel data={kuota.data} />
                        </div>
                      ) : (
                        <p role="status" aria-live="polite" className="text-[11px] text-text-muted">{t('penyedia.memuatKuota')}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* POOL 2: Kredensial Standar (Non-OAuth atau Kunci API Reguler) */}
      {directCredentials.length > 0 && (
        <div className="space-y-2">
          {oauthSessions.length > 0 && (
            <div className="flex items-center justify-between text-xs px-0.5 pt-2">
              <span className="font-semibold text-text-primary flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                {tJamak('penyedia.kunciApiRegulerSatu', 'penyedia.kunciApiRegulerLain', directCredentials.length, { total: directCredentials.length, aktif: directCredentials.filter((c) => c.enabled).length })}
              </span>
            </div>
          )}
          {directCredentials.map((cred, index: number) => (
            <div
              key={cred.id}
              className={`p-3 sm:p-5 rounded-xl border flex flex-col gap-1.5 transition-all ${
                cred.enabled
                  ? 'border-border bg-bg-surface-2/40'
                  : 'border-border/60 bg-bg-surface-2/15'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {/* B-902: kata status titik+teks mengikuti pola lencana
                      sesi di berkas ini — status tidak lagi warna semata. */}
                  <Badge variant={cred.enabled ? 'success' : 'neutral'} dot className="shrink-0">
                    {cred.enabled ? t('penyedia.aktif') : t('penyedia.siaga')}
                  </Badge>
                  {/* B-998: label kredensial terpotong tanpa jalur baca
                      penuh — tidak ada UI ubah label, jadi span ini
                      membawa title dengan label penuhnya. */}
                  <span className="font-bold text-text-primary text-xs truncate" title={cred.label}>{cred.label}</span>
                  {currentStrategy === 'priority' && (
                    <span className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase shrink-0 ${
                      cred.is_primary ? 'bg-accent/20 text-accent-text border border-accent/40' : 'bg-bg-surface text-text-muted border border-border'
                    }`}>
                      {/* B-1255: "Utama" dari penanda seleksi server
                          (is_primary), bukan indeks daftar terbaru-dulu.
                          B-1293: nomor cadangan dari peringkat failover
                          (peringkatCadangan), bukan posisi daftar. */}
                      {cred.is_primary
                        ? t('penyedia.utama')
                        : t('penyedia.cadanganNomor', { nomor: peringkatCadangan.get(cred.id) ?? '' })}
                    </span>
                  )}
                  <span className="text-[11px] text-text-muted font-mono truncate hidden sm:inline">{cred.masked_hint || 'sk-****'}</span>
                  <button
                    type="button"
                    onClick={() => void copyWithFeedback(cred.masked_hint || '', t('penyedia.kunciBertopengDisalin'), () => tandaiTersalinToken(cred.id))}
                    aria-label={t('penyedia.salinPetunjukToken')}
                    className="text-text-muted hover:text-white flex-shrink-0 min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center cursor-pointer"
                  >
                    {copiedTokenId === cred.id ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                  </button>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleKey(cred)}
                    disabled={togglingKeyId === cred.id}
                    title={cred.enabled ? t('penyedia.alihkanSiaga') : t('penyedia.aktifkan')}
                    aria-label={cred.enabled ? t('penyedia.nonaktifkanKunciSiagaAria') : t('penyedia.aktifkanKunciApiAria')}
                    className={`p-1.5 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-[11px] min-h-[44px] sm:min-h-[36px] min-w-[44px] sm:min-w-0 justify-center disabled:opacity-50 disabled:cursor-not-allowed ${
                      cred.enabled
                        ? 'text-amber-400 hover:bg-amber-500/10'
                        : 'text-emerald-400 hover:bg-emerald-500/10'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="text-[11px] hidden sm:inline">{cred.enabled ? t('penyedia.siaga') : t('penyedia.aktif')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteKey(cred)}
                    disabled={deletingKeyId === cred.id}
                    aria-label={t('penyedia.hapusKunciApiAria')}
                    className="p-1.5 rounded-md text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="pt-1.5 border-t border-border/40 flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1.5 sm:gap-2">
                <span className="text-text-muted text-[11px] flex items-center gap-1 shrink-0">
                  <Globe className="w-3 h-3 text-accent-text" aria-hidden="true" />
                  {t('penyedia.jalurKeluarProksiLabel')}
                </span>
                <div className="w-full sm:w-56 shrink-0" aria-busy={egressPendingId === cred.id}>
                  <Select
                    disabled={poolsTerkunci}
                    variant="compact"
                    className="[&>button]:min-h-[44px] [&>button]:sm:min-h-[32px]"
                    aria-label={t('penyedia.jalurKeluarUntukKredensialAria', { label: cred.label })}
                    value={cred.egress_pool_id || ''}
                    onChange={(val) => handleUpdateAccountEgress(cred.id, val || null)}
                    placeholder={t('penyedia.ikutiPenyediaLangsung')}
                    options={[
                      { value: '', label: t('penyedia.ikutiPenyediaLangsung') },
                      ...egressPools.map((ep) => ({
                        value: ep.id,
                        label: `${ep.name} (${ep.kind.toUpperCase()})`,
                        description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
                      })),
                    ]}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {directCredentials.length === 0 && oauthSessions.length === 0 && !isAddingKeyInline && (
        <div className="p-3 sm:p-5 rounded-xl border border-dashed border-border text-center space-y-2">
          <KeyRound className="w-8 h-8 text-text-muted mx-auto" aria-hidden="true" />
          <p className="text-xs text-text-secondary">
            {gagalMuat
              ? t('penyedia.kredensialBelumDimuat')
              : isAntigravity
                ? t('penyedia.belumAdaAntigravity')
                : t('penyedia.belumAdaKredensialPenyedia')}
          </p>
          {!gagalMuat && (
            <Button
              variant="primary"
              size="sm"
              onClick={bukaFormTambahInline}
              icon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
              className="min-h-[44px] sm:min-h-[38px]"
            >
              {isAntigravity ? t('penyedia.hubungkanGooglePertama') : t('penyedia.tambahKunciApiPertama')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
