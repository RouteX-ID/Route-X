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
  };
}
