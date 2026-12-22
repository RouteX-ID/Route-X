// Penerima rekonsiliasi penyedia yang AKTIF tampil
// (review Blacksmith PR h-black01#1 ronde 1 temuan 2):
// penyelesaian mutasi yang hidup lintas remount halaman
// (rantai PUT egress registry modul di CredentialsTab, dan
// penyelesaian mutasi tab/hook lain yang tiba sesudah
// operator pindah halaman lalu kembali) tidak boleh hanya
// memanggil callback instance halaman lama — state rincian
// + kuota halaman yang kini tampil tidak ikut disegarkan,
// selector bisa tetap menampilkan assignment lama sesudah
// toast sukses. Tab kredensial yang terpasang mendaftarkan
// dirinya di sini selama lifecycle-nya, beridentitas sesi +
// penyedia; penyelesaian mutasi mengambil penerima aktif
// itu dan hanya jatuh ke callback pemrakarsanya bila tidak
// ada penerima aktif (drawer tertutup/pindah tab — rincian
// dimuat ulang saat dibuka lagi). Registrasi dilepas
// cleanup unmount; tumpukan per kunci agar instance hasil
// remount yang terdaftar belakangan yang menang.
export interface PenerimaRekonsiliasiPenyedia {
  // Invalidasi ringkasan + muat ulang rincian penyedia ini
  // pada halaman penerima (callback onMutasiKredensial +
  // loadProviderDetails instance itu).
  rekonsiliasi: (providerId: string) => Promise<void>;
  // Invalidasi snapshot kuota sesi pada state halaman
  // penerima.
  invalidasiKuota: (sessionId: string) => void;
  // Muat ulang rincian saja, tanpa invalidasi ringkasan/
  // hasil uji — untuk penyelesaian hook data yang
  // invalidasi query-nya sendiri sudah global.
  muatUlangRincian: (providerId: string) => Promise<void>;
}

const penerimaPerKunci = new Map<
  string,
  Set<PenerimaRekonsiliasiPenyedia>
>();

const kunciPenerima = (sesi: string | null, providerId: string) =>
  JSON.stringify([sesi, providerId]);

export function daftarkanPenerimaRekonsiliasi(
  sesi: string | null,
  providerId: string,
  penerima: PenerimaRekonsiliasiPenyedia,
): () => void {
  const kunci = kunciPenerima(sesi, providerId);
  let tumpukan = penerimaPerKunci.get(kunci);
  if (!tumpukan) {
    tumpukan = new Set();
    penerimaPerKunci.set(kunci, tumpukan);
  }
  tumpukan.add(penerima);
  return () => {
    tumpukan.delete(penerima);
    if (tumpukan.size === 0) penerimaPerKunci.delete(kunci);
  };
}

export function penerimaRekonsiliasiAktif(
  sesi: string | null,
  providerId: string,
): PenerimaRekonsiliasiPenyedia | null {
  const tumpukan = penerimaPerKunci.get(kunciPenerima(sesi, providerId));
  if (!tumpukan || tumpukan.size === 0) return null;
  // Set menjaga urutan sisip: penerima terdaftar terakhir
  // (instance hasil remount) adalah yang kini tampil.
  return [...tumpukan][tumpukan.size - 1];
}
