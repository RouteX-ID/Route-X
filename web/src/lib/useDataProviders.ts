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
import {
  catatDependensiPoolPenyedia,
  catatSidikDefinisiPool,
  urutanDependensiBerikutnya,
  catatBaselineEntitasPool,
  hapusBaselineEntitasPool,
} from './kesehatanPenyedia';
import { penerimaRekonsiliasiAktif } from './penerimaRekonsiliasiPenyedia';
import {
  daftarPoolTerakhirDiterima,
  tangkapPermintaanPool,
  terimaDaftarPool,
  urutanDaftarPoolTerakhirDiterima,
} from './daftarPool';
import { rekonsiliasiPoolHilang } from './rekonsiliasiPool';
import { umumkanMutasiPemetaanKePerutean } from './penerimaMutasiHalaman';
import {
  umumkanInvalidasiHasilUji,
  umumkanInvalidasiHasilUjiModel,
} from './penerimaKonfigurasiPenyedia';
import {
  umumkanEntitasTerhapus,
  urutanHapusKini,
  urutanHapusTerakhir,
  useEntitasTerhapus,
} from './entitasTerhapus';
import {
  kunciPendingOperasi,
  pendingOperasiBerjalan,
  sinkronModelTerjaga,
  turunkanIdsPendingOperasi,
  usePendingOperasiModul,
} from './pendingOperasiModul';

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
  idTerhapus?: string,
): Promise<void> {
  const saringan = { queryKey: ['providersPoolSummary'] };
  await client.cancelQueries(saringan);
  // Sapuan review Blacksmith PR h-black01#1 ronde 4
  // temuan 1: pola yang sama pada ringkasan pool —
  // entitas yang DELETE-nya terkonfirmasi sukses
  // (penyedia: entri ringkasannya; kredensial/sesi
  // OAuth: barisnya di dalam entri penyedia) dibuang
  // dari cache sesudah cancel dan sebelum invalidate,
  // agar hitungan kartu tidak mengklaim entitas yang
  // sudah hilang selama GET konfirmasi tertahan/gagal.
  // Hanya ID dari cabang DELETE sukses yang diteruskan.
  if (idTerhapus) {
    type Ringkasan = Record<
      string,
      {
        credentials: Credential[];
        oauthSessions: OAuthSession[];
        gagalMuat?: boolean;
      }
    >;
    for (const [kunci, lama] of client.getQueriesData<Ringkasan>(
      saringan,
    )) {
      if (!lama) continue;
      const berikut: Ringkasan = {};
      for (const [providerId, entri] of Object.entries(lama)) {
        if (providerId === idTerhapus) continue;
        berikut[providerId] = {
          ...entri,
          credentials: entri.credentials.filter(
            (k) => k.id !== idTerhapus,
          ),
          oauthSessions: entri.oauthSessions.filter(
            (s) => s.id !== idTerhapus,
          ),
        };
      }
      client.setQueryData<Ringkasan>(kunci, berikut);
    }
  }
  await client.invalidateQueries(saringan);
}

// Ronde 13 temuan 3: assignment akun ke pool yang
// DELETE-nya terkonfirmasi dilepas ke jalur bawaan
// (null) — server sudah men-null-kan assignment itu,
// state rincian yang tampil tidak boleh terus
// menampilkan/membandingkan ID pool yang hilang.
const lepaskanPool = <T extends { egress_pool_id?: string | null }>(
  items: T[],
  poolId: string,
): T[] =>
  items.some((item) => item.egress_pool_id === poolId)
    ? items.map((item) =>
        item.egress_pool_id === poolId
          ? { ...item, egress_pool_id: null }
          : item,
      )
    : items;

// GET rincian pra-DELETE yang selesai sesudah DELETE:
// assignment pool yang terhapus sesudah batas urutan
// muatan dimulai dilepas sebelum diterapkan.
const lepaskanPoolTerhapusSesudah = <
  T extends { egress_pool_id?: string | null },
>(
  items: T[],
  batasUrutanHapus: number,
  sesiAsal: string | null,
): T[] =>
  items.map((item) =>
    item.egress_pool_id &&
    urutanHapusTerakhir('poolEgress', item.egress_pool_id, sesiAsal) >
      batasUrutanHapus
      ? { ...item, egress_pool_id: null }
      : item,
  );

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
  const providersVersiBaris = provsData?.versiBaris ?? {};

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
      // Ronde 20 temuan 8: satu pembaca daftar pool
      // bersama halaman Egress — urutan diambil saat GET
      // dimulai, hasil basi (bacaan lebih baru sudah
      // diterima) tidak menimpa cache/registri.
      const token = tangkapPermintaanPool();
      const sesiAwalPool = identitasSesiKini();
      const res = await api.egress.list();
      const items = res.items || [];
      const penerimaan = terimaDaftarPool(token, items);
      if (penerimaan.sesiBerubah) {
        // Ronde 21 temuan 1: lempar agar retry queryFn
        // berjalan di sesi baru; items sesi lama tidak
        // mengisi cache sesi baru.
        throw new Error('sesi-berubah');
      }
      if (penerimaan.diterima) {
        void rekonsiliasiPoolHilang(
          queryClient,
          sesiAwalPool,
          token.generasi,
          penerimaan.hilangIds,
          new Set(items.map((x) => x.id)),
          token.urutan,
        );
        return items;
      }
      return daftarPoolTerakhirDiterima()?.items ?? items;
    },
  });
  const egressPools: EgressPool[] = poolsData ?? [];
  useEffect(() => {
    if (
      poolsData &&
      !isPoolsError &&
      daftarPoolTerakhirDiterima() !== null
    ) {
      catatSidikDefinisiPool(
        identitasSesiKini(),
        poolsData,
        true,
        urutanDaftarPoolTerakhirDiterima(),
      );
    }
  }, [poolsData, isPoolsError, poolsDataUpdatedAt]);

  // Ringkasan Pool Terpadu (Kredensial & Sesi OAuth untuk setiap Provider).
  // Kegagalan memuat salah satu sumber TIDAK lagi ditelan menjadi daftar
  // kosong (audit3 B-075): entri ditandai `gagalMuat` dan ProviderCard
  // menampilkan penanda gagal-muat, bukan "Belum ada kredensial".
  const { data: poolsSummary = {}, isLoading: ringkasanMemuat } = useQuery({
    queryKey: ['providersPoolSummary', providers.map((p) => p.id).join(',')],
    enabled: providers.length > 0,
    queryFn: async ({ signal }) => {
      const sesiAwalRingkasan = identitasSesiKini();
      const summaryMap: Record<
        string,
        { credentials: Credential[]; oauthSessions: OAuthSession[]; gagalMuat?: boolean }
      > = {};

      await Promise.all(
        providers.map(async (p) => {
          let gagalKredensial = false;
          let gagalOAuth = false;
          // Ronde 20 temuan 6: nomor tiap sumber
          // dialokasikan tepat sebelum GET-nya dimulai.
          const urutanCred = urutanDependensiBerikutnya(
            sesiAwalRingkasan,
            p.id,
          );
          const janjiCred = api.credentials.list(p.id).catch(() => {
            gagalKredensial = true;
            return { items: [] as Credential[] };
          });
          const urutanOAuth = urutanDependensiBerikutnya(
            sesiAwalRingkasan,
            p.id,
          );
          const janjiOAuth = api.providers
            .listOAuthSessions(p.id)
            .catch(() => {
              gagalOAuth = true;
              return { items: [] as OAuthSession[] };
            });
          const [credsRes, oauthRes] = await Promise.all([
            janjiCred,
            janjiOAuth,
          ]);
          const credentials = credsRes.items || [];
          const oauthSessions = oauthRes.items || [];
          summaryMap[p.id] = {
            credentials,
            oauthSessions,
            ...(gagalKredensial || gagalOAuth ? { gagalMuat: true } : {}),
          };
          // Ronde 17 temuan 6: dependensi pool override
          // dicatat dari ringkasan kartu, tanpa menunggu
          // drawer dibuka. Sumber gagal = parsial: daftar
          // kosongnya tidak menghapus dependensi lama.
          if (
            identitasSesiKini() === sesiAwalRingkasan &&
            !signal.aborted
          ) {
            catatDependensiPoolPenyedia(
              sesiAwalRingkasan,
              p.id,
              [
                p.egress_pool_id,
                ...(gagalKredensial
                  ? []
                  : credentials.map((c) => c.egress_pool_id)),
                ...(gagalOAuth
                  ? []
                  : oauthSessions.map((sesi) => sesi.egress_pool_id)),
              ],
              {
                parsial: gagalKredensial || gagalOAuth,
                urutanPerSumber: {
                  ...(gagalKredensial ? {} : { 'cred:': urutanCred }),
                  ...(gagalOAuth ? {} : { 'oauth:': urutanOAuth }),
                },
                awalanLengkap: [
                  ...(gagalKredensial ? [] : ['cred:']),
                  ...(gagalOAuth ? [] : ['oauth:']),
                ],
                pemetaanEntitas: {
                  ...(gagalKredensial
                    ? {}
                    : Object.fromEntries(
                        credentials.map((c) => [
                          `cred:${c.id}`,
                          `${c.egress_pool_id ?? ''}|${c.enabled ? 1 : 0}`,
                        ]),
                      )),
                  ...(gagalOAuth
                    ? {}
                    : Object.fromEntries(
                        oauthSessions.map((sesi) => [
                          `oauth:${sesi.id}`,
                          `${sesi.egress_pool_id ?? ''}|${sesi.enabled ? 1 : 0}|${sesi.credential_id ?? ''}`,
                        ]),
                      )),
                },
              },
            );
          }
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
  // Ronde 12 temuan 8: instance lama yang unmount (remount
  // key sesi) membatalkan muatan rinciannya — penyelesaian
  // promise tahap pertama tidak memulai GET OAuth lanjutan
  // milik sesi lama sesudah pergantian sesi.
  useEffect(
    () => () => {
      providerDetailsReqRef.current += 1;
      providerAktifIdRef.current = null;
    },
    [],
  );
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
  const [urutanRincianCred, setUrutanRincianCred] = useState(0);
  const [urutanRincianOAuth, setUrutanRincianOAuth] = useState(0);
  const [oauthRincianSiap, setOauthRincianSiap] = useState(false);
  // Ronde 13 temuan 3: DELETE Pool Egress terkonfirmasi
  // memperbarui assignment akun yang SEDANG tampil di
  // rincian ini (kredensial standar + sesi OAuth +
  // assignment penyedia terpilih), lalu memuat ulang
  // rincian panel aktif membaca keadaan server.
  // Pilihan draf inline/wisaya tidak disentuh (yatim
  // tertahan, ronde 12).
  useEntitasTerhapus('poolEgress', (poolId) => {
    setCredentials((prev) => lepaskanPool(prev, poolId));
    setOauthSessions((prev) => lepaskanPool(prev, poolId));
    setSelectedProvider((prev) =>
      prev && prev.egress_pool_id === poolId
        ? { ...prev, egress_pool_id: undefined }
        : prev,
    );
    const aktif = providerAktifIdRef.current;
    // Ronde 21 temuan 5: pengumuman pool hilang yang
    // tidak direferensikan rincian aktif tidak memuat
    // ulang rincian (label rotasi tertopeng palsu).
    const terkait =
      selectedProvider?.egress_pool_id === poolId ||
      credentials.some((c) => c.egress_pool_id === poolId) ||
      oauthSessions.some((sesi) => sesi.egress_pool_id === poolId);
    if (aktif && terkait) void loadProviderDetails(aktif);
  });

  // Status Aksi toggle/sync/hapus (probe/uji model/preset proxy tetap di halaman)
  const togglingProvider = usePendingPerId('togglePenyedia');
  // Sapuan review Blacksmith PR h-black01#1 ronde 4
  // temuan 4: sinkron model memanggil upstream — pending
  // per instance hilang saat remount dan sinkron kedua
  // atas penyedia yang sama lolos. Registry modul
  // terikat sesi asal; syncingIds diturunkan untuk sesi
  // kini agar kontrak ModelsTab tidak berubah.
  const syncing = usePendingOperasiModul();
  const syncingIds = turunkanIdsPendingOperasi(
    syncing.kunci,
    'sinkronModel',
    identitasSesiKini(),
  );
  // Review Blacksmith PR h-black01#1 ronde 5 temuan 6:
  // ID entitas yang DELETE-nya berjalan diturunkan dari
  // registry pending modul (terikat sesi asal) — ref/state
  // instance di bawah hilang saat remount, registry tidak.
  // Ref lokal tetap penjaga konfirmasi tunggal instance
  // ini; Set turunan ini yang menonaktifkan tombol +
  // menjaga handler instance hasil remount/pindah tab.
  const deletingProviderIds = turunkanIdsPendingOperasi(
    syncing.kunci,
    'hapusPenyedia',
    identitasSesiKini(),
  );
  const deletingCredentialIds = selectedProvider
    ? turunkanIdsPendingOperasi(
        syncing.kunci,
        'hapusKredensial',
        identitasSesiKini(),
        selectedProvider.id,
      )
    : new Set<string>();
  const deletingModelIds = selectedProvider
    ? turunkanIdsPendingOperasi(
        syncing.kunci,
        'hapusPemetaan',
        identitasSesiKini(),
        selectedProvider.id,
      )
    : new Set<string>();
  const penyediaSedangDihapus = (providerId: string) =>
    deletingProviderIdRef.current === providerId ||
    pendingOperasiBerjalan(
      kunciPendingOperasi('hapusPenyedia', identitasSesiKini(), providerId),
    );
  // B-984: kredensial yang sedang ditoggle (PUT berjalan) —
  // diteruskan ke CredentialsTab sebagai togglingKeyIds.
  const togglingKey = usePendingPerId('toggleKredensial');
  // B-1072 (Putaran #20 K-02): provider / kredensial / model
  // yang sedang dihapus — pola B-1050: ref sinkron menahan klik
  // kedua bahkan sebelum render ulang; state-nya menonaktifkan
  // tombol Hapus di tab pemiliknya (diteruskan sebagai prop).
  const deletingProviderIdRef = useRef<string | null>(null);
  const deletingCredentialIdRef = useRef<string | null>(null);
  const deletingModelIdRef = useRef<string | null>(null);

  // ---------------------------------------------------------------------------
  // Load Data Utama
  // ---------------------------------------------------------------------------
  const loadData = async (idProviderTerhapus?: string) => {
    // Sapuan temuan 5: ketiga sumber dimuat ulang sesudah
    // mutasi — daftar penyedia berhalaman dan ringkasan
    // agregat wajib cancel+invalidate agar bacaan
    // pra-mutasi yang terbang tidak dipakai ulang; daftar
    // pool egress pola yang sama (bacaan pra-edit pool
    // tidak boleh menetap sebagai definisi kini).
    // Ronde 4 temuan 1: ID penyedia yang DELETE-nya
    // terkonfirmasi sukses dibuang dari cache daftar +
    // ringkasan sebelum GET konfirmasi (lihat
    // segarkanDaftarProvider/segarkanRingkasanPool).
    await Promise.all([
      segarkanDaftarProvider(queryClient, idProviderTerhapus),
      segarkanRingkasanPool(queryClient, idProviderTerhapus),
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
    // Ronde 4 temuan 1: ID entitas yang DELETE-nya
    // terkonfirmasi sukses (pemetaan model/kredensial)
    // dibuang dari cache katalog/ringkasan sebelum GET
    // konfirmasi; cabang galat tidak meneruskannya.
    idTerhapus?: string,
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
    // Ronde 10 temuan 5: penyelesaian sesi lama tidak
    // menginvalidasi query bersama / rincian sesi
    // pengganti lewat fallback closure lama.
    if (identitasSesiKini() !== sesiAsal) return;
    const penerima = penerimaRekonsiliasiAktif(sesiAsal, providerId);
    // Ronde 13 temuan 4: rekonsiliasi pemetaan yang
    // sama menyegarkan Perutean terbuka.
    if (queryKey[0] === 'katalogModel' && queryKey[1] === 'kanonik') {
      umumkanMutasiPemetaanKePerutean(sesiAsal);
    }
    await Promise.all([
      queryKey[0] === 'katalogModel' && queryKey[1] === 'kanonik'
        ? segarkanKatalogPemetaan(queryClient, providerId, idTerhapus)
        : queryKey[0] === 'providersPoolSummary'
          ? segarkanRingkasanPool(queryClient, idTerhapus)
          : queryClient.invalidateQueries({ queryKey }),
      penerima
        ? penerima.muatUlangRincian(providerId)
        : loadProviderDetails(providerId),
    ]);
  };

  // Ronde 8 temuan 6 (sapuan): invalidasi hasil uji
  // penyelesaian hook instance lama menjangkau halaman
  // aktif sesi asal lewat penerima, bukan hanya callback
  // instance pemrakarsa — bukti uji di drawer hasil
  // remount ikut gugur.
  const invalidasiKonfigurasiAktif = (
    providerId: string,
    sesiAsal: string | null,
  ) => {
    // Sapuan ronde 10 temuan 3/5: halaman aktif sesi
    // asal (tanpa syarat drawer); callback instance
    // ini hanya bila sesi kini masih sesi asal —
    // instance yang sama sesudah A->B langsung tidak
    // menginvalidasi hasil uji sesi pengganti.
    if (identitasSesiKini() === sesiAsal) {
      opsi.onKonfigurasiProviderBerubah(providerId);
    }
    umumkanInvalidasiHasilUji(sesiAsal, providerId);
  };
  const invalidasiModelAktif = (
    providerId: string,
    modelId: string,
    sesiAsal: string | null,
  ) => {
    if (identitasSesiKini() === sesiAsal) {
      opsi.onModelDihapus(providerId, modelId);
    }
    umumkanInvalidasiHasilUjiModel(sesiAsal, providerId, modelId);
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
    // Ronde 20 temuan 6: nomor kredensial dialokasikan
    // tepat sebelum GET kredensial; nomor OAuth nanti,
    // tepat sebelum GET OAuth-nya sendiri.
    setUrutanRincianCred(
      urutanDependensiBerikutnya(identitasSesiKini(), providerId),
    );
    setOauthRincianSiap(false);
    // Ronde 12 temuan 8: kepemilikan muatan = nomor
    // permintaan + sesi asal; tahap OAuth, penerapan
    // hasil/galat, dan pelepasan indikator hanya berjalan
    // bila keduanya masih milik instance+sesi ini.
    const sesiAsalRincian = identitasSesiKini();
    const batasHapusRincian = urutanHapusKini();
    const masihMilikRincian = () =>
      providerDetailsReqRef.current === reqId &&
      identitasSesiKini() === sesiAsalRincian;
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
      if (!masihMilikRincian()) return;
      setCredentials(
        lepaskanPoolTerhapusSesudah(
          credsRes.items || [],
          batasHapusRincian,
          sesiAsalRincian,
        ),
      );
      setModels(modsRes.items || []);
      setDetailsProviderId(providerId);
    } catch (err) {
      if (!masihMilikRincian()) return;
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
    if (!masihMilikRincian()) return;
    setUrutanRincianOAuth(
      urutanDependensiBerikutnya(identitasSesiKini(), providerId),
    );
    try {
      const oauthRes = await api.providers.listOAuthSessions(providerId);
      if (!masihMilikRincian()) return;
      setOauthRincianSiap(true);
      setOauthSessions(
        lepaskanPoolTerhapusSesudah(
          oauthRes.items || [],
          batasHapusRincian,
          sesiAsalRincian,
        ),
      );
    } catch (err) {
      if (!masihMilikRincian()) return;
      setOauthSessions([]);
      setOauthRincianSiap(true);
      setOauthSessionsError(pesanGalatMentah(err));
    }
    if (masihMilikRincian()) setProviderDetailsLoading(false);
  };

  // Toggle enable/disable provider (B-086): memakai rute toggle resmi
  // dengan `enabled` eksplisit (kontrak B-088 — klien wajib mengirim
  // nilai tujuan, bukan mengandalkan body kosong).
  const handleToggleProvider = async (prov: Provider) => {
    // Sapuan ronde 4 temuan 3: toggle atas penyedia yang
    // DELETE-nya sedang berjalan instance ini tidak
    // diterbitkan — PUT-nya berlomba dengan DELETE.
    if (penyediaSedangDihapus(prov.id)) return;
    // B-1026 (pola B-984): pertahanan lapis kedua di belakang
    // Toggle kartu yang nonaktif — tidak ada PUT toggle kedua
    // atas provider yang sama selama PUT pertamanya berjalan.
    if (!togglingProvider.mulai(prov.id)) return;
    const sesiAsalToggle = identitasSesiKini();
    try {
      await api.providers.toggle(prov.id, !prov.enabled);
      if (identitasSesiKini() !== sesiAsalToggle) return;
      toast.success(
        t(!prov.enabled ? 'penyedia.penyediaDiaktifkan' : 'penyedia.penyediaDinonaktifkan', { nama: prov.display_name || prov.name }),
        t('penyedia.statusPenyediaDiubah')
      );
      await loadData();
    } catch (err) {
      if (identitasSesiKini() !== sesiAsalToggle) return;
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
    // Sapuan ronde 4 temuan 3: sinkron atas penyedia yang
    // DELETE-nya sedang berjalan tidak diterbitkan.
    if (penyediaSedangDihapus(prov.id)) return;
    const sesiAsal = identitasSesiKini();
    try {
      // B-986 + ronde 5 temuan 7: helper sinkron terjaga
      // bersama jalur manual + otomatis wisaya — tidak ada
      // discovery kedua atas provider yang sama selama
      // sinkronisasi pertamanya berjalan, termasuk dari
      // instance hasil remount (registry modul). Null =
      // sinkron lain sedang berjalan; tombol manualnya
      // memang nonaktif selama itu, jadi diam saja.
      const res = await sinkronModelTerjaga(prov.id, sesiAsal, () =>
        api.providers.syncModels(prov.id),
      );
      if (res === null) return;
      // Sapuan ronde 6 temuan 5: hasil sinkron sesi lama
      // tidak diumumkan/direkonsiliasi ke sesi pengganti.
      if (identitasSesiKini() !== sesiAsal) return;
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
      if (identitasSesiKini() !== sesiAsal) return;
      const errMsg = pesanGalatMentah(err);
      toast.error(t('penyedia.gagalTarikModel', { pesan: errMsg }));
      // Sapuan review 6447791558: sinkron gagal bisa terapan
      // sebagian di server — katalog + rincian dimuat ulang
      // membaca pemetaan sebenarnya.
      await invalidasiDanMuatUlang(['katalogModel', 'kanonik'], prov.id, sesiAsal);
    }
  };

  const handleDeleteProvider = async (prov: Provider) => {
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — hapus kedua selagi konfirmasi/
    // DELETE pertama berjalan tidak membuka konfirmasi tandingan
    // dan tidak menerbitkan DELETE kedua.
    if (deletingProviderIdRef.current !== null) return;
    const sesiAsal = identitasSesiKini();
    // Ronde 5 temuan 6: kunci registry sebelum konfirmasi;
    // batal/gagal melepasnya di finally.
    const kunciHapus = kunciPendingOperasi(
      'hapusPenyedia',
      sesiAsal,
      prov.id,
    );
    if (!syncing.mulai(kunciHapus)) return;
    deletingProviderIdRef.current = prov.id;
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusPenyediaJudul', { nama: prov.display_name || prov.name }),
        message: t('penyedia.hapusPenyediaPesan'),
        confirmText: t('penyedia.hapusPermanenKonfirmasi'),
        danger: true,
      });
      // Ronde 10 temuan 4: konfirmasi terikat sesi
      // pembuka dialog; kunci asal lepas di finally.
      if (!confirmed || identitasSesiKini() !== sesiAsal) return;

      await api.providers.delete(prov.id);
      if (identitasSesiKini() === sesiAsal) {
        toast.success(t('penyedia.penyediaDihapusPesan', { nama: prov.display_name || prov.name }), t('penyedia.penyediaDihapus'));
      }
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
      else if (identitasSesiKini() === sesiAsal) {
        terapkanPenghapusanProvider(prov.id);
      }
      // Ronde 4 temuan 2: umumkan penghapusan penyedia
      // terkonfirmasi ini — cascade-nya menghapus
      // pemetaan penyedia ini, jadi drawer harga
      // pemetaannya di katalog + modal anak yang menunjuk
      // penyedia ini ikut tertutup di halaman mana pun
      // yang kini tampil, bukan hanya drawer induk.
      umumkanEntitasTerhapus('penyedia', prov.id, sesiAsal);
      // Ronde 4 temuan 1: kartu penyedia ini dibuang
      // dari cache daftar + ringkasan + pemetaan katalog
      // sebelum GET konfirmasi selesai/gagal.
      if (identitasSesiKini() === sesiAsal) {
        await Promise.all([
          loadData(prov.id),
          segarkanKatalogPemetaan(queryClient, prov.id, undefined, true),
        ]);
      }
    } catch (err) {
      if (identitasSesiKini() !== sesiAsal) return;
      toast.error(t('penyedia.gagalHapusPenyedia', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — hasil uji provider itu diinvalidasi dan daftar
      // + rincian dimuat ulang membaca keadaan sebenarnya.
      // Drawer tidak ditutup: penghapusan belum terkonfirmasi.
      invalidasiKonfigurasiAktif(prov.id, sesiAsal);
      await Promise.all([
        loadData(),
        // Sapuan temuan 2: rincian halaman aktif hasil
        // remount yang disegarkan, bukan closure lama.
        penerimaRekonsiliasiAktif(sesiAsal, prov.id)
          ?.muatUlangRincian(prov.id) ?? loadProviderDetails(prov.id),
      ]);
    } finally {
      deletingProviderIdRef.current = null;
      syncing.selesai(kunciHapus);
    }
  };

  // ---------------------------------------------------------------------------
  // Handlers: Kunci API
  // ---------------------------------------------------------------------------

  const handleToggleKey = async (cred: Credential) => {
    if (!selectedProvider) return;
    // Sapuan ronde 4 temuan 3: toggle kredensial yang
    // DELETE-nya (atau DELETE penyedia induknya) sedang
    // berjalan tidak diterbitkan.
    if (
      deletingCredentialIdRef.current === cred.id ||
      pendingOperasiBerjalan(
        kunciPendingOperasi(
          'hapusKredensial',
          identitasSesiKini(),
          selectedProvider.id,
          cred.id,
        ),
      ) ||
      penyediaSedangDihapus(selectedProvider.id)
    ) {
      return;
    }
    // B-984: pertahanan lapis kedua di belakang tombol kartu yang
    // nonaktif — tidak ada PUT toggle kedua atas kredensial yang
    // sama selama PUT pertamanya berjalan.
    if (!togglingKey.mulai(cred.id)) return;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    try {
      // Ronde 20 temuan 7: baseline dari DTO hasil
      // toggle, bukan objek sebelum mutasi.
      const hasilToggle = await api.credentials.toggle(
        provId,
        cred.id,
        !cred.enabled,
      );
      catatBaselineEntitasPool(
        sesiAsal,
        provId,
        `cred:${cred.id}`,
        `${hasilToggle.egress_pool_id ?? ''}|${hasilToggle.enabled ? 1 : 0}`,
      );
      invalidasiKonfigurasiAktif(provId, sesiAsal);
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(t(!cred.enabled ? 'penyedia.kunciDiaktifkan' : 'penyedia.kunciDinonaktifkan', { label: cred.label }), t('penyedia.statusKredensialDiubah'));
      // FE-22 (issue #49): toggle kredensial mengubah hitungan
      // ringkasan pool — loadProviderDetails hanya menyegarkan state
      // lokal drawer, jadi ['providersPoolSummary'] wajib diinvalidasi
      // eksplisit agar kartu pool tidak basi sampai staleTime lewat.
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } catch (err) {
      if (identitasSesiKini() !== sesiAsal) return;
      toast.error(t('penyedia.gagalUbahStatusKunci', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: toggle gagal bisa terapan di
      // server — generasi hasil uji + ringkasan + rincian
      // disegarkan membaca pool sebenarnya.
      invalidasiKonfigurasiAktif(provId, sesiAsal);
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } finally {
      togglingKey.selesai(cred.id);
    }
  };

  const handleDeleteKey = async (cred: Credential) => {
    if (!selectedProvider) return;
    if (penyediaSedangDihapus(selectedProvider.id)) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteProvider.
    if (deletingCredentialIdRef.current !== null) return;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    const kunciHapus = kunciPendingOperasi(
      'hapusKredensial',
      sesiAsal,
      provId,
      cred.id,
    );
    if (!syncing.mulai(kunciHapus)) return;
    deletingCredentialIdRef.current = cred.id;
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusKunciJudul', { label: cred.label }),
        message: t('penyedia.hapusKunciPesan'),
        confirmText: t('penyedia.yaHapus'),
        danger: true,
      });
      // Ronde 10 temuan 4: konfirmasi terikat sesi
      // pembuka dialog; kunci asal lepas di finally.
      if (!confirmed || identitasSesiKini() !== sesiAsal) return;

      await api.credentials.delete(provId, cred.id);
      // Ronde 7 temuan 5: versi penghapusan
      // terkonfirmasi membatalkan antrean PUT egress
      // kredensial ini yang dispatch sesudah DELETE
      // selesai.
      umumkanEntitasTerhapus('kredensial', cred.id, sesiAsal);
      hapusBaselineEntitasPool(sesiAsal, provId, `cred:${cred.id}`);
      invalidasiKonfigurasiAktif(provId, sesiAsal);
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(t('penyedia.kunciDihapusPesan', { label: cred.label }), t('penyedia.kredensialDihapus'));
      // FE-22 (issue #49): hapus kredensial mengubah hitungan
      // ringkasan pool — invalidasi ['providersPoolSummary'] eksplisit,
      // sama seperti toggle di atas. Ronde 4 temuan 1:
      // kredensial terhapus dibuang dari cache ringkasan
      // sebelum GET konfirmasi.
      await invalidasiDanMuatUlang(
        ['providersPoolSummary'],
        provId,
        sesiAsal,
        cred.id,
      );
    } catch (err) {
      if (identitasSesiKini() !== sesiAsal) return;
      toast.error(t('penyedia.gagalHapusKunci', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — invalidasi aman + reload pool sebenarnya.
      invalidasiKonfigurasiAktif(provId, sesiAsal);
      await invalidasiDanMuatUlang(['providersPoolSummary'], provId, sesiAsal);
    } finally {
      deletingCredentialIdRef.current = null;
      syncing.selesai(kunciHapus);
    }
  };

  const handleDeleteModel = async (modelMapping: ProviderModel) => {
    if (!selectedProvider) return;
    if (penyediaSedangDihapus(selectedProvider.id)) return;
    // B-1072 (Putaran #20 K-02): lapis 1 dipasang SEBELUM
    // konfirmasi, pola B-1050 — lihat handleDeleteProvider.
    if (deletingModelIdRef.current !== null) return;
    const provId = selectedProvider.id;
    const sesiAsal = identitasSesiKini();
    // Ronde 5 temuan 6: kunci registry sebelum konfirmasi
    // — uji inferensi/harga/edit pemetaan ini terkunci di
    // instance hasil remount; batal/gagal melepasnya.
    const kunciHapus = kunciPendingOperasi(
      'hapusPemetaan',
      sesiAsal,
      provId,
      modelMapping.id,
    );
    if (!syncing.mulai(kunciHapus)) return;
    deletingModelIdRef.current = modelMapping.id;
    try {
      const confirmed = await confirmModal({
        title: t('penyedia.hapusModelJudul', { nama: modelMapping.upstream_model_name }),
        message: t('penyedia.hapusModelPesan', { nama: selectedProvider.display_name || selectedProvider.name }),
        confirmText: t('penyedia.yaHapus'),
        danger: true,
      });
      // Ronde 10 temuan 4: konfirmasi terikat sesi
      // pembuka dialog; kunci asal lepas di finally.
      if (!confirmed || identitasSesiKini() !== sesiAsal) return;

      await api.providers.deleteModel(provId, modelMapping.id);
      invalidasiModelAktif(provId, modelMapping.id, sesiAsal);
      // Sapuan ronde 3 temuan 4: drawer harga pemetaan
      // ini (pintu katalog / tab Model hasil remount)
      // tidak boleh bertahan sesudah DELETE terkonfirmasi
      // — umumkan ke registry entitas terhapus.
      umumkanEntitasTerhapus('pemetaanModel', modelMapping.id, sesiAsal);
      if (identitasSesiKini() !== sesiAsal) return;
      toast.success(t('penyedia.modelDicopotPesan', { nama: modelMapping.upstream_model_name }), t('penyedia.modelDicopot'));
      // CodeRabbit PR #282: hapus pemetaan mengubah jumlah model
      // kartu — invalidasi query kanonis katalog seperti sinkron,
      // reload rincian paralel dengannya (review 6447791558).
      // Ronde 4 temuan 1: pemetaan terhapus dibuang dari
      // cache katalog sebelum GET konfirmasi.
      await invalidasiDanMuatUlang(
        ['katalogModel', 'kanonik'],
        provId,
        sesiAsal,
        modelMapping.id,
      );
    } catch (err) {
      if (identitasSesiKini() !== sesiAsal) return;
      toast.error(t('penyedia.gagalHapusModel', { pesan: pesanGalatMentah(err) }));
      // Sapuan review 6447791558: DELETE gagal bisa terapan di
      // server — hasil uji model itu + katalog + rincian
      // disegarkan membaca pemetaan sebenarnya.
      invalidasiModelAktif(provId, modelMapping.id, sesiAsal);
      await invalidasiDanMuatUlang(['katalogModel', 'kanonik'], provId, sesiAsal);
    } finally {
      deletingModelIdRef.current = null;
      syncing.selesai(kunciHapus);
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
    togglingProviderIds: togglingProvider.ids,
    syncingIds,
    togglingKeyIds: togglingKey.ids,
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
  };
}
