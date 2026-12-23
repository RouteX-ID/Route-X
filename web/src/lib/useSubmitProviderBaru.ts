import React, { useContext, useEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { EgressPool, Provider } from '../types';
import type { api as apiClient } from '../api/client';
import {
  mendukungGoogleOAuth,
  normalisasiHostUrl,
  type KnownProviderPreset,
} from '../components/providers/ProviderIcons';
import { matchExistingProvider, slugNamaProvider, namaProviderBebas, alasanTargetPoolTidakSah, galatProviderBaru, galatUrlDasar, pesanHasilSinkron, type GalatProviderBaru } from '../components/providers/providerMatching';
import { extractAuthTokenFromInput, type PetunjukEkstraksi } from '../utils/authExtractor';
import type { KunciBahasa } from './bahasa/kamus-id';
import { useToast } from '../context/ToastContext';
import { useBahasa } from './bahasa/BahasaProvider';
import { bahasaAktif } from './bahasa/inti';
import { pesanGalatMentah } from '../utils/error';
import { segarkanKatalogPemetaan } from '../components/models/useKatalogModel';
import type { FormProviderBaru } from '../components/providers/FieldRegistrasiProvider';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  sinkronModelTerjaga,
  tambahKredensialTerjaga,
  usePendingOperasiModul,
} from './pendingOperasiModul';
import { identitasSesiKini, useIdentitasSesi } from './identitasSesi';
import {
  urutanHapusKini,
  urutanHapusTerakhir,
  useEntitasTerhapus,
  versiEntitasTerhapus,
} from './entitasTerhapus';
import { penerimaRekonsiliasiAktif } from './penerimaRekonsiliasiPenyedia';
import { umumkanMutasiPemetaanKePerutean } from './penerimaMutasiHalaman';
import { umumkanInvalidasiHasilUji } from './penerimaKonfigurasiPenyedia';
import {
  catatBaselineKredensial,
  catatBaselineSesiOAuth,
} from './kesehatanPenyedia';

// State formulir + handler submit provider baru (B-1904 R7
// CreateProviderModal tahap 4): setupPreset, pilihPreset, dan
// handleSubmit dipindah utuh dari CreateProviderModal.tsx bersama
// seluruh state formulir yang mereka tutup (termasuk effect
// buka-modal, uji socket, dan alih mode banner), nol perubahan
// perilaku. Yang TETAP di induk: isAddToPoolMode (mode pool satu
// sumber kebenaran induk, diturunkan dari modalMode +
// targetExistingProvider yang dikembalikan hook ini), definisi
// formKotor, dan penjaga tutup — potretFormRef dikembalikan apa
// adanya agar potret tetap dibandingkan terhadap state yang sama.

export interface OpsiSubmitProviderBaru {
  isOpen: boolean;
  onClose: () => void;
  initialPreset: KnownProviderPreset | null;
  providers: Provider[];
  isProvidersError: boolean;
  isPoolsError: boolean;
  // Ronde 10 temuan 8/10: daftar awal belum termuat
  // (null, bukan kosong terukur) + daftar pool untuk
  // mengenali pilihan yatim.
  daftarBelumTermuat?: boolean;
  daftarPoolBelumTermuat?: boolean;
  // Ronde 12 temuan 1: metadata daftar penyedia —
  // daftar terpotong tidak membuktikan target terhapus;
  // hanya daftar lengkap berversi lebih baru dari versi
  // terakhir target terlihat yang membuktikannya.
  providersTerpotong?: boolean;
  providersVersiPermintaan?: number;
  egressPools?: EgressPool[];
  loadData: () => Promise<void>;
  handleOpenDrawer: (prov: Provider, tab?: 'models' | 'credentials' | 'settings') => void;
  toast: {
    success: (msg: string, title?: string) => void;
    error: (msg: string, title?: string) => void;
    warn: (msg: string) => void;
    info?: (msg: string) => void;
  };
  api: typeof apiClient;
  t: ReturnType<typeof useBahasa>['t'];
  tJamak: ReturnType<typeof useBahasa>['tJamak'];
  confirmModal: ReturnType<typeof useToast>['confirmModal'];
  targetProviderOverride?: Provider | null;
  // Review 6445528173: menambah kredensial/sesi ke provider
  // LAMA mengubah pool yang diuji hasil uji model halaman —
  // halaman menginvalidasi generasi provider itu. Provider
  // baru tidak punya riwayat, tidak dilaporkan.
  onMutasiKonfigurasiProvider?: (providerId: string) => void;
}

export function useSubmitProviderBaru({
  isOpen,
  onClose,
  initialPreset,
  providers,
  isProvidersError,
  isPoolsError,
  daftarBelumTermuat = false,
  daftarPoolBelumTermuat = false,
  providersTerpotong = false,
  providersVersiPermintaan = 0,
  egressPools = [],
  loadData,
  handleOpenDrawer,
  toast,
  api,
  targetProviderOverride,
  onMutasiKonfigurasiProvider,
  t,
  tJamak,
  confirmModal,
}: OpsiSubmitProviderBaru) {
  // CodeRabbit PR #282: sinkronisasi wizard memanggil
  // api.providers.syncModels langsung — pemetaan aktif berubah,
  // jadi query kanonis katalog wajib diinvalidasi eksplisit di
  // sini; loadData tidak menginvalidasinya. Konteks opsional
  // (pola AddModelModal): modal bisa dirender di luar provider.
  const queryClient = useContext(QueryClientContext);
  const invalidasiKatalogPemetaan = async (
    providerId: string,
    sesiAsal: string | null,
  ) => {
    umumkanMutasiPemetaanKePerutean(sesiAsal);
    // Review Blacksmith PR h-black01#1 ronde 1 temuan 4 +
    // ronde 2 temuan 3: batalkan bacaan katalog kanonis +
    // pemetaan penyedia ini yang terbang sebelum invalidasi
    // — lihat segarkanKatalogPemetaan.
    if (queryClient) {
      await segarkanKatalogPemetaan(queryClient, providerId);
    }
  };
  const [currentPreset, setCurrentPreset] = useState<KnownProviderPreset | null>(initialPreset);
  const [showPresetPicker, setShowPresetPicker] = useState<boolean>(false);

  const [modalMode, setModalMode] = useState<'add_to_pool' | 'create_new'>('create_new');
  // Ronde 10 temuan 6: snapshot target hanya fallback —
  // objek efektif diturunkan dari ID-nya pada daftar
  // terbaru, jadi GET konfirmasi URL C menggantikan
  // snapshot B di Ringkasan/socket/pembatalan tanpa
  // menginisialisasi ulang draf. Fallback untuk
  // penyedia baru yang belum tampil/daftar terpotong.
  const [targetSnapshot, setTargetExistingProvider] = useState<Provider | null>(null);
  // Ronde 22 temuan 4: snapshot target TERAKHIR yang
  // benar-benar teramati di daftar — daftar terpotong
  // tanpa target tidak memundurkan ke snapshot pembukaan.
  const targetTeramatiRef = useRef<Map<string, Provider>>(new Map());
  for (const p of providers) targetTeramatiRef.current.set(p.id, p);
  const targetExistingProvider = targetSnapshot
    ? (providers.find((p) => p.id === targetSnapshot.id) ??
      targetTeramatiRef.current.get(targetSnapshot.id) ??
      targetSnapshot)
    : null;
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
  // Review 6446646794: hasil uji socket dan pending-nya state
  // TERPISAH. Dulu keduanya satu objek: base_url berubah selagi
  // uji berjalan menghapus status (termasuk bendera testing)
  // padahal ref penjaga masih true — tombol tampak aktif tetapi
  // kliknya diabaikan diam-diam sampai permintaan lama selesai.
  // Kini perubahan URL hanya menghapus HASIL; pending tetap
  // menonaktifkan tombol sampai permintaan lama selesai, dan
  // generasi di bawah tetap membuang hasil URL lama.
  const [socketPingStatus, setSocketPingStatus] = useState<{ latency: number; ok: boolean } | null>(null);
  const [socketTesting, setSocketTesting] = useState(false);
  // Ronde 11 temuan 10: kunci pending uji terpisah dari
  // status target — URL berubah selagi GET A tertahan,
  // tombol tetap terkunci (socketTesting) tetapi target
  // B belum sedang diuji (targetUji dibersihkan efek
  // identitas di bawah, A->B->A tidak menghidupkan bukti
  // lama). Controller kandidat aktif disimpan agar
  // tutup/unmount modal membatalkan fallback berikutnya.
  const [targetUjiSocket, setTargetUjiSocket] = useState<string | null>(null);
  const controllerSocketRef = useRef<AbortController | null>(null);
  // B-1051: ref sinkron penjaga lapis 1 handleTestSocket.
  const socketTestingRef = useRef(false);
  // Sapuan review 6445528173: hasil uji socket hanya sah untuk
  // base_url yang diuji — generasi naik tiap base_url berubah
  // (efek di bawah), status lama dibersihkan, dan penyelesaian
  // uji yang tiba sesudah perubahan tidak menampilkan status
  // URL lama di samping URL baru.
  const generasiSocketRef = useRef(0);
  // Ronde 9 temuan 5: URL + identitas uji socket diturunkan
  // dari target EFEKTIF — mode add_to_pool menguji endpoint
  // penyedia existing yang akan menerima akun (yang sama
  // dengan Ringkasan), bukan newProv.base_url sisa draf/
  // preset lain. newProv dideklarasikan di bawah; identitas
  // ini dihitung sesudahnya (lihat urlSocket).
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
  // Ronde 9 temuan 6: penanda sukses sebagian (penyedia
  // tercipta, autentikasi gagal) — modal kembali ke
  // langkah Sambungkan dengan draf utuh.
  const [suksesSebagian, setSuksesSebagian] = useState(0);
  // Ronde 12 temuan 7: penanda langkah aktif hanya
  // dipindah percobaan submit yang gagal validasi —
  // penyegaran pesan galat (daftar berubah/field diedit)
  // tidak merebut langkah yang dipilih operator.
  const [percobaanGagal, setPercobaanGagal] = useState(0);
  // Cermin ref: pilihPreset menunggu konfirmasi, simpan
  // bisa dimulai selagi konfirmasi tampil dan closure
  // isSaving saat klik sudah basi sesudah await itu.
  const isSavingRef = useRef(false);
  isSavingRef.current = isSaving;
  const [savingStep, setSavingStep] = useState('');
  // Review Blacksmith PR h-black01#1 ronde 6 temuan 6:
  // penjaga DELETE di pemilik mutasi wisaya umum —
  // preset yang cocok dengan penyedia yang DELETE-nya
  // berjalan tidak boleh menerima kredensial baru, dan
  // pool egress pilihan yang sedang dihapus tidak boleh
  // menerima assignment kredensial. Snapshot registry
  // menurunkan keadaan tombol; handler memeriksa
  // registry sinkron lagi sebelum dispatch.
  const pendingHapus = usePendingOperasiModul();
  const targetSedangDihapus = (providerId: string | null | undefined) =>
    providerId != null &&
    pendingOperasiBerjalan(
      kunciPendingOperasi('hapusPenyedia', identitasSesiKini(), providerId),
    );
  const poolPilihanSedangDihapus = () =>
    selectedEgressPoolId !== '' &&
    pendingOperasiBerjalan(
      kunciPendingOperasi(
        'hapusPool',
        identitasSesiKini(),
        selectedEgressPoolId,
      ),
    );
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 4:
  // generasi sesi wisaya — naik saat wisaya dibuka baru,
  // saat operator berpindah preset/mode selagi simpan
  // berjalan, dan sinkron saat target aktif dihapus
  // (batalkanGenerasiWisaya dari listener modal sebelum
  // onClose). Penyelesaian simpan lama memeriksa generasi
  // sesudah tiap await sebelum operasi lanjutan/state/
  // onClose/handleOpenDrawer, sehingga tidak menutup
  // wisaya B, tidak membuka drawer penyedia terhapus,
  // dan finally-nya tidak mematikan indikator B.
  // Invalidasi cache mutasi yang sudah terkirim tetap
  // berjalan di luar gerbang ini.
  const generasiWisayaRef = useRef(0);
  const batalkanGenerasiWisaya = () => {
    generasiWisayaRef.current += 1;
  };
  // Ronde 5 temuan 3: target aktif yang terhapus
  // dibersihkan dari state hook tanpa menyentuh draf
  // mode/preset lain — tombol kembali ke pool terhapus
  // tidak hidup lagi sesudah beralih ke entitas baru.
  const hapusTargetJikaCocok = (id: string) => {
    setTargetExistingProvider((prev) => (prev?.id === id ? null : prev));
  };
  // Ronde 8 temuan 6: kepemilikan penyelesaian wisaya —
  // generasi saja tidak membedakan instance yang sudah
  // unmount (remount halaman) dari yang masih tampil:
  // ref generasinya tidak pernah naik saat unmount.
  // Penyelesaian instance lepas merekonsiliasi drawer
  // halaman aktif lewat penerima, bukan membuka drawer
  // instance lama.
  const terpasangRef = useRef(false);
  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
    };
  }, []);
  // Ronde 8 temuan 2/9: penyedia yang DELETE-nya
  // terkonfirmasi selagi hook ini terpasang dicatat —
  // pencocokan preset sesudah konfirmasi async tidak
  // menghidupkan kembali target itu walau daftar prop
  // belum terkonfirmasi, dan tahap lanjutan submit
  // memeriksa catatan ini untuk target yang ID-nya baru
  // diketahui sesudah POST penyedia (create_new).
  const penyediaTerhapusRef = useRef<Set<string>>(new Set());
  useEntitasTerhapus('penyedia', (id) => {
    penyediaTerhapusRef.current.add(id);
  });
  // Ronde 12 temuan 4 (sapuan): pool pilihan yang
  // DELETE-nya terkonfirmasi TIDAK dikosongkan diam-diam
  // — pilihan yatim tetap terlihat di Ringkasan dan
  // submit tertahan (poolYatim) sampai operator memilih
  // jalur pengganti eksplisit; kredensial tetap tidak
  // terkirim ke pool yang sudah hilang.
  const [poolTerhapusIds, setPoolTerhapusIds] = useState<
    ReadonlySet<string>
  >(new Set());
  useEntitasTerhapus('poolEgress', (id) => {
    setPoolTerhapusIds((prev) =>
      prev.has(id) ? prev : new Set(prev).add(id),
    );
  });
  // Catatan terhapus milik sesi asal pengumuman; sesi
  // pengganti (komponen mandiri) tidak mewarisinya.
  const sesiKiniWisaya = useIdentitasSesi();
  const sesiSebelumnyaWisayaRef = useRef(sesiKiniWisaya);
  useEffect(() => {
    if (sesiSebelumnyaWisayaRef.current === sesiKiniWisaya) return;
    sesiSebelumnyaWisayaRef.current = sesiKiniWisaya;
    penyediaTerhapusRef.current = new Set();
    setPoolTerhapusIds(new Set());
  }, [sesiKiniWisaya]);

  const [newProv, setNewProv] = useState<FormProviderBaru>({
    name: '',
    display_name: '',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    priority: 100,
    weight: 100,
    timeout_ms: 30000,
    egress_pool_id: undefined,
  });

  // Potret isian form tepat sesudah preset terakhir diterapkan (V-FF-09):
  // klik preset dulu menimpa SELURUH isian form tanpa konfirmasi, termasuk
  // nama/base URL/API key yang sudah diketik operator. Kini penyimpangan
  // dari potret ini berarti ada isian manual yang akan hilang.
  // B-1235: potret menyertakan kind untuk penjaga tutup di
  // CreateProviderModal. Saat ganti preset, hanya name,
  // display_name, dan base_url yang dibandingkan dari potret.
  type PotretForm = { name: string; display_name: string; base_url: string; kind: string };
  const potretFormRef = useRef<PotretForm | null>(null);

  // B-1921 ronde review (kosmetik): satu pembentuk potret untuk
  // semua penetapan potretFormRef — literal yang sama dulu
  // tersalin di lima tempat.
  const potretDari = (prov: PotretForm): PotretForm => ({
    name: prov.name,
    display_name: prov.display_name,
    base_url: prov.base_url,
    kind: prov.kind,
  });

  // Ronde 9 temuan 5 (lanjutan): target pool efektif +
  // URL/identitas socket-nya.
  const targetPoolSocket =
    modalMode === 'add_to_pool' ? targetExistingProvider : null;
  const urlSocket = targetPoolSocket?.base_url ?? newProv.base_url;
  // Ronde 13 temuan 1: kelayakan Google OAuth dari
  // target EFEKTIF (penyedia existing add_to_pool /
  // isian create_new), bukan preset/nama tampilan.
  const bolehOAuthGoogle = mendukungGoogleOAuth(
    targetPoolSocket?.kind ?? newProv.kind,
    // Ronde 15 temuan 7: create_new dinilai dari URL
    // ternormalisasi yang akan disimpan; existing dari
    // URL tersimpan apa adanya.
    targetPoolSocket ? urlSocket : normalisasiHostUrl(urlSocket),
  );
  const identitasSocket = JSON.stringify([
    modalMode,
    targetPoolSocket?.id ?? null,
    urlSocket,
  ]);

  // Sapuan review 6445528173 (lihat generasiSocketRef): edit
  // base_url manual maupun ganti preset/mode yang mengubahnya
  // menginvalidasi status uji socket. Pengamatan pertama hanya
  // mencatat; URL yang sama tidak menginvalidasi.
  const baseUrlTeramatiRef = useRef<string | null>(null);
  useEffect(() => {
    if (baseUrlTeramatiRef.current === null) {
      baseUrlTeramatiRef.current = identitasSocket;
      return;
    }
    if (baseUrlTeramatiRef.current !== identitasSocket) {
      baseUrlTeramatiRef.current = identitasSocket;
      generasiSocketRef.current += 1;
      setSocketPingStatus(null);
      setTargetUjiSocket(null);
    }
  }, [identitasSocket]);

  // B-1921 ronde review: form pendaftaran kustom manual segar.
  // Dipakai cabang preset-null setupPreset DAN switchToCreateNew
  // saat preset aktif null (Tambah Kunci penyedia kustom lalu
  // "Buat entitas penyedia baru terpisah") — tanpa ini cabang
  // kedua membuka form basi sisa sesi modal sebelumnya.
  // Ronde 11 temuan 13: pembentuk nama kustom bebas
  // bersama — dipakai penerapan awal DAN pemulihan
  // daftar pertama (nama otomatis dihitung ulang dari
  // daftar yang baru tiba, draf lain tidak disentuh).
  const namaKustomBebas = (daftar: Provider[]) =>
    namaProviderBebas('custom-provider', daftar);
  const terapkanFormKustom = () => {
    pasangLabelBawaan({ kunci: 'penyedia.kunciUtama' });
    const namaKustom = namaKustomBebas(providers);
    const provBaru = {
      name: namaKustom,
      display_name: t('penyedia.penyediaKustom'),
      kind: 'openai_compatible' as Provider['kind'],
      base_url: 'https://api.openai-proxy.local/v1',
      priority: 100,
      weight: 100,
      timeout_ms: 30000,
      egress_pool_id: undefined,
    };
    setNewProv(provBaru);
    potretFormRef.current = potretDari(provBaru);
  };

  // Sapuan temuan 6: override Tambah Kunci juga
  // snapshot saat klik — turunkan dari daftar terbaru.
  const overrideEfektif = targetProviderOverride
    ? providers.find((p) => p.id === targetProviderOverride.id) ??
      targetProviderOverride
    : null;
  const setupPreset = (preset: KnownProviderPreset | null) => {
    setCurrentPreset(preset);
    if (preset) {
      // B-1920: override target (Tambah Kunci dari kartu penyedia)
      // hanya sah untuk preset awal. Berpindah preset wajib
      // mencocokkan ulang penyedia terdaftar preset baru — override
      // lama yang tetap menang menyimpan kunci ke penyedia salah.
      const overrideSah = preset.id === initialPreset?.id ? overrideEfektif : null;
      const kandidat =
        overrideSah ?? matchExistingProvider(preset, providers);
      // Ronde 8 temuan 9: kandidat yang DELETE-nya sudah
      // terkonfirmasi tidak dicocokkan lagi walau daftar
      // prop belum terkonfirmasi (GET tertahan) — mode
      // add_to_pool tidak hidup kembali menunjuknya.
      const matched =
        kandidat && penyediaTerhapusRef.current.has(kandidat.id)
          ? null
          : kandidat;
      if (matched) {
        setTargetExistingProvider(matched);
        setModalMode('add_to_pool');
        const isOauth =
          preset.authLoginType === 'oauth_fallback' &&
          mendukungGoogleOAuth(matched.kind, matched.base_url);
        setAuthTab(isOauth ? 'oauth' : 'apikey');
        pasangLabelBawaan(
          isOauth || preset.accountLabelPlaceholderKey
            ? { kosong: true }
            : { kunci: 'penyedia.akunTambahan' },
        );
        potretFormRef.current = potretDari(newProv);
      } else {
        setTargetExistingProvider(null);
        setModalMode('create_new');
        // Ronde 20 temuan 9: template Azure wajib diisi
        // operator — Pengaturan Lanjutan (field URL)
        // terbuka sejak awal untuk preset ini.
        if (preset.id === 'azure') setShowAdvanced(true);
        setAuthTab(
          preset.authLoginType === 'oauth_fallback' &&
            mendukungGoogleOAuth(preset.kind, preset.baseUrl)
            ? 'oauth'
            : 'apikey',
        );
        pasangLabelBawaan({ kunci: 'penyedia.akunUtama' });
        const provBaru = {
          // Ronde 21 temuan 9: slug otomatis bebas tabrakan
          // sejak setup, bukan hanya saat pindah mode.
          name: namaProviderBebas(preset.name, providers),
          display_name: preset.displayName,
          kind: preset.kind,
          base_url: preset.baseUrl,
          priority: preset.defaultPriority,
          weight: preset.defaultWeight,
          timeout_ms: 30000,
          egress_pool_id: undefined,
        };
        setNewProv(provBaru);
        potretFormRef.current = potretDari(provBaru);
      }
    } else {
      // B-1921: Tambah Kunci penyedia kustom (openai_compatible,
      // base URL tak dikenal preset mana pun) membuka modal
      // dengan preset null + override penyedia itu — override
      // wajib menang di sini, kalau tidak formulir pendaftaran
      // baru terbuka dan kunci tersimpan sebagai penyedia baru.
      // Penjaga !initialPreset menjaga prinsip B-1920: override
      // hanya sah untuk preset awal, jadi berpindah ke Kustom
      // Manual dari preset awal non-null tetap create_new;
      // kembali ke preset null awal menghidupkan override lagi.
      if (
        overrideEfektif &&
        !initialPreset &&
        !penyediaTerhapusRef.current.has(overrideEfektif.id)
      ) {
        setTargetExistingProvider(overrideEfektif);
        setModalMode('add_to_pool');
        setAuthTab('apikey');
        pasangLabelBawaan({ kunci: 'penyedia.akunTambahan' });
        // Potret diisi dari form saat ini, sama seperti cabang
        // matched preset di atas: form tidak ditimpa di mode
        // pool, jadi potret basi sesi sebelumnya akan membuat
        // pilihPreset berikutnya meminta konfirmasi palsu atas
        // draf yang sudah dibuang (formKotor sendiri mengabaikan
        // potret selama add_to_pool).
        potretFormRef.current = potretDari(newProv);
        return;
      }
      setTargetExistingProvider(null);
      setModalMode('create_new');
      setAuthTab('apikey');
      terapkanFormKustom();
    }
  };

  // Klik preset dari pemilih: konfirmasi dulu bila ada isian manual yang
  // akan tertimpa (V-FF-09). Pembukaan modal (setupPreset dari effect)
  // tidak melewati penjaga ini karena form memang masih segar.
  // Ronde 8 temuan 9: setupPreset dari render terbaru —
  // konfirmasi ganti preset yang tertahan tidak
  // melanjutkan pencocokan dari daftar prop lama.
  const setupPresetRef = useRef(setupPreset);
  setupPresetRef.current = setupPreset;
  const pilihPreset = async (preset: KnownProviderPreset | null) => {
    // Ronde 6 temuan 1 (kontrak B-1918): mode/preset
    // tidak boleh berganti selagi simpan berjalan —
    // batalkanGenerasiWisaya di bawah menaikkan generasi
    // tanpa membersihkan isSaving, penyelesaian lama
    // melewati finally-nya, dan modal yang sama tetap
    // terbuka terkunci permanen. Pembatalan generasi
    // saat target terhapus (listener modal) tetap.
    if (isSaving) return;
    const generasiPilih = generasiWisayaRef.current;
    const potret = potretFormRef.current;
    // Ronde 9 temuan 11: label akun manual + kind ikut
    // draf yang dibuang ganti preset (pasangLabelBawaan
    // menghapus label; preset baru mengganti kind) —
    // penjaga tutup sudah mengenalinya, konfirmasi
    // ganti preset kini sama.
    const isianBerubah =
      quickApiKey.trim() !== '' ||
      authFallbackInput.trim() !== '' ||
      (accountLabelEdit !== null &&
        accountLabelEdit !== labelBawaanTeks) ||
      (potret !== null &&
        (potret.name !== newProv.name ||
          potret.display_name !== newProv.display_name ||
          potret.kind !== newProv.kind ||
          potret.base_url !== newProv.base_url));
    if (isianBerubah) {
      // Sapuan temuan 4: konfirmasi ganti preset terikat
      // sesi pembuka dialog.
      const sesiKonfirmasi = identitasSesiKini();
      const ok = await confirmModal({
        title: t('penyedia.gantiPresetJudul'),
        message: t('penyedia.gantiPresetPesan'),
        confirmText: t('penyedia.yaGantiPreset'),
        cancelText: t('penyedia.batal'),
      });
      if (!ok || identitasSesiKini() !== sesiKonfirmasi) return;
      // Generasi berganti selagi konfirmasi tampil (target
      // terhapus menutup wisaya, sesi wisaya baru dibuka):
      // persetujuan lama tidak menerapkan preset apa pun.
      if (generasiPilih !== generasiWisayaRef.current) return;
      // Simpan bisa dimulai selagi konfirmasi tampil.
      if (isSavingRef.current) return;
    }
    // B-1917: kredensial TIDAK boleh terbawa ke preset lain —
    // kunci/token yang diketik untuk preset sebelumnya bisa
    // tersimpan ke provider preset baru bila operator langsung
    // menyimpan. Sesudah konfirmasi disetujui (atau memang tidak
    // ada isian yang perlu dikonfirmasi), kosongkan seluruh
    // state kredensial + galat token sebelum preset diterapkan.
    // Penolakan konfirmasi di atas mempertahankan semuanya.
    setQuickApiKey('');
    setAuthFallbackInput('');
    setAuthExtractedToken('');
    setAuthExtractionHint(null);
    setShowApiKey(false);
    setGalatToken(false);
    // Ronde 9 temuan 10: galat validasi target lama
    // dibersihkan hanya saat transisi preset benar-benar
    // diterima (penolakan konfirmasi di atas mempertahankan
    // draf + validasinya).
    setGalatProvider(null);
    batalkanGenerasiWisaya();
    setupPresetRef.current(preset);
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
      generasiWisayaRef.current += 1;
      setQuickApiKey('');
      setAuthFallbackInput('');
      setAuthExtractedToken('');
      setAuthExtractionHint(null);
      setShowApiKey(false);
      // B-1919: centang sinkronisasi kembali ke bawaan true tiap
      // modal baru dibuka — tanpa reset ini, pilihan mati dari
      // sesi modal sebelumnya membuat form baru langsung dianggap
      // berubah (formKotor membandingkan syncAfterSave !== true)
      // dan sinkronisasi diam-diam tidak berjalan.
      setSyncAfterSave(true);
      setSelectedEgressPoolId('');
      // Sapuan review 6446646794: buka ulang modal selagi uji
      // socket sesi sebelumnya masih berjalan — hasil lama
      // dibuang generasi, tetapi pending TIDAK direset di sini:
      // tombol tetap nonaktif selaras ref penjaga sampai
      // permintaan lama selesai.
      generasiSocketRef.current += 1;
      setSocketPingStatus(null);
      setTargetUjiSocket(null);
      setIsSaving(false);
      setSavingStep('');
      setGalatProvider(null);
      setGalatToken(false);
      setShowPresetPicker(!initialPreset);
      setupPreset(initialPreset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPreset, targetProviderOverride]);

  // Ronde 11 temuan 10: tutup/unmount modal membatalkan
  // percobaan socket berjalan — kandidat fallback
  // berikutnya tidak dimulai sesudah modal tidak aktif.
  // Pending dilepas pemilik percobaan (finally handler).
  useEffect(() => {
    if (!isOpen) return;
    return () => {
      generasiSocketRef.current += 1;
      controllerSocketRef.current?.abort();
    };
  }, [isOpen]);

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
    // Ronde 10 temuan 9: URL kosong/relatif/skema lain
    // tidak diuji — fetch relatif mengarah ke origin
    // dashboard sendiri dan fallback SPA bisa 200.
    // Normalisasi trim sama dengan payload simpan.
    const urlSocketBersih = urlSocket.trim();
    const galatUrl = galatUrlDasar(urlSocketBersih);
    if (galatUrl) {
      setSocketPingStatus(null);
      toast.error(galatUrl.pesan);
      return;
    }
    socketTestingRef.current = true;
    setSocketTesting(true);
    setTargetUjiSocket(identitasSocket);
    const generasiSocket = generasiSocketRef.current;
    setSocketPingStatus(null);
    const start = performance.now();
    // Uji per endpoint dengan controller + tenggat SENDIRI (audit3 V-FF-22):
    // versi lama memakai satu controller 4 detik untuk rantai tiga fetch —
    // endpoint pertama yang lambat menghabiskan seluruh anggaran sehingga
    // fallback tak pernah sempat dicoba; dan fallback hanya berjalan saat
    // fetch MENOLAK, padahal jawaban HTTP 404 (endpoint tidak ada) justru
    // alasan utama mencoba endpoint berikutnya.
    const kandidat = ['/models', '/api/tags', '/v1/models'];
    let berhasil = false;
    for (const suffix of kandidat) {
      // Target berubah selagi percobaan tertahan:
      // fallback ke target lama tidak diteruskan.
      if (generasiSocketRef.current !== generasiSocket) break;
      const controller = new AbortController();
      controllerSocketRef.current = controller;
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        // Ronde 11 temuan 1: kandidat dibentuk dari objek
        // URL — suffix masuk pathname, bukan query/
        // fragment hasil penggabungan string; search
        // dipertahankan, hash dibuang.
        const endpoint = new URL(urlSocketBersih);
        endpoint.pathname =
          endpoint.pathname.replace(/\/+$/, '') + suffix;
        endpoint.hash = '';
        const res = await fetch(endpoint.href, { method: 'GET', signal: controller.signal });
        if (res.ok) {
          berhasil = true;
          break;
        }
        // Status gagal (mis. 404): lanjut ke kandidat berikutnya.
      } catch {
        // Jaringan/abort pada kandidat ini: lanjut ke kandidat berikutnya.
      } finally {
        clearTimeout(timer);
        if (controllerSocketRef.current === controller) {
          controllerSocketRef.current = null;
        }
      }
    }
    const latency = Math.round(performance.now() - start);
    socketTestingRef.current = false;
    setSocketTesting(false);
    setTargetUjiSocket((prev) =>
      prev === identitasSocket ? null : prev,
    );
    // Base_url berubah selagi uji berjalan: hasil ini milik
    // URL lama — jangan tampilkan di samping URL baru. Pending
    // di atas tetap dilepas: tombol aktif lagi untuk URL baru.
    if (generasiSocketRef.current !== generasiSocket) return;
    setSocketPingStatus({ latency, ok: berhasil });
  };

  const switchToCreateNew = () => {
    if (isSaving) return;
    // Ronde 9 temuan 10: transisi mode yang diterima
    // membersihkan galat validasi target lama.
    setGalatProvider(null);
    setGalatToken(false);
    batalkanGenerasiWisaya();
    setModalMode('create_new');
    if (currentPreset) {
      if (currentPreset.id === 'azure') setShowAdvanced(true);
      // Ronde 10 temuan 13 + ronde 21 temuan 9: helper
      // nama bebas bersama (suffix bolong terisi, dasar
      // bebas tanpa suffix paksa).
      const uniqueName = namaProviderBebas(
        currentPreset.name,
        providers || [],
      );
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
      potretFormRef.current = potretDari({
        name: uniqueName,
        display_name: currentPreset.displayName,
        base_url: currentPreset.baseUrl,
        kind: currentPreset.kind,
      });
    } else {
      // B-1921 ronde review: preset aktif null (mode pool
      // penyedia kustom) — form pendaftaran wajib segar, bukan
      // sisa draf sesi modal sebelumnya.
      terapkanFormKustom();
    }
  };

  const switchAddToPool = () => {
    if (isSaving) return;
    if (
      targetExistingProvider &&
      penyediaTerhapusRef.current.has(targetExistingProvider.id)
    ) {
      hapusTargetJikaCocok(targetExistingProvider.id);
      return;
    }
    if (targetExistingProvider) {
      setGalatProvider(null);
      setGalatToken(false);
      batalkanGenerasiWisaya();
      setModalMode('add_to_pool');
      const isOauth =
        currentPreset?.authLoginType === 'oauth_fallback' &&
        mendukungGoogleOAuth(
          targetExistingProvider.kind,
          targetExistingProvider.base_url,
        );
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

  // Ronde 9 temuan 9: keputusan sinkron efektif SATU
  // turunan untuk Ringkasan + submit — tanpa kredensial
  // (dan bukan preset lokal) discovery tidak berjalan,
  // jadi Ringkasan tidak menjanjikannya. Preferensi
  // checkbox operator (syncAfterSave) tidak diubah.
  // Ronde 10 temuan 11: pengecualian lokal tanpa kunci
  // hanya pembuatan penyedia — add_to_pool selalu
  // menolak kunci kosong, jadi tidak menjanjikan
  // discovery untuk akun lokal kosong.
  const tanpaKunciLokal =
    modalMode === 'create_new' &&
    currentPreset?.authLoginType === 'local_socket';
  const dapatSinkron = effectiveApiKey !== '' || tanpaKunciLokal;
  const akanSinkron = syncAfterSave && dapatSinkron;
  // Ronde 10 temuan 14: galat token bersih saat pindah
  // tab autentikasi atau nilai efektif terisi; draf
  // kedua tab dipertahankan.
  useEffect(() => {
    setGalatToken(false);
  }, [authTab]);
  // Ronde 13 temuan 1: target berubah jadi non-Google
  // selagi tab OAuth aktif (edit URL/jenis, ganti mode)
  // — kembali ke API key, draf OAuth dipertahankan tapi
  // tidak pernah terkirim ke target itu.
  useEffect(() => {
    if (authTab === 'oauth' && !bolehOAuthGoogle) {
      setAuthTab('apikey');
    }
  }, [authTab, bolehOAuthGoogle]);
  useEffect(() => {
    if (effectiveApiKey !== '') setGalatToken(false);
  }, [effectiveApiKey]);
  // Sapuan temuan 14: galat validasi form yang sudah
  // diperbaiki inputnya tidak menempel sampai submit
  // berikutnya (galat baru tidak dimunculkan di sini).
  useEffect(() => {
    if (!galatProvider) return;
    // Ronde 11 temuan 11: penyebab galat berubah pada
    // field yang sama (kosong -> skema salah, tabrakan
    // slug A -> B) memperbarui pesan tampil; field lain
    // tidak dimunculkan sebelum submit. Daftar penyedia
    // yang berubah ikut dinilai (tabrakan bisa hilang/
    // berganti pemilik tanpa edit input).
    const kini = galatProviderBaru(newProv, providers);
    const berikut =
      kini?.field === galatProvider.field ? kini : null;
    // Ronde 12 temuan 7: objek galat identik tidak
    // disimpan ulang — render berulang (daftar default
    // baru tiap render pada pemakaian mandiri) tidak
    // memicu efek langkah berulang.
    if (
      berikut?.field !== galatProvider.field ||
      berikut?.kunci !== galatProvider.kunci ||
      JSON.stringify(berikut?.nilai ?? null) !==
        JSON.stringify(galatProvider.nilai ?? null)
    ) {
      setGalatProvider(berikut);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newProv, providers]);

  // B-488: simpan terblokir selama sumber referensi gagal dimuat.
  const sumberGagalBagian: string[] = [];
  if (isProvidersError) sumberGagalBagian.push(t('penyedia.daftarPenyedia'));
  if (isPoolsError) sumberGagalBagian.push(t('penyedia.daftarPoolEgress'));
  const sumberGagalModal = sumberGagalBagian.length > 0 ? sumberGagalBagian.join(t('penyedia.danGabung')) : null;
  // Ronde 10 temuan 10: pilihan pool yang tak ada lagi
  // di daftar otoritatif termuat = yatim; Ringkasan
  // menampilkannya apa adanya dan submit tertahan
  // sampai operator memilih ulang (tidak dikosongkan
  // diam-diam).
  const poolYatim =
    selectedEgressPoolId !== '' &&
    (poolTerhapusIds.has(selectedEgressPoolId) ||
      (!daftarPoolBelumTermuat &&
        !egressPools.some((ep) => ep.id === selectedEgressPoolId)));
  // Ronde 10 temuan 8: modal yang terbuka selagi daftar
  // belum termuat (jalur galat + muat ulang) mencocokkan
  // presetnya sekali saat daftar tiba — beralih ke
  // add_to_pool mempertahankan draf kunci/label manual/
  // tab autentikasi, bukan setupPreset ulang penuh.
  const daftarBelumTermuatRef = useRef(daftarBelumTermuat);
  useEffect(() => {
    const sebelumnya = daftarBelumTermuatRef.current;
    daftarBelumTermuatRef.current = daftarBelumTermuat;
    if (!isOpen || !sebelumnya || daftarBelumTermuat) return;
    if (modalMode !== 'create_new') return;
    if (!currentPreset) {
      // Ronde 11 temuan 13: jalur kustom CTA umum —
      // nama otomatis yang belum diedit manual dihitung
      // ulang dari daftar yang baru tiba; nama tampilan/
      // URL/jenis/draf lain tidak disentuh (bukan
      // terapkanFormKustom penuh).
      const awal = potretFormRef.current;
      if (awal && newProv.name === awal.name) {
        const name = namaKustomBebas(providers);
        if (name !== newProv.name) {
          setNewProv((prev) => ({ ...prev, name }));
          potretFormRef.current = { ...awal, name };
        }
      }
      return;
    }
    const matched = matchExistingProvider(currentPreset, providers);
    if (!matched || penyediaTerhapusRef.current.has(matched.id)) {
      // Sapuan temuan 13: nama preset otomatis yang
      // bertabrakan dengan penyedia tak-cocok pada daftar
      // yang baru tiba diberi suffix bebas, sama seperti
      // switchToCreateNew; nama manual tidak ditimpa.
      const awal = potretFormRef.current;
      if (awal && newProv.name === awal.name) {
        const name = namaProviderBebas(currentPreset.name, providers);
        if (name !== newProv.name) {
          setNewProv((prev) => ({ ...prev, name }));
          potretFormRef.current = { ...awal, name };
        }
      }
      return;
    }
    setTargetExistingProvider(matched);
    setModalMode('add_to_pool');
    if (accountLabelEdit === null) {
      const isOauth =
        currentPreset.authLoginType === 'oauth_fallback' &&
        mendukungGoogleOAuth(matched.kind, matched.base_url);
      pasangLabelBawaan(
        isOauth || currentPreset.accountLabelPlaceholderKey
          ? { kosong: true }
          : { kunci: 'penyedia.akunTambahan' },
      );
    }
    potretFormRef.current = potretDari(newProv);
    // Transisi daftar saja pemicunya; nilai lain dibaca
    // dari render transisi itu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daftarBelumTermuat, isOpen]);

  // Ronde 11 temuan 4: cermin daftar terbaru untuk
  // pemeriksaan keanggotaan tahap lanjutan submit —
  // pool/target yang hilang dari daftar termuat ulang
  // (konsol lain, tanpa pengumuman DELETE lokal) tidak
  // menerima tahap berikutnya. Daftar pool belum
  // termuat dibedakan dari kosong terkonfirmasi.
  const poolsRef = useRef<EgressPool[] | undefined>(undefined);
  poolsRef.current = daftarPoolBelumTermuat ? undefined : egressPools;
  const providersRef = useRef<Provider[]>(providers);
  providersRef.current = providers;
  // Ronde 12 temuan 1: versi terakhir tiap target
  // TERLIHAT di daftar (prop atau cache query yang lebih
  // baru). Daftar terpotong yang tidak memuat target
  // bukan bukti penghapusan; daftar LENGKAP berversi
  // lebih baru yang tidak memuatnya adalah buktinya.
  // Tanpa versi prop (pemakaian mandiri), urutan
  // pengamatan daftar lokal menjadi versinya.
  const urutanDaftarLokalRef = useRef(0);
  const providersSebelumnyaRef = useRef<Provider[] | null>(null);
  if (providersSebelumnyaRef.current !== providers) {
    providersSebelumnyaRef.current = providers;
    urutanDaftarLokalRef.current += 1;
  }
  const versiDaftarProp =
    providersVersiPermintaan > 0
      ? providersVersiPermintaan
      : urutanDaftarLokalRef.current;
  // Cermin ref: pemeriksaan tahap lanjutan submit membaca
  // metadata daftar render TERAKHIR, bukan closure submit.
  const daftarMetaRef = useRef({
    terpotong: providersTerpotong,
    versiPermintaan: versiDaftarProp,
  });
  daftarMetaRef.current = {
    terpotong: providersTerpotong,
    versiPermintaan: versiDaftarProp,
  };
  type DaftarBerversi = {
    items: Provider[];
    terpotong: boolean;
    versiPermintaan: number;
  };
  const daftarTerbaru = (): DaftarBerversi => {
    const prop: DaftarBerversi = {
      items: providersRef.current,
      terpotong: daftarMetaRef.current.terpotong,
      versiPermintaan: daftarMetaRef.current.versiPermintaan,
    };
    const cache =
      queryClient?.getQueryData<DaftarBerversi>(['providers']);
    return cache && cache.versiPermintaan > prop.versiPermintaan
      ? cache
      : prop;
  };
  const versiTargetTerlihatRef = useRef<Map<string, number>>(
    new Map(),
  );
  const catatTargetTerlihat = (daftar: DaftarBerversi) => {
    for (const item of daftar.items) {
      const lama = versiTargetTerlihatRef.current.get(item.id);
      if (lama === undefined || daftar.versiPermintaan > lama) {
        versiTargetTerlihatRef.current.set(
          item.id,
          daftar.versiPermintaan,
        );
      }
    }
  };
  catatTargetTerlihat({
    items: providers,
    terpotong: providersTerpotong,
    versiPermintaan: versiDaftarProp,
  });
  const targetHilangTerbukti = (providerId: string): boolean => {
    const daftar = daftarTerbaru();
    catatTargetTerlihat(daftar);
    const terlihat = versiTargetTerlihatRef.current.get(providerId);
    return (
      terlihat !== undefined &&
      !daftar.terpotong &&
      daftar.versiPermintaan > terlihat &&
      !daftar.items.some((item) => item.id === providerId)
    );
  };
  const targetHilang =
    modalMode === 'add_to_pool' &&
    targetExistingProvider != null &&
    targetHilangTerbukti(targetExistingProvider.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // B-1044 (Putaran #19): penjaga lapis 1 — POST provider/kredensial
    // tidak idempoten; submit kedua saat simpan pertama berjalan ditolak.
    if (isSaving) return;
    // Ronde 6 temuan 6: mode add_to_pool ke target yang
    // DELETE-nya berjalan dan pilihan pool yang sedang
    // dihapus ditolak di pemilik mutasi; mode create_new
    // yang membuat entitas terpisah tidak dikunci oleh
    // DELETE penyedia preset yang cocok.
    if (
      (modalMode === 'add_to_pool' &&
        targetSedangDihapus(targetExistingProvider?.id)) ||
      poolPilihanSedangDihapus()
    ) {
      return;
    }
    // Ronde 10 temuan 8/10: submit tertahan selagi
    // daftar penyedia awal belum termuat (pencocokan
    // belum terukur) atau pool pilihan yatim.
    if (daftarBelumTermuat) {
      toast.error(t('penyedia.memuatDaftar'));
      return;
    }
    if (poolYatim) {
      toast.error(
        t('penyedia.poolTidakTersedia', { id: selectedEgressPoolId }),
      );
      return;
    }
    // Ronde 13 temuan 1: penjaga submit lapis terakhir —
    // oauthExchange ke target non-Google mengonversi
    // penyedia itu menjadi Gemini di backend.
    if (authTab === 'oauth' && !bolehOAuthGoogle) {
      setPercobaanGagal((n) => n + 1);
      toast.error(
        t('penyedia.oauthGoogleDitolak'),
        t('penyedia.dataPenyediaTidakLengkap'),
      );
      return;
    }
    if (sumberGagalModal) {
      toast.error(
        t('penyedia.belumDapatSimpan', { daftar: sumberGagalModal }),
        t('penyedia.daftarGagalDimuatJudul')
      );
      return;
    }
    setIsSaving(true);
    const generasi = generasiWisayaRef.current;
    const masihAktif = () => generasi === generasiWisayaRef.current;
    const sesiAsalSubmit = identitasSesiKini();
    // Ronde 9 temuan 1: kepemilikan sesi login terpisah
    // dari generasi modal — tahap lanjutan (kredensial/
    // sinkron), toast, invalidasi, dan rekonsiliasi hanya
    // berjalan bila sesi asal masih sesi kini. Sengaja
    // BUKAN bagian masihAktif(): cabang generasi berganti
    // sesi yang sama tetap merekonsiliasi halaman aktif,
    // sedangkan sesi pengganti tidak menerima apa pun.
    // Kunci asal tetap dilepas finally.
    const sesiSama = () => identitasSesiKini() === sesiAsalSubmit;
    // Ronde 8 temuan 2: versi penghapusan pool pilihan
    // ditangkap sebelum operasi pertama dan diperiksa lagi
    // tepat sebelum setiap tahap lanjutan — DELETE pool
    // yang selesai + kuncinya lepas selagi tahap berjalan
    // tidak lagi lolos penjaga pending saja. Pilihan pool
    // ditangkap dari render submit ini; listener yang
    // membersihkan state pilihan tidak mengubah closure.
    const poolPilihanId = selectedEgressPoolId;
    const versiPoolAwal = poolPilihanId
      ? versiEntitasTerhapus('poolEgress', poolPilihanId, sesiAsalSubmit)
      : 0;
    const poolTidakSah = () => {
      if (poolPilihanId === '') return false;
      if (poolTerhapusIds.has(poolPilihanId)) return true;
      if (
        pendingOperasiBerjalan(
          kunciPendingOperasi('hapusPool', sesiAsalSubmit, poolPilihanId),
        ) ||
        versiEntitasTerhapus('poolEgress', poolPilihanId, sesiAsalSubmit) !==
          versiPoolAwal
      ) {
        return true;
      }
      // Ronde 11 temuan 4: keanggotaan daftar terbaru —
      // cache query bisa lebih segar dari prop render
      // terakhir; keduanya daftar otoritatif termuat.
      const kini =
        queryClient?.getQueryData<EgressPool[]>(['egressPools']) ??
        poolsRef.current;
      return (
        kini !== undefined && !kini.some((p) => p.id === poolPilihanId)
      );
    };
    // Penjaga penghapusan target penyedia yang sudah
    // diketahui: pending + versi terkonfirmasi + catatan
    // pengumuman selagi hook terpasang (target create_new
    // yang terhapus selagi POST penyedia berjalan).
    const buatPenjagaTarget = (providerId: string) => {
      const versiAwal = versiEntitasTerhapus(
        'penyedia',
        providerId,
        sesiAsalSubmit,
      );
      return () =>
        pendingOperasiBerjalan(
          kunciPendingOperasi('hapusPenyedia', sesiAsalSubmit, providerId),
        ) ||
        versiEntitasTerhapus('penyedia', providerId, sesiAsalSubmit) !==
          versiAwal ||
        penyediaTerhapusRef.current.has(providerId);
    };
    // Ronde 8 temuan 6: pemrakarsa yang masih tampil +
    // generasi sama membuka drawer-nya sendiri (rincian
    // dimuat handleOpenDrawer); penyelesaian instance lama
    // merekonsiliasi rincian drawer halaman aktif lewat
    // penerima sesi asal, sejajar loadData globalnya.
    const pemrakarsaAktif = () => masihAktif() && terpasangRef.current;
    const rekonsiliasiPenyelesaian = async (
      providerId: string,
      opsi: { invalidasi?: boolean; segarkanRincian?: boolean } = {},
    ) => {
      if (!sesiSama()) return;
      const penerima = penerimaRekonsiliasiAktif(
        sesiAsalSubmit,
        providerId,
      );
      // Invalidasi halaman aktif hanya bila pemrakarsa
      // bukan halaman itu sendiri (pemrakarsa aktif sudah
      // menginvalidasi lewat onMutasiKonfigurasiProvider).
      if (opsi.invalidasi && !pemrakarsaAktif()) {
        umumkanInvalidasiHasilUji(sesiAsalSubmit, providerId);
      }
      const segarkanRincian =
        opsi.segarkanRincian ?? !pemrakarsaAktif();
      await Promise.all([
        loadData(),
        segarkanRincian
          ? penerima?.muatUlangRincian(providerId)
          : undefined,
      ]);
    };

    // Ronde 9 temuan 8: invalidasi hasil uji SEGERA
    // sesudah mutasi akun terkonfirmasi/ambigu, tepat
    // sekali, ke pemilik yang kini tampil — pemrakarsa
    // terpasang lewat callback halamannya, instance lepas
    // (remount) lewat penerima halaman aktif sesi asal.
    // Tidak menunggu sinkronisasi/rekonsiliasi akhir, dan
    // penyelesaian akhir tidak menginvalidasi ulang hasil
    // uji yang dimulai sesudah mutasi ini.
    const invalidasiHasilUjiSegera = (providerId: string) => {
      if (!sesiSama()) return;
      if (terpasangRef.current) {
        onMutasiKonfigurasiProvider?.(providerId);
      } else {
        // Ronde 10 temuan 3: tingkat halaman, bukan
        // penerima drawer — probe kartu tanpa drawer
        // ikut terinvalidasi.
        umumkanInvalidasiHasilUji(sesiAsalSubmit, providerId);
      }
      // Ronde 10 temuan 2: drawer aktif penyedia ini
      // disegarkan segera paralel discovery — uji baru
      // sesudah POST merekam sidik pool mutakhir, bukan
      // gugur oleh rekonsiliasi akhir. Loading rincian
      // menahan uji baru selagi diganti.
      if (!pemrakarsaAktif() && akanSinkron) {
        void penerimaRekonsiliasiAktif(
          sesiAsalSubmit,
          providerId,
        )?.muatUlangRincian(providerId);
      }
    };

    if (modalMode === 'add_to_pool' && targetExistingProvider) {
      const targetTidakSahDasar = buatPenjagaTarget(targetExistingProvider.id);
      // Ronde 12 temuan 1: target hanya terbukti hilang
      // oleh daftar lengkap berversi lebih baru (lihat
      // targetHilangTerbukti) — daftar terpotong tidak
      // membatalkan sinkronisasi/penutupan, dan target
      // yang hilang sebelum submit menahan POST-nya.
      const targetTidakSah = () =>
        targetTidakSahDasar() ||
        targetHilangTerbukti(targetExistingProvider.id);
      try {
        if (targetTidakSah()) {
          toast.error(
            t('penyedia.targetTidakTersedia', {
              nama:
                targetExistingProvider.display_name ||
                targetExistingProvider.name,
            }),
          );
          setIsSaving(false);
          return;
        }
        // Ronde 21 temuan 2: target efektif divalidasi
        // ulang sebelum POST — template Azure belum diisi
        // atau vendor berubah oleh refetch menahan POST,
        // draf kunci/label dipertahankan untuk koreksi.
        const alasanTarget = alasanTargetPoolTidakSah(
          currentPreset,
          targetExistingProvider,
        );
        if (alasanTarget) {
          toast.error(
            t(
              alasanTarget === 'url'
                ? 'penyedia.targetEndpointBelumLengkap'
                : 'penyedia.targetVendorBerubah',
              {
                nama:
                  targetExistingProvider.display_name ||
                  targetExistingProvider.name,
              },
            ),
          );
          setIsSaving(false);
          return;
        }
        if (!effectiveApiKey) {
          setPercobaanGagal((n) => n + 1);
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
        const finalLabel = accountLabel.trim() || t('penyedia.kredensialBawaanNomor', { nomor: Date.now().toString().slice(-4) });
        setSavingStep(
          isOauth
            ? t('penyedia.menukarTokenOauthPool')
            : t('penyedia.menyimpanEnkripsiKredensial'),
        );
        // Ronde 8 temuan 5/10: POST kredensial lewat helper
        // bersama ketiga pintu — kunci hanya selama POST
        // (tidak lagi ditahan sinkronisasi/loadData), dan
        // penolakan dedup dijelaskan tanpa mengaku
        // kredensial/sinkronisasi mencakup akun ini.
        const hasilTambah = await tambahKredensialTerjaga(
          targetExistingProvider.id,
          sesiAsalSubmit,
          async () => {
            if (isOauth) {
              const hasilOauth = await api.providers.oauthExchange(
                targetExistingProvider.id,
                {
                  code: effectiveApiKey,
                  egress_pool_id: poolPilihanId || undefined,
                },
              );
              if (hasilOauth.session?.id) {
                catatBaselineSesiOAuth(
                  sesiAsalSubmit,
                  targetExistingProvider.id,
                  hasilOauth.session,
                );
              }
              return hasilOauth;
            }
            const dtoKredensial = await api.credentials.create(
              targetExistingProvider.id,
              {
              label: finalLabel,
            api_key: effectiveApiKey,
                egress_pool_id: poolPilihanId || undefined,
              },
            );
            if (dtoKredensial?.id) {
              catatBaselineKredensial(
                sesiAsalSubmit,
                targetExistingProvider.id,
                dtoKredensial,
              );
            }
            return null;
          },
        );
        if (!sesiSama()) return;
        if (!hasilTambah.dijalankan) {
          toast.warn(t('penyedia.kredensialSedangDisimpan'));
          await rekonsiliasiPenyelesaian(targetExistingProvider.id, {
            segarkanRincian: true,
          });
          return;
        }
        if (!masihAktif()) {
          // Generasi wisaya berganti (preset/mode/sesi baru):
          // sinkron sesi lama tidak dilanjutkan, tetapi
          // rincian drawer halaman aktif tetap disegarkan.
          invalidasiHasilUjiSegera(targetExistingProvider.id);
          await rekonsiliasiPenyelesaian(targetExistingProvider.id, {
            segarkanRincian: true,
          });
          return;
        }
        if (isOauth) {
          const oauthRes = hasilTambah.hasil;
          toast.success(t('penyedia.akunGoogleDitambahkan', { email: oauthRes?.account_email || 'Antigravity' }), t('penyedia.akunDitambahkan'));
        } else {
          toast.success(t('penyedia.kredensialDitambahkanPool', { label: finalLabel, nama: targetExistingProvider.display_name || targetExistingProvider.name }), t('penyedia.kredensialDitambahkan'));
        }

        // Pool kredensial provider lama berubah — invalidasi
        // segera, sebelum sinkronisasi (temuan 8).
        invalidasiHasilUjiSegera(targetExistingProvider.id);

        if (
          akanSinkron &&
          (targetTidakSah() || poolTidakSah())
        ) {
          // Ronde 7 temuan 9: sinkron dibatalkan
          // penghapusan bukan sukses biasa.
          if (masihAktif()) {
            toast.warn(t('penyedia.sinkronDibatalkanHapus'));
          }
        } else if (akanSinkron && sesiSama()) {
          setSavingStep(t('penyedia.menyinkronkanModel'));
          try {
            // Ronde 5 temuan 7: sinkron otomatis lewat
            // helper terjaga yang sama dengan Tarik Model
            // manual — maksimal satu discovery per
            // penyedia. Null berarti sinkron lain sedang
            // berjalan dan belum tentu mencakup akun baru
            // ini: peringatkan perlu diulang.
            const syncRes = await sinkronModelTerjaga(
              targetExistingProvider.id,
              sesiAsalSubmit,
              () => api.providers.syncModels(targetExistingProvider.id),
            );
            if (syncRes === null) {
              if (masihAktif() && sesiSama()) {
                toast.warn(t('penyedia.sinkronPerluDiulang'));
              }
            } else if (sesiSama()) {
            // Review 6447791558: invalidasi dimulai segera,
            // tidak menahan loadData sesudahnya.
            void invalidasiKatalogPemetaan(targetExistingProvider.id, sesiAsalSubmit);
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
            }
          } catch (err: unknown) {
            // Sinkron gagal bisa terapan sebagian (sapuan review
            // 6447791558): katalog tetap diinvalidasi.
            // Ronde 7 temuan 9: kegagalannya diperingatkan,
            // bukan tenggelam di sukses akun.
            if (sesiSama()) {
              void invalidasiKatalogPemetaan(targetExistingProvider.id, sesiAsalSubmit);
            }
            if (masihAktif() && sesiSama()) {
              toast.warn(
                t('penyedia.sinkronisasiModelGagal', {
                  pesan: pesanGalatMentah(err),
                }),
              );
            }
          }
        }

        // Ronde 8 temuan 6: rekonsiliasi penyelesaian —
        // pemrakarsa aktif membuka drawer sendiri; instance
        // lama menyegarkan rincian drawer halaman aktif.
        await rekonsiliasiPenyelesaian(targetExistingProvider.id);
        if (!sesiSama()) return;
        if (!pemrakarsaAktif()) return;
        // Ronde 12 temuan 1: POST sudah sukses — draf
        // selalu ditutup agar tidak terkirim ulang;
        // drawer hanya dibuka bila target masih sah.
        onClose();
        if (!targetTidakSah()) {
          handleOpenDrawer(targetExistingProvider, 'credentials');
        }
      } catch (err: unknown) {
        const errMsg = pesanGalatMentah(err);
        if (masihAktif() && sesiSama()) {
          toast.error(t('penyedia.gagalTambahKredensialPool', { pesan: errMsg }));
        }
        // Sapuan review 6447791558: tambah kredensial/sesi yang
        // gagal bisa terapan di server — pool provider lama
        // mungkin berubah: hasil uji diinvalidasi + daftar
        // dimuat ulang. Ronde 8 temuan 6/7: galat ambigu
        // merekonsiliasi rincian halaman aktif juga.
        invalidasiHasilUjiSegera(targetExistingProvider.id);
        await rekonsiliasiPenyelesaian(targetExistingProvider.id, {
          segarkanRincian: true,
        });
      } finally {
        if (masihAktif()) {
          setIsSaving(false);
          setSavingStep('');
        }
      }
    } else {
      // Validasi form provider baru (V-FF-09): nama & base_url wajib sah
      // dan slug hasil normalisasi tidak boleh menabrak provider lain.
      // Versi lama mengirim apa adanya dan menormalisasi nama secara
      // diam-diam di tengah jalan.
      const galatForm = galatProviderBaru(newProv, providers);
      if (galatForm) {
        // Ronde 10 temuan 13: field koreksi preset
        // (ID unik/URL dasar) di Pengaturan Lanjutan
        // langsung terlihat.
        if (
          currentPreset &&
          (galatForm.field === 'name' || galatForm.field === 'base_url')
        ) {
          setShowAdvanced(true);
        }
        setPercobaanGagal((n) => n + 1);
        setGalatProvider(galatForm);
        toast.error(galatForm.pesan, t('penyedia.dataPenyediaTidakLengkap'));
        setIsSaving(false);
        return;
      }
      setGalatProvider(null);
      // Ronde 7 temuan 6 (sapuan): dedup buat penyedia
      // identik di registry modul per sesi+slug nama
      // (tanpa secret) — remount/reset indikator sesi
      // baru tidak menerbitkan POST kedua.
      const kunciBuatPenyedia = kunciPendingOperasi(
        'buatPenyediaWisaya',
        sesiAsalSubmit,
        slugNamaProvider(newProv.name),
      );
      if (!pendingHapus.mulai(kunciBuatPenyedia)) {
        // Ronde 8 temuan 10 (sapuan): penolakan dedup
        // dijelaskan, draf tetap utuh untuk dicoba lagi.
        toast.warn(t('penyedia.operasiSedangBerjalan'));
        setIsSaving(false);
        return;
      }
      setIsSaving(true);
      setSavingStep(t('penyedia.mendaftarkanProvider'));

      // Ronde 9 temuan 2: batas urutan penghapusan
      // ditangkap SEBELUM POST penyedia — ID target baru
      // diketahui sesudahnya, dan DELETE sukses yang
      // terjadi selagi respons tertahan + pemrakarsa
      // unmount (kunci DELETE sudah lepas) tetap terbaca
      // melewati batas ini.
      const batasHapus = urutanHapusKini();
      try {
        const created = await api.providers.create({
          ...newProv,
          name: slugNamaProvider(newProv.name),
          display_name: newProv.display_name.trim(),
          base_url: normalisasiHostUrl(newProv.base_url),
          egress_pool_id: poolPilihanId || undefined,
        });
        if (!sesiSama()) return;
        if (!masihAktif()) {
          // Penyedia sudah terdaftar di server — daftar +
          // rincian drawer halaman aktif disegarkan, tetapi
          // kredensial/sinkron/toast/drawer sesi lama tidak
          // dilanjutkan ke wisaya baru.
          await rekonsiliasiPenyelesaian(created.id, {
            segarkanRincian: true,
          });
          return;
        }

        // Catatan/peringatan disimpan sebagai thunk, BUKAN string
        // jadi (temuan Blacksmith ronde 3 PR #167): bahasa bisa
        // berganti selama await berikutnya (termasuk loadData),
        // jadi terjemahan baru dijalankan saat toast ditampilkan
        // agar bungkus dan isi toast sebahasa (bahasaAktif saat
        // tampil).
        let authNote: (() => string) | null = null;
        let authWarning: (() => string) | null = null;
        // Sapuan ronde 6 temuan 8 + ronde 8 temuan 2: tulis
        // antrean sesudah POST penyedia (kredensial/oauth/
        // sinkron) tidak diterbitkan bila penyedia baru itu
        // atau pool pilihan dihapus selagi tahap berjalan —
        // fungsi ini dievaluasi ulang tepat sebelum setiap
        // tahap (kredensial, lalu sinkronisasi), bukan
        // dihitung sekali sebelum POST kredensial.
        const penjagaTargetBaru = buatPenjagaTarget(created.id);
        const targetBaruTidakSah = () =>
          penjagaTargetBaru() ||
          targetHilangTerbukti(created.id) ||
          urutanHapusTerakhir('penyedia', created.id, sesiAsalSubmit) >
            batasHapus;
        const antreanDibatalkanHapus = () =>
          targetBaruTidakSah() || poolTidakSah();
        if (effectiveApiKey && antreanDibatalkanHapus()) {
          // Ronde 7 temuan 9: kredensial dibatalkan
          // penghapusan — sukses parsial, bukan sukses
          // biasa.
          authWarning = () => t('penyedia.kredensialDibatalkanHapus');
        }
        if (effectiveApiKey && !antreanDibatalkanHapus()) {
          setSavingStep(
            authTab === 'oauth'
              ? t('penyedia.menukarTokenOauthWorker')
              : t('penyedia.menyimpanEnkripsiKredensialBesar'),
          );
          try {
            // Ronde 8 temuan 5: jalur create_new memakai
            // kunci tambahKredensial yang sama dengan inline
            // + add_to_pool — penyedia baru yang sudah tampil
            // di daftar tidak menerima POST kredensial kedua
            // dari pintu lain selagi POST pertamanya berjalan.
            const hasilTambah = await tambahKredensialTerjaga(
              created.id,
              sesiAsalSubmit,
              async () => {
                if (authTab === 'oauth') {
                  // Ronde 14 temuan 2: URL aktual hasil
                  // simpan wajib memenuhi kontrak backend
                  // sebelum exchange.
                  if (!mendukungGoogleOAuth(created.kind, created.base_url)) {
                    throw new Error(t('penyedia.oauthGoogleDitolak'));
                  }
                  const hasilOauth = await api.providers.oauthExchange(
                    created.id,
                    {
                      code: effectiveApiKey,
                      egress_pool_id: poolPilihanId || undefined,
                    },
                  );
                  if (hasilOauth.session?.id) {
                    catatBaselineSesiOAuth(
                      sesiAsalSubmit,
                      created.id,
                      hasilOauth.session,
                    );
                  }
                  return hasilOauth;
                }
                const finalLabel = accountLabel.trim() || t('penyedia.namaBawaanKunciUtama');
                const dtoKredensial = await api.credentials.create(created.id, {
                  label: finalLabel,
                api_key: effectiveApiKey,
                });
                if (dtoKredensial?.id) {
                  catatBaselineKredensial(
                    sesiAsalSubmit,
                    created.id,
                    dtoKredensial,
                  );
                }
                return null;
              },
            );
            if (hasilTambah.dijalankan) {
              // Ronde 10 temuan 3: penyedia baru yang sudah
              // tampil di daftar hasil remount bisa diprobe
              // selagi POST kredensial pertamanya berjalan
              // — invalidasi segera seperti add_to_pool.
              // Penolakan dedup (tidak dijalankan) bukan
              // mutasi jalur ini.
              invalidasiHasilUjiSegera(created.id);
            }
            if (!hasilTambah.dijalankan) {
              authWarning = () => t('penyedia.kredensialSedangDisimpan');
            } else if (authTab === 'oauth') {
              const email =
                hasilTambah.hasil?.account_email || 'Antigravity';
              authNote = () => t('penyedia.akunGoogleTerhubung', { email });
            } else {
              authNote = () => t('penyedia.kredensialTersimpan');
            }
          } catch (authErr: unknown) {
            // Galat ambigu POST bisa terapan di server.
            invalidasiHasilUjiSegera(created.id);
            const errMsg = pesanGalatMentah(authErr);
            authWarning =
              authTab === 'oauth'
                ? () => t('penyedia.autentikasiOauthGagal', { pesan: errMsg })
                : () => t('penyedia.kredensialGagalSimpan', { pesan: errMsg });
          }
        }

        if (!sesiSama()) return;
        if (!masihAktif()) {
          await rekonsiliasiPenyelesaian(created.id, {
            segarkanRincian: true,
          });
          return;
        }
        let pulledCount = 0;
        let syncWarning: (() => string) | null = null;
        if (akanSinkron && antreanDibatalkanHapus()) {
          syncWarning = () => t('penyedia.sinkronDibatalkanHapus');
        }
        if (
          akanSinkron &&
          sesiSama() &&
          !antreanDibatalkanHapus() &&
          // Ronde 9 temuan 6: autentikasi yang gagal/ditolak
          // dedup belum tersimpan — sinkronisasi tidak
          // mendahului autentikasi yang diperlukan seolah
          // mencakup akun itu. Preset lokal tanpa kunci
          // tidak punya authWarning, jadi tetap sinkron.
          !authWarning
        ) {
          setSavingStep(t('penyedia.discoveryModel'));
          try {
            const syncRes = await sinkronModelTerjaga(
              created.id,
              sesiAsalSubmit,
              () => api.providers.syncModels(created.id),
            );
            if (syncRes === null) {
              syncWarning = () => t('penyedia.sinkronPerluDiulang');
            } else {
            if (sesiSama()) void invalidasiKatalogPemetaan(created.id, sesiAsalSubmit);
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
            }
          } catch (err: unknown) {
            const errMsg = pesanGalatMentah(err);
            syncWarning = () => t('penyedia.sinkronisasiModelGagal', { pesan: errMsg });
            // Sinkron gagal bisa terapan sebagian: katalog
            // tetap diinvalidasi (sapuan review 6447791558).
            if (sesiSama()) void invalidasiKatalogPemetaan(created.id, sesiAsalSubmit);
          }
        }

        await rekonsiliasiPenyelesaian(created.id);
        if (!sesiSama()) return;
        if (!masihAktif()) return;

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

        // Ronde 9 temuan 6: penyedia tercipta tetapi
        // autentikasi gagal/ditolak — draf kredensial TIDAK
        // dibuang. Target beralih ke penyedia baru itu
        // (percobaan ulang add_to_pool, tanpa POST create
        // kedua), label/input tetap di state, modal kembali
        // ke langkah Sambungkan; operasi ambigu tidak
        // diulang otomatis.
        if (authWarning && pemrakarsaAktif() && !targetBaruTidakSah()) {
          // Ronde 10 temuan 1: percobaan ulang API key
          // mempertahankan maksud payload pertama — pool
          // pilihan sudah menjadi bawaan penyedia baru,
          // jadi retry mewarisinya (bukan override
          // eksplisit kredensial), dan label kosong
          // kembali ke bawaan kunci utama payload
          // pertama. OAuth memang meneruskan pool
          // eksplisit, tidak diubah.
          // Ronde 12 temuan 4: pool pilihan yang tidak lagi
          // sah (yatim/terhapus) TIDAK dikosongkan — ia
          // tetap terlihat dan retry tertahan sampai
          // operator memilih jalur pengganti eksplisit.
          if (authTab === 'apikey') {
            if (poolTidakSah()) {
              setSelectedEgressPoolId(poolPilihanId);
            } else {
              setSelectedEgressPoolId('');
            }
            if (!accountLabel.trim()) {
              pasangLabelBawaan({
                kunci: 'penyedia.namaBawaanKunciUtama',
              });
            }
          }
          setTargetExistingProvider(created);
          setModalMode('add_to_pool');
          setSuksesSebagian((n) => n + 1);
          return;
        }
        // Instance lama tidak membuka drawer halaman baru;
        // target yang terhapus selagi tahap akhir juga tidak.
        // Ronde 12 temuan 1 (sapuan): penyedia sudah
        // tercipta — draf selalu ditutup pemrakarsa aktif
        // agar submit berikutnya tidak membuat penyedia
        // kedua; drawer hanya untuk target yang masih sah.
        if (pemrakarsaAktif()) {
          onClose();
          if (!targetBaruTidakSah()) {
            handleOpenDrawer(created, effectiveApiKey ? 'credentials' : 'models');
          }
        }
      } catch (err: unknown) {
        const errMsg = pesanGalatMentah(err);
        if (masihAktif() && sesiSama()) {
          toast.error(t('penyedia.gagalDaftarkanProvider', { pesan: errMsg }));
        }
        // Sapuan review 6447791558: buat provider yang gagal
        // bisa terapan di server — daftar dimuat ulang agar
        // provider yang sebenarnya terdaftar tidak tersembunyi.
        // Sesi pengganti tidak menerima penyegaran sesi lama.
        if (sesiSama()) await loadData();
      } finally {
        pendingHapus.selesai(kunciBuatPenyedia);
        if (masihAktif()) {
          setIsSaving(false);
          setSavingStep('');
        }
      }
    }
  };

  return {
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
    // Ronde 11 temuan 10: status menguji milik target
    // kini saja (Verifikasi/Ringkasan); socketTesting
    // mentah tetap kunci tombol uji.
    socketTestingTarget:
      socketTesting && targetUjiSocket === identitasSocket,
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
    // Keadaan tombol submit dari snapshot registry:
    // target pool / pool pilihan yang DELETE-nya
    // berjalan menonaktifkan Simpan sampai DELETE itu
    // batal/gagal/selesai.
    targetAtauPoolSedangDihapus:
      ((modalMode === 'add_to_pool' &&
        targetExistingProvider != null &&
        pendingHapus.kunci.has(
          kunciPendingOperasi(
            'hapusPenyedia',
            identitasSesiKini(),
            targetExistingProvider.id,
          ),
        )) ||
        (selectedEgressPoolId !== '' &&
          pendingHapus.kunci.has(
            kunciPendingOperasi(
              'hapusPool',
              identitasSesiKini(),
              selectedEgressPoolId,
            ),
          ))) as boolean,
    // Ronde 8 temuan 10: submit wisaya ini ditahan dedup
    // registry (POST kredensial target add_to_pool / POST
    // buat penyedia slug create_new dari sesi wisaya lain
    // masih berjalan) — tombol nonaktif + alasannya tampil,
    // draf tetap bisa disunting.
    submitTertahan:
      !isSaving &&
      (modalMode === 'add_to_pool' && targetExistingProvider != null
        ? pendingHapus.kunci.has(
            kunciPendingOperasi(
              'tambahKredensial',
              identitasSesiKini(),
              targetExistingProvider.id,
            ),
          )
        : modalMode === 'create_new' &&
          pendingHapus.kunci.has(
            kunciPendingOperasi(
              'buatPenyediaWisaya',
              identitasSesiKini(),
              slugNamaProvider(newProv.name),
            ),
          )),
    handleSubmit,
  };
}
