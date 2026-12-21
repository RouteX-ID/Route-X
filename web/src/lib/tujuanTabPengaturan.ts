// UI05 (audit e175746): saluran identitas subtab Pengaturan
// tujuan — perintah palet "Atur Domain Kustom & HTTPS" dulu hanya
// meminta rute Pengaturan yang sudah aktif, sehingga tab aktif
// (mis. Bahasa) tidak berubah dan perintah tampak tidak bekerja.
//
// Identitas dibawa sebagai nilai tertunda DI MEMORI (bukan
// penyimpanan persisten) + event jendela:
// - Settings yang SUDAH terpasang mengonsumsi lewat event;
// - Settings yang baru terpasang sesudah navigasi mengonsumsi
//   nilai tertunda pada inisialisasi tab aktifnya.
// Konsumsi tepat sekali: nilai tertunda dibersihkan saat diambil,
// jadi kunjungan Pengaturan berikutnya tidak mewarisi tujuan basi.
//
// Pemanggil (App) hanya memanggil mintaTabPengaturan dari aksi
// yang berjalan SESUDAH penjaga navigasi menyetujui perpindahan —
// batal pada dialog buang-perubahan berarti identitas tidak
// pernah dikirim dan tab semula dipertahankan.
// Refaktor UI/UX Des 2026: semua tab Pengaturan dapat dituju dari
// halaman lain (mis. pemeriksaan cache di Kesehatan Sistem membuka tab
// Performa & Cache) — dulu hanya 'domain', sehingga tautan cache dari
// halaman kesehatan mendarat di tab Domain.
export type TujuanTabPengaturan = 'domain' | 'cache' | 'backup' | 'advanced' | 'bahasa';

const SEMUA_TAB: readonly TujuanTabPengaturan[] = ['domain', 'cache', 'backup', 'advanced', 'bahasa'];

// Nilai kueri ?tab= → tab Pengaturan yang sah, atau undefined.
export function tabPengaturanDariKueri(nilai: string | null): TujuanTabPengaturan | undefined {
  return SEMUA_TAB.find((tab) => tab === nilai);
}

export const EVENT_TAB_PENGATURAN = 'routex:pengaturan-tab';

let tujuanTertunda: TujuanTabPengaturan | null = null;

export function mintaTabPengaturan(tab: TujuanTabPengaturan): void {
  tujuanTertunda = tab;
  window.dispatchEvent(new Event(EVENT_TAB_PENGATURAN));
}

export function ambilTabPengaturanTertunda(): TujuanTabPengaturan | null {
  const tujuan = tujuanTertunda;
  tujuanTertunda = null;
  return tujuan;
}
