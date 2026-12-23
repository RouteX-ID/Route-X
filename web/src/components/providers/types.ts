import type { KuotaSesi, Provider } from '../../types';

// Review 6447791558: kontrak callback simpan provider hanya
// membawa ID + field yang benar-benar dimutasi pemrakarsa —
// BUKAN snapshot objek terpilih. Snapshot lama menimpa field
// lain yang berubah bersamaan (mis. pool egress preset vs URL
// simpan konfigurasi); penerima menggabungkan field ini ke
// state terbaru dan menghitung sidik dari hasil gabungan.
export type FieldProviderTermutasi = Partial<
  Pick<
    Provider,
    | 'display_name'
    | 'base_url'
    | 'priority'
    | 'weight'
    | 'egress_pool_id'
    | 'credential_strategy'
    | 'system_as_user'
    | 'kind'
  >
>;

// Keadaan panel kuota satu sesi OAuth di halaman Providers
// (awet lintas tutup laci/pindah tab). providerId pemilik sesi
// ikut dicatat saat muat kuota dimulai: reload rincian provider
// itu (termasuk buka ulang laci) hanya membersihkan galat kuota
// provider tersebut, bukan panel provider lain. Galat jaringan
// (galat=true) tidak berstempel waktu; data DTO membawa
// diambil_pada di panelnya.
export interface KeadaanKuotaSesi {
  memuat: boolean;
  data?: KuotaSesi;
  galat?: boolean;
  providerId?: string;
  // Ronde 14 temuan 7: pool egress sesi saat kuota
  // dimuat — DELETE pool itu menginvalidasi entri ini
  // walau drawer pemiliknya tidak sedang tampil.
  egressPoolId?: string | null;
  // Review 6458630649: status percobaan terakhir yang gagal di
  // DALAM DTO (HTTP 200 berstatus selain ok/tidak_ada_data),
  // terpisah dari snapshot usable di data. Kegagalan upstream
  // semacam itu tidak boleh menghapus snapshot kuota terakhir
  // yang usable (berstempel diambil_pada di panelnya) —
  // percobaan gagalnya ditampilkan sebagai pemberitahuan di
  // atas snapshot lama, pola yang sama seperti galat transport
  // (galat=true). Hanya terisi bila snapshot usable memang ada;
  // tanpa snapshot, DTO gagal itu sendiri yang tampil di data.
  percobaanGagal?: KuotaSesi;
}

// Review 6453040817: muat kuota yang sedang berjalan per sesi,
// milik halaman Providers (pemilik kuotaPerSesi/generasi/epoch)
// agar terbaca instance CredentialsTab berikutnya sesudah
// unmount. Token = generasi:epoch pemilik muat; selesai =
// promise yang resolve saat muat itu benar-benar berakhir
// (termasuk jalur dibuang epoch/generasi). Muat epoch baru yang
// dimulai selagi muat lama berjalan MENAHAN fetch-nya sampai
// promise ini selesai, lalu fetch segar (refresh) — signal
// frontend saja tidak menutup dedup backend (cache.klaim
// menunggu fetch lama dan menyajikan hasil pra-reload yang
// sama ke request epoch baru).
export interface MuatKuotaBerjalan {
  token: string;
  selesai: Promise<void>;
}

// Ronde 13 temuan 6: registri berjalan tingkat MODUL —
// remount penuh halaman Penyedia tidak
// menghilangkannya, jadi klik kuota instance baru tetap
// menahan fetch-nya di belakang muat lama alih-alih
// meminjam hasil pra-remount dari dedup backend. Hanya
// promise penyelesaian yang dibagikan, bukan data/galat
// kuota; entri dibuang finally pemiliknya.
export const kuotaBerjalanModul = new Map<string, MuatKuotaBerjalan>();

export interface ModelTestResult {
  ok: boolean;
  latency_ms: number;
  timestamp: string;
  error?: string;
  message?: string;
  // Review 6450553323: hasil ini melewati reload rincian/egress
  // sesudah uji, pada konfigurasi yang rotasi rahasianya tidak
  // dapat dibedakan API (userinfo URL proxy tertopeng hint,
  // secret kredensial tertopeng masked_hint). Hasil tetap
  // ditampilkan sebagai catatan uji saat itu, tetapi dilabeli
  // belum terverifikasi untuk konfigurasi kini — bukan bukti
  // jalur/kredensial yang terbaca sesudah reload itu.
  konfigurasiKiniBelumTerverifikasi?: boolean;
  // Review 6453040817: uji berbayar selesai SESUDAH konfigurasi
  // berubah selagi inferensi berjalan. Hasilnya disimpan awet
  // di baris model berlabel konfigurasi lama (toast saja hilang
  // bila terlewat operator), selalu bersama
  // konfigurasiKiniBelumTerverifikasi — catatan permintaan
  // asal, bukan bukti konfigurasi kini. Reload rincian/egress
  // tidak menghapusnya (sidik terujinya sudah diinvalidasi
  // mutasi itu); uji baru menimpanya, mutasi/invalidasi
  // berikutnya membersihkannya seperti hasil lain.
  hasilKonfigurasiLama?: boolean;
}
