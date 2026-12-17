// UI02 zip kedua (sensus Astra): tujuan alat CLI dari palet
// perintah dibawa sebagai niat DI MEMORI yang dikonsumsi tepat
// sekali, bukan hanya lewat sessionStorage. Jalur storage lama
// dikonsumsi instans CLI lama yang masih terpasang sesaat sebelum
// navigasi alias (#/integrations → #/cli-integrations) me-remount
// halaman (key=currentPath), sehingga instans baru membaca
// storage kosong dan pilihan alat hilang; sessionStorage yang
// melempar juga menghilangkan pilihan senyap. Pola sama dengan
// tujuanTabPengaturan (UI05):
// - CLI yang SUDAH terpasang mengonsumsi lewat event (muatan
//   toolId ikut di detail event);
// - CLI yang baru terpasang sesudah navigasi mengonsumsi nilai
//   tertunda pada efek mount-nya.
// Konsumsi tepat sekali: nilai tertunda dibersihkan saat diambil,
// jadi kunjungan CLI berikutnya tidak mewarisi tujuan basi.
// Pemanggil (App) hanya memanggil mintaTujuanCLI dari aksi yang
// berjalan SESUDAH penjaga navigasi menyetujui perpindahan —
// batal berarti tujuan tidak pernah dikirim.
export const EVENT_CLI_TUJUAN = 'routex:cli-tujuan';

let tujuanTertunda: string | null = null;

export function mintaTujuanCLI(toolId: string): void {
  tujuanTertunda = toolId;
  window.dispatchEvent(
    new CustomEvent(EVENT_CLI_TUJUAN, { detail: { toolId } }),
  );
}

export function ambilTujuanCLITertunda(): string | null {
  const tujuan = tujuanTertunda;
  tujuanTertunda = null;
  return tujuan;
}
