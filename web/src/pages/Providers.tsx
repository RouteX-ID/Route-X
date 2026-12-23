import React, { useState, useMemo, useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from '../api/client';
import type {
  Provider,
  ProviderModel,
  Credential,
  OAuthSession,
  EgressPool,
} from '../types';
import { Button } from '../components/common/Button';
import {
  Server,
  Plus,
} from 'lucide-react';
import type { KnownProviderPreset } from '../components/providers/ProviderIcons';
import {
  apakahPenyediaManual,
  matchPresetForProvider,
  matchExistingProvider,
  presetGoogleEfektif,
} from '../components/providers/providerMatching';
import { DrawerProvider } from '../components/providers/DrawerProvider';
import { CreateProviderModal } from '../components/providers/CreateProviderModal';
import { AddModelModal } from '../components/providers/AddModelModal';
import { ProviderCard } from '../components/providers/ProviderCard';
import { RingkasanPenyedia } from '../components/providers/RingkasanPenyedia';
import { catatPenyediaTerhapusDeskripsi } from '../components/routing/types';
import { useModelKanonik } from '../components/models/useKatalogModel';
import {
  kuotaBerjalanModul,
  type FieldProviderTermutasi,
  type KeadaanKuotaSesi,
  type ModelTestResult,
  type MuatKuotaBerjalan,
} from '../components/providers/types';
import { useToast } from '../context/ToastContext';
import { PageHeader } from '../components/common/PageHeader';
import { QueryError } from '../components/common/QueryError';
import { PenandaDataTerakhir } from '../components/common/PenandaDataTerakhir';
import { PeringatanDaftarTerpotong } from '../components/common/PeringatanDaftarTerpotong';
import { Skeleton } from '../components/common/Skeleton';
import { EmptyState } from '../components/common/EmptyState';
import { copyTextToClipboard } from '../utils/clipboard';
import { keadaanMuat, teksHitungKeadaan } from '../lib/keadaanMuat';
import { usePenjagaPerubahan } from '../lib/usePenjagaPerubahan';
import { useDaftarkanPemeriksaKotor } from '../lib/useDaftarkanPemeriksaKotor';
import {
  segarkanRingkasanPool,
  useDataProviders,
} from '../lib/useDataProviders';
import { usePenerimaRekonsiliasiPenyedia } from '../lib/penerimaRekonsiliasiPenyedia';
import {
  useEntitasTerhapus,
  versiEntitasTerhapus,
} from '../lib/entitasTerhapus';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from '../lib/pendingOperasiModul';
import {
  dengarkanPerubahanIdentitasSesi,
  identitasSesiKini,
  useIdentitasSesi,
} from '../lib/identitasSesi';
import { labelKesehatan } from '../lib/labelStatus';
import {
  bersihkanPenandaKesehatan,
  catatPengukuranKesehatan,
  catatPerubahanKonfigurasiKesehatan,
  catatDependensiPoolPenyedia,
  catatSidikKesehatanAwal,
  catatSnapshotKesehatanServer,
  catatSnapshotKesehatanServerBatch,
  denganBatchKesehatan,
  epochResetKesehatan,
  stempelKesehatanTerbaru,
  generasiKesehatan,
  statusKesehatanEfektif,
  tandaiKesehatanBelumTerverifikasi,
  usePenandaKesehatanBelumTerverifikasi,
  usePengukuranKesehatan,
  versiDependensiPoolPenyedia,
} from '../lib/kesehatanPenyedia';
import { formatWaktu } from '../lib/formatWaktu';
import { useBahasa } from '../lib/bahasa/BahasaProvider';
import { galatTanpaPerubahan, pesanGalatMentah } from '../utils/error';
import { segarkanDaftarProvider } from '../lib/daftarProvider';
import {
  catatOverlayKonfigurasi,
  entriOverlayKonfigurasi,
  hapusFieldOverlayKonfigurasi,
  overlayKonfigurasi,
  umumkanGalatKonfigurasi,
  umumkanHasilUji,
  umumkanKonfigurasiAktif,
  usePenerimaKonfigurasiPenyedia,
} from '../lib/penerimaKonfigurasiPenyedia';

export { matchPresetForProvider, matchExistingProvider };

// Ronde 11 temuan 2: identitas sesi adalah batas umur
// seluruh state halaman — pilihan penyedia, drawer
// terbuka, wisaya, hasil uji, dan draf inline sesi lama
// tidak terbawa ke sesi pengganti hanya karena halaman
// tidak unmount. Refresh sesi yang sama mempertahankan
// semuanya (identitas tidak berubah, key sama). Data
// query bersama tetap milik cache; overlay konfigurasi
// sudah ber kunci sesi.
export const Providers: React.FC = () => {
  const sesiHalaman = useIdentitasSesi();
  return <IsiProviders key={sesiHalaman ?? 'tanpa-sesi'} />;
};

const IsiProviders: React.FC = () => {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();

  // Status Aksi & Pengujian yang tetap di halaman (toggle/sync/hapus di hook)
  // CodeRabbit PR #282 (review 6443068612): probe & uji model
  // pending PER ID — satu ID bersama membuat tombol A aktif lagi
  // sesudah operasi B dimulai dan klik A mengirim request kedua.
  // Review Blacksmith PR h-black01#1 ronde 4 temuan 4:
  // pending itu kini registry MODUL terikat sesi asal —
  // Set per instance hilang saat navigasi ke katalog lalu
  // kembali (remount), sehingga uji inferensi berbayar
  // kedua atas pemetaan yang sama lolos selagi POST
  // pertama berjalan. Sapuan pola sama: probe penyedia
  // memakai registry yang sama. ID tampil diturunkan di
  // bawah sesudah penyedia terpilih diketahui.
  const probing = usePendingOperasiModul();
  const testingModel = usePendingOperasiModul();
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 5:
  // kepemilikan hasil uji/probe sesudah remount — kunci
  // registry modul mencegah POST kedua, tetapi generasi
  // konfigurasi instance lama tidak melihat perubahan
  // konfigurasi di halaman baru. Pemilik yang sudah lepas
  // berarti hasil lama: toast berlabel konfigurasi lama
  // dan hasil awet diteruskan ke penerima halaman aktif
  // (sesi asal + penyedia + pemetaan), bukan ditulis ke
  // state instance yang sudah dilepas.
  const terpasangRef = useRef(false);
  useEffect(() => {
    terpasangRef.current = true;
    return () => {
      terpasangRef.current = false;
    };
  }, []);
  // B-987: preset jalur egress yang sedang dipilih (PUT berjalan)
  // — id pool, atau 'direct' untuk Direct (Tanpa Proxy);
  // diteruskan ke SettingsTab sebagai selectingProxyPresetId.
  // Sapuan CodeRabbit PR #282 (review 6444390123): dilacak PER
  // provider — PUT preset provider A yang berjalan tidak boleh
  // mengunci ubin preset provider B sesudah operator berpindah.
  const [selectingProxyPresetPerProvider, setSelectingProxyPresetPerProvider] =
    useState<Record<string, string>>({});
  // CodeRabbit PR #282 (review 6444390123): hasil uji model milik
  // provider+model pemrakarsa, BUKAN milik seleksi saat hasil
  // tiba — bersarang per provider supaya uji A yang selesai
  // sesudah operator membuka B tetap tersimpan untuk A (toast
  // tetap disampaikan) dan tampil lagi saat kembali ke A.
  const [modelTestResults, setModelTestResults] =
    useState<Record<string, Record<string, ModelTestResult>>>({});
  // CodeRabbit PR #282 (review 6445528173): riwayat uji yang awet
  // lintas pindah provider TIDAK boleh awet melewati perubahan
  // konfigurasi yang diuji — hasil sukses endpoint lama tampil di
  // samping model yang endpoint barunya belum diuji adalah klaim
  // basi. Generasi konfigurasi per provider (dan per model untuk
  // hapus pemetaan) dinaikkan tiap mutasi terkait: hasil lama
  // dibuang, dan penyelesaian uji/probe yang tiba sesudah
  // perubahan (generasi tangkapan ≠ generasi kini) tidak
  // diumumkan sebagai keadaan konfigurasi baru. Review
  // 6453040817: penyelesaian uji model berbayar itu kini
  // disimpan berlabel hasil konfigurasi lama/belum
  // terverifikasi di baris modelnya (toast saja terlewat
  // hilang), bukan sebagai verifikasi kini.
  // Pengiriman lintas pindah provider (review 6444390123) tetap:
  // pindah provider bukan mutasi konfigurasi.
  const generasiKonfigurasiRef = useRef<Map<string, number>>(new Map());
  const generasiKini = (kunci: string) =>
    generasiKonfigurasiRef.current.get(kunci) ?? 0;
  // Review 6449798751: sidik konfigurasi provider (di bawah)
  // tidak memuat keadaan pool kredensial — konsol lain dapat
  // menonaktifkan/menghapus kredensial atau sesi OAuth tanpa
  // mengubah field sidik mana pun, dan hasil uji sukses lama
  // lalu tampil di samping pool baru sesudah reload rincian.
  // Mutasi konsol sendiri sudah menginvalidasi seketika; yang
  // eksternal hanya tertangkap PERBANDINGAN: tiap uji menangkap
  // sidik keadaan yang diuji (pool kredensial+sesi, pemetaan
  // model, isi pool egress relevan) saat dimulai, dan reload
  // rincian/daftar egress membandingkannya dengan keadaan
  // terbaca — beda berarti hasil itu milik keadaan lama dan
  // diinvalidasi. Sapuan pola sama: pemetaan model yang
  // diganti nama/dinonaktifkan/dihapus konsol lain dan isi
  // pool egress (URL/jenis/aktif) yang berubah di belakang
  // egress_pool_id yang sama ikut tertangkap perbandingan ini.
  interface SidikTeruji {
    // Null = rincian belum terukur utuh saat uji dimulai;
    // reload rincian pertama sesudahnya tidak dapat membuktikan
    // keadaan teruji, jadi hasil diinvalidasi aman di sana.
    pool: string | null;
    model: string;
    // Null = daftar egress belum terukur saat uji dimulai
    // (query terpisah dari rincian); pengamatan egress pertama
    // menjadi garis dasarnya, bukan invalidasi.
    jalur: string | null;
    idPoolRelevan: string[];
    // Review 6450553323: rotasi userinfo URL proxy tidak terlihat
    // API (masked_hint menutup seluruh userinfo; updated_at pool
    // bukan revisi konfigurasi — trigger DB menyentuhnya pada
    // setiap update termasuk tulisan kesehatan probe). Pilihan
    // jujur terkecil yang diambil: hasil TIDAK dibersihkan saat
    // melewati reload, tetapi dilabeli belum terverifikasi untuk
    // konfigurasi kini (ModelTestResult.
    // konfigurasiKiniBelumTerverifikasi) — catatan uji saat itu
    // bertahan, klaim bukti jalur kini tidak. Sapuan pola sama:
    // secret kredensial tertopeng masked_hint dengan cara yang
    // sama, jadi pool kredensial/sesi yang tidak kosong ikut
    // memicu label saat hasil melewati reload rincian.
    // Stempel reload egress + nomor observasi rincian saat uji
    // dimulai adalah pembanding "melewati reload"-nya; reload
    // yang tiba selagi uji berjalan menandai bendera ini dan
    // penyelesaian disimpan sudah berlabel, bukan dibuang.
    diperbaruiEgressSaatUji: number;
    observasiRincianSaatUji: number;
    // Sapuan review 6451222859: stempel galat reload egress
    // saat uji dimulai — reload egress gagal sesudahnya sama
    // tidak dapat membuktikan userinfo yang sama seperti
    // reload sukses berstempel baru, jadi hasil yang
    // melewatinya ikut dilabeli (lihat efek egress).
    galatEgressSaatUji: number;
    melewatiReloadBelumTerverifikasi: boolean;
  }
  const sidikTerujiRef = useRef<Map<string, SidikTeruji>>(new Map());
  // Keadaan terbaca terakhir per provider/model dari reload
  // rincian/egress — penyelesaian uji yang tiba sesudah reload
  // membaca keadaan berbeda dibuang, bukan disimpan di samping
  // keadaan baru itu.
  const poolTeramatiRef = useRef<Map<string, string>>(new Map());
  const modelTeramatiRef = useRef<Map<string, Map<string, string>>>(
    new Map(),
  );
  const jalurTeramatiRef = useRef<Map<string, string>>(new Map());
  // Review 6450553323: labeli hasil tersimpan yang melewati
  // reload pada konfigurasi berotasi tertopeng (lihat
  // SidikTeruji). Idempoten: efek reload berjalan lagi sesudah
  // label terpasang tidak mengubah state kedua kali.
  const tandaiBelumTerverifikasi = (providerId: string, modelId: string) => {
    setModelTestResults((prev) => {
      const hasil = prev[providerId]?.[modelId];
      if (!hasil || hasil.konfigurasiKiniBelumTerverifikasi) return prev;
      return {
        ...prev,
        [providerId]: {
          ...prev[providerId],
          [modelId]: { ...hasil, konfigurasiKiniBelumTerverifikasi: true },
        },
      };
    });
  };
  const invalidasiHasilUjiProvider = (providerId: string) => {
    // Ronde 13 temuan 5: konfigurasi berubah selagi
    // probe berjalan — status server hasil probe lama
    // tidak boleh tampil sebagai kesehatan konfigurasi
    // baru (kartu/drawer/KPI/Dasbor unknown sampai probe
    // segar terpasang selesai).
    catatPerubahanKonfigurasiKesehatan(identitasSesiKini(), providerId);
    generasiKonfigurasiRef.current.set(
      providerId,
      generasiKini(providerId) + 1,
    );
    for (const kunci of [...sidikTerujiRef.current.keys()]) {
      if (kunci.startsWith(`${providerId}:`)) {
        sidikTerujiRef.current.delete(kunci);
      }
    }
    // Review 6450553323: observasi jalur lama ikut dibersihkan —
    // jalurTeramati yang tertinggal dari preset/pool lama membuat
    // uji sah preset baru terus dibuang karena sidik barunya tidak
    // pernah sama dengan observasi basi itu dan tidak ada reload
    // egress yang memperbaruinya di antara uji-uji tersebut.
    // Sapuan pola sama: observasi pool/model provider ini juga
    // dibersihkan; uji berikutnya mengikat garis dasarnya sendiri
    // (lihat handleTestModel) dan reload berikutnya mengisi lagi.
    for (const kunci of [...jalurTeramatiRef.current.keys()]) {
      if (kunci.startsWith(`${providerId}:`)) {
        jalurTeramatiRef.current.delete(kunci);
      }
    }
    poolTeramatiRef.current.delete(providerId);
    modelTeramatiRef.current.delete(providerId);
    // Ronde 13 temuan 7 (sapuan): catatan hasil
    // konfigurasi LAMA berlabel awet melewati invalidasi
    // ini — ia laporan historis berbayar, bukan klaim
    // konfigurasi kini (sejajar efek reload rincian).
    // Tanpa ini, bacaan daftar URL baru yang tiba
    // sesudah hasil lama mendarat di halaman tanpa
    // drawer menghapus catatan itu sebelum drawer dibuka.
    setModelTestResults((prev) => {
      const perModel = prev[providerId];
      if (!perModel) return prev;
      const dipertahankan = Object.fromEntries(
        Object.entries(perModel).filter(
          ([, hasil]) => hasil.hasilKonfigurasiLama,
        ),
      );
      if (Object.keys(dipertahankan).length === Object.keys(perModel).length) {
        return prev;
      }
      const berikut = { ...prev };
      if (Object.keys(dipertahankan).length === 0) {
        delete berikut[providerId];
      } else {
        berikut[providerId] = dipertahankan;
      }
      return berikut;
    });
  };
  const invalidasiHasilUjiModel = (providerId: string, modelId: string) => {
    const kunci = `${providerId}:${modelId}`;
    generasiKonfigurasiRef.current.set(kunci, generasiKini(kunci) + 1);
    sidikTerujiRef.current.delete(kunci);
    // Review 6450553323: sama seperti invalidasi provider —
    // observasi jalur/model lama model ini tidak boleh menghalangi
    // uji sah berikutnya.
    jalurTeramatiRef.current.delete(kunci);
    modelTeramatiRef.current.get(providerId)?.delete(modelId);
    setModelTestResults((prev) => {
      // Ronde 14 temuan 8: invalidasi ambigu (DELETE
      // gagal mungkin terapan) mempertahankan catatan
      // historis berlabel; pembersihan definitif lewat
      // pengumuman entitas terhapus di bawah.
      if (prev[providerId]?.[modelId]?.hasilKonfigurasiLama) return prev;
      if (!(modelId in (prev[providerId] ?? {}))) return prev;
      const perModel = { ...prev[providerId] };
      delete perModel[modelId];
      return { ...prev, [providerId]: perModel };
    });
  };
  // Ronde 14 temuan 8: DELETE definitif membersihkan
  // seluruh hasil terkait termasuk historis.
  const bersihkanHasilUjiDefinitif = (
    providerId: string | null,
    modelId?: string,
  ) => {
    setModelTestResults((prev) => {
      if (providerId !== null && !modelId) {
        if (!(providerId in prev)) return prev;
        const berikut = { ...prev };
        delete berikut[providerId];
        return berikut;
      }
      let berubah = false;
      const berikut = { ...prev };
      for (const [pid, perModel] of Object.entries(prev)) {
        if (providerId !== null && pid !== providerId) continue;
        if (modelId && modelId in perModel) {
          const salin = { ...perModel };
          delete salin[modelId];
          berikut[pid] = salin;
          berubah = true;
        }
      }
      return berubah ? berikut : prev;
    });
  };
  // Sapuan pola sama: kuota sesi OAuth hasil muat-atas-permintaan
  // di CredentialsTab dulu hidup di state tab itu — pindah tab/
  // provider atau tutup laci meng-unmount tab dan hasil (termasuk
  // yang baru selesai sesudahnya) hilang. Kini di halaman, per
  // sesi, diteruskan ke tab sebagai props.
  const [kuotaPerSesi, setKuotaPerSesi] = useState<
    Record<string, KeadaanKuotaSesi>
  >({});
  // Review 6446646794: generasi kuota per sesi ikut milik
  // halaman (pemilik kuotaPerSesi di atas), diteruskan ke semua
  // instance CredentialsTab — invalidasi dari instance tab baru
  // wajib membuang muat kuota yang dimulai instance lama sebelum
  // unmount; ref lokal per instance tidak pernah melihatnya.
  const generasiKuotaRef = useRef<Map<string, number>>(new Map());
  // Review 6451829319: galat kuota tidak berstempel umur (galat
  // jaringan boolean; DTO berstatus galat hanya berlabel kecil
  // diambil_pada di kaki panel) tidak boleh awet melewati buka
  // ulang laci/reload rincian — refresh token sesi yang sama di
  // konsol lain sesudah galat itu membuat galat lama tampil
  // sebagai keadaan kini, dan muat kuota yang berjalan saat
  // refresh eksternal itu bisa menerbitkan galat basi sesudah
  // laci dibuka lagi. Reload rincian provider menaikkan epoch
  // reload provider itu (penyelesaian muat kuota yang dimulai
  // sebelum reload dibuang CredentialsTab) dan mengosongkan
  // galat tersimpan sesi-sesi provider itu; hasil sukses/
  // tidak-ada-data berstempel diambil_pada dipertahankan apa
  // adanya. Entri memuat yang dibuang epoch-nya wajib dilepas
  // bendera memuat-nya di sini juga — penyelesaiannya dibuang,
  // jadi tidak ada yang meresetnya dan tombol Kuota terkunci.
  const epochReloadKuotaRef = useRef<Map<string, number>>(new Map());
  // Review 6453040817: registri muat kuota berjalan ikut milik
  // halaman (lihat MuatKuotaBerjalan) — instance tab baru
  // sesudah unmount wajib tahu muat lama masih berjalan agar
  // fetch epoch barunya ditahan sampai muat lama selesai,
  // bukan meminjam hasil pra-reload dari dedup backend.
  // Ronde 13 temuan 6: peta modul bersama — remount
  // penuh halaman tidak mereset penahanan kuota.
  const kuotaBerjalanRef = useRef<Map<string, MuatKuotaBerjalan>>(
    kuotaBerjalanModul,
  );
  const bersihkanGalatKuotaSaatReloadRincian = (providerId: string) => {
    epochReloadKuotaRef.current.set(
      providerId,
      (epochReloadKuotaRef.current.get(providerId) ?? 0) + 1,
    );
    setKuotaPerSesi((prev) => {
      let berubah = false;
      const berikut: Record<string, KeadaanKuotaSesi> = { ...prev };
      for (const [sessionId, entri] of Object.entries(prev)) {
        if (entri.providerId !== providerId) continue;
        const dataSah =
          entri.data &&
          (entri.data.status === 'ok' ||
            entri.data.status === 'tidak_ada_data')
            ? entri.data
            : undefined;
        // Review 6458630649: percobaanGagal (kegagalan DTO 200 di
        // atas snapshot usable) basi sesudah reload sama seperti
        // galat transport — snapshot usable dipertahankan,
        // pemberitahuan percobaan lamanya dibersihkan entri
        // bangun ulang di bawah.
        if (
          !entri.galat &&
          !entri.percobaanGagal &&
          !entri.memuat &&
          entri.data === dataSah
        ) {
          continue;
        }
        berubah = true;
        if (dataSah) {
          berikut[sessionId] = { memuat: false, data: dataSah, providerId, egressPoolId: entri.egressPoolId ?? null };
        } else {
          delete berikut[sessionId];
        }
      }
      return berubah ? berikut : prev;
    });
  };
  // Audit tahap 3: copyTimersRef lama tidak pernah diisi timer
  // apa pun (deadcode) — dihapus beserta efek cleanup-nya.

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
  // Modals. Refaktor UI/UX Des 2026: akordeon katalog preset di
  // halaman dihapus — pilih preset hanya di wisaya Tambah Penyedia
  // (CreateProviderModal), satu pintu tambah penyedia.
  // Dideklarasikan di sini (bukan di dekat handler modal)
  // agar callback onProviderDihapus di bawah dapat menutup
  // modal anak penyedia yang terhapus (ronde 4 temuan 2).
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isAddModelModalOpen, setIsAddModelModalOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<KnownProviderPreset | null>(null);
  const [createModalTargetOverride, setCreateModalTargetOverride] = useState<Provider | null>(null);

  const {
    queryClient,
    provsData,
    isProvidersLoading,
    providersFetching,
    poolsFetching,
    isProvidersError,
    providersError,
    refetchProviders,
    providers,
    providersTerpotong,
    providersVersiPermintaan,
    providersVersiBaris,
    poolsData,
    poolsDataUpdatedAt,
    poolsErrorUpdatedAt,
    isPoolsError,
    egressPools,
    poolsSummary,
    ringkasanMemuat,
    selectedProvider,
    setSelectedProvider,
    credentials,
    models,
    oauthSessions,
    providerDetailsError,
    providerDetailsLoading,
    detailsProviderId,
    oauthSessionsError,
    urutanRincianCred,
    urutanRincianOAuth,
    oauthRincianSiap,
    togglingProviderIds,
    syncingIds,
    togglingKeyIds,
    deletingProviderIds,
    deletingCredentialIds,
    deletingModelIds,
    loadData,
    loadProviderDetails,
    pilihProvider,
    terapkanPenghapusanProvider,
    handleToggleProvider,
    handleSyncModels,
    handleDeleteProvider,
    handleToggleKey,
    handleDeleteKey,
    handleDeleteModel,
  } = useDataProviders({
    // Sapuan pola sama: penyelesaian hapus provider disampaikan
    // ke pemrakarsanya — hasil uji provider terhapus dibuang,
    // tetapi laci hanya ditutup bila provider itu MASIH yang
    // terbuka; hapus A yang selesai sesudah operator membuka B
    // tidak boleh menutup laci B.
    onProviderDihapus: (providerId, masihAktif) => {
      catatPenyediaTerhapusDeskripsi(
        identitasSesiKini(),
        providerId,
        providers.find((p) => p.id === providerId)?.name ?? '',
      );
      // Generasi ikut naik: uji/probe provider terhapus yang baru
      // selesai sesudahnya tidak mengumumkan hasil yatim.
      invalidasiHasilUjiProvider(providerId);
      bersihkanHasilUjiDefinitif(providerId);
      bersihkanPenandaKesehatan(identitasSesiKini(), providerId);
      if (masihAktif) {
        setIsDrawerOpen(false);
        // Review Blacksmith PR h-black01#1 ronde 4
        // temuan 2: modal Tambah Model Manual dirender
        // terpisah dari drawer — menutup drawer saja
        // meninggalkannya terbuka dengan
        // selectedProvider=null dan Simpan no-op. Tutup
        // modal anak itu + reset penanda kotor drawer
        // yang entitasnya hilang; draf modal dibersihkan
        // listener penyedia terhapus di AddModelModal
        // agar tidak terbawa ke penyedia lain.
        setIsAddModelModalOpen(false);
        setSettingsKotor(false);
        setKredensialKotor(false);
      }
      // Review Blacksmith PR h-black01#1 ronde 5 temuan 3:
      // override adalah target AWAL wisaya, bukan selalu
      // target aktifnya (operator bisa berpindah preset/
      // entitas baru) — parent hanya membersihkan override
      // lama, wisaya sendiri yang menutup bila target
      // aktifnya benar-benar penyedia terhapus ini
      // (CreateProviderModal). Draf target lain bertahan.
      setCreateModalTargetOverride((prev) =>
        prev?.id === providerId ? null : prev,
      );
    },
    // Sapuan review 6445528173: mutasi pool kredensial di hook
    // (toggle/hapus kunci) mengubah kredensial yang dipakai uji
    // berikutnya — hasil lama provider itu diinvalidasi; hapus
    // pemetaan hanya menginvalidasi hasil model itu sendiri.
    onKonfigurasiProviderBerubah: invalidasiHasilUjiProvider,
    onModelDihapus: invalidasiHasilUjiModel,
    // Review 6451829319: setiap reload rincian yang benar-benar
    // berjalan (buka ulang laci, coba lagi, sesudah mutasi)
    // membersihkan galat kuota lama provider itu + menaikkan
    // epoch reload-nya — lihat bersihkanGalatKuotaSaatReloadRincian.
    onReloadRincianDimulai: bersihkanGalatKuotaSaatReloadRincian,
  });
  // Review Blacksmith PR h-black01#1 ronde 2 temuan 2:
  // penerima rekonsiliasi didaftarkan HALAMAN ini (pemilik
  // kuotaPerSesi/generasiKuotaRef/loadProviderDetails),
  // bukan tab Kredensial — pindah tab Model/Pengaturan
  // tidak melepasnya dan halaman baru yang langsung
  // membuka tab Model tetap menerima penyelesaian mutasi
  // lama (rantai PUT egress, sinkron/hapus model) untuk
  // penyedia terpilih. drawerTab sengaja bukan dependensi.
  // Ronde 5 temuan 3: listener penghapusan halaman —
  // override wisaya dibersihkan juga saat tidak ada
  // drawer terpilih (penerima rekonsiliasi tidak
  // terdaftar) dan pada instance hasil remount, agar
  // tombol kembali ke pool terhapus tidak hidup lagi
  // pada mode create_new. Wisaya tidak ditutup di sini.
  useEntitasTerhapus('penyedia', (providerId) => {
    catatPenyediaTerhapusDeskripsi(
      identitasSesiKini(),
      providerId,
      providers.find((p) => p.id === providerId)?.name ?? '',
    );
    bersihkanHasilUjiDefinitif(providerId);
    bersihkanPenandaKesehatan(identitasSesiKini(), providerId);
    setCreateModalTargetOverride((prev) =>
      prev?.id === providerId ? null : prev,
    );
    // Ronde 7 temuan 5: DELETE penyedia terkonfirmasi
    // menaikkan epoch kuota penyedia itu + membuang
    // entri kuotanya — muat kuota pengganti yang
    // menahan fetch tidak menerbitkan/mendaratkan
    // hasil untuk penyedia yang sudah hilang.
    epochReloadKuotaRef.current.set(
      providerId,
      (epochReloadKuotaRef.current.get(providerId) ?? 0) + 1,
    );
    setKuotaPerSesi((prev) => {
      let berubah = false;
      const berikut = { ...prev };
      for (const [sessionId, entri] of Object.entries(prev)) {
        if (entri.providerId === providerId) {
          delete berikut[sessionId];
          berubah = true;
        }
      }
      return berubah ? berikut : prev;
    });
  });
  const invalidasiKuotaSesiSendiri = (sessionId: string) => {
    generasiKuotaRef.current.set(
      sessionId,
      (generasiKuotaRef.current.get(sessionId) ?? 0) + 1,
    );
    setKuotaPerSesi((prev) => {
      if (!(sessionId in prev)) return prev;
      const berikut = { ...prev };
      delete berikut[sessionId];
      return berikut;
    });
  };
  // Ronde 7 temuan 5: sesi OAuth terhapus
  // menginvalidasi panel kuotanya di halaman aktif.
  useEntitasTerhapus('pemetaanModel', (modelId) => {
    bersihkanHasilUjiDefinitif(null, modelId);
  });
  useEntitasTerhapus('sesiOAuth', (sessionId) => {
    invalidasiKuotaSesiSendiri(sessionId);
  });
  // Ronde 13 temuan 3: pool terhapus menginvalidasi
  // kuota sesi OAuth yang assignment-nya dilepas —
  // angka kuota jalur pool lama bukan keadaan kini.
  useEntitasTerhapus('poolEgress', (poolId) => {
    // Ronde 14 temuan 7: seluruh entri kuota terkait
    // pool ini (snapshot + muatan berjalan, drawer mana
    // pun yang tampil), bukan hanya sesi rincian aktif.
    const terdampak = new Set<string>();
    for (const [sessionId, entri] of Object.entries(kuotaPerSesi)) {
      if (entri.egressPoolId === poolId) terdampak.add(sessionId);
    }
    for (const sesi of oauthSessions) {
      if (sesi.egress_pool_id === poolId) terdampak.add(sesi.id);
    }
    for (const sessionId of terdampak) {
      invalidasiKuotaSesiSendiri(sessionId);
    }
  });
  usePenerimaRekonsiliasiPenyedia(selectedProvider?.id, {
    muatUlangRincian: loadProviderDetails,
    invalidasiHasilUji: invalidasiHasilUjiProvider,
    invalidasiHasilUjiModel: invalidasiHasilUjiModel,
    // Ronde 3 temuan 4: DELETE terkonfirmasi dari
    // instance lama menutup drawer halaman ini bila
    // penyedia terhapus yang sedang terbuka di sini.
    penyediaDihapus: terapkanPenghapusanProvider,
    invalidasiKuota: invalidasiKuotaSesiSendiri,
    rekonsiliasi: async (providerId, idTerhapus) => {
      invalidasiHasilUjiProvider(providerId);
      await Promise.all([
        segarkanRingkasanPool(queryClient, idTerhapus),
        loadProviderDetails(providerId),
      ]);
    },
    terimaHasilProbe: () => refetchProviders(),
  });
  // Review 6450553323: cermin stempel reload egress untuk dibaca
  // penyelesaian uji model — closure handleTestModel menangkap
  // nilai render saat uji dimulai, padahal reload yang menentukan
  // label belum-terverifikasi bisa tiba selagi uji berjalan.
  const poolsDataUpdatedAtRef = useRef(poolsDataUpdatedAt);
  useEffect(() => {
    poolsDataUpdatedAtRef.current = poolsDataUpdatedAt;
  }, [poolsDataUpdatedAt]);
  // Sapuan review 6451222859: cermin stempel galat reload
  // egress, pasangan cermin di atas untuk reload yang gagal.
  const poolsErrorUpdatedAtRef = useRef(poolsErrorUpdatedAt);
  useEffect(() => {
    poolsErrorUpdatedAtRef.current = poolsErrorUpdatedAt;
  }, [poolsErrorUpdatedAt]);
  // Review 6450553323: nomor observasi rincian — naik tiap muat
  // rincian selesai (providerDetailsLoading true→false), apa pun
  // hasilnya. Uji menangkap nomor saat dimulai; reload rincian
  // berikutnya menaikkannya dan hasil yang melewatinya pada
  // konfigurasi berotasi tertopeng dilabeli belum terverifikasi.
  const observasiRincianRef = useRef(0);
  const rincianDimuatSebelumnyaRef = useRef(false);
  // Sidik keadaan teruji (review 6449798751, lihat
  // sidikTerujiRef): hanya field yang menentukan kredensial/
  // jalur mana yang benar-benar dipakai uji. Label/nama dan
  // field turunan (is_primary, auth_failures, kesehatan pool)
  // sengaja di luar — mengganti label atau kegagalan auth yang
  // dicatat uji itu sendiri tidak mengubah endpoint teruji.
  const sidikPoolKredensial = (
    kredensial: Credential[],
    sesi: OAuthSession[],
  ) =>
    [
      ...kredensial
        .map((k) =>
          [
            'k',
            k.id,
            k.enabled ? '1' : '0',
            k.egress_pool_id ?? '',
            k.priority ?? '',
            k.weight,
            k.expires_at ?? '',
            k.masked_hint,
          ].join(':'),
        )
        .sort(),
      ...sesi
        .map((s) =>
          [
            'o',
            s.id,
            s.credential_id,
            s.enabled ? '1' : '0',
            s.egress_pool_id ?? '',
            s.expires_at ?? '',
          ].join(':'),
        )
        .sort(),
    ].join('|');
  const sidikPemetaanModel = (m: ProviderModel) =>
    [m.id, m.upstream_model_name, m.enabled ? '1' : '0'].join(':');
  const sidikJalurEgress = (pools: EgressPool[], idRelevan: string[]) =>
    idRelevan
      .map((id) => {
        const pool = pools.find((p) => p.id === id);
        if (!pool) return `${id}:hilang`;
        return [
          id,
          pool.kind,
          pool.enabled ? '1' : '0',
          pool.weight,
          pool.masked_hint ?? '',
          pool.region ?? '',
        ].join(':');
      })
      .join('|');
  // Review 6445528173: sidik konfigurasi yang menentukan hasil
  // uji/probe per provider — URL upstream, jalur egress, strategi
  // kredensial, mitigasi system_as_user, dan kind. Perubahan
  // sidik yang teramati menginvalidasi hasil uji provider itu.
  // Nama tampilan, prioritas, bobot, dan aktif/nonaktif TIDAK
  // ikut: ketiganya tidak mengubah endpoint/kredensial yang
  // diuji, jadi riwayat sah dipertahankan. Pengamatan pertama
  // per provider hanya mencatat sidik (belum ada hasil yang bisa
  // basi).
  // Review 6448865019 (menggantikan himpunan sidik tergantikan
  // review 6447791558): entri daftar yang meregresi ke nilai lama
  // tidak bisa dibedakan dari nilainya saja — respons daftar
  // basi pra-mutasi dan bacaan segar konfigurasi yang benar-
  // benar kembali ke nilai lama (konsol lain mengembalikan
  // preset; mutasi kembali ke nilai lama yang responsnya
  // hilang) tampak identik. Pembedanya URUTAN PERMINTAAN:
  // tiap bacaan daftar membawa versi permintaan (daftarProvider)
  // dan tiap field overlay lokal mencatat versi permintaan
  // terakhir yang sudah dimulai saat mutasinya dicatat. Bacaan
  // dengan versi <= catatan field adalah pra-mutasi untuk field
  // itu — ditolak, overlay dipertahankan, generasi tidak naik.
  // Bacaan dengan versi > catatan adalah pasca-mutasi — nilai
  // server diterima apa adanya: sama berarti konfirmasi, beda
  // (termasuk kembali ke nilai lama) berarti perubahan nyata
  // yang membersihkan overlay field itu dan menaikkan generasi.
  // Versi dicatat PER FIELD: mutasi bersamaan atas field lain
  // yang dicatat selagi bacaan berjalan tidak tertimpa bacaan
  // itu, dan gabungan ke objek terpilih tetap parsial per field
  // (bukan snapshot), jadi perubahan bersamaan tidak hilang.
  interface KomponenSidik {
    base_url: string;
    egress_pool_id: string;
    credential_strategy: string;
    system_as_user: boolean;
    kind: string;
    // Ronde 20 temuan 5: dialek Google efektif (nama
    // teknis + URL + kind) menentukan adapter backend —
    // masuk sidik inferensi, bukan hanya kesehatan.
    // nama disimpan agar dialek dapat dihitung ulang
    // dari komponen efektif sesudah overlay diterapkan;
    // nama sendiri bukan pembentuk sidik (display_name
    // apalagi tidak).
    nama: string;
    dialek: string;
  }
  const dialekDariKomponen = (k: {
    nama: string;
    base_url: string;
    kind: string;
  }): string =>
    presetGoogleEfektif({
      name: k.nama,
      base_url: k.base_url,
      kind: k.kind,
    } as Provider)?.id ?? '';
  const komponenSidik = (p: Provider): KomponenSidik => ({
    base_url: p.base_url,
    egress_pool_id: p.egress_pool_id ?? '',
    credential_strategy: p.credential_strategy ?? '',
    system_as_user: p.system_as_user ?? false,
    kind: p.kind,
    nama: p.name ?? '',
    dialek: presetGoogleEfektif(p)?.id ?? '',
  });
  const sidikDariKomponen = (k: KomponenSidik) =>
    [
      k.base_url,
      k.egress_pool_id,
      k.credential_strategy,
      k.system_as_user ? '1' : '0',
      k.kind,
      k.dialek,
    ].join('|');
  // Terapkan satu field termutasi ke komponen sidik (field di
  // luar sidik — nama/prioritas/bobot — tidak mengubahnya).
  const terapkanFieldKeKomponen = (
    komponen: KomponenSidik,
    kunci: keyof FieldProviderTermutasi,
    nilai: FieldProviderTermutasi[keyof FieldProviderTermutasi],
  ) => {
    if (kunci === 'base_url') komponen.base_url = (nilai as string | undefined) ?? komponen.base_url;
    else if (kunci === 'egress_pool_id') komponen.egress_pool_id = (nilai as string | undefined) ?? '';
    else if (kunci === 'credential_strategy') {
      komponen.credential_strategy = (nilai as string | undefined) ?? '';
    } else if (kunci === 'system_as_user') {
      komponen.system_as_user = (nilai as boolean | undefined) ?? false;
    } else if (kunci === 'kind') komponen.kind = (nilai as string | undefined) ?? komponen.kind;
  };
  // Review 6449798751: field pembentuk sidik — hanya perbedaan
  // overlay pada field ini yang berarti endpoint teruji
  // berubah. display_name/priority/weight yang diterima berbeda
  // dari bacaan pasca-mutasi tidak menginvalidasi hasil uji.
  const FIELD_PEMBENTUK_SIDIK: ReadonlySet<keyof FieldProviderTermutasi> =
    new Set([
      'base_url',
      'egress_pool_id',
      'credential_strategy',
      'system_as_user',
      'kind',
    ]);
  const sidikKonfigurasiRef = useRef<Map<string, string>>(new Map());
  const komponenTercatatRef = useRef<Map<string, KomponenSidik>>(new Map());
  // Overlay lokal: field hasil mutasi tab ini yang belum dibaca
  // ulang bacaan pasca-mutasi, beserta versi permintaan saat
  // mutasinya dicatat (kedaluwarsa konfirmasinya — lihat di
  // atas). Entri daftar pra-mutasi tidak boleh meregresi objek
  // terpilih hasil gabungan; efek di bawah memperbaikinya dari
  // catatan ini sampai bacaan pasca-mutasi mengonfirmasi atau
  // menggantikannya.
  // Ronde 8 temuan 1: overlay field lokal kini hidup di
  // registry modul penerimaKonfigurasiPenyedia (berversi,
  // terikat sesi asal) — bukan ref instance ini. Mutasi
  // yang terkonfirmasi sesudah halaman remount penuh, atau
  // selagi halaman penerima belum terpasang, tetap tercatat
  // di sana dan diterapkan instance yang kini tampil saat
  // membuka drawer / memproses daftar; snapshot kartu lama
  // tidak pernah menjadi sumber inisialisasi form sebelum
  // overlay-nya diterapkan (ronde 1 temuan 1).
  // Ronde 10 temuan 7: identitas sesi sumber reaktif
  // proyeksi — refresh principal A->B langsung selagi
  // halaman terpasang tidak mempertahankan proyeksi
  // overlay A pada referensi daftar yang sama.
  const sesiOverlay = useSyncExternalStore(
    (berubah) => dengarkanPerubahanIdentitasSesi(() => berubah()),
    identitasSesiKini,
  );
  const overlayFieldLokal = (
    providerId: string,
  ): FieldProviderTermutasi =>
    overlayKonfigurasi(sesiOverlay, providerId);
  // Ronde 9 temuan 4: penerbitan/pengguguran overlay
  // memicu render proyeksi providersTampil di bawah —
  // overlay hidup di registry modul, jadi tanpa penanda
  // ini kartu/modal tidak tahu field terkonfirmasi baru
  // selagi GET konfirmasi tertahan.
  const [versiOverlay, setVersiOverlay] = useState(0);
  const tandaiOverlayBerubah = () =>
    setVersiOverlay((n) => n + 1);
  // Ronde 9 temuan 4: satu proyeksi konfigurasi efektif
  // untuk konsumen UI (kartu + salin URL + egress +
  // Tambah Kunci, wisaya pencocokan preset) — overlay
  // terkonfirmasi yang belum dibaca ulang GET pasca-
  // mutasi ikut tampil, bukan hanya di drawer. Daftar
  // mentah berversi tetap masukan efek sidik di bawah
  // agar GET pascamutasi menggugurkan overlay dan nilai
  // server berbeda (C) menggantikan B di semua konsumen.
  const providersTampil = useMemo(
    () =>
      providers.map((p) => ({ ...p, ...overlayFieldLokal(p.id) })),
    // overlayFieldLokal membaca registry modul; versiOverlay
    // adalah pemicu render penerbitan/penggugurannya.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providers, versiOverlay, sesiOverlay],
  );
  // Versi daftar tertinggi yang sudah diproses efek sidik:
  // respons yang tiba tidak berurutan (versi lebih rendah dari
  // yang sudah diproses) adalah bacaan yang lebih lama dari
  // keadaan tercatat dan tidak diproses ulang sebagai perubahan.
  const versiDaftarTerprosesRef = useRef(0);
  // Catat komponen sebagai sidik tercatat; true hanya bila ini
  // perubahan nyata dari sidik tercatat sebelumnya (pengamatan
  // pertama bukan perubahan).
  const catatSidik = (providerId: string, komponen: KomponenSidik): boolean => {
    const sidik = sidikDariKomponen(komponen);
    const lama = sidikKonfigurasiRef.current.get(providerId);
    sidikKonfigurasiRef.current.set(providerId, sidik);
    komponenTercatatRef.current.set(providerId, komponen);
    return lama !== undefined && lama !== sidik;
  };
  useEffect(() => {
    // Field overlay yang diterima bacaan ini per provider —
    // digabung parsial ke objek terpilih di bawah (daftar bisa
    // berisi muatan identik dengan cache sebelumnya sehingga
    // sinkronisasi objek terpilih di hook tidak berjalan lagi,
    // padahal overlay-nya baru saja gugur oleh bacaan segar ini).
    const fieldDiterima = new Map<string, FieldProviderTermutasi>();
    if (providersVersiPermintaan >= versiDaftarTerprosesRef.current) {
      versiDaftarTerprosesRef.current = providersVersiPermintaan;
      denganBatchKesehatan(() => {
      catatSnapshotKesehatanServerBatch(identitasSesiKini(), providers);
      for (const p of providers) {
        const komponen = komponenSidik(p);
        const lokal = entriOverlayKonfigurasi(identitasSesiKini(), p.id);
        let overlayBerbedaDiterima = false;
        if (lokal) {
          for (const kunci of Object.keys(lokal) as Array<
            keyof FieldProviderTermutasi
          >) {
            const entri = lokal[kunci];
            if (!entri) continue;
            // Ronde 20 temuan 4: kedaluwarsa overlay dinilai
            // dari versi observasi baris ini, bukan versi
            // gabungan daftar terpotong.
            if (
              (providersVersiBaris[p.id] ?? providersVersiPermintaan) <=
              entri.versiMutasi
            ) {
              // Bacaan pra-mutasi untuk field ini: nilai daftar
              // ditolak, komponen tercatat mempertahankan nilai
              // mutasi lokal dan overlay-nya tetap hidup.
              terapkanFieldKeKomponen(komponen, kunci, entri.nilai);
              continue;
            }
            // Bacaan pasca-mutasi: nilai server adalah kenyataan
            // kini — konfirmasi bila sama, perubahan nyata bila
            // beda (termasuk kembali ke nilai lama). Overlay
            // field ini kedaluwarsa oleh bacaan ini.
            if (
              FIELD_PEMBENTUK_SIDIK.has(kunci) &&
              (entri.nilai ?? '') !== (p[kunci] ?? '')
            ) {
              overlayBerbedaDiterima = true;
            }
            fieldDiterima.set(p.id, {
              ...fieldDiterima.get(p.id),
              [kunci]: p[kunci],
            });
            hapusFieldOverlayKonfigurasi(identitasSesiKini(), p.id, kunci);
          }
        }
        // Overlay yang diterima berbeda adalah perubahan nyata
        // walau sidik belum pernah tercatat (mutasi dicatat
        // sebelum pengamatan pertama): uji yang dimulai sesudah
        // mutasi mengasumsikan nilai lokal, bukan nilai server
        // yang baru terbaca ini.
        // Dialek dari komponen EFEKTIF (overlay pra-mutasi
        // sudah diterapkan di atas), sumber yang sama
        // untuk kesehatan dan invalidasi inferensi.
        komponen.dialek = dialekDariKomponen(komponen);
        catatSidikKesehatanAwal(
          identitasSesiKini(),
          p.id,
          {
            base_url: komponen.base_url,
            kind: komponen.kind,
            egress_pool_id: komponen.egress_pool_id,
            credential_strategy: komponen.credential_strategy,
            system_as_user: komponen.system_as_user,
            dialek: komponen.dialek,
          },
          p.updated_at,
        );
        if (catatSidik(p.id, komponen) || overlayBerbedaDiterima) {
          invalidasiHasilUjiProvider(p.id);
        }
      }
      });
    }
    // Objek terpilih hanya sumber pencatatan AWAL (provider yang
    // belum teramati daftar, mis. baru dibuat): sesudah sidik
    // tercatat, objek terpilih bisa berupa entri daftar basi
    // hasil klik kartu atau gabungan overlay — keduanya sudah
    // terwakili catatan mutasi/daftar berversi di atas dan tidak
    // boleh meregresi sidik tercatat.
    if (
      selectedProvider &&
      !sidikKonfigurasiRef.current.has(selectedProvider.id)
    ) {
      catatSidik(selectedProvider.id, komponenSidik(selectedProvider));
      const komponenAwal = komponenSidik(selectedProvider);
      catatSnapshotKesehatanServer(identitasSesiKini(), selectedProvider);
      catatSidikKesehatanAwal(
        identitasSesiKini(),
        selectedProvider.id,
        {
          base_url: komponenAwal.base_url,
          kind: komponenAwal.kind,
          egress_pool_id: komponenAwal.egress_pool_id,
          credential_strategy: komponenAwal.credential_strategy,
          system_as_user: komponenAwal.system_as_user,
          dialek: komponenAwal.dialek,
        },
        selectedProvider.updated_at,
      );
    }
    // Perbaiki objek terpilih secara parsial: field yang baru
    // diterima bacaan segar mengambil nilai server, field
    // overlay yang masih hidup mempertahankan nilai lokalnya —
    // field lain objek terpilih tidak disentuh (perubahan
    // bersamaan tidak tertimpa snapshot mana pun).
    if (fieldDiterima.size > 0) tandaiOverlayBerubah();
    if (selectedProvider) {
      const gabungan: FieldProviderTermutasi = {
        ...fieldDiterima.get(selectedProvider.id),
        ...overlayFieldLokal(selectedProvider.id),
      };
      const perluGabung = (
        Object.keys(gabungan) as Array<keyof FieldProviderTermutasi>
      ).some(
        (kunci) => (gabungan[kunci] ?? '') !== (selectedProvider[kunci] ?? ''),
      );
      if (perluGabung) {
        setSelectedProvider((prev) =>
          prev?.id === selectedProvider.id ? { ...prev, ...gabungan } : prev,
        );
      }
    }
    // invalidasiHasilUjiProvider stabil secara perilaku (ref +
    // setter); dependensi hanya sumber sidiknya. Versi
    // permintaan ikut: bacaan segar bermuatan identik dengan
    // cache (identitas items dipertahankan structural sharing)
    // tetap wajib diproses sebagai bacaan pasca-mutasi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providers, providersVersiPermintaan, providersVersiBaris, selectedProvider]);
  // Sapuan review 6446646794: mutasi sidik yang diketahui tab
  // pemrakarsanya (simpan SettingsTab, toggle system_as_user,
  // ubah strategi kredensial, preset egress) dicatat +
  // diinvalidasi SEGERA sesudah API berhasil. Tanpa ini
  // invalidasi hanya terjadi saat efek sidik mengamati daftar/
  // objek terpilih sesudah muat ulang: muat ulang yang gagal
  // menunda invalidasi tanpa batas, dan yang terlambat ikut
  // membuang uji konfigurasi baru yang dimulai sesudah mutasi
  // tetapi sebelum muat ulang tiba. Sidik baru dicatat lebih
  // dulu agar efek sidik tidak menaikkan generasi kedua kali.
  // Review 6447791558: kontraknya ID + hanya field termutasi —
  // field digabung ke objek terpilih TERBARU (bukan snapshot
  // pemrakarsa yang bisa menimpa field lain yang berubah
  // bersamaan) dan komponen sidik gabungan dihitung dari
  // komponen tercatat terakhir, bukan dari snapshot itu.
  // Review 6448865019: tiap field overlay dicap versi permintaan
  // daftar terakhir yang sudah dimulai saat pencatatan ini —
  // bacaan yang dimulai sesudahnya adalah pasca-mutasi dan
  // berhak mengonfirmasi/menggugurkan overlay field itu.
  const catatPerubahanKonfigurasi = (
    providerId: string,
    field: FieldProviderTermutasi,
    versiMutasi: number,
  ) => {
    tandaiOverlayBerubah();
    catatOverlayKonfigurasi(
      identitasSesiKini(),
      providerId,
      field,
      versiMutasi,
    );
    setSelectedProvider((prev) =>
      prev?.id === providerId ? { ...prev, ...field } : prev,
    );
    const tercatat = komponenTercatatRef.current.get(providerId);
    if (!tercatat) {
      // Belum ada sidik tercatat untuk digabung (provider belum
      // teramati daftar/terpilih): sidik gabungan tidak bisa
      // dihitung jujur — invalidasi aman, efek sidik mencatat
      // keadaan sebenarnya dari pengamatan berikutnya. Sapuan
      // review 6449798751: mutasi yang hanya menyentuh field
      // non-sidik (nama/prioritas/bobot) tetap tidak
      // menginvalidasi, tercatat atau belum.
      if (
        (Object.keys(field) as Array<keyof FieldProviderTermutasi>).some(
          (kunci) => FIELD_PEMBENTUK_SIDIK.has(kunci),
        )
      ) {
        invalidasiHasilUjiProvider(providerId);
      }
      return;
    }
    const komponenBaru: KomponenSidik = { ...tercatat };
    for (const kunci of Object.keys(field) as Array<
      keyof FieldProviderTermutasi
    >) {
      terapkanFieldKeKomponen(komponenBaru, kunci, field[kunci]);
    }
    komponenBaru.dialek = dialekDariKomponen(komponenBaru);
    if (catatSidik(providerId, komponenBaru)) {
      invalidasiHasilUjiProvider(providerId);
    }
  };
  // Ronde 8 temuan 1: halaman ini penerima perubahan
  // konfigurasi tingkat halaman sesi yang sama — simpan
  // Pengaturan/strategi/preset yang selesai sesudah
  // remount penuh mencatat field terkonfirmasinya di
  // instance yang kini tampil ini (overlay bersama +
  // objek terpilih + sidik), bukan instance lama.
  // Galat ambigu menginvalidasi hasil uji di sini;
  // muat ulangnya tetap milik pemanggil per jalur.
  usePenerimaKonfigurasiPenyedia({
    catatKonfigurasi: catatPerubahanKonfigurasi,
    galatKonfigurasi: invalidasiHasilUjiProvider,
    // Ronde 10 temuan 3: invalidasi tingkat halaman
    // tanpa syarat drawer terbuka.
    invalidasiHasilUji: invalidasiHasilUjiProvider,
    invalidasiHasilUjiModel: invalidasiHasilUjiModel,
    // Ronde 13 temuan 7: hasil uji pemrakarsa disimpan
    // per providerId eksplisit, apa pun drawer yang
    // kini terpilih (termasuk tanpa drawer).
    terimaHasilUji: (providerId, modelId, hasil) => {
      setModelTestResults((prev) => ({
        ...prev,
        [providerId]: { ...prev[providerId], [modelId]: hasil },
      }));
    },
  });
  // Review 6449798751: perbandingan keadaan teruji vs terbaca
  // saat reload rincian selesai utuh (kredensial+model+sesi
  // OAuth; galat salah satu sumber berarti pool belum terukur
  // dan hasil dipertahankan berpenanda galat rincian itu).
  // Keadaan sama → hasil sah bertahan melewati reload; beda
  // (kredensial/sesi dinonaktifkan-dihapus-diganti konsol lain,
  // pemetaan model berubah/hilang) → hasil keadaan lama
  // diinvalidasi. Mutasi konsol sendiri sudah menginvalidasi
  // + menghapus sidik terujinya, jadi perbandingan ini tidak
  // menaikkan generasi kedua kali atas uji konfigurasi baru.
  useEffect(() => {
    if (rincianDimuatSebelumnyaRef.current && !providerDetailsLoading) {
      observasiRincianRef.current += 1;
    }
    rincianDimuatSebelumnyaRef.current = providerDetailsLoading;
    if (providerDetailsLoading) return;
    // Galat rincian mengosongkan detailsProviderId (muatan
    // kredensial/model gagal sebelum ID dipasang) — provider
    // terpilih adalah pemilik reload yang gagal itu.
    const provId = detailsProviderId ?? selectedProvider?.id;
    if (!provId) return;
    // Review 6450553323: reload rincian yang tiba sesudah uji
    // dimulai (nomor observasi rincian naik dari tangkapan uji)
    // tidak dapat membuktikan secret yang sama masih
    // terpasang bila pool kredensial/sesi tidak kosong atau rute
    // memakai pool egress — rotasi tertopeng masked_hint/userinfo
    // menghasilkan sidik yang sama persis. Hasil lama dilabeli
    // belum terverifikasi untuk konfigurasi kini; uji yang
    // masih berjalan ditandai agar penyelesaiannya disimpan
    // sudah berlabel. Efek yang berjalan lagi hanya karena
    // modelTestResults berubah membaca nomor observasi yang
    // sama dengan tangkapan uji baru dan tidak menandai apa
    // pun — label hanya hilang saat uji baru menimpa hasil lama.
    // Review 6451222859: penandaan ini WAJIB sebelum keluar
    // pada galat sesi OAuth (dan sapuan: galat rincian) —
    // reload yang berakhir galat sama tidak dapat membuktikan
    // secret yang sama, dan early-return lama melewati
    // penandaan itu sehingga hasil lama tampil tanpa label
    // selama galatnya bertahan. Perbandingan/invalidasi di
    // bawah tetap hanya pada reload utuh.
    const tandaiMelewatiReloadRincian = () => {
      for (const [kunci, snap] of sidikTerujiRef.current) {
        if (!kunci.startsWith(`${provId}:`)) continue;
        const melewatiReload =
          observasiRincianRef.current > snap.observasiRincianSaatUji;
        if (
          melewatiReload &&
          ((snap.pool !== null && snap.pool !== '') ||
            snap.idPoolRelevan.length > 0)
        ) {
          snap.melewatiReloadBelumTerverifikasi = true;
          tandaiBelumTerverifikasi(
            provId,
            kunci.slice(provId.length + 1),
          );
        }
      }
    };
    // Ronde 17 temuan 6: dependensi yang tersedia dicatat
    // walau satu sumber rincian gagal (parsial), sebelum
    // early-return galat.
    if (provId) {
      const pemetaan = {
        ...Object.fromEntries(
          credentials.map((c) => [
            `cred:${c.id}`,
            `${c.egress_pool_id ?? ''}|${c.enabled ? 1 : 0}`,
          ]),
        ),
        ...Object.fromEntries(
          oauthSessions.map((sesi) => [
            `oauth:${sesi.id}`,
            `${sesi.egress_pool_id ?? ''}|${sesi.enabled ? 1 : 0}|${sesi.credential_id ?? ''}`,
          ]),
        ),
      };
      {
        catatDependensiPoolPenyedia(
          identitasSesiKini(),
          provId,
          [
            selectedProvider?.egress_pool_id,
            ...credentials.map((c) => c.egress_pool_id),
            ...oauthSessions.map((sesi) => sesi.egress_pool_id),
          ],
          {
            parsial: Boolean(providerDetailsError || oauthSessionsError),
            poolUtama:
              selectedProvider?.id === provId
                ? selectedProvider.egress_pool_id ?? null
                : undefined,
            urutanPerSumber: {
              ...(providerDetailsError
                ? {}
                : { 'cred:': urutanRincianCred }),
              ...(oauthRincianSiap && !oauthSessionsError
                ? { 'oauth:': urutanRincianOAuth }
                : {}),
            },
            awalanLengkap: [
              ...(providerDetailsError ? [] : ['cred:']),
              ...(oauthRincianSiap && !oauthSessionsError ? ['oauth:'] : []),
            ],
            pemetaanEntitas: pemetaan,
          },
        );
      }
    }
    if (providerDetailsError || oauthSessionsError) {
      tandaiMelewatiReloadRincian();
      return;
    }
    if (!detailsProviderId) return;
    const poolKini = sidikPoolKredensial(credentials, oauthSessions);
    poolTeramatiRef.current.set(provId, poolKini);
    modelTeramatiRef.current.set(
      provId,
      new Map(models.map((m) => [m.id, sidikPemetaanModel(m)])),
    );
    tandaiMelewatiReloadRincian();
    const hasil = modelTestResults[provId];
    if (!hasil) return;
    for (const modelId of Object.keys(hasil)) {
      // Review 6453040817: catatan hasil konfigurasi lama
      // memang tidak punya sidik teruji yang cocok (mutasinya
      // menghapus sidik itu) — reload rincian berikutnya tidak
      // boleh menghapus catatan berlabel itu; ia bukan klaim
      // konfigurasi kini yang perlu dibuktikan perbandingan ini.
      if (hasil[modelId].hasilKonfigurasiLama) continue;
      const snap = sidikTerujiRef.current.get(`${provId}:${modelId}`);
      const modelKini = models.find((m) => m.id === modelId);
      if (
        !snap ||
        snap.pool === null ||
        snap.pool !== poolKini ||
        !modelKini ||
        snap.model !== sidikPemetaanModel(modelKini)
      ) {
        invalidasiHasilUjiModel(provId, modelId);
      } else if (snap.melewatiReloadBelumTerverifikasi) {
        tandaiBelumTerverifikasi(provId, modelId);
      }
    }
    // invalidasiHasilUjiModel + fungsi sidik stabil secara
    // perilaku; dependensi hanya sumber keadaan terbacanya.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    credentials,
    oauthSessions,
    models,
    detailsProviderId,
    providerDetailsLoading,
    providerDetailsError,
    oauthSessionsError,
    selectedProvider,
    modelTestResults,
  ]);
  // Sapuan review 6449798751: isi pool egress relevan terbaca
  // dari query daftar egress — URL/jenis/aktif pool yang
  // berubah konsol lain di belakang egress_pool_id yang sama
  // menginvalidasi hasil uji jalur lama. Daftar yang gagal
  // dimuat ulang tidak membuktikan apa pun (hasil dipertahankan
  // berpenanda egress basi di daftar/drawer).
  // Sapuan review 6451222859: pola yang sama dengan galat sesi
  // OAuth di efek rincian — reload egress yang berakhir galat
  // tidak boleh melewati penandaan belum-terverifikasi hanya
  // karena early-return; hasil rute ber-pool egress yang
  // melewatinya dilabeli, uji berjalan ditandai agar
  // penyelesaiannya disimpan berlabel. Label hanya hilang
  // saat uji baru menimpa (tangkapan stempel galatnya kini).
  useEffect(() => {
    if (poolsData == null || isPoolsError) {
      if (isPoolsError) {
        for (const [kunci, snap] of sidikTerujiRef.current) {
          if (
            snap.idPoolRelevan.length === 0 ||
            poolsErrorUpdatedAt === snap.galatEgressSaatUji
          ) {
            continue;
          }
          snap.melewatiReloadBelumTerverifikasi = true;
          const pisah = kunci.indexOf(':');
          tandaiBelumTerverifikasi(
            kunci.slice(0, pisah),
            kunci.slice(pisah + 1),
          );
        }
      }
      return;
    }
    for (const [kunci, snap] of sidikTerujiRef.current) {
      const pisah = kunci.indexOf(':');
      const provId = kunci.slice(0, pisah);
      const modelId = kunci.slice(pisah + 1);
      // Review 6453683757: observasi jalur dicatat SEBELUM
      // pengecualian hasil konfigurasi lama di bawah. Hasil
      // lama yang masih tampil bisa berdampingan dengan uji
      // BARU yang sedang berjalan atas kunci yang sama
      // (sidikTerujiRef sudah milik uji baru itu) — melewati
      // pencatatan ini membuat perubahan pool selagi uji baru
      // berjalan tidak terlihat cek generasi penyelesaiannya:
      // toast sukses tanpa label lama, lalu hasil yang baru
      // disimpan itu dihapus efek berikutnya begitu
      // perbandingan jalur akhirnya berjalan. Garis dasar
      // snap.jalur yang belum terukur juga diikat di sini,
      // sama seperti jalur non-legacy.
      const kini = sidikJalurEgress(egressPools, snap.idPoolRelevan);
      jalurTeramatiRef.current.set(kunci, kini);
      if (snap.jalur === null) {
        snap.jalur = kini;
      }
      // Review 6453040817 (sapuan efek rincian): catatan hasil
      // konfigurasi lama tidak diinvalidasi perbandingan jalur
      // egress — labelnya sudah menyatakan bukan bukti kini.
      // Pengecualian ini hanya menahan penandaan/invalidasi
      // hasil tersimpan itu; observasi di atas tetap tercatat
      // untuk uji berjalan/berikutnya.
      if (modelTestResults[provId]?.[modelId]?.hasilKonfigurasiLama) {
        continue;
      }
      // Review 6450553323: daftar egress dibaca ulang sesudah uji
      // dimulai (stempel dataUpdatedAt berubah — identitas data
      // bisa tetap sama lewat structural sharing) pada rute
      // ber-pool egress: sidik yang sama TIDAK membuktikan
      // userinfo URL proxy yang sama, karena hint menutupnya.
      // Hasil tersimpan dilabeli belum terverifikasi untuk
      // konfigurasi kini; uji berjalan ditandai agar
      // penyelesaiannya disimpan berlabel, bukan dibuang senyap.
      const melewatiReloadEgress =
        snap.idPoolRelevan.length > 0 &&
        (poolsDataUpdatedAt !== snap.diperbaruiEgressSaatUji ||
          poolsErrorUpdatedAt !== snap.galatEgressSaatUji);
      if (melewatiReloadEgress) {
        snap.melewatiReloadBelumTerverifikasi = true;
      }
      if (kini === snap.jalur) {
        if (melewatiReloadEgress && modelTestResults[provId]?.[modelId]) {
          tandaiBelumTerverifikasi(provId, modelId);
        }
        continue;
      }
      if (modelTestResults[provId]?.[modelId]) {
        invalidasiHasilUjiModel(provId, modelId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [egressPools, poolsData, poolsDataUpdatedAt, poolsErrorUpdatedAt, isPoolsError, modelTestResults]);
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

  // ---------------------------------------------------------------------------
  // Helper: Deteksi Custom / Manual Provider
  // ---------------------------------------------------------------------------
  // Ronde 12 temuan 6 + ronde 13 temuan 2: klasifikasi
  // manual dari nama teknis + kind + endpoint preset
  // (apakahPenyediaManual) — slug mirip preset dengan
  // kind/URL relay sendiri tetap dapat form Pengaturan.
  const isCustomProvider = apakahPenyediaManual;

  const isManualProvider = useMemo(() => isCustomProvider(selectedProvider), [selectedProvider]);

  // Buka Drawer Konfigurasi untuk Provider Tertentu
  const handleOpenDrawer = (prov: Provider, tab: 'models' | 'credentials' | 'settings' = 'models') => {
    // Review Blacksmith PR h-black01#1 ronde 1 temuan 1:
    // overlay mutasi lokal yang belum terkonfirmasi bacaan
    // daftar diterapkan SEBELUM provider dipilih — snapshot
    // kartu bisa pra-mutasi (GET konfirmasi belum selesai),
    // dan form Pengaturan hanya diinisialisasi ulang saat ID
    // berganti, jadi overlay yang baru diterapkan efek sidik
    // sesudahnya tidak memperbaiki input yang sudah terisi
    // nilai lama (simpan nama saja lalu mengirim URL lama).
    // Penjaga ID SettingsTab tetap: refetch tidak menimpa
    // draf yang sedang diedit.
    // Ronde 9 temuan 3: objek terkini dari cache daftar
    // saat drawer benar-benar dibuka — closure pemanggil
    // (wisaya sesudah rekonsiliasi, kartu lama) bisa
    // snapshot pra-perubahan yang overlay-nya sudah
    // gugur oleh GET daftar terbaru. Fallback prov untuk
    // penyedia baru yang belum ada di daftar/terpotong.
    const daftarKini = queryClient.getQueryData<{
      items: Provider[];
    }>(['providers']);
    const terkini =
      daftarKini?.items.find((p) => p.id === prov.id) ?? prov;
    pilihProvider({ ...terkini, ...overlayFieldLokal(prov.id) });
    setDrawerTab(tab);
    setIsDrawerOpen(true);
    loadProviderDetails(prov.id);
  };

  // ---------------------------------------------------------------------------
  // Handlers: Aksi Cepat Provider
  // ---------------------------------------------------------------------------
  const handleProbe = async (prov: Provider) => {
    // Sapuan ronde 4 temuan 3 + ronde 5 temuan 6: probe
    // atas penyedia yang DELETE-nya sedang berjalan
    // (instance mana pun, registry modul) tidak
    // diterbitkan.
    const sesiAsalProbe = identitasSesiKini();
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi('hapusPenyedia', sesiAsalProbe, prov.id),
      )
    ) {
      return;
    }
    const kunciProbe = kunciPendingOperasi(
      'probePenyedia',
      sesiAsalProbe,
      prov.id,
    );
    // B-1027 (preseden B-985): pertahanan lapis kedua di belakang
    // tombol Uji Latensi yang nonaktif — tombol probe di header
    // Drawer tidak memiliki lapis pertama itu, jadi guard ini
    // penahan klik gandanya; tidak ada probe kedua atas provider
    // yang sama selama probe pertamanya berjalan, termasuk
    // dari instance hasil remount (registry modul).
    if (!probing.mulai(kunciProbe)) return;
    const provName = prov.display_name || prov.name;
    // Sapuan review 6445528173: probe menguji konfigurasi saat
    // dimulai — penyelesaian sesudah konfigurasi berubah tidak
    // diumumkan sebagai kesehatan konfigurasi baru (daftar tetap
    // disegarkan agar sidik + status server terbaru terbaca).
    // Review 6452445830 (sapuan pola uji model): permintaan asal
    // sudah terkirim, jadi hasilnya tetap dilaporkan operator
    // berlabel konfigurasi lama — bukan dibuang senyap dan bukan
    // bukti konfigurasi kini.
    const generasiProbe = generasiKesehatan(sesiAsalProbe, prov.id);
    const epochProbe = epochResetKesehatan(sesiAsalProbe);
    const stempelAwalProbe = (() => {
      const kandidat = [
        prov.last_health_at ?? null,
        stempelKesehatanTerbaru(sesiAsalProbe, prov.id),
      ].filter((x): x is string => Boolean(x));
      kandidat.sort((a, b) => Date.parse(b) - Date.parse(a));
      return kandidat[0] ?? null;
    })();
    const versiPoolProbe = versiDependensiPoolPenyedia(
      sesiAsalProbe,
      prov.id,
      prov.egress_pool_id,
    );
    try {
      const res = await api.providers.probe(prov.id);
      if (epochResetKesehatan(sesiAsalProbe) !== epochProbe) return;
      // Ronde 6 temuan 5: hasil sesi lama tidak
      // diumumkan (toast/hasil/refetch) ke sesi login
      // pengganti; finally tetap melepas kunci asal.
      // Remount sesi yang sama tetap menerima hasil
      // berlabel lama di bawah.
      if (identitasSesiKini() !== sesiAsalProbe) return;
      // Ronde 5 temuan 5: pemilik lepas (remount) sama
      // dengan konfigurasi berubah — hasil lama berlabel,
      // bukan bukti kesehatan konfigurasi kini halaman
      // baru.
      // Ronde 13 temuan 5: generasi berubah = penanda
      // unknown; generasi sama + terpasang = pengukuran
      // kini sah membersihkan penanda. Remount saja
      // (konfigurasi sama) tidak memasang/membersihkan.
      const generasiBerubah =
        generasiKesehatan(sesiAsalProbe, prov.id) !== generasiProbe ||
        versiDependensiPoolPenyedia(
          sesiAsalProbe,
          prov.id,
          prov.egress_pool_id,
        ) !== versiPoolProbe;
      if (generasiBerubah) {
        tandaiKesehatanBelumTerverifikasi(sesiAsalProbe, prov.id);
      }
      const labelLama =
        !terpasangRef.current || generasiBerubah
          ? ` · ${t('penyedia.hasilUjiKonfigurasiLama')}`
          : '';
      if (res.status === 'healthy') {
        toast.success(t('penyedia.probeSehat', { nama: provName, latensi: res.latency_ms }) + labelLama, t('penyedia.probeSelesai'));
      } else {
        const errorDetail = res.error ? `: ${res.error}` : '';
        toast.error(t('penyedia.probeGagalDetail', { nama: provName, status: labelKesehatan(res.status).toUpperCase(), detail: errorDetail }) + labelLama, t('penyedia.probeGagal'));
      }
      // Review 6464864035: probe hanya mengubah kesehatan
      // penyedia — segarkan daftar penyedia saja. loadData()
      // ikut memuat ulang pool egress, dan reload itu
      // menandai hasil uji model yang memakai pool egress
      // (termasuk milik penyedia lain) sebagai belum
      // terverifikasi walau pool tidak berubah.
      if (terpasangRef.current) {
        await refetchProviders();
      } else {
        // Ronde 6 temuan 9: penyegaran daftar adalah
        // rekonsiliasi query global, bukan milik drawer
        // terpilih — remount tanpa drawer A (atau drawer
        // B) tetap menyegarkan status/latensi/ringkasan.
        await segarkanDaftarProvider(queryClient);
      }
      // Ronde 14 temuan 3: penanda hanya bersih oleh
      // respons pengukuran sah (healthy/degraded/
      // unhealthy) SESUDAH rekonsiliasi daftar selesai
      // dan generasi modul masih sama. Respons tanpa
      // pengukuran tidak membersihkan.
      if (
        !generasiBerubah &&
        generasiKesehatan(sesiAsalProbe, prov.id) === generasiProbe &&
        versiDependensiPoolPenyedia(
          sesiAsalProbe,
          prov.id,
          prov.egress_pool_id,
        ) === versiPoolProbe &&
        (res.status === 'healthy' ||
          res.status === 'degraded' ||
          res.status === 'unhealthy')
      ) {
        // Ronde 15 temuan 1: overlay pengukuran bersama —
        // GET rekonsiliasi gagal/masih lama tidak
        // menghidupkan kesehatan lama di konsumen mana pun.
        const daftarSesudahProbe = queryClient.getQueryData<{
          items: Provider[];
        }>(['providers']);
        const snapshotProbe = daftarSesudahProbe?.items.find(
          (p) => p.id === prov.id,
        );
        if (snapshotProbe) {
          catatSnapshotKesehatanServer(sesiAsalProbe, snapshotProbe);
        }
        catatPengukuranKesehatan(sesiAsalProbe, prov.id, {
          status: res.status,
          latencyMs: res.latency_ms,
          waktuServerAwal: stempelAwalProbe,
        });
      }
    } catch (err: unknown) {
      if (epochResetKesehatan(sesiAsalProbe) !== epochProbe) return;
      if (identitasSesiKini() !== sesiAsalProbe) return;
      const errMsg = pesanGalatMentah(err);
      // Ronde 13 temuan 5: generasi berubah = penanda
      // unknown; generasi sama + terpasang = pengukuran
      // kini sah membersihkan penanda. Remount saja
      // (konfigurasi sama) tidak memasang/membersihkan.
      // Ronde 14 temuan 3: galat transport/pra-pengukuran
      // tidak menghasilkan kesehatan baru — penanda
      // tidak pernah dibersihkan di cabang ini.
      const generasiBerubah =
        generasiKesehatan(sesiAsalProbe, prov.id) !== generasiProbe;
      if (generasiBerubah) {
        tandaiKesehatanBelumTerverifikasi(sesiAsalProbe, prov.id);
      }
      const labelLama =
        !terpasangRef.current || generasiBerubah
          ? ` · ${t('penyedia.hasilUjiKonfigurasiLama')}`
          : '';
      toast.error(t('penyedia.probeGalat', { pesan: errMsg }) + labelLama);
      // Sapuan review 6463615657: backend mencatat kesehatan
      // probe sebelum merespons — galat transport pun wajib
      // memuat ulang daftar seperti jalur sukses, agar kartu
      // tidak menampilkan status kesehatan lama. Review
      // 6464864035: muat ulang itu daftar penyedia saja
      // (alasan di jalur sukses di atas), bukan loadData().
      if (terpasangRef.current) {
        await refetchProviders();
      } else {
        await segarkanDaftarProvider(queryClient);
      }
    } finally {
      // Hanya lepas kunci milik probe ini (sesi asal).
      probing.selesai(kunciProbe);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Model Upstream Terhubung
  // ---------------------------------------------------------------------------
  const handleTestModel = async (modelMapping: ProviderModel) => {
    if (!selectedProvider) return;
    // Review 6450553323: tahan uji selagi rincian provider masih
    // dimuat (termasuk fase sesi OAuth sesudah model tampil) —
    // snapshot pool-nya null pada keadaan itu dan penyelesaian
    // inferensi berbayar dibuang senyap saat reload rincian
    // selesai. Penjaga ini SEBELUM testingModel.mulai agar tidak
    // ada indikator/biaya yang terlanjur jalan; tombolnya juga
    // nonaktif + berpenjelasan di ModelsTab. Sengaja BUKAN
    // rincianTerukur sebagai penjaga: galat sesi OAuth bukan
    // keadaan sesaat yang ditunggu — uji tetap boleh, hasilnya
    // disimpan berpenanda galat yang terlihat di tab model.
    if (providerDetailsLoading) return;
    // Sapuan ronde 4 temuan 3 + ronde 5 temuan 6: uji
    // inferensi berbayar atas pemetaan/penyedia yang
    // DELETE-nya sedang berjalan (instance mana pun,
    // registry modul) tidak diterbitkan.
    const sesiAsalUji = identitasSesiKini();
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusPemetaan',
          sesiAsalUji,
          selectedProvider.id,
          modelMapping.id,
        ),
      ) ||
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusPenyedia',
          sesiAsalUji,
          selectedProvider.id,
        ),
      )
    ) {
      return;
    }
    // CodeRabbit PR #282 (review 6444390123): tangkap penyedia
    // pemilik uji — penyelesaian disampaikan ke provider+model
    // pemrakarsa ini, TANPA mensyaratkan provider itu masih
    // terpilih. Hasil disimpan bersarang per provider (panel
    // provider lain tidak pernah menampilkannya) dan toast tetap
    // disampaikan walau operator sudah membuka provider lain.
    const provId = selectedProvider.id;
    // Ronde 13 temuan 7: versi hapus target ditangkap
    // saat uji dimulai — penyedia/pemetaan yang DELETE
    // terkonfirmasi selagi inferensi berjalan tidak
    // menerima entri hasil yatim saat respons tiba.
    const versiHapusPenyediaUji = versiEntitasTerhapus(
      'penyedia',
      provId,
      sesiAsalUji,
    );
    const versiHapusPemetaanUji = versiEntitasTerhapus(
      'pemetaanModel',
      modelMapping.id,
      sesiAsalUji,
    );
    // Ronde 4 temuan 4: kunci pending terikat sesi asal +
    // penyedia + pemetaan di registry modul — remount
    // halaman (navigasi katalog lalu kembali) tidak
    // mengosongkan penjaganya, dan penyelesaian instance
    // lama hanya melepas kunci asalnya.
    const kunciUji = kunciPendingOperasi(
      'ujiModel',
      sesiAsalUji,
      provId,
      modelMapping.id,
    );
    // B-1027 (preseden B-985): uji model menjalankan inferensi
    // upstream nyata berbayar — pertahanan lapis kedua di belakang
    // tombol uji yang nonaktif, agar aktivasi ganda tidak memicu
    // inferensi (dan biaya) kedua atas model yang sama.
    if (!testingModel.mulai(kunciUji)) return;
    // Review 6445528173: tangkap generasi konfigurasi provider +
    // model saat uji dimulai. Konfigurasi berubah selagi uji
    // berjalan (URL/egress/kredensial/hapus pemetaan) →
    // penyelesaian ini milik konfigurasi lama: tidak disimpan
    // sebagai verifikasi kini. Review 6452445830: inferensi
    // berbayarnya sudah terkirim, jadi hasil permintaan asal
    // tetap wajib dilaporkan operator berlabel konfigurasi
    // lama/belum terverifikasi — tidak dibuang senyap. Review
    // 6453040817: laporan itu awet di baris model berlabel
    // sama di samping toast-nya. Pindah provider saja tidak
    // menaikkan generasi,
    // jadi pengiriman ke pemrakarsa tetap berlaku.
    const generasiUji = generasiKini(provId);
    const generasiModel = generasiKini(`${provId}:${modelMapping.id}`);
    // Review 6449798751: tangkap sidik keadaan yang diuji ini
    // (pool kredensial+sesi, pemetaan, isi pool egress relevan)
    // untuk dibandingkan reload rincian/egress berikutnya —
    // perubahan eksternal yang tidak menyentuh field sidik
    // provider hanya tertangkap perbandingan itu.
    const rincianTerukur =
      detailsProviderId === provId &&
      !providerDetailsLoading &&
      !providerDetailsError &&
      !oauthSessionsError;
    const idPoolRelevan = [
      ...new Set(
        [
          selectedProvider.egress_pool_id,
          ...credentials.map((k) => k.egress_pool_id),
          ...oauthSessions.map((s) => s.egress_pool_id),
        ].filter((id): id is string => !!id),
      ),
    ].sort();
    const sidikTeruji: SidikTeruji = {
      pool: rincianTerukur
        ? sidikPoolKredensial(credentials, oauthSessions)
        : null,
      model: sidikPemetaanModel(modelMapping),
      jalur:
        poolsData != null && !isPoolsError
          ? sidikJalurEgress(egressPools, idPoolRelevan)
          : null,
      idPoolRelevan,
      diperbaruiEgressSaatUji: poolsDataUpdatedAt,
      observasiRincianSaatUji: observasiRincianRef.current,
      galatEgressSaatUji: poolsErrorUpdatedAt,
      melewatiReloadBelumTerverifikasi: false,
    };
    sidikTerujiRef.current.set(`${provId}:${modelMapping.id}`, sidikTeruji);
    // Review 6450553323: observasi teramati diikat ke sesi uji
    // ini lewat garis dasarnya. Observasi yang sudah ada SEBELUM
    // uji dimulai (mis. jalur preset lama, pool terbaca sebelum
    // galat sesi OAuth) tidak boleh menghalangi hasil sah uji
    // ini; hanya observasi yang BERUBAH selagi uji berjalan dan
    // berbeda dari sidik teruji yang membuang penyelesaian.
    // Cek generasi konfigurasi di bawah tetap berlaku penuh.
    const poolTeramatiAwal = poolTeramatiRef.current.get(provId);
    // Review 6451222859: referensi Map observasi provider saat
    // uji dimulai adalah garis dasar keberadaan entri model —
    // Map baru (reload rincian selagi uji berjalan) yang tidak
    // memuat entri model ini berarti pemetaannya dihapus,
    // bukan observasi yang belum tersedia. Map yang sama
    // persis dengan garis dasar tidak berubah, jadi entri yang
    // memang sudah tidak ada saat uji dimulai (mis. model baru
    // terbaca pada reload bergalat sesi OAuth) tidak
    // menghalangi hasil sah uji ini.
    const petaModelTeramatiAwal = modelTeramatiRef.current.get(provId);
    const modelTeramatiAwal = petaModelTeramatiAwal?.get(modelMapping.id);
    const jalurTeramatiAwal = jalurTeramatiRef.current.get(
      `${provId}:${modelMapping.id}`,
    );
    const generasiMasihSama = () => {
      if (
        generasiKini(provId) !== generasiUji ||
        generasiKini(`${provId}:${modelMapping.id}`) !== generasiModel
      ) {
        return false;
      }
      // Reload yang selesai selagi uji berjalan dan membaca
      // keadaan berbeda: penyelesaian ini milik keadaan lama —
      // dibuang, tidak disimpan di samping keadaan baru. Hanya
      // observasi yang berubah dari garis dasar sesi uji ini
      // yang dihitung (review 6450553323, lihat di atas).
      const poolTeramati = poolTeramatiRef.current.get(provId);
      if (
        poolTeramati !== undefined &&
        poolTeramati !== poolTeramatiAwal &&
        sidikTeruji.pool !== poolTeramati
      ) {
        return false;
      }
      const petaModelTeramati = modelTeramatiRef.current.get(provId);
      // Review 6451222859: entri model hilang di Map observasi
      // provider yang baru teramati selagi uji berjalan adalah
      // perubahan (pemetaan dihapus konsol lain) — penyelesaian
      // ditolak sebelum simpan/toast sukses, bukan diperlakukan
      // sebagai observasi belum tersedia. Cek generasi +
      // garis dasar sesi di atas/bawah tetap berlaku.
      if (
        petaModelTeramati !== undefined &&
        petaModelTeramati !== petaModelTeramatiAwal &&
        !petaModelTeramati.has(modelMapping.id)
      ) {
        return false;
      }
      const modelTeramati = petaModelTeramati?.get(modelMapping.id);
      if (
        modelTeramati !== undefined &&
        modelTeramati !== modelTeramatiAwal &&
        modelTeramati !== sidikTeruji.model
      ) {
        return false;
      }
      const jalurTeramati = jalurTeramatiRef.current.get(
        `${provId}:${modelMapping.id}`,
      );
      if (
        jalurTeramati !== undefined &&
        jalurTeramati !== jalurTeramatiAwal &&
        sidikTeruji.jalur !== null &&
        jalurTeramati !== sidikTeruji.jalur
      ) {
        return false;
      }
      return true;
    };
    const simpanHasil = (hasil: ModelTestResult, hasilLama = false) => {
      if (
        versiEntitasTerhapus('penyedia', provId, sesiAsalUji) !==
          versiHapusPenyediaUji ||
        versiEntitasTerhapus('pemetaanModel', modelMapping.id, sesiAsalUji) !==
          versiHapusPemetaanUji
      ) {
        return;
      }
      const hasilFinal: ModelTestResult = {
            ...hasil,
            // Review 6450553323: reload rincian/egress yang tiba
            // selagi uji berjalan pada konfigurasi berotasi
            // tertopeng — hasil disimpan berlabel belum
            // terverifikasi, bukan dibuang dan bukan disajikan
            // sebagai bukti konfigurasi kini. Stempel egress
            // dibaca dari cermin ref karena efek reload bisa
            // belum sempat menandai snapshot ini.
            // Review 6453040817: hasil konfigurasi lama selalu
            // berlabel itu + penanda hasilKonfigurasiLama agar
            // awet di baris model sesudah toast terlewat.
            ...((hasilLama ||
              sidikTeruji.melewatiReloadBelumTerverifikasi ||
              (sidikTeruji.idPoolRelevan.length > 0 &&
                (poolsDataUpdatedAtRef.current !==
                  sidikTeruji.diperbaruiEgressSaatUji ||
                  poolsErrorUpdatedAtRef.current !==
                    sidikTeruji.galatEgressSaatUji))) && {
              konfigurasiKiniBelumTerverifikasi: true,
            }),
            ...(hasilLama && { hasilKonfigurasiLama: true }),
      };
      // Ronde 5 temuan 5 + ronde 13 temuan 7: pemilik
      // masih terpasang menulis state sendiri; pemilik
      // lepas meneruskan hasil awet ke penerima tingkat
      // HALAMAN sesi asal dengan providerId pemrakarsa
      // eksplisit (drawer B/tanpa drawer tetap menerima).
      // Tanpa halaman terpasang/sesi berganti, toast
      // berlabel di bawah adalah laporannya.
      if (terpasangRef.current) {
        setModelTestResults((prev) => ({
          ...prev,
          [provId]: { ...prev[provId], [modelMapping.id]: hasilFinal },
        }));
      } else if (identitasSesiKini() === sesiAsalUji) {
        umumkanHasilUji(sesiAsalUji, provId, modelMapping.id, {
          ...hasilFinal,
          hasilKonfigurasiLama: true,
          konfigurasiKiniBelumTerverifikasi: true,
        });
      }
    };
    try {
      const res = await api.providers.testModel(
        provId,
        modelMapping.upstream_model_name
      );
      // Ronde 6 temuan 5: inferensi sesi lama tidak
      // diumumkan/disimpan ke sesi login pengganti.
      if (identitasSesiKini() !== sesiAsalUji) return;
      const isOk = res.status === 'healthy' || res.status === 'ok' || res.status === 'success';
      // Review 6452445830: konfigurasi berubah selagi inferensi
      // berjalan (mis. perubahan kredensial selesai di antaranya)
      // → hasil ini bukan bukti konfigurasi baru; permintaan
      // berbayar asal sudah terkirim dan hasilnya tetap
      // dilaporkan berlabel konfigurasi lama. Review 6453040817:
      // laporan itu tidak hanya toast — hasil disimpan awet
      // berlabel konfigurasi lama/belum terverifikasi di baris
      // model (simpanHasil hasilLama), toast tetap disampaikan.
      const hasilLama = !terpasangRef.current || !generasiMasihSama();
      const labelLama = hasilLama
        ? ` · ${t('penyedia.hasilUjiKonfigurasiLama')}`
        : '';
      simpanHasil(
        {
          ok: isOk,
          latency_ms: res.latency_ms,
          timestamp: formatWaktu(new Date()),
          error: res.error,
          message: res.message,
        },
        hasilLama,
      );

      if (isOk) {
        toast.success(t('penyedia.modelAktifUji', { nama: modelMapping.upstream_model_name, latensi: res.latency_ms }) + labelLama, t('penyedia.ujiModelSelesai'));
      } else {
        toast.error(t('penyedia.modelGagalUji', { nama: modelMapping.upstream_model_name, pesan: res.error || t('penyedia.galatInferensi') }) + labelLama);
      }
    } catch (err: unknown) {
      if (identitasSesiKini() !== sesiAsalUji) return;
      const errMsg = pesanGalatMentah(err);
      // Sapuan review 6453040817: jalur galat sama — hasil
      // konfigurasi lama disimpan berlabel di baris model,
      // bukan hanya toast yang bisa terlewat.
      const hasilLama = !terpasangRef.current || !generasiMasihSama();
      const labelLama = hasilLama
        ? ` · ${t('penyedia.hasilUjiKonfigurasiLama')}`
        : '';
      simpanHasil(
        {
          ok: false,
          latency_ms: 0,
          timestamp: formatWaktu(new Date()),
          error: errMsg,
        },
        hasilLama,
      );
      toast.error(t('penyedia.gagalUjiModel', { pesan: errMsg }) + labelLama);
    } finally {
      // Hanya lepas kunci milik uji ini (sesi asal).
      testingModel.selesai(kunciUji);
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
    // keyboard Enter/Spasi). Sapuan review 6444390123: penjaga
    // per provider pemrakarsa — PUT provider A tidak mengunci
    // pemilihan preset provider B.
    const provId = selectedProvider.id;
    if (
      pendingOperasiBerjalan(
        kunciPendingOperasi('hapusPenyedia', identitasSesiKini(), provId),
      ) ||
      (poolId !== null &&
        pendingOperasiBerjalan(
          kunciPendingOperasi('hapusPool', identitasSesiKini(), poolId),
        ))
    ) {
      return;
    }
    if (selectingProxyPresetPerProvider[provId] != null) return;
    // Ronde 7 temuan 6 (sapuan): dedup PUT preset di
    // registry modul per penyedia+sesi — remount/
    // buka ulang Pengaturan selagi PUT berjalan tidak
    // menerbitkan PUT preset kedua.
    const sesiAsalPreset = identitasSesiKini();
    const kunciPreset = kunciPendingOperasi(
      'simpanPresetEgress',
      sesiAsalPreset,
      provId,
    );
    if (!probing.mulai(kunciPreset)) return;
    setSelectingProxyPresetPerProvider((prev) => ({ ...prev, [provId]: poolId ?? 'direct' }));
    try {
      try {
        await api.providers.update(provId, {
          egress_pool_id: poolId === null ? "" : poolId,
        });
        // Ronde 8 temuan 1 (sapuan): field terkonfirmasi
        // diterbitkan ke penerima halaman aktif sesi asal
        // SEBELUM kunci dilepas — penyelesaian sesudah
        // remount tidak lagi hanya mencatat di instance
        // lama ini.
        umumkanKonfigurasiAktif(sesiAsalPreset, provId, {
          egress_pool_id: poolId ?? undefined,
        });
      } catch (errPreset) {
        // no_changes membuktikan server sudah bernilai
        // preset tujuan: terbitkan nilai terkonfirmasi itu
        // sebelum kunci lepas juga (rincian di catch luar).
        if (galatTanpaPerubahan(errPreset)) {
          umumkanKonfigurasiAktif(sesiAsalPreset, provId, {
            egress_pool_id: poolId ?? undefined,
          });
        }
        throw errPreset;
      } finally {
        probing.selesai(kunciPreset);
      }
      // Sapuan review 6445528173 + 6447791558: jalur egress
      // berubah → hasil uji lewat jalur lama diinvalidasi
      // seketika lewat kontrak ID + field termutasi; sidik
      // gabungan dicatat dari komponen tercatat agar efek sidik
      // (termasuk entri daftar basi) tidak menaikkan generasi
      // kedua kali dan membuang uji sesudah perubahan ini.
      // Sapuan ronde 9 temuan 1: toast + refetch sesi lama
      // tidak disampaikan ke sesi pengganti.
      if (identitasSesiKini() !== sesiAsalPreset) return;
      toast.success(t('penyedia.jalurProxyDiubahPesan', { nama: poolName }), t('penyedia.jalurProxyDiubah'));
      // Sapuan review 6464864035: preset hanya mengubah
      // assignment egress penyedia ini (terbaca dari daftar
      // penyedia) — segarkan daftar itu saja. loadData()
      // ikut memuat ulang definisi pool egress dan menandai
      // hasil uji model penyedia LAIN yang memakai pool
      // sebagai belum terverifikasi walau pool tidak berubah.
      await refetchProviders();
    } catch (err) {
      if (identitasSesiKini() === sesiAsalPreset) {
        toast.error(t('penyedia.gagalUbahJalurProxy', { pesan: pesanGalatMentah(err) }));
      }
      // Sapuan review 6447791558: PUT yang gagal bisa saja sudah
      // terapan di server (respons hilang) — hasil uji jalur
      // lama tidak boleh tampil sebagai keadaan kini; invalidasi
      // aman + muat ulang membaca egress sebenarnya (efek sidik
      // mencatatnya bila memang berubah). Sapuan review
      // 6464864035: bacaan konfirmasi itu daftar penyedia saja
      // (alasan di jalur sukses di atas), bukan loadData().
      // Sapuan temuan 3 Blacksmith PR h-black01#1 ronde 1:
      // memilih preset yang sudah aktif ditolak 400
      // no_changes — terbukti tidak diterapkan, bukti uji
      // jalur kini tidak diinvalidasi karenanya (bacaan
      // konfirmasi tetap berjalan). Sapuan ronde 3
      // temuan 1: no_changes juga membuktikan server
      // SUDAH bernilai preset tujuan — bila konsol lain
      // memasang preset itu selagi snapshot lokal masih
      // jalur lama, catat nilai terkonfirmasi itu
      // sebagai sidik SEBELUM refetch; refetch yang
      // gagal mempertahankan daftar lama dan tanpa
      // pencatatan ini bukti jalur lama tampil sebagai
      // bukti jalur kini. Preset yang memang sudah aktif
      // bernilai sama dengan sidik tercatat, jadi bukti
      // tidak ikut gugur.
      if (!galatTanpaPerubahan(err)) {
        // Galat ambigu: invalidasi di halaman aktif sesi
        // asal (sapuan ronde 8 temuan 1), bukan hanya
        // instance lama ini.
        umumkanGalatKonfigurasi(sesiAsalPreset, provId);
      }
      if (identitasSesiKini() === sesiAsalPreset) {
        await refetchProviders();
      }
    } finally {
      setSelectingProxyPresetPerProvider((prev) => {
        if (prev[provId] !== (poolId ?? 'direct')) return prev;
        const berikut = { ...prev };
        delete berikut[provId];
        return berikut;
      });
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Form Tambah Provider Baru / Preset
  // ---------------------------------------------------------------------------
  const handleOpenCustomCreate = () => {
    // Ronde 10 temuan 8: daftar awal belum termuat
    // (bukan galat) — pencocokan preset atas daftar
    // kosong semu memilih create_new untuk preset yang
    // sebenarnya terdaftar. CTA nonaktif di bawah;
    // penjaga ini lapis handlernya. Galat tetap boleh
    // membuka (banner sumber gagal + muat ulang modal).
    if (provsData == null && !isProvidersError) return;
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
      toast.error(t('umum.gagalMenyalin', { pesan: pesanGalatMentah(err) }));
    }
  };

  // FE-14 (ronde 1 Neon PR #53): rasio sehat hanya menilai penyedia
  // AKTIF — selaras Dasbor; penyedia nonaktif tidak ikut pembilang
  // maupun penyebut.
  const penandaKesehatan = usePenandaKesehatanBelumTerverifikasi();
  const pengukuranKesehatan = usePengukuranKesehatan();
  const healthyCount = useMemo(
    () =>
      providers.filter(
        (p) => statusKesehatanEfektif(p, penandaKesehatan, pengukuranKesehatan) === 'healthy',
      ).length,
    [providers, penandaKesehatan, pengukuranKesehatan],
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

  // Refaktor UI/UX Des 2026: jumlah model per kartu penyedia sebagai
  // teks polos. Sumbernya daftar model kanonis (satu kueri berhalaman,
  // dipakai bersama halaman Model & Harga) yang memuat ringkasan
  // pemetaan AKTIF per penyedia — bukan N permintaan per penyedia.
  // Jumlah hanya dinyatakan bila daftar itu terbaca utuh; memuat,
  // gagal, atau terpotong → null (kartu menampilkan "—").
  const qKanonik = useModelKanonik();
  const jumlahModelPerPenyedia = useMemo(() => {
    const data = qKanonik.data;
    if (!data || qKanonik.isError || data.terpotong) return null;
    const hitung: Record<string, number> = {};
    for (const m of data.items) {
      for (const s of m.providers ?? []) {
        hitung[s.provider_id] = (hitung[s.provider_id] ?? 0) + 1;
      }
    }
    return hitung;
  }, [qKanonik.data, qKanonik.isError]);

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

  // B-1665 (pola CTA tunggal): pada daftar kosong yang sudah termuat,
  // EmptyState membawa CTA tambahnya sendiri — header tidak ikut
  // menampilkan aksi primer yang sama. Tetap tampil saat memuat/galat
  // (anti-kedip) dan saat ada data.
  const daftarKosongTermuat = !isProvidersLoading && !isProvidersError && !!provsData && providers.length === 0;

  // Ronde 4 temuan 4: ID tampil pending modul diturunkan
  // untuk sesi kini (+ penyedia aktif untuk uji model)
  // agar kontrak ProviderCard/DrawerProvider/ModelsTab
  // tetap Set ID entitas.
  const probingIds = turunkanIdsPendingOperasi(
    probing.kunci,
    'probePenyedia',
    identitasSesiKini(),
  );
  const testingModelIds = selectedProvider
    ? turunkanIdsPendingOperasi(
        testingModel.kunci,
        'ujiModel',
        identitasSesiKini(),
        selectedProvider.id,
      )
    : new Set<string>();

  return (
    <div className="space-y-6">
      {/* Refaktor UI/UX Des 2026: kepala halaman milik halaman ini lagi
          (dulu menumpang di komponen katalog preset). SATU aksi primer —
          "Tambah Penyedia" — membuka wisaya yang memuat langkah pilih
          preset; katalog preset kedua di halaman sudah dihapus. */}
      <PageHeader
        description={t('penyedia.deskripsiHalaman')}
        actions={
          daftarKosongTermuat ? undefined : (
            <Button
              variant="primary"
              size="md"
              disabled={provsData == null && !isProvidersError}
              onClick={handleOpenCustomCreate}
              icon={<Plus className="w-4 h-4" />}
            >
              {t('penyedia.tambahPenyedia')}
            </Button>
          )
        }
      />

      <RingkasanPenyedia
        stripProviderTerukur={stripProviderTerukur}
        totalProvider={providers.length}
        healthyCount={healthyCount}
        jumlahProviderAktif={jumlahProviderAktif}
        stripPoolTerukur={stripPoolTerukur}
        jumlahPoolEgress={egressPools.length}
        providerTerpotong={providersTerpotong}
        menyegarkan={providersFetching || poolsFetching}
      />

      {/* ------------------------------------------------------------------- */}
      {/* DAFTAR KARTU PROVIDER — satu panel per penyedia                     */}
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
        // bukan deret berpemisah garis. Refaktor UI/UX Des 2026:
        // jarak antarkartu space-y-3 seperti daftar Perutean/Egress.
        <div className="space-y-3" aria-busy={providersFetching || poolsFetching || qKanonik.isFetching}>
          {providersTampil.map((p) => {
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
                jumlahModel={jumlahModelPerPenyedia ? (jumlahModelPerPenyedia[p.id] ?? 0) : null}
                egressTerukur={stripPoolTerukur}
                jumlahModelMenyegarkan={qKanonik.isFetching}
                isCustom={isCustom}
                onOpenDrawer={handleOpenDrawer}
                onProbe={handleProbe}
                onQuickAddAccount={handleQuickAddAccount}
                onCopyBaseUrl={(url) => void copyWithFeedback(url, t('penyedia.urlDasarDisalin'))}
                onToggle={handleToggleProvider}
                isProbing={probingIds.has(p.id)}
                isToggling={togglingProviderIds.has(p.id)}
                isDeleting={deletingProviderIds.has(p.id)}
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

      <DrawerProvider
        isDrawerOpen={isDrawerOpen}
        selectedProvider={selectedProvider}
        tutupDrawerBerpenjaga={tutupDrawerBerpenjaga}
        probingIds={probingIds}
        handleProbe={handleProbe}
        isManualProvider={isManualProvider}
        teksJumlahModel={teksJumlahModel}
        teksJumlahKredensial={teksJumlahKredensial}
        providerDetailsError={providerDetailsError}
        loadProviderDetails={loadProviderDetails}
        isPoolsError={isPoolsError}
        poolsData={poolsData}
        drawerTab={drawerTab}
        pindahTabBerpenjaga={pindahTabBerpenjaga}
        models={models}
        syncingIds={syncingIds}
        testingModelIds={testingModelIds}
        modelTestResults={
          selectedProvider ? (modelTestResults[selectedProvider.id] ?? {}) : {}
        }
        kuotaPerSesi={kuotaPerSesi}
        setKuotaPerSesi={setKuotaPerSesi}
        generasiKuotaRef={generasiKuotaRef}
        epochReloadKuotaRef={epochReloadKuotaRef}
        kuotaBerjalanRef={kuotaBerjalanRef}
        handleSyncModels={handleSyncModels}
        handleTestModel={handleTestModel}
        handleDeleteModel={handleDeleteModel}
        deletingModelIds={deletingModelIds}
        setIsAddModelModalOpen={setIsAddModelModalOpen}
        copyWithFeedback={copyWithFeedback}
        keadaanRincian={keadaanRincian}
        providerDetailsLoading={providerDetailsLoading}
        oauthSessionsError={oauthSessionsError}
        credentials={credentials}
        oauthSessions={oauthSessions}
        egressPools={egressPools}
        handleToggleKey={handleToggleKey}
        handleDeleteKey={handleDeleteKey}
        queryClient={queryClient}
        setKredensialKotor={setKredensialKotor}
        togglingKeyIds={togglingKeyIds}
        deletingCredentialIds={deletingCredentialIds}
        toast={toast}
        confirmModal={confirmModal}
        api={api}
        setSelectedProvider={setSelectedProvider}
        loadData={loadData}
        selectingProxyPresetId={
          selectedProvider
            ? (selectingProxyPresetPerProvider[selectedProvider.id] ?? null)
            : null
        }
        handleSelectProxyPreset={handleSelectProxyPreset}
        handleDeleteProvider={handleDeleteProvider}
        deletingProviderIds={deletingProviderIds}
        setSettingsKotor={setSettingsKotor}
        onKonfigurasiProviderBerubah={invalidasiHasilUjiProvider}
        refetchProviders={refetchProviders}
      />

      {/* ------------------------------------------------------------------- */}
      {/* 5. MODAL CREATE PROVIDER BARU / PRESET / ADD TO POOL */}
      <CreateProviderModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setCreateModalTargetOverride(null);
        }}
        selectedPreset={selectedPreset}
        providers={providersTampil}
        egressPools={egressPools}
        isProvidersError={isProvidersError}
        isPoolsError={isPoolsError}
        daftarBelumTermuat={provsData == null}
        daftarPoolBelumTermuat={poolsData == null}
        providersTerpotong={providersTerpotong}
        providersVersiPermintaan={providersVersiPermintaan}
        loadData={loadData}
        handleOpenDrawer={handleOpenDrawer}
        toast={toast}
        api={api}
        targetProviderOverride={createModalTargetOverride}
        onMutasiKonfigurasiProvider={invalidasiHasilUjiProvider}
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
