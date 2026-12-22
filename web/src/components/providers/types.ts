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
}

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
}
