import { useEffect, useRef, useState } from 'react';
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../api/client';
import type { Provider, Credential, EgressPool, ProviderModel, OAuthSession } from '../types';
import { pesanHasilSinkron } from '../components/providers/providerMatching';
import { useToast } from '../context/ToastContext';
import { useBahasa } from './bahasa/BahasaProvider';
import { bahasaAktif } from './bahasa/inti';
import { pesanGalatMentah } from '../utils/error';
import { usePendingPerId } from './usePendingPerId';
import {
  muatDaftarProvider,
  segarkanDaftarProvider,
} from './daftarProvider';
import { segarkanKatalogPemetaan } from '../components/models/useKatalogModel';
import { identitasSesiKini } from './identitasSesi';
import { penerimaRekonsiliasiAktif } from './penerimaRekonsiliasiPenyedia';
import { umumkanEntitasTerhapus } from './entitasTerhapus';

// B-1904 R7 Providers tahap 3: data + handler toggle/sync/hapus
// halaman Providers dipindah utuh dari Providers.tsx ke hook ini.
// Kunci query, invalidasi, penjaga klik-ganda, dan urutan toast
// TIDAK berubah — hanya kepemilikan state-nya yang berpindah.
// Efek samping milik halaman diteruskan sebagai callback:
// pemberitahuan provider terhapus (id + apakah provider itu
// masih panel aktif) — halaman yang memutuskan menutup drawer.
// Hasil uji model TIDAK direset saat rincian dimuat ulang
// (CodeRabbit PR #282 review 6444390123): hasil itu milik
// provider pemrakarsa dan harus pulih saat operator kembali.
// Review Blacksmith PR h-black01#1 ronde 2 temuan 5:
// ringkasan pool adalah query agregat Promise.all per
// penyedia — invalidasi biasa sesudah mutasi kredensial
// dapat memakai ulang promise agregat pra-mutasi yang
// masih terbang (penyedia lain lambat), sehingga kartu
// penyedia yang dimutasi tetap menampilkan kredensial
// aktif walau drawer sudah menunjukkan siaga. Batalkan
// dulu bacaan terbang itu, baru invalidasi memaksa bacaan
// pascamutasi utuh (pola katalog ronde 1).
export async function segarkanRingkasanPool(
  client: QueryClient,
): Promise<void> {
  const saringan = { queryKey: ['providersPoolSummary'] };
  await client.cancelQueries(saringan);
  await client.invalidateQueries(saringan);
}

export function useDataProviders(opsi: {
  onProviderDihapus: (providerId: string, masihAktif: boolean) => void;
  // Review 6445528173: mutasi pool kredensial (toggle/hapus
  // kunci) mengubah konfigurasi yang diuji hasil uji model
  // halaman — halaman menginvalidasi generasi provider itu.
  // Hapus pemetaan hanya menginvalidasi hasil model tersebut.
  // Sinkron model + tambah model + harga TIDAK dilaporkan:
  // pemetaan yang bertahan beridentitas sama dan endpoint/
  // kredensial tidak berubah, riwayatnya sah dipertahankan.
  onKonfigurasiProviderBerubah: (providerId: string) => void;
  onModelDihapus: (providerId: string, modelId: string) => void;
  // Review 6451829319: reload rincian yang benar-benar berjalan
  // (buka ulang laci, coba lagi, sesudah mutasi) adalah
  // pengamatan keadaan sesi terbaru — halaman membersihkan
  // galat kuota lama provider itu dan menaikkan epoch
  // reload-nya agar muat kuota yang dimulai sebelumnya tidak
  // menerbitkan galat basi sesudahnya. Dipanggil sinkron di
  // awal loadProviderDetails, hanya untuk panel aktif.
  onReloadRincianDimulai: (providerId: string) => void;
}) {
  const { toast, confirmModal } = useToast();
  const { t } = useBahasa();

  const queryClient = useQueryClient();


  // Data Utama (TanStack Query). Penanda `terpotong` dari listAll ikut
  // dipertahankan (sisa V-FF-28): daftar yang tidak terbaca utuh wajib
  // menampilkan peringatan, bukan tampil seolah lengkap.
  const { data: provsData, isLoading: isProvidersLoading, isFetching: providersFetching, isError: isProvidersError, error: providersError, refetch: refetchProviders } = useQuery({
    queryKey: ['providers'],
    // Review 6448865019: muatDaftarProvider menstempel versi
    // permintaan (urutan mulai fetch) ke data daftar — halaman
    // membedakan respons pra-mutasi dari bacaan pasca-mutasi
    // dengannya, bukan dari nilai konfigurasinya.
    queryFn: muatDaftarProvider,
  });
  const providers: Provider[] = provsData?.items ?? [];
  const providersTerpotong = !!provsData?.terpotong;
  const providersVersiPermintaan = provsData?.versiPermintaan ?? 0;

  // Review 6450553323: dataUpdatedAt ikut diekspos — reload
  // egress yang isinya identik (rotasi userinfo tertopeng hint
  // yang sama) mempertahankan identitas data lewat structural
  // sharing, jadi hanya stempel ini yang membuktikan daftar
  // pool benar-benar dibaca ulang sesudah suatu uji model.
  // Sapuan review 6451222859: errorUpdatedAt ikut diekspos —
  // reload egress yang berakhir galat tidak mengubah
  // dataUpdatedAt, jadi stempel galat inilah yang membuktikan
  // daftar pool benar-benar dicoba dibaca ulang sesudah uji.
  const { data: poolsData, dataUpdatedAt: poolsDataUpdatedAt, errorUpdatedAt: poolsErrorUpdatedAt, isError: isPoolsError, isFetching: poolsFetching } = useQuery({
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
  // B-1916: ID provider yang panelnya sedang aktif — ditandai
  // pilihProvider (dipanggil handleOpenDrawer halaman),
  // dikosongkan saat provider aktif dihapus. Muat ulang rincian
  // untuk ID lain (mis. sinkronisasi provider lama yang baru
  // selesai sesudah pengguna membuka provider lain) diabaikan
  // loadProviderDetails sebelum nomor permintaan dinaikkan, jadi
  // panel provider aktif tidak tertimpa dan muatannya yang
  // sedang berjalan tidak ikut terbatalkan.
  const providerAktifIdRef = useRef<string | null>(null);
  const pilihProvider = (prov: Provider) => {
    providerAktifIdRef.current = prov.id;
    setSelectedProvider(prov);
  };
  // Review Blacksmith PR h-black01#1 ronde 3 temuan 4:
  // terapkan penghapusan penyedia yang terkonfirmasi
  // sukses pada instance halaman INI — halaman
  // mendaftarkannya sebagai callback penyediaDihapus
  // penerima rekonsiliasi, jadi DELETE yang selesai
  // sesudah remount menutup drawer halaman baru yang
  // membuka kembali penyedia itu, bukan hanya memberi
  // tahu instance lama. Hanya seleksi yang masih
  // menunjuk penyedia terhapus yang dibersihkan (drawer
  // penyedia lain tidak ikut tertutup); rincian
  // tertundanya dibatalkan nomor permintaannya agar
  // respons yang tiba belakangan tidak menghidupkan
  // rincian penyedia yang sudah hilang.
  const terapkanPenghapusanProvider = (providerId: string) => {
    const masihAktif = providerAktifIdRef.current === providerId;
    opsi.onProviderDihapus(providerId, masihAktif);
    if (masihAktif) {
      providerAktifIdRef.current = null;
      providerDetailsReqRef.current += 1;
      setSelectedProvider(null);
    }
  };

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

  // Status Aksi toggle/sync/hapus (probe/uji model/preset proxy tetap di halaman)
  const togglingProvider = usePendingPerId();
  const syncing = usePendingPerId();
  // B-984: kredensial yang sedang ditoggle (PUT berjalan) —
  // diteruskan ke CredentialsTab sebagai togglingKeyIds.
  const togglingKey = usePendingPerId();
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

  // ---------------------------------------------------------------------------
  // Load Data Utama
  // ---------------------------------------------------------------------------
  const loadData = async () => {
    // Sapuan temuan 5: ketiga sumber dimuat ulang sesudah
    // mutasi — daftar penyedia berhalaman dan ringkasan
    // agregat wajib cancel+invalidate agar bacaan
    // pra-mutasi yang terbang tidak dipakai ulang; daftar
    // pool egress pola yang sama (bacaan pra-edit pool
    // tidak boleh menetap sebagai definisi kini).
    await Promise.all([
      segarkanDaftarProvider(queryClient),
      segarkanRingkasanPool(queryClient),
      (async () => {
        const saringan = { queryKey: ['egressPools'] };
        await queryClient.cancelQueries(saringan);
        await queryClient.invalidateQueries(saringan);
      })(),
    ]);
  };

  // Review 6447791558: invalidasi query global dimulai segera
  // dan reload rincian berjalan PARALEL dengannya (Promise.all)
  // — reload tidak menunggu refetch invalidasi selesai.
  // Generasi hasil uji tetap dinaikkan pemanggil sebelum ini.
  const invalidasiDanMuatUlang = async (
    queryKey: string[],
    providerId: string,
    // Review ronde 2 temuan 4 (sapuan): penerima dicari
    // dengan identitas sesi saat operasi DIMULAI, bukan
    // sesi yang kebetulan aktif saat penyelesaian tiba —
    // penyelesaian operasi sesi lama tidak boleh
    // menyegarkan/menginvalidasi state sesi penerus lewat
    // penerima barunya. Tanpa penerima sesi asal, fallback
    // closure pemrakarsa + invalidasi query global di
    // bawah tetap berjalan.
    sesiAsal: string | null,
  ) => {
    // Review Blacksmith PR h-black01#1 ronde 1 temuan 4 +
    // ronde 2 temuan 3: mutasi pemetaan menyegarkan katalog
    // kanonis DAN pemetaan penyedia ini (cancel+invalidate
    // keduanya, lihat segarkanKatalogPemetaan); ringkasan
    // pool agregat pola yang sama (temuan 5, lihat
    // segarkanRingkasanPool). Temuan 2 (sapuan): rincian
    // dimuat ulang lewat penerima aktif halaman yang kini
    // tampil bila ada — penyelesaian hook instance lama
    // sesudah remount tidak menyegarkan state rincian
    // halaman baru lewat closure lamanya. Invalidasi
    // query-nya sendiri global.
    const penerima = penerimaRekonsiliasiAktif(sesiAsal, providerId);
    await Promise.all([
      queryKey[0] === 'katalogModel' && queryKey[1] === 'kanonik'
        ? segarkanKatalogPemetaan(queryClient, providerId)
        : queryKey[0] === 'providersPoolSummary'
          ? segarkanRingkasanPool(queryClient)
          : queryClient.invalidateQueries({ queryKey }),
      penerima
        ? penerima.muatUlangRincian(providerId)
        : loadProviderDetails(providerId),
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
    // B-1916: abaikan muat ulang provider yang bukan panel aktif
    // SEBELUM menaikkan nomor permintaan — menaikkannya akan
    // membatalkan muatan provider aktif yang sedang berjalan.
    if (providerAktifIdRef.current !== providerId) return;
    // Review 6451829319: reload ini pengamatan sesi terbaru —
    // galat kuota lama provider ini dibersihkan + epoch
    // reload-nya naik sebelum fetch apa pun, jadi penyelesaian
    // muat kuota pra-reload tidak menerbitkan galat basi di
    // tengah/sesudah reload. Muat ulang provider bukan panel
    // aktif di atas tidak menyentuh kuota provider mana pun.
    opsi.onReloadRincianDimulai(providerId);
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
      setProviderDetailsError(pesanGalatMentah(err));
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
      setOauthSessionsError(pesanGalatMentah(err));
    }
    if (providerDetailsReqRef.current === reqId) setProviderDetailsLoading(false);
  };

  // Toggle enable/disable provider (B-086): memakai rute toggle resmi
  // dengan `enabled` eksplisit (kontrak B-088 — klien wajib mengirim
  // nilai tujuan, bukan mengandalkan body kosong).
  const handleToggleProvider = async (prov: Provider) => {
    // B-1026 (pola B-984): pertahanan lapis kedua di belakang
    // Toggle kartu yang nonaktif — tidak ada PUT toggle kedua
    // atas provider yang sama selama PUT pertamanya berjalan.
    if (!togglingProvider.mulai(prov.id)) return;
    try {
      await api.providers.toggle(prov.id, !prov.enabled);
      toast.success(
        t(!prov.enabled ? 'penyedia.penyediaDiaktifkan' : 'penyedia.penyediaDinonaktifkan', { nama: prov.display_name || prov.name }),
        t('penyedia.statusPenyediaDiubah')
      );
      await loadData();
    } catch (err) {
      toast.error(
        t('penyedia.gagalUbahStatusPenyedia', { pesan: pesanGalatMentah(err) })
      );
      // Sapuan review 6447791558: toggle gagal bisa terapan di
      // server — muat ulang membaca status aktif sebenarnya.
      await loadData();
    } finally {
      togglingProvider.selesai(prov.id);
    }
  };

  const handleSyncModels = async (prov: Provider) => {
    // B-986: pertahanan lapis kedua di belakang tombol sinkronisasi
    // yang nonaktif — tidak ada sinkronisasi kedua atas provider
    // yang sama selama sinkronisasi pertamanya berjalan.
    if (!syncing.mulai(prov.id)) return;
    const sesiAsal = identitasSesiKini();
    try {
      const res = await api.providers.syncModels(prov.id);
      // Bahasa dibaca SESUDAH await: bahasa bisa diganti dari tab
      // lain selagi sinkron berjalan — judul t() dan isi pesan
      // wajib satu bahasa (temuan Blacksmith ronde 2 PR #167).
      const msg = pesanHasilSinkron(res, prov.display_name || prov.name, bahasaAktif());
      toast.success(msg, t('penyedia.modelDisinkronkan'));
      // CodeRabbit PR #282: jumlah model per kartu membaca query
      // kanonis katalog — sinkronisasi mengubah pemetaan aktif,
      // jadi cache itu wajib diinvalidasi, staleTime 0 saja tidak
      // memicu muat ulang sesudah mutasi. Review 6447791558:
      // invalidasi dimulai segera, reload rincian paralel.
      await invalidasiDanMuatUlang(['katalogModel', 'kanonik'], prov.id, sesiAsal);
      // Catatan FE-22 (PR-F1, ronde 1 Neon): daftar model global TIDAK
      // lagi dikonsumsi lewat TanStack Query — halaman APIKeys lama
      // dilebur ke Client pada konsolidasi 6 Des 2026 dan seluruh
      // konsumen kini memanggil api.models.listAll() ke state lokal
      // saat halaman terpasang, jadi tidak ada query ['models'] yang
      // perlu (atau bisa) diinvalidasi dari sini.
    } catch (err: unknown) {
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalTarikModel', { pesan: errMsg }));
      // Sapuan review 6447791558: sinkron gagal bisa terapan
      // sebagian di server — katalog + rincian dimuat ulang
      // membaca pemetaan sebenarnya.
      await invalidasiDanMuatUlang(['katalogModel', 'kanonik'], prov.id, sesiAsal);
    } finally {
      syncing.selesai(prov.id);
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
    const sesiAsal = identitasSesiKini();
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
      // Sapuan review 6444390123: penyelesaian hapus disampaikan
      // ke pemrakarsanya — bila operator sudah membuka provider
      // lain selagi DELETE berjalan, seleksi + laci provider itu
      // tidak boleh ikut tertutup/terkosongkan oleh hapus ini.
      // Review ronde 3 temuan 4: penerima halaman aktif
      // (terikat sesi asal) yang menerapkan penghapusan
      // itu — drawer hasil remount yang membuka kembali
      // penyedia ini ikut tertutup; tanpa penerima
      // (penyedia lain yang terpilih / drawer tertutup)
      // instance ini yang menerapkannya lokal. Drawer
      // tidak pernah ditutup hanya karena ID tidak
      // ditemukan di daftar (daftar bisa terpotong);
      // keberhasilan DELETE inilah bukti definitifnya.
      const penerima = penerimaRekonsiliasiAktif(sesiAsal, prov.id);
      if (penerima) penerima.penyediaDihapus(prov.id);
      else terapkanPenghapusanProvider(prov.id);
      await loadData();
    } catch (err) {
      toast.error(t('penyedia.gagalHapusPenyedia', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — hasil uji provider itu diinvalidasi dan daftar
      // + rincian dimuat ulang membaca keadaan sebenarnya.
      // Drawer tidak ditutup: penghapusan belum terkonfirmasi.
      opsi.onKonfigurasiProviderBerubah(prov.id);
      await Promise.all([
        loadData(),
        // Sapuan temuan 2: rincian halaman aktif hasil
        // remount yang disegarkan, bukan closure lama.
        penerimaRekonsiliasiAktif(sesiAsal, prov.id)
          ?.muatUlangRincian(prov.id) ?? loadProviderDetails(prov.id),
      ]);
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
    if (!togglingKey.mulai(cred.id)) return;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    try {
      await api.credentials.toggle(provId, cred.id, !cred.enabled);
      opsi.onKonfigurasiProviderBerubah(provId);
      toast.success(t(!cred.enabled ? 'penyedia.kunciDiaktifkan' : 'penyedia.kunciDinonaktifkan', { label: cred.label }), t('penyedia.statusKredensialDiubah'));
      // FE-22 (issue #49): toggle kredensial mengubah hitungan
      // ringkasan pool — loadProviderDetails hanya menyegarkan state
      // lokal drawer, jadi ['providersPoolSummary'] wajib diinvalidasi
      // eksplisit agar kartu pool tidak basi sampai staleTime lewat.
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } catch (err) {
      toast.error(t('penyedia.gagalUbahStatusKunci', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: toggle gagal bisa terapan di
      // server — generasi hasil uji + ringkasan + rincian
      // disegarkan membaca pool sebenarnya.
      opsi.onKonfigurasiProviderBerubah(provId);
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } finally {
      togglingKey.selesai(cred.id);
    }
  };

  const handleDeleteKey = async (cred: Credential) => {
    if (!selectedProvider) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteProvider.
    if (deletingCredentialIdRef.current !== null) return;
    deletingCredentialIdRef.current = cred.id;
    setDeletingCredentialId(cred.id);
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusKunciJudul', { label: cred.label }),
        message: t('penyedia.hapusKunciPesan'),
        confirmText: t('penyedia.yaHapus'),
        danger: true,
      });
      if (!confirmed) return;

      await api.credentials.delete(provId, cred.id);
      opsi.onKonfigurasiProviderBerubah(provId);
      toast.success(t('penyedia.kunciDihapusPesan', { label: cred.label }), t('penyedia.kredensialDihapus'));
      // FE-22 (issue #49): hapus kredensial mengubah hitungan
      // ringkasan pool — invalidasi ['providersPoolSummary'] eksplisit,
      // sama seperti toggle di atas.
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } catch (err) {
      toast.error(t('penyedia.gagalHapusKunci', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — invalidasi aman + reload pool sebenarnya.
      opsi.onKonfigurasiProviderBerubah(provId);
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } finally {
      deletingCredentialIdRef.current = null;
      setDeletingCredentialId(null);
    }
  };

  const handleDeleteModel = async (modelMapping: ProviderModel) => {
    if (!selectedProvider) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteProvider.
    if (deletingModelIdRef.current !== null) return;
    deletingModelIdRef.current = modelMapping.id;
    setDeletingModelId(modelMapping.id);
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusModelJudul', { nama: modelMapping.upstream_model_name }),
        message: t('penyedia.hapusModelPesan', { nama: selectedProvider.display_name || selectedProvider.name }),
        confirmText: t('penyedia.yaHapus'),
        danger: true,
      });
      if (!confirmed) return;

      await api.providers.deleteModel(provId, modelMapping.id);
      opsi.onModelDihapus(provId, modelMapping.id);
      // Sapuan ronde 3 temuan 4: drawer harga pemetaan
      // ini (pintu katalog / tab Model hasil remount)
      // tidak boleh bertahan sesudah DELETE terkonfirmasi
      // — umumkan ke registry entitas terhapus.
      umumkanEntitasTerhapus('pemetaanModel', modelMapping.id, sesiAsal);
      toast.success(t('penyedia.modelDicopotPesan', { nama: modelMapping.upstream_model_name }), t('penyedia.modelDicopot'));
      // CodeRabbit PR #282: hapus pemetaan mengubah jumlah model
      // kartu — invalidasi query kanonis katalog seperti sinkron,
      // reload rincian paralel dengannya (review 6447791558).
      await invalidasiDanMuatUlang(['katalogModel', 'kanonik'], provId, sesiAsal);
    } catch (err) {
      toast.error(t('penyedia.gagalHapusModel', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — hasil uji model itu + katalog + rincian
      // disegarkan membaca pemetaan sebenarnya.
      opsi.onModelDihapus(provId, modelMapping.id);
      await invalidasiDanMuatUlang(['katalogModel', 'kanonik'], provId, sesiAsal);
    } finally {
      deletingModelIdRef.current = null;
      setDeletingModelId(null);
    }
  };

  return {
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
    togglingProviderIds: togglingProvider.ids,
    syncingIds: syncing.ids,
    togglingKeyIds: togglingKey.ids,
    deletingProviderId,
    deletingCredentialId,
    deletingModelId,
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
  };
}
