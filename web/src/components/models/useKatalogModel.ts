import { useMemo } from 'react';
import {
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Model, Price, Provider, ProviderModel } from '../../types';
import { pesanGalatMentah } from '../../utils/error';
import { muatDaftarProvider } from '../../lib/daftarProvider';
import {
  buatAntrean,
  keadaanHargaDariRiwayat,
  susunBaris,
  type BarisKatalog,
  type KeadaanHarga,
} from './katalogModel';

// Refaktor UI/UX Des 2026: sumber data katalog Model & Harga.
// Empat sumber, masing-masing dengan keadaannya sendiri (pola B-449
// RoutingRules — kegagalan satu sumber tidak boleh dibaca sebagai
// daftar kosong sumber lain):
//   1. ['providers']               — kunci & bentuk data SAMA dengan
//      useDataProviders (Penyedia), jadi cache dipakai bersama.
//   2. ['katalogModel','pemetaan'] — pemetaan per penyedia; kegagalan
//      dicatat PER penyedia, baris penyedia lain tetap tampil.
//   3. ['katalogModel','kanonik']  — nama & sakelar model kanonis.
//   4. ['hargaPemetaan', id]       — riwayat harga per pemetaan, lewat
//      antrean berbatas 4 agar katalog besar tidak membanjiri server.
// staleTime 0 pada sumber katalog: sinkronisasi/tambah model/pasang
// harga di laci Penyedia tidak menginvalidasi kunci ini, jadi tiap
// kunjungan halaman memuat ulang (data lama tetap tampil selama itu).
const antreanHarga = buatAntrean(4);
const antreanPemetaan = buatAntrean(4);

const KUNCI_KANONIK = ['katalogModel', 'kanonik'] as const;

// Review Blacksmith PR h-black01#1 ronde 1 temuan 4:
// katalog kanonis dimuat berhalaman (listAll mengikuti
// kursor). invalidateQueries saja dapat memakai ulang
// promise muat awal yang masih terbang — halaman pertama
// yang sudah diterima sebelum mutasi tidak diminta ulang,
// jadi hitungan model kartu menghitung pemetaan yang baru
// dihapus/ditambah. Batalkan dulu bacaan terbang itu (pola
// segarkanHarga di bawah), baru invalidasi memaksa bacaan
// pascamutasi utuh.
// Review ronde 2 temuan 3: baris katalog Model & Harga
// dibentuk susunBaris() dari query pemetaan per penyedia
// (['katalogModel','pemetaan',providerId]), bukan dari
// kanonis — menyegarkan kanonis saja membiarkan baris +
// aksi harga pemetaan yang baru dihapus tetap tampil di
// halaman katalog yang termuat selagi DELETE berjalan.
// Helper mutasi pemetaan ini membatalkan + menginvalidasi
// KEDUA kunci, terarah ke penyedia pemrakarsa saja agar
// pemetaan penyedia lain tidak dimuat ulang tanpa perlu.
export async function segarkanKatalogPemetaan(
  client: QueryClient,
  providerId: string,
  idTerhapus?: string,
  semuaPemetaanTerhapus = false,
): Promise<void> {
  const kunciPemetaan = ['katalogModel', 'pemetaan', providerId];
  await Promise.all([
    client.cancelQueries({ queryKey: KUNCI_KANONIK }),
    client.cancelQueries({ queryKey: kunciPemetaan }),
  ]);
  // Review Blacksmith PR h-black01#1 ronde 4 temuan 1:
  // cancel+invalidate saja tidak menghilangkan data
  // cache — baris pemetaan yang DELETE-nya sudah
  // terkonfirmasi sukses tetap tampil + aksi Atur
  // harganya teraksi selama GET konfirmasi
  // tertahan/gagal, dan pengumuman penghapusan yang
  // sekali lewat tidak menutup drawer harga yang dibuka
  // sesudahnya. ID terhapus (hanya dari cabang DELETE
  // sukses) dibuang dari cache sesudah cancel dan
  // sebelum invalidate. Sapuan ronde 4: DELETE penyedia
  // meng-cascade seluruh pemetaannya — cache pemetaan
  // penyedia itu dikosongkan dengan cara yang sama agar
  // baris yatimnya tidak hidup lagi bila daftar penyedia
  // gagal dibaca ulang.
  if (semuaPemetaanTerhapus) {
    client.setQueryData<ProviderModel[]>(kunciPemetaan, []);
  } else if (idTerhapus) {
    client.setQueryData<ProviderModel[]>(kunciPemetaan, (lama) =>
      lama?.filter((m) => m.id !== idTerhapus),
    );
  }
  await Promise.all([
    client.invalidateQueries({ queryKey: KUNCI_KANONIK }),
    client.invalidateQueries({ queryKey: kunciPemetaan }),
  ]);
}

export function useModelKanonik() {
  return useQuery({
    queryKey: KUNCI_KANONIK,
    queryFn: async () => {
      const res = await api.models.listAll();
      return { items: (res.items ?? []) as Model[], terpotong: !!res.terpotong };
    },
    staleTime: 0,
  });
}

export function useKatalogModel() {
  const queryClient = useQueryClient();

  const qPenyedia = useQuery({
    queryKey: ['providers'],
    // Bentuk data sama persis dengan useDataProviders, termasuk
    // stempel versi permintaan (review 6448865019) — cache
    // bersama tidak boleh berganti bentuk tergantung halaman
    // yang memicu fetch-nya.
    queryFn: muatDaftarProvider,
    staleTime: 0,
  });
  const penyedia: Provider[] = useMemo(() => qPenyedia.data?.items ?? [], [qPenyedia.data]);

  // Pemetaan per penyedia sebagai query terpisah berbatas antrean:
  // hasil penyedia yang selesai tampil progresif, penyedia lambat
  // tidak menahan baris penyedia lain.
  const qPemetaanList = useQueries({
    queries: penyedia.map((p) => ({
      queryKey: ['katalogModel', 'pemetaan', p.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        antreanPemetaan(async () => {
          const res = await api.providers.models(p.id, signal);
          return (res.items ?? []) as ProviderModel[];
        }, signal),
      staleTime: 0,
    })),
  });
  const perPenyedia: Record<string, ProviderModel[]> = {};
  const gagalPer: Record<string, string> = {};
  penyedia.forEach((p, i) => {
    const q = qPemetaanList[i];
    // Review Blacksmith PR h-black01#1 ronde 3 temuan 2:
    // refetch pemetaan yang gagal mempertahankan data
    // cache lama bersamaan dengan isError — baris dari
    // data yang belum terverifikasi itu tidak boleh
    // dibentuk (pemetaan yang baru dihapus tetap bisa
    // diaksi Atur harga di bawah alert yang menyatakan
    // barisnya tidak tampil). Galat menang atas data
    // lama; penyedia lain yang sehat tetap tampil.
    if (q?.isError) {
      gagalPer[p.id] = pesanGalatMentah(q.error);
    } else if (q?.data !== undefined) {
      perPenyedia[p.id] = q.data;
    }
  });
  const pemetaanMemuat = penyedia.length > 0 && qPemetaanList.some((q) => q.isLoading);

  const qKanonik = useModelKanonik();

  // Sapuan ronde 3 (pola temuan 2): kanonis data+isError
  // bersamaan adalah cache yang gagal diverifikasi —
  // nama/status baris tidak diklaim darinya; kolom Model
  // jujur memakai ID upstream + status tidak diketahui
  // dan peringatan kanonikGagal tampil, sama seperti
  // muat pertama yang gagal. Baris + aksi harganya
  // sendiri dibentuk pemetaan yang terverifikasi.
  const baris: BarisKatalog[] = susunBaris(
    penyedia,
    perPenyedia,
    qKanonik.isError ? [] : (qKanonik.data?.items ?? []),
  );

  const qHarga = useQueries({
    queries: baris.map((b) => ({
      queryKey: ['hargaPemetaan', b.pemetaan.id],
      queryFn: ({ signal }) =>
        antreanHarga(async () => {
          const res = await api.models.pricingHistory(b.pemetaan.id, signal);
          return (res.items ?? []) as Price[];
        }, signal),
      staleTime: 0,
    })),
  });

  // Peta keadaan harga disusun ulang tiap render (O(n), murah):
  // hasil useQueries berganti identitas tiap render sehingga memo
  // tidak menghemat apa pun. Data yang ada menang atas galat muat
  // ulang (pola keadaanMuat: data lama adalah data nyata).
  const hargaPerId = new Map<string, KeadaanHarga>();
  baris.forEach((b, i) => {
    const q = qHarga[i];
    if (!q) return;
    if (q.data !== undefined) {
      const keadaan = keadaanHargaDariRiwayat(q.data);
      // Refetch gagal: harga lama belum terverifikasi sesudah
      // mutasi — tampilkan gagal, bukan harga lama sebagai efektif.
      hargaPerId.set(
        b.pemetaan.id,
        q.isError
          ? { jenis: 'gagal', pesan: pesanGalatMentah(q.error) }
          : q.isRefetching
            ? { jenis: 'memuat' }
            : keadaan,
      );
    }
    else if (q.isError) hargaPerId.set(b.pemetaan.id, { jenis: 'gagal', pesan: pesanGalatMentah(q.error) });
    else hargaPerId.set(b.pemetaan.id, { jenis: 'memuat' });
  });

  const hargaUntuk = (idPemetaan: string): KeadaanHarga => hargaPerId.get(idPemetaan) ?? { jenis: 'memuat' };

  const segarkanHarga = async (idPemetaan: string) => {
    // Batalkan bacaan awal yang mungkin pra-simpan agar tidak dipakai
    // ulang, lalu paksa bacaan pascasimpan.
    await queryClient.cancelQueries({ queryKey: ['hargaPemetaan', idPemetaan] });
    await queryClient.invalidateQueries({ queryKey: ['hargaPemetaan', idPemetaan] });
  };

  // Review Blacksmith PR h-black01#1 ronde 3 temuan 5:
  // tidak ada lagi segarkanSemua global — tambah model
  // dari katalog menyegarkan kanonis + pemetaan penyedia
  // tujuannya saja lewat segarkanKatalogPemetaan di
  // modalnya; penyegaran global di sini membatalkan
  // pemetaan + harga penyedia lain tanpa perlu dan
  // saling membatalkan dengan penyegaran terarah itu.

  return {
    penyedia,
    penyediaTerpotong: !!qPenyedia.data?.terpotong,
    penyediaMemuat: qPenyedia.isLoading,
    penyediaGagal: qPenyedia.isError ? pesanGalatMentah(qPenyedia.error) : null,
    muatUlangPenyedia: () => void qPenyedia.refetch(),
    pemetaanMemuat,
    pemetaanGagalTotal: null,
    pemetaanGagalPer: gagalPer,
    muatUlangPemetaan: () => {
      // Sapuan temuan 5 ronde 2: coba lagi sesudah galat
      // tidak memakai ulang bacaan pemetaan yang terbang.
      // Sapuan ronde 3 (pola temuan 5): Coba Lagi alert
      // pemetaan hanya menyegarkan penyedia yang gagal —
      // membatalkan + menginvalidasi pemetaan semua
      // penyedia ikut membatalkan bacaan penyedia sehat
      // yang sedang terbang tanpa perlu.
      const gagalIds = Object.keys(gagalPer);
      const saringan =
        gagalIds.length > 0
          ? gagalIds.map((id) => ({
              queryKey: ['katalogModel', 'pemetaan', id],
            }))
          : [{ queryKey: ['katalogModel', 'pemetaan'] }];
      void Promise.all(
        saringan.map((f) => queryClient.cancelQueries(f)),
      ).then(() =>
        Promise.all(
          saringan.map((f) => queryClient.invalidateQueries(f)),
        ),
      );
    },
    kanonikMemuat: qKanonik.isLoading,
    kanonikGagal: qKanonik.isError,
    kanonikTerpotong: !!qKanonik.data?.terpotong,
    baris,
    hargaUntuk,
    segarkanHarga,
  };
}
