import type { QueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { Provider } from '../types';

// Review 6448865019: daftar provider membawa VERSI PERMINTAAN —
// nomor urut saat permintaan daftar DIMULAI. Mutasi konfigurasi
// yang diketahui tab ini mencatat versi terakhir yang sudah
// dimulai saat mutasi itu dicatat; respons daftar yang
// permintaannya dimulai sebelum pencatatan itu (versi <=
// catatan mutasi) adalah bacaan pra-mutasi dan tidak boleh
// meregresi field termutasi, sedangkan bacaan yang dimulai
// sesudahnya (versi > catatan) adalah keadaan server terkini —
// termasuk konfigurasi yang benar-benar kembali ke nilai lama
// (konsol lain mengembalikan preset, atau mutasi kembali yang
// responsnya hilang). Penolakan berdasarkan himpunan nilai lama
// tidak bisa membedakan kedua keadaan itu.
//
// Penghitung hidup di modul karena query ['providers'] dipakai
// bersama useDataProviders (Penyedia) dan useKatalogModel
// (Model & Harga) dengan kunci + bentuk data yang sama — versi
// wajib satu urutan yang sama siapa pun pemrakarsa fetch-nya.
let versiPermintaanTerakhir = 0;

export const versiPermintaanDaftarProviderKini = () =>
  versiPermintaanTerakhir;

export async function muatDaftarProvider(): Promise<{
  items: Provider[];
  terpotong: boolean;
  versiPermintaan: number;
  // Ronde 20 temuan 4: versi observasi PER BARIS — hanya
  // baris yang benar-benar dibaca permintaan ini yang
  // versinya maju; baris retensi daftar terpotong
  // mempertahankan versi observasi lamanya dan tidak
  // menggugurkan overlay mutasi lokal.
  versiBaris: Record<string, number>;
}> {
  // Stempel diambil SEBELUM permintaan pertama listAll (yang
  // bisa berhalaman): bacaan yang dimulai pra-mutasi tetap
  // pra-mutasi walau halaman terakhirnya tiba sesudah mutasi.
  // Review 6449798751: stempel ini jujur hanya bila listAll
  // tidak mengembalikan GET dedup yang terbang sejak
  // pra-mutasi — lapis dedup (api/request) kini mencatat
  // mutasi yang gagal pun (PUT terapan, respons hilang)
  // sebagai mutasi terdampak, jadi bacaan sesudah galat mutasi
  // selalu fetch segar yang benar-benar dimulai sesudah
  // stempel ini, bukan promise pra-mutasi berstempel baru.
  const versiPermintaan = ++versiPermintaanTerakhir;
  const res = await api.providers.listAll();
  const items = Array.isArray(res)
    ? res
    : (res as { items?: Provider[] }).items || [];
  return {
    items,
    terpotong:
      !Array.isArray(res) &&
      !!(res as { terpotong?: boolean }).terpotong,
    versiPermintaan,
    versiBaris: Object.fromEntries(
      items.map((x) => [x.id, versiPermintaan]),
    ),
  };
}

// Sapuan review Blacksmith PR h-black01#1 ronde 2 temuan 5:
// daftar penyedia dimuat berhalaman seperti katalog
// kanonis — invalidasi biasa sesudah mutasi dapat memakai
// ulang promise bacaan pra-mutasi yang masih terbang,
// sehingga kartu/drawer menampilkan konfigurasi lama
// sampai refetch berikutnya (overlay versi permintaan di
// atas hanya menjaga field termutasi, bukan seluruh
// daftar). Batalkan dulu bacaan terbang itu, baru
// invalidasi memaksa bacaan pascamutasi berstempel versi
// baru.
export async function segarkanDaftarProvider(
  client: QueryClient,
  idTerhapus?: string,
): Promise<void> {
  const saringan = { queryKey: ['providers'] };
  await client.cancelQueries(saringan);
  // Review Blacksmith PR h-black01#1 ronde 4 temuan 1:
  // cancel+invalidate saja tidak menghilangkan data
  // cache — kartu penyedia yang DELETE-nya sudah
  // terkonfirmasi sukses tetap tampil + teraksi selama
  // GET konfirmasi tertahan/gagal, dan pengumuman
  // penghapusan yang sekali lewat tidak menutup drawer
  // yang dibuka sesudahnya. ID terhapus (hanya dari
  // cabang DELETE sukses, bukan galat ambigu) dibuang
  // dari cache sesudah cancel dan sebelum invalidate;
  // metadata terpotong + versi permintaan dipertahankan
  // apa adanya agar overlay versi tidak regresi.
  if (idTerhapus) {
    client.setQueryData<Awaited<ReturnType<typeof muatDaftarProvider>>>(
      saringan.queryKey,
      (lama) =>
        lama && {
          ...lama,
          items: lama.items.filter((p) => p.id !== idTerhapus),
        },
    );
  }
  await client.invalidateQueries(saringan);
}
