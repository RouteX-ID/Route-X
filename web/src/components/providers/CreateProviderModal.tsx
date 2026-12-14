import React, { useEffect, useRef, useState } from 'react';
import type { Provider, EgressPool } from '../../types';
import type { api as apiClient } from '../../api/client';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import { Checkbox } from '../common/Checkbox';
import {
  Server,
  Plus,
  RefreshCw,
  CheckCircle2,
  Globe,
  Activity,
  Eye,
  EyeOff,
  Check,
  ChevronDown,
  ChevronUp,
  Shield,
  KeyRound,
  ArrowUpRight,
  ExternalLink,
  Lock,
  XCircle,
  Users,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  KNOWN_PROVIDERS,
  ProviderBrandIcon,
  type KnownProviderPreset,
} from './ProviderIcons';
import { matchExistingProvider, slugNamaProvider, galatProviderBaru, pesanHasilSinkron, type GalatProviderBaru } from './providerMatching';
import { GalatField } from '../common/GalatField';
import { extractAuthTokenFromInput, type PetunjukEkstraksi } from '../../utils/authExtractor';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';
import { useToast } from '../../context/ToastContext';
import { usePenjagaPerubahan } from '../../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../../lib/useDaftarkanPemeriksaKotor';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { bahasaAktif } from '../../lib/bahasa/inti';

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
}

export const CreateProviderModal: React.FC<CreateProviderModalProps> = ({
  isOpen,
  onClose,
  selectedPreset: initialPreset,
  providers = [],
  egressPools = [],
  isProvidersError = false,
  isPoolsError = false,
  loadData,
  toast,
  handleOpenDrawer,
  api,
  targetProviderOverride,
}) => {
  const { t, tJamak } = useBahasa();
  const [currentPreset, setCurrentPreset] = useState<KnownProviderPreset | null>(initialPreset);
  const [showPresetPicker, setShowPresetPicker] = useState<boolean>(false);

  const [modalMode, setModalMode] = useState<'add_to_pool' | 'create_new'>('create_new');
  const [targetExistingProvider, setTargetExistingProvider] = useState<Provider | null>(null);
  // PR-I3 (temuan Blacksmith #2): label bawaan yang belum disentuh
  // disimpan sebagai deskriptor kunci (null-state edit), bukan
  // string jadi — ganti bahasa saat form terbuka mengubah label
  // bawaan yang tampil & tersimpan, edit manual dipertahankan.
  type LabelBawaan = { kunci: KunciBahasa } | { kosong: true };
  const [accountLabelEdit, setAccountLabelEdit] = useState<string | null>(null);
  const [labelBawaan, setLabelBawaan] = useState<LabelBawaan>({ kosong: true });
  const labelBawaanTeks = 'kunci' in labelBawaan ? t(labelBawaan.kunci) : '';
  const accountLabel = accountLabelEdit ?? labelBawaanTeks;
  const pasangLabelBawaan = (bawaan: LabelBawaan) => {
    setLabelBawaan(bawaan);
    setAccountLabelEdit(null);
  };

  const [authTab, setAuthTab] = useState<'apikey' | 'oauth'>('apikey');
  const [quickApiKey, setQuickApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [authFallbackInput, setAuthFallbackInput] = useState('');
  const [authExtractedToken, setAuthExtractedToken] = useState('');
  const [authExtractionHint, setAuthExtractionHint] = useState<PetunjukEkstraksi | null>(null);
  const [socketPingStatus, setSocketPingStatus] = useState<{ testing: boolean; latency?: number; ok?: boolean } | null>(null);
  // B-1051: ref sinkron penjaga lapis 1 handleTestSocket.
  const socketTestingRef = useRef(false);
  const [selectedEgressPoolId, setSelectedEgressPoolId] = useState('');
  const [syncAfterSave, setSyncAfterSave] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  // B-945: galat validasi per-field tampil inline terasosiasi ke
  // field-nya (GalatField pola B-812/B-926) — pesan dari
  // galatProviderBaru (satu sumber dengan validasiProviderBaru);
  // toast dipertahankan sebagai pengumuman tambahan.
  const [galatProvider, setGalatProvider] = useState<GalatProviderBaru | null>(null);
  const [galatToken, setGalatToken] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savingStep, setSavingStep] = useState('');

  const [newProv, setNewProv] = useState({
    name: '',
    display_name: '',
    kind: 'openai' as Provider['kind'],
    base_url: 'https://api.openai.com/v1',
    priority: 100,
    weight: 100,
    timeout_ms: 30000,
    egress_pool_id: undefined as string | undefined,
  });

  const { confirmModal } = useToast();
  // Potret isian form tepat sesudah preset terakhir diterapkan (V-FF-09):
  // klik preset dulu menimpa SELURUH isian form tanpa konfirmasi, termasuk
  // nama/base URL/API key yang sudah diketik operator. Kini penyimpangan
  // dari potret ini berarti ada isian manual yang akan hilang.
  // B-1235: potret diperluas dengan `kind` agar penjaga tutup di
  // bawah menilai himpunan field yang sama dengan penjaga
  // ganti-preset. Kekotoran label akun dinilai dari null-state
  // edit di atas (PR-I3 #2), bukan potret string.
  const potretFormRef = useRef<{ name: string; display_name: string; base_url: string; kind: string } | null>(null);

  const setupPreset = (preset: KnownProviderPreset | null) => {
    setCurrentPreset(preset);
    if (preset) {
      const matched = targetProviderOverride || matchExistingProvider(preset, providers);
      if (matched) {
        setTargetExistingProvider(matched);
        setModalMode('add_to_pool');
        const isOauth = preset.authLoginType === 'oauth_fallback';
        setAuthTab(isOauth ? 'oauth' : 'apikey');
        pasangLabelBawaan(
          isOauth || preset.accountLabelPlaceholderKey
            ? { kosong: true }
            : { kunci: 'penyedia.akunTambahan' },
        );
        potretFormRef.current = {
          name: newProv.name,
          display_name: newProv.display_name,
          base_url: newProv.base_url,
          kind: newProv.kind,
        };
      } else {
        setTargetExistingProvider(null);
        setModalMode('create_new');
        setAuthTab(preset.authLoginType === 'oauth_fallback' ? 'oauth' : 'apikey');
        pasangLabelBawaan({ kunci: 'penyedia.akunUtama' });
        const provBaru = {
          name: preset.name,
          display_name: preset.displayName,
          kind: preset.kind,
          base_url: preset.baseUrl,
          priority: preset.defaultPriority,
          weight: preset.defaultWeight,
          timeout_ms: 30000,
          egress_pool_id: undefined as string | undefined,
        };
        setNewProv(provBaru);
        potretFormRef.current = {
          name: provBaru.name,
          display_name: provBaru.display_name,
          base_url: provBaru.base_url,
          kind: provBaru.kind,
        };
      }
    } else {
      setTargetExistingProvider(null);
      setModalMode('create_new');
      setAuthTab('apikey');
      pasangLabelBawaan({ kunci: 'penyedia.kunciUtama' });
      const provBaru = {
        name: 'custom-provider',
        display_name: t('penyedia.penyediaKustom'),
        kind: 'openai_compatible' as Provider['kind'],
        base_url: 'https://api.openai-proxy.local/v1',
        priority: 100,
        weight: 100,
        timeout_ms: 30000,
        egress_pool_id: undefined as string | undefined,
      };
      setNewProv(provBaru);
      potretFormRef.current = {
        name: provBaru.name,
        display_name: provBaru.display_name,
        base_url: provBaru.base_url,
        kind: provBaru.kind,
      };
    }
  };

  // Klik preset dari pemilih: konfirmasi dulu bila ada isian manual yang
  // akan tertimpa (V-FF-09). Pembukaan modal (setupPreset dari effect)
  // tidak melewati penjaga ini karena form memang masih segar.
  const pilihPreset = async (preset: KnownProviderPreset | null) => {
    const potret = potretFormRef.current;
    const isianBerubah =
      quickApiKey.trim() !== '' ||
      authFallbackInput.trim() !== '' ||
      (potret !== null &&
        (potret.name !== newProv.name ||
          potret.display_name !== newProv.display_name ||
          potret.base_url !== newProv.base_url));
    if (isianBerubah) {
      const ok = await confirmModal({
        title: t('penyedia.gantiPresetJudul'),
        message: t('penyedia.gantiPresetPesan'),
        confirmText: t('penyedia.yaGantiPreset'),
        cancelText: t('penyedia.batal'),
      });
      if (!ok) return;
    }
    setupPreset(preset);
  };

  // Inisialisasi HANYA saat modal berubah tertutup -> terbuka (audit F7):
  // versi lama menyertakan `providers` pada dependensi effect, sehingga
  // setiap refetch daftar provider (fokus jendela, invalidasi mutasi)
  // menjalankan ulang setup dan mengosongkan API key yang sedang diketik
  // operator di tengah pengisian form.
  const prevOpenRef = useRef(false);
  useEffect(() => {
    const baruBuka = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (baruBuka) {
      setQuickApiKey('');
      setAuthFallbackInput('');
      setAuthExtractedToken('');
      setAuthExtractionHint(null);
      setShowApiKey(false);
      setSelectedEgressPoolId('');
      setSocketPingStatus(null);
      setIsSaving(false);
      setSavingStep('');
      setGalatProvider(null);
      setGalatToken(false);
      setShowPresetPicker(!initialPreset);
      setupPreset(initialPreset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPreset, targetProviderOverride]);

  const handleFallbackInputChange = (val: string) => {
    setAuthFallbackInput(val);
    const res = extractAuthTokenFromInput(val);
    setAuthExtractedToken(res.token);
    setAuthExtractionHint(res.petunjuk ?? null);
  };

  const handleTestSocket = async () => {
    // B-1051 (Putaran #19 K-10): lapis 1 di belakang tombol uji
    // socket yang ber-isLoading (ref sinkron — klik kedua sebelum
    // render ulang pun tertahan).
    if (socketTestingRef.current) return;
    socketTestingRef.current = true;
    setSocketPingStatus({ testing: true });
    const start = performance.now();
    // Uji per endpoint dengan controller + tenggat SENDIRI (audit3 V-FF-22):
    // versi lama memakai satu controller 4 detik untuk rantai tiga fetch —
    // endpoint pertama yang lambat menghabiskan seluruh anggaran sehingga
    // fallback tak pernah sempat dicoba; dan fallback hanya berjalan saat
    // fetch MENOLAK, padahal jawaban HTTP 404 (endpoint tidak ada) justru
    // alasan utama mencoba endpoint berikutnya.
    const targetUrl = (newProv.base_url || '').replace(/\/+$/, '');
    const kandidat = ['/models', '/api/tags', '/v1/models'];
    let berhasil = false;
    for (const suffix of kandidat) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(`${targetUrl}${suffix}`, { method: 'GET', signal: controller.signal });
        if (res.ok) {
          berhasil = true;
          break;
        }
        // Status gagal (mis. 404): lanjut ke kandidat berikutnya.
      } catch {
        // Jaringan/abort pada kandidat ini: lanjut ke kandidat berikutnya.
      } finally {
        clearTimeout(timer);
      }
    }
    const latency = Math.round(performance.now() - start);
    socketTestingRef.current = false;
    setSocketPingStatus({ testing: false, latency, ok: berhasil });
  };

  const switchToCreateNew = () => {
    setModalMode('create_new');
    if (currentPreset) {
      const existingCount = (providers || []).filter(
        (p) => p.kind === currentPreset.kind || p.name === currentPreset.name || p.name.startsWith(currentPreset.name + '-')
      ).length;
      const uniqueName = existingCount > 0 ? `${currentPreset.name}-${existingCount + 1}` : currentPreset.name;
      setNewProv({
        name: uniqueName,
        display_name: currentPreset.displayName,
        kind: currentPreset.kind,
        base_url: currentPreset.baseUrl,
        priority: currentPreset.defaultPriority,
        weight: currentPreset.defaultWeight,
        timeout_ms: 30000,
        egress_pool_id: undefined,
      });
      // B-1235: beralih mode lewat tombol banner adalah penetapan
      // ulang yang disengaja operator, bukan edit draf — label
      // kembali ke bawaan belum-tersentuh hasil alih mode ini.
      pasangLabelBawaan({ kunci: 'penyedia.akunUtama' });
      potretFormRef.current = {
        name: uniqueName,
        display_name: currentPreset.displayName,
        base_url: currentPreset.baseUrl,
        kind: currentPreset.kind,
      };
    }
  };

  const switchAddToPool = () => {
    if (targetExistingProvider) {
      setModalMode('add_to_pool');
      const isOauth = currentPreset?.authLoginType === 'oauth_fallback';
      setAuthTab(isOauth ? 'oauth' : 'apikey');
      // B-1235: sama seperti switchToCreateNew — alih mode yang
      // disengaja menetapkan ulang label bawaan belum-tersentuh.
      pasangLabelBawaan(
        isOauth || currentPreset?.accountLabelPlaceholderKey
          ? { kosong: true }
          : { kunci: 'penyedia.akunTambahan' },
      );
    }
  };

  const effectiveApiKey = authTab === 'apikey'
    ? quickApiKey.trim()
    : (authExtractedToken.trim() || authFallbackInput.trim());

  // B-488: simpan terblokir selama sumber referensi gagal dimuat.
  const sumberGagalBagian: string[] = [];
  if (isProvidersError) sumberGagalBagian.push(t('penyedia.daftarPenyedia'));
  if (isPoolsError) sumberGagalBagian.push(t('penyedia.daftarPoolEgress'));
  const sumberGagalModal = sumberGagalBagian.length > 0 ? sumberGagalBagian.join(t('penyedia.danGabung')) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — POST provider/kredensial
    // tidak idempoten; submit kedua saat simpan pertama berjalan ditolak.
    if (isSaving) return;
    if (sumberGagalModal) {
      toast.error(
        t('penyedia.belumDapatSimpan', { daftar: sumberGagalModal }),
        t('penyedia.daftarGagalDimuatJudul')
      );
      return;
    }
    setIsSaving(true);

    if (modalMode === 'add_to_pool' && targetExistingProvider) {
      try {
        if (!effectiveApiKey) {
          setGalatToken(true);
          toast.error(t('penyedia.tokenWajib'), t('penyedia.dataPenyediaTidakLengkap'));
          setIsSaving(false);
          return;
        }
        setGalatToken(false);

        // FE-03 (issue #49, temuan Neon ronde 2 PR #53): penentu jalur
        // saat submit HANYA tab yang sedang aktif. authLoginType
        // 'oauth_fallback' hanya mengatur tab bawaan saat inisialisasi
        // preset — operator yang berpindah ke tab API Key & Token dan
        // mengisi kunci harus berakhir di credentials.create, bukan
        // dipaksa menukar token OAuth.
        const isOauth = authTab === 'oauth';

        if (isOauth) {
          setSavingStep(t('penyedia.menukarTokenOauthPool'));
          const oauthRes = await api.providers.oauthExchange(targetExistingProvider.id, {
            code: effectiveApiKey,
            egress_pool_id: selectedEgressPoolId || undefined,
          });
          toast.success(t('penyedia.akunGoogleDitambahkan', { email: oauthRes.account_email || 'Antigravity' }), t('penyedia.akunDitambahkan'));
        } else {
          setSavingStep(t('penyedia.menyimpanEnkripsiKredensial'));
          const finalLabel = accountLabel.trim() || t('penyedia.kredensialBawaanNomor', { nomor: Date.now().toString().slice(-4) });
          await api.credentials.create(targetExistingProvider.id, {
            label: finalLabel,
            api_key: effectiveApiKey,
            egress_pool_id: selectedEgressPoolId || undefined,
          });
          toast.success(t('penyedia.kredensialDitambahkanPool', { label: finalLabel, nama: targetExistingProvider.display_name || targetExistingProvider.name }), t('penyedia.kredensialDitambahkan'));
        }

        if (syncAfterSave) {
          setSavingStep(t('penyedia.menyinkronkanModel'));
          try {
            const syncRes = await api.providers.syncModels(targetExistingProvider.id);
            // Kegagalan parsial (HTTP 200, sebagian model gagal
            // disimpan / model basi) tidak boleh tenggelam di
            // notifikasi sukses akun (temuan Blacksmith ronde 2
            // PR #167): akun tetap sukses, hasil sinkron
            // diperingatkan terpisah.
            if ((syncRes.failed_count ?? 0) > 0 || (syncRes.stale_models?.length ?? 0) > 0) {
              toast.warn(
                pesanHasilSinkron(
                  syncRes,
                  targetExistingProvider.display_name || targetExistingProvider.name,
                  bahasaAktif(),
                ),
              );
            }
          } catch {
            // Non-blocking sync error
          }
        }

        await loadData();
        onClose();
        handleOpenDrawer(targetExistingProvider, 'credentials');
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        toast.error(t('penyedia.gagalTambahKredensialPool', { pesan: errMsg }));
      } finally {
        setIsSaving(false);
        setSavingStep('');
      }
    } else {
      // Validasi form provider baru (V-FF-09): nama & base_url wajib sah
      // dan slug hasil normalisasi tidak boleh menabrak provider lain.
      // Versi lama mengirim apa adanya dan menormalisasi nama secara
      // diam-diam di tengah jalan.
      const galatForm = galatProviderBaru(newProv, providers);
      if (galatForm) {
        setGalatProvider(galatForm);
        toast.error(galatForm.pesan, t('penyedia.dataPenyediaTidakLengkap'));
        setIsSaving(false);
        return;
      }
      setGalatProvider(null);
      setIsSaving(true);
      setSavingStep(t('penyedia.mendaftarkanProvider'));

      try {
        const created = await api.providers.create({
          ...newProv,
          name: slugNamaProvider(newProv.name),
          display_name: newProv.display_name.trim(),
          base_url: newProv.base_url.trim(),
          egress_pool_id: selectedEgressPoolId || undefined,
        });

        // Catatan/peringatan disimpan sebagai thunk, BUKAN string
        // jadi (temuan Blacksmith ronde 3 PR #167): bahasa bisa
        // berganti selama await berikutnya (termasuk loadData),
        // jadi terjemahan baru dijalankan saat toast ditampilkan
        // agar bungkus dan isi toast sebahasa (bahasaAktif saat
        // tampil).
        let authNote: (() => string) | null = null;
        let authWarning: (() => string) | null = null;
        if (effectiveApiKey) {
          if (authTab === 'oauth') {
            setSavingStep(t('penyedia.menukarTokenOauthWorker'));
            try {
              const oauthRes = await api.providers.oauthExchange(created.id, {
                code: effectiveApiKey,
                // FE-04 (issue #49): teruskan pool egress pilihan
                // operator — tanpa ini penukaran token berjalan dari
                // IP server, menembus kebijakan egress (mode
                // add_to_pool sudah meneruskannya).
                egress_pool_id: selectedEgressPoolId || undefined,
              });
              const email = oauthRes.account_email || 'Antigravity';
              authNote = () => t('penyedia.akunGoogleTerhubung', { email });
            } catch (oauthErr: unknown) {
              const errMsg = oauthErr instanceof Error ? oauthErr.message : String(oauthErr);
              authWarning = () => t('penyedia.autentikasiOauthGagal', { pesan: errMsg });
            }
          } else {
            setSavingStep(t('penyedia.menyimpanEnkripsiKredensialBesar'));
            try {
              const finalLabel = accountLabel.trim() || t('penyedia.namaBawaanKunciUtama');
              await api.credentials.create(created.id, {
                label: finalLabel,
                api_key: effectiveApiKey,
              });
              authNote = () => t('penyedia.kredensialTersimpan');
            } catch (keyErr: unknown) {
              const errMsg = keyErr instanceof Error ? keyErr.message : String(keyErr);
              authWarning = () => t('penyedia.kredensialGagalSimpan', { pesan: errMsg });
            }
          }
        }

        let pulledCount = 0;
        let syncWarning: (() => string) | null = null;
        if (syncAfterSave && (effectiveApiKey || currentPreset?.authLoginType === 'local_socket')) {
          setSavingStep(t('penyedia.discoveryModel'));
          try {
            const syncRes = await api.providers.syncModels(created.id);
            pulledCount = syncRes.count;
            // Sama seperti jalur pool: kegagalan parsial HTTP 200
            // wajib tampil sebagai peringatan, bukan sukses polos
            // (temuan Blacksmith ronde 2 PR #167).
            if ((syncRes.failed_count ?? 0) > 0 || (syncRes.stale_models?.length ?? 0) > 0) {
              syncWarning = () =>
                pesanHasilSinkron(
                  syncRes,
                  created.display_name || created.name,
                  bahasaAktif(),
                );
            }
          } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : String(err);
            syncWarning = () => t('penyedia.sinkronisasiModelGagal', { pesan: errMsg });
          }
        }

        await loadData();
        onClose();

        const providerLabel = created.display_name || created.name;
        // Thunk diterjemahkan di sini — sesudah await loadData()
        // di atas — dengan bahasaAktif saat toast tampil.
        const authNoteTeks = authNote?.() ?? '';
        if (authWarning || syncWarning) {
          const warnings = [authWarning?.(), syncWarning?.()].filter(Boolean).join('; ');
          toast.warn(t('penyedia.providerDibuatNamun', { nama: providerLabel, peringatan: warnings }));
        } else if (pulledCount > 0) {
          toast.success(
            authNoteTeks
              ? tJamak('penyedia.providerTerdaftarCatatanModelSatu', 'penyedia.providerTerdaftarCatatanModelLain', pulledCount, { nama: providerLabel, catatan: authNoteTeks })
              : tJamak('penyedia.providerTerdaftarModelSatu', 'penyedia.providerTerdaftarModelLain', pulledCount, { nama: providerLabel }),
            t('penyedia.penyediaDibuat')
          );
        } else {
          toast.success(
            authNoteTeks
              ? t('penyedia.providerTerdaftarCatatan', { nama: providerLabel, catatan: authNoteTeks })
              : t('penyedia.providerTerdaftar', { nama: providerLabel }),
            t('penyedia.penyediaDibuat')
          );
        }

        handleOpenDrawer(created, effectiveApiKey ? 'credentials' : 'models');
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        toast.error(t('penyedia.gagalDaftarkanProvider', { pesan: errMsg }));
      } finally {
        setIsSaving(false);
        setSavingStep('');
      }
    }
  };

  const isAddToPoolMode = modalMode === 'add_to_pool' && !!targetExistingProvider;

  // B-1235 (Putaran Bersih UI/UX #27): penjaga tutup keluarga
  // B-1053 — efek baruBuka di atas membersihkan kunci + menimpa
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
    void mintaTutup(onClose);
  };

  const modalTitle = isAddToPoolMode
    ? t('penyedia.hubungkanAkunPool', { nama: targetExistingProvider.display_name || targetExistingProvider.name })
    : currentPreset
    ? t('penyedia.hubungkanPreset', { nama: currentPreset.displayName })
    : t('penyedia.tambahPenyediaManualJudul');

  // Quick preset cards for 1-click selection inside modal
  const popularPresets = KNOWN_PROVIDERS.filter((p) =>
    ['openai', 'anthropic', 'google', 'deepseek', 'groq', 'ollama', 'antigravity'].includes(p.id)
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={modalTitle}
      maxWidth="xl"
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} className="min-h-[44px] sm:min-h-[38px]">
            {t('penyedia.batal')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            form="create-provider-form"
            isLoading={isSaving}
            disabled={sumberGagalModal != null}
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
        {/* 1-KLIK PRESET CARDS SELECTOR */}
        <div className="rounded-xl border border-border/80 bg-bg-surface-2/40 p-3 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-text-secondary flex items-center gap-1.5 uppercase tracking-wide">
              <Sparkles className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              {t('penyedia.pilihPresetResmi')}
            </span>
            <button
              type="button"
              onClick={() => setShowPresetPicker(!showPresetPicker)}
              className="text-[11px] text-accent-text hover:underline cursor-pointer flex items-center gap-1 min-h-[44px] sm:min-h-[28px] px-1 -my-1"
              aria-label={showPresetPicker ? t('penyedia.sembunyikanPreset') : t('penyedia.lihatSemuaPreset')}
              aria-expanded={showPresetPicker}
            >
              <span>{showPresetPicker ? t('penyedia.kecilkan') : t('penyedia.lihatPreset')}</span>
              {showPresetPicker ? <ChevronUp className="w-3 h-3" aria-hidden="true" /> : <ChevronDown className="w-3 h-3" aria-hidden="true" />}
            </button>
          </div>

          {/* Quick preset chips bar — 3 kolom di layar kecil (B-825):
              pada 4 kolom, label "Google Gemini" dan "Google
              Antigravity" sama-sama terpotong menjadi "Google ..." dan
              tidak dapat dibedakan selain dari ikon (terbukti di
              peramban perangkat); 3 kolom memberi ruang label hingga
              keduanya terbedakan, nama penuh tetap pada aria-label dan
              banner preset terpilih. Lanjutan B-825 (Putaran Bersih
              UI/UX #1): render desktop 1920px membuktikan 7 kolom di
              sm+ tetap memotong label yang sama, karena lebar modal
              tetap — kini sm+ memakai 4 kolom dan label chip membungkus
              sampai dua baris (line-clamp-2), bukan dipotong truncate. */}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {popularPresets.map((preset) => {
              const isSelected = currentPreset?.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => void pilihPreset(preset)}
                  className={`p-2 rounded-lg border flex flex-col items-center justify-center text-center gap-1 transition-all cursor-pointer min-h-[50px] ${
                    isSelected
                      ? 'bg-accent/15 border-accent text-text-primary shadow-sm ring-1 ring-accent'
                      : 'bg-bg-surface border-border/70 text-text-muted hover:border-accent/50 hover:text-white'
                  }`}
                  aria-label={t('penyedia.pilihPresetAria', { nama: preset.displayName })}
                >
                  <ProviderBrandIcon providerIdOrKind={preset.kind} name={preset.name} className="w-4 h-4 shrink-0" />
                  <span className="text-[11px] font-medium leading-tight line-clamp-2 break-words w-full">{preset.displayName}</span>
                </button>
              );
            })}
          </div>

          {showPresetPicker && (
            <div className="pt-2 border-t border-border/50 grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-36 overflow-y-auto scrollbar-thin">
              {KNOWN_PROVIDERS.filter((p) => !popularPresets.some((pop) => pop.id === p.id)).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={currentPreset?.id === preset.id}
                  onClick={() => void pilihPreset(preset)}
                  className={`p-1.5 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer min-h-[44px] ${
                    currentPreset?.id === preset.id
                      ? 'bg-accent/15 border-accent text-text-primary'
                      : 'bg-bg-surface border-border/60 text-text-secondary hover:text-white hover:border-border'
                  }`}
                  aria-label={t('penyedia.pilihPresetAria', { nama: preset.displayName })}
                >
                  <ProviderBrandIcon providerIdOrKind={preset.kind} name={preset.name} className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[11px] font-medium line-clamp-2 break-words min-w-0">{preset.displayName}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={currentPreset === null}
                onClick={() => void pilihPreset(null)}
                className={`p-1.5 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer min-h-[44px] ${
                  currentPreset === null
                    ? 'bg-accent/10 border-accent text-accent-text'
                    : 'bg-bg-surface border-border/60 text-text-muted hover:text-white'
                }`}
                aria-label={t('penyedia.pilihKustomManualAria')}
              >
                <Server className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="text-[11px] font-medium line-clamp-2 break-words min-w-0">{t('penyedia.kustomManual')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Preset Brand Banner */}
        {currentPreset && (
          <div
            className="p-3 sm:p-5 rounded-xl border flex items-center justify-between gap-3 shadow-inner"
            style={{
              backgroundColor: currentPreset.bgColor,
              borderColor: currentPreset.borderColor,
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shadow-sm"
                style={{
                  backgroundColor: currentPreset.color,
                  color: '#000',
                }}
              >
                <ProviderBrandIcon providerIdOrKind={currentPreset.id} className="w-5 h-5" />
              </div>
              <div>
                {/* B-865: judul blok ringkasan di dalam Modal (judul dialog h2) = h3. */}
                <h3 className="font-bold text-text-primary text-sm">{currentPreset.displayName}</h3>
                <span className="text-[11px] text-text-secondary font-mono">
                  {t('penyedia.dialek', { jenis: currentPreset.kind, tag: t(currentPreset.tagKey) })}
                </span>
              </div>
            </div>

            {currentPreset.highlightModels && currentPreset.highlightModels.length > 0 && (
              <div className="hidden sm:block text-right">
                <span className="text-[11px] text-text-muted block font-mono uppercase">{t('penyedia.modelUnggulan')}</span>
                <span className="text-[11px] font-mono text-text-primary font-semibold">
                  {currentPreset.highlightModels.slice(0, 2).join(', ')}
                </span>
              </div>
            )}
          </div>
        )}

        {/* BANNER MODE 1: Add to Pool Terdeteksi */}
        {isAddToPoolMode && (
          <div className="p-3 sm:p-5 rounded-xl border border-accent/40 bg-accent/10 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-accent-text shrink-0" aria-hidden="true" />
                <span className="font-bold text-text-primary text-xs truncate" title={t('penyedia.penyediaSudahTerdaftar', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}>
                  {t('penyedia.penyediaSudahTerdaftar', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}
                </span>
              </div>
              <button
                type="button"
                onClick={switchToCreateNew}
                className="text-[11px] text-accent-text hover:underline font-medium shrink-0 cursor-pointer min-h-[44px] sm:min-h-[36px] flex items-center"
                title={t('penyedia.buatPenyediaTerpisahTitle')}
                aria-label={t('penyedia.buatPenyediaTerpisahAria')}
              >
                {t('penyedia.buatPenyediaBaruTerpisah')}
              </button>
            </div>
            <p className="text-[11px] text-text-secondary leading-relaxed">
              {t('penyedia.gabungPoolAwal')}{' '}
              <strong className="text-text-primary">{targetExistingProvider.display_name || targetExistingProvider.name}</strong>{' '}
              {t('penyedia.gabungPoolStrategi')}{' '}
              <strong className="text-accent-text font-mono">
                {targetExistingProvider.credential_strategy === 'priority'
                  ? t('penyedia.priorityFailoverUtama')
                  : t('penyedia.roundRobinSeimbang')}
              </strong>{t('penyedia.gabungPoolAkhir')}
            </p>
          </div>
        )}

        {/* BANNER MODE 2: Create New (Jika ada existing provider yang cocok) */}
        {!isAddToPoolMode && targetExistingProvider && (
          <div className="p-3 sm:p-5 rounded-xl bg-bg-surface-2/40 border border-border flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-text-muted truncate" title={t('penyedia.penyediaSudahAda', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}>
              {t('penyedia.penyediaSudahAda', { nama: targetExistingProvider.display_name || targetExistingProvider.name })}
            </span>
            <button
              type="button"
              onClick={switchAddToPool}
              className="text-accent-text hover:underline font-semibold flex items-center gap-1 shrink-0 cursor-pointer min-h-[44px] sm:min-h-[36px]"
              aria-label={t('penyedia.gabungkanPoolAria')}
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              {t('penyedia.gabungkanKePool')}
            </button>
          </div>
        )}

        {/* FIELD REGISTRASI LENGKAP: Hanya tampil jika mode create_new */}
        {!isAddToPoolMode && (
          <>
            {!currentPreset ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-unique-id">{t('penyedia.idUnikLabel')}</label>
                    <input
                      id="provider-unique-id"
                      type="text"
                      required
                      placeholder={t('penyedia.placeholderIdUnik')}
                      value={newProv.name}
                      onChange={(e) => setNewProv({ ...newProv, name: e.target.value })}
                      aria-invalid={galatProvider?.field === 'name' ? true : undefined}
                      aria-describedby={galatProvider?.field === 'name' ? 'provider-unique-id-galat' : undefined}
                      className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                    />
                    {galatProvider?.field === 'name' && (
                      <GalatField id="provider-unique-id-galat" className="text-[11px] text-status-error mt-1">
                        {t(galatProvider.kunci, galatProvider.nilai)}
                      </GalatField>
                    )}
                    {slugNamaProvider(newProv.name) !== '' && slugNamaProvider(newProv.name) !== newProv.name.trim() && (
                      <p className="text-[11px] text-text-muted mt-1">
                        {t('penyedia.namaTeknisTersimpan')}{' '}
                        <span className="font-mono text-text-secondary">{slugNamaProvider(newProv.name)}</span>
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-display-name">{t('penyedia.namaTampilanWajibLabel')}</label>
                    <input
                      id="provider-display-name"
                      type="text"
                      required
                      placeholder={t('penyedia.placeholderNamaPenyedia')}
                      value={newProv.display_name}
                      onChange={(e) => setNewProv({ ...newProv, display_name: e.target.value })}
                      aria-invalid={galatProvider?.field === 'display_name' ? true : undefined}
                      aria-describedby={galatProvider?.field === 'display_name' ? 'provider-display-name-galat' : undefined}
                      className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent"
                    />
                    {galatProvider?.field === 'display_name' && (
                      <GalatField id="provider-display-name-galat" className="text-[11px] text-status-error mt-1">
                        {t(galatProvider.kunci, galatProvider.nilai)}
                      </GalatField>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="col-span-1">
                    <Select
                      label={t('penyedia.jenisLabel')}
                      value={newProv.kind}
                      onChange={(val) => setNewProv({ ...newProv, kind: val })}
                      options={[
                        { value: 'openai', label: 'OpenAI', description: t('penyedia.opsiOpenaiDeskripsi') },
                        { value: 'anthropic', label: 'Anthropic', description: t('penyedia.opsiAnthropicDeskripsi') },
                        { value: 'google', label: 'Google Gemini', description: t('penyedia.opsiGoogleDeskripsi') },
                        { value: 'openai_compatible', label: t('penyedia.kompatibelOpenai'), description: t('penyedia.opsiKompatibelDeskripsi') },
                        { value: 'custom', label: t('penyedia.mesinKustom'), description: t('penyedia.opsiKustomDeskripsi') },
                      ]}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1" htmlFor="provider-base-url">{t('penyedia.urlDasarLabel')}</label>
                    <input
                      id="provider-base-url"
                      type="text"
                      required
                      value={newProv.base_url}
                      onChange={(e) => setNewProv({ ...newProv, base_url: e.target.value })}
                      aria-invalid={galatProvider?.field === 'base_url' ? true : undefined}
                      aria-describedby={galatProvider?.field === 'base_url' ? 'provider-base-url-galat' : undefined}
                      className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                    />
                    {galatProvider?.field === 'base_url' && (
                      <GalatField id="provider-base-url-galat" className="text-[11px] text-status-error mt-1">
                        {t(galatProvider.kunci, galatProvider.nilai)}
                      </GalatField>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-preset-label">{t('penyedia.namaLabelRouteX')}</label>
                <input
                  id="provider-preset-label"
                  type="text"
                  required
                  placeholder={currentPreset.displayName}
                  value={newProv.display_name}
                  onChange={(e) => setNewProv({ ...newProv, display_name: e.target.value })}
                  aria-invalid={galatProvider?.field === 'display_name' ? true : undefined}
                  aria-describedby={galatProvider?.field === 'display_name' ? 'provider-preset-label-galat' : undefined}
                  className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary text-xs focus:outline-none focus:border-accent"
                />
                {galatProvider?.field === 'display_name' && (
                  <GalatField id="provider-preset-label-galat" className="text-[11px] text-status-error mt-1">
                    {t(galatProvider.kunci, galatProvider.nilai)}
                  </GalatField>
                )}
              </div>
            )}
          </>
        )}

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
              onClick={() => setAuthTab('oauth')}
              className={`py-1 font-medium transition-colors flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-2 rounded-t cursor-pointer ${
                authTab === 'oauth'
                  ? 'border-b-2 border-accent text-accent-text font-bold bg-accent/5'
                  : 'text-text-muted hover:text-white'
              }`}
            >
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              {t('penyedia.tabOauthGoogle')}
            </button>
          </div>

          {/* TAB 1: API KEY */}
          {authTab === 'apikey' && (
            <div id="auth-tabpanel-apikey" role="tabpanel" aria-labelledby="auth-tab-apikey" className="space-y-3 pt-1">
              <div>
                {/* B-1024: penanda wajib semu dicabut — kedua jalur
                    simpan modal ini mengganti label kosong dengan nama
                    bawaan, jadi '*' dan required dibuang dan bawaannya
                    dinyatakan di teks bantu. */}
                <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="provider-account-label">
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
                <p className="text-[11px] text-text-muted mt-1">
                  {t('penyedia.petunjukLabelAkun')}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="quick-api-key" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted">
                    {t('penyedia.kunciRahasiaApi')}
                  </label>
                  {currentPreset?.apiKeyHelpKey && (
                    <span className="text-[11px] text-accent-text font-mono flex items-center gap-1">
                      <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                      {t(currentPreset.apiKeyHelpKey)}
                    </span>
                  )}
                </div>

                <div className="relative">
                  <input
                    id="quick-api-key"
                    type={showApiKey ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    placeholder={currentPreset?.apiKeyPlaceholderKey ? t(currentPreset.apiKeyPlaceholderKey) : t('penyedia.placeholderKunciRahasia')}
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
                  <GalatField id="quick-api-key-galat" className="text-[11px] text-status-error">
                    {t('penyedia.tokenWajib')}
                  </GalatField>
                )}
                <p className="text-[11px] text-text-muted flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-accent-text flex-shrink-0" aria-hidden="true" />
                  {t('penyedia.enkripsiAmplop')}
                </p>
              </div>

              {/* Local Socket Zero-Config Hint */}
              {(currentPreset?.authLoginType === 'local_socket' || (!currentPreset && (newProv.base_url.includes('localhost') || newProv.base_url.includes('127.0.0.1')))) && (
                <div className="pt-2 border-t border-border/50 space-y-2">
                  <div className="flex items-center gap-2 text-text-primary font-semibold text-xs">
                    <Server className="w-4 h-4 text-accent-text" aria-hidden="true" />
                    <span>{t('penyedia.socketLokalJudul')}</span>
                  </div>
                  <p className="text-[11px] text-text-muted">
                    {currentPreset?.authInstructionsKey
                      ? t(currentPreset.authInstructionsKey)
                      : t('penyedia.petunjukSocketLokal')}
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handleTestSocket}
                      isLoading={socketPingStatus?.testing}
                      icon={<Activity className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />}
                      className="min-h-[44px] sm:min-h-[38px] text-xs"
                      aria-label={t('penyedia.ujiSocketAria')}
                    >
                      {t('penyedia.ujiResponsSocket', { url: newProv.base_url })}
                    </Button>
                    {socketPingStatus && !socketPingStatus.testing && (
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
                          ? t('penyedia.tersambungMs', { latensi: socketPingStatus.latency ?? 0 })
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
                  <span className="text-[11px] text-text-muted">
                    {t('penyedia.oauthMultiAkunDeskripsi')}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-text-secondary">
                  <span className="w-5 h-5 rounded-full bg-accent/20 text-accent-text font-bold flex items-center justify-center flex-shrink-0 text-[11px]">
                    1
                  </span>
                  <div>
                    <p className="font-semibold text-text-primary">{t('penyedia.bukaOtorisasiGoogle')}</p>
                    <p className="text-[11px] text-text-muted mt-0.5">
                      {currentPreset?.authInstructionsKey
                        ? t(currentPreset.authInstructionsKey)
                        : t('penyedia.petunjukOtorisasiGoogle')}
                    </p>
                    <a
                      href={
                        currentPreset?.authLoginUrl ||
                        'https://accounts.google.com/o/oauth2/v2/auth?client_id=1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com&redirect_uri=http://localhost:4567&response_type=code&scope=https://www.googleapis.com/auth/cloud-platform%20https://www.googleapis.com/auth/userinfo.email%20https://www.googleapis.com/auth/userinfo.profile%20openid&access_type=offline&prompt=consent'
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 mt-2 px-3 py-2 rounded-lg bg-accent text-white font-semibold text-xs hover:opacity-90 transition-opacity min-h-[44px] sm:min-h-[38px]"
                      aria-label={t('penyedia.masukGoogleAria')}
                    >
                      <span>{currentPreset?.authLoginLabelKey ? t(currentPreset.authLoginLabelKey) : t('penyedia.masukGoogle')}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 text-xs text-text-secondary pt-2 border-t border-border/50">
                  <span className="w-5 h-5 rounded-full bg-accent/20 text-accent-text font-bold flex items-center justify-center flex-shrink-0 text-[11px]">
                    2
                  </span>
                  <div className="flex-1 space-y-1.5">
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted" htmlFor="oauth-fallback-input">
                      {t('penyedia.salinUrlRedirectLabel')}
                    </label>
                    <textarea
                      id="oauth-fallback-input"
                      rows={2}
                      value={authFallbackInput}
                      onChange={(e) => handleFallbackInputChange(e.target.value)}
                      aria-invalid={galatToken ? true : undefined}
                      aria-describedby={galatToken ? 'oauth-fallback-input-galat' : undefined}
                      placeholder={t('penyedia.placeholderRedirectKode')}
                      className="w-full px-3 py-2 bg-bg-surface border border-border rounded-lg text-text-primary font-mono text-xs focus:border-accent focus:outline-none"
                    />
                    {galatToken && (
                      <GalatField id="oauth-fallback-input-galat" className="text-[11px] text-status-error">
                        {t('penyedia.tokenWajib')}
                      </GalatField>
                    )}
                    {authExtractedToken && (
                      <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-400 flex items-center gap-1.5">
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

          {/* Jalur Keluar (Proksi Egress) — B-827: label kini terasosiasi
              ke Select lewat htmlFor/id (pola CredentialsTab cred-egress);
              sebelumnya label tanpa htmlFor dan Select tanpa id, satu-
              satunya Select formulir tanpa asosiasi label. */}
          <div className="pt-2.5 border-t border-border/50">
            <label htmlFor="provider-egress" className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
              {t('penyedia.jalurKeluarOpsional')}
            </label>
            <Select
              id="provider-egress"
              value={selectedEgressPoolId}
              onChange={(val) => setSelectedEgressPoolId(val)}
              placeholder={t('penyedia.ikutiPenyediaLangsung')}
              options={[
                { value: '', label: t('penyedia.ikutiPenyediaLangsung'), description: t('penyedia.ikutiPenyediaDeskripsiModal') },
                ...egressPools.map((ep) => ({
                  value: ep.id,
                  label: `${ep.name} (${ep.kind.toUpperCase()})`,
                  description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
                })),
              ]}
            />
          </div>
        </div>

        {(effectiveApiKey || currentPreset?.authLoginType === 'local_socket') && (
          <div className="pt-1">
            <Checkbox
              id="syncModelsToggle"
              checked={syncAfterSave}
              onChange={(e) => setSyncAfterSave(e.target.checked)}
              label={t('penyedia.tarikModelOtomatis')}
            />
          </div>
        )}

        {/* Pengaturan Lanjutan: Hanya di mode create_new */}
        {!isAddToPoolMode && currentPreset && (
          <div className="pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-accent-text font-medium transition-colors py-1 cursor-pointer min-h-[44px] sm:min-h-[38px]"
              aria-label={showAdvanced ? t('penyedia.sembunyikanLanjutan') : t('penyedia.tampilkanLanjutan')}
              aria-expanded={showAdvanced}
            >
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0 text-accent-text" aria-hidden="true" />}
              <span>{showAdvanced ? t('penyedia.sembunyikanLanjutan') : t('penyedia.pengaturanLanjutan')}</span>
            </button>
            {showAdvanced && (
              <div className="mt-3 p-3 sm:p-5 rounded-xl border border-border/80 bg-bg-surface-2/40 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="adv-provider-name">{t('penyedia.idUnikLabel')}</label>
                    <input
                      id="adv-provider-name"
                      type="text"
                      required
                      placeholder={t('penyedia.placeholderIdUnik')}
                      value={newProv.name}
                      onChange={(e) => setNewProv({ ...newProv, name: e.target.value })}
                      aria-invalid={galatProvider?.field === 'name' ? true : undefined}
                      aria-describedby={galatProvider?.field === 'name' ? 'adv-provider-name-galat' : undefined}
                      className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                    />
                    {galatProvider?.field === 'name' && (
                      <GalatField id="adv-provider-name-galat" className="text-[11px] text-status-error mt-1">
                        {t(galatProvider.kunci, galatProvider.nilai)}
                      </GalatField>
                    )}
                    {slugNamaProvider(newProv.name) !== '' && slugNamaProvider(newProv.name) !== newProv.name.trim() && (
                      <p className="text-[11px] text-text-muted mt-1">
                        {t('penyedia.namaTeknisTersimpan')}{' '}
                        <span className="font-mono text-text-secondary">{slugNamaProvider(newProv.name)}</span>
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium uppercase tracking-wider text-text-muted mb-1.5" htmlFor="adv-provider-baseurl">{t('penyedia.urlDasarLabel')}</label>
                    <input
                      id="adv-provider-baseurl"
                      type="text"
                      required
                      value={newProv.base_url}
                      onChange={(e) => setNewProv({ ...newProv, base_url: e.target.value })}
                      aria-invalid={galatProvider?.field === 'base_url' ? true : undefined}
                      aria-describedby={galatProvider?.field === 'base_url' ? 'adv-provider-baseurl-galat' : undefined}
                      className="w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary font-mono focus:outline-none focus:border-accent"
                    />
                    {galatProvider?.field === 'base_url' && (
                      <GalatField id="adv-provider-baseurl-galat" className="text-[11px] text-status-error mt-1">
                        {t(galatProvider.kunci, galatProvider.nilai)}
                      </GalatField>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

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
