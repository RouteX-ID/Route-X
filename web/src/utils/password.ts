// Validasi kata sandi di klien yang MENCERMINKAN kebijakan server persis
// (internal/security/password.go, audit3 V-FF-12/V-FF-13). Dulu setiap form
// punya aturan sendiri yang lebih longgar — form pengguna memeriksa min 8
// karakter yang SUDAH di-trim lalu mengirim teks mentah, form ganti sandi
// hanya memeriksa panjang — sehingga sandi yang lolos UI ditolak server
// dengan pesan buram, atau sebaliknya lolos berisi spasi tepi yang tak
// pernah bisa diketik ulang persis saat masuk.
//
// Aturan server (ValidatePasswordPolicy):
// - panjang >= 12 RUNE (bukan byte);
// - panjang <= 1024 BYTE UTF-8;
// - minimal 2 dari 3 kelas: huruf [a-zA-Z], digit [0-9], karakter lain;
// - tidak termasuk daftar kata sandi umum (perbandingan case-insensitive).
import { t } from '../lib/bahasa/inti';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

const KATA_SANDI_UMUM = [
  'password1234',
  '123456789012',
  'qwertyuiop12',
  'admin123456',
  'routex12345',
  'password12345',
  '1234567890ab',
  'iloveyou1234',
  'adminpassword',
  'changeme1234',
  'letmein12345',
  'welcome12345',
];

/** Kode galat kebijakan kata sandi (PR-I5): pemanggil yang perlu
 * membedakan jenis galat (daftar periksa ChangePassword) memakai
 * kode ini, bukan mencocokkan substring pesan — pesan kini ikut
 * bahasa aktif sehingga substring Indonesia tidak lagi andal. */
export type KodeGalatKataSandi = 'minimal-12' | 'terlalu-panjang' | 'umum' | 'kelas';

const KUNCI_GALAT: Record<KodeGalatKataSandi, KunciBahasa> = {
  'minimal-12': 'kataSandi.galatMinimal12',
  'terlalu-panjang': 'kataSandi.galatTerlaluPanjang',
  umum: 'kataSandi.galatUmum',
  kelas: 'kataSandi.galatKelas',
};

/** Kode pelanggaran kebijakan server, atau null bila sah. Nilai
 * dinilai MENTAH apa adanya — persis seperti yang akan dikirim dan
 * diperiksa server. */
export function kodeGalatPassword(kataSandi: string): KodeGalatKataSandi | null {
  if ([...kataSandi].length < 12) {
    return 'minimal-12';
  }
  if (new TextEncoder().encode(kataSandi).length > 1024) {
    return 'terlalu-panjang';
  }
  if (KATA_SANDI_UMUM.includes(kataSandi.toLowerCase())) {
    return 'umum';
  }
  let kelas = 0;
  if (/[a-zA-Z]/.test(kataSandi)) kelas += 1;
  if (/[0-9]/.test(kataSandi)) kelas += 1;
  if (/[^a-zA-Z0-9]/.test(kataSandi)) kelas += 1;
  if (kelas < 2) {
    return 'kelas';
  }
  return null;
}

/**
 * Kunci kamus galat kebijakan kata sandi, atau null bila sah
 * (Blacksmith ronde 1 PR #170 temuan 3): formulir menyimpan kunci
 * ini — bukan teks hasil terjemahan — agar galat yang sedang tampil
 * ikut saklar bahasa, sejajar galat berkunci lain di formulir itu.
 */
export function kunciGalatPassword(kataSandi: string): KunciBahasa | null {
  const kode = kodeGalatPassword(kataSandi);
  return kode === null ? null : KUNCI_GALAT[kode];
}

/**
 * Mengembalikan pesan galat dalam bahasa aktif bila kata sandi
 * melanggar kebijakan server, atau null bila sah.
 */
export function validasiPassword(kataSandi: string): string | null {
  const kunci = kunciGalatPassword(kataSandi);
  return kunci === null ? null : t(kunci);
}

/**
 * Penolakan eksplisit spasi di awal/akhir untuk form yang MENETAPKAN sandi
 * bagi pengguna lain (buat pengguna & reset paksa): spasi tepi ikut terkirim
 * apa adanya dan lolos kebijakan server, tetapi pengguna hampir pasti tidak
 * akan mengetiknya persis saat masuk. Mengembalikannya sebagai galat yang
 * terlihat jauh lebih jujur daripada memotongnya diam-diam (perilaku lama:
 * validasi atas nilai trim, kirim nilai mentah).
 */
export function validasiSpasiTepiKataSandi(kataSandi: string): string | null {
  if (kataSandi !== kataSandi.trim()) {
    return t('kataSandi.galatSpasiTepi');
  }
  return null;
}
