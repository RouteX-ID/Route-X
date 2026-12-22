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
// pascamutasi utuh. Hanya kunci kanonik; invalidasi query
// lain tidak berubah.
export async function segarkanKatalogKanonis(
  client: QueryClient,
): Promise<void> {
  await client.cancelQueries({ queryKey: KUNCI_KANONIK });
  await client.invalidateQueries({ queryKey: KUNCI_KANONIK });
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
    if (q?.data !== undefined) perPenyedia[p.id] = q.data;
    if (q?.isError) gagalPer[p.id] = pesanGalatMentah(q.error);
  });
  const pemetaanMemuat = penyedia.length > 0 && qPemetaanList.some((q) => q.isLoading);

  const qKanonik = useModelKanonik();

  const baris: BarisKatalog[] = susunBaris(penyedia, perPenyedia, qKanonik.data?.items ?? []);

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

  const segarkanSemua = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['providers'] }),
      queryClient.invalidateQueries({ queryKey: ['katalogModel'] }),
      queryClient.invalidateQueries({ queryKey: ['hargaPemetaan'] }),
    ]);
  };

  return {
    penyedia,
    penyediaTerpotong: !!qPenyedia.data?.terpotong,
    penyediaMemuat: qPenyedia.isLoading,
    penyediaGagal: qPenyedia.isError ? pesanGalatMentah(qPenyedia.error) : null,
    muatUlangPenyedia: () => void qPenyedia.refetch(),
    pemetaanMemuat,
    pemetaanGagalTotal: null,
    pemetaanGagalPer: gagalPer,
    muatUlangPemetaan: () =>
      void queryClient.invalidateQueries({ queryKey: ['katalogModel', 'pemetaan'] }),
    kanonikMemuat: qKanonik.isLoading,
    kanonikGagal: qKanonik.isError && !qKanonik.data,
    kanonikTerpotong: !!qKanonik.data?.terpotong,
    baris,
    hargaUntuk,
    segarkanHarga,
    segarkanSemua,
  };
}
