import type { User } from '../../types';

// Turunan keadaan akun halaman Pengguna (tahap 5 refaktor UI/UX): satu
// sumber untuk strip KPI, tabel, dan drawer Kelola agar ketiganya tidak
// menilai akun yang sama secara berbeda.

// Peran dari data backend (B-102): is_admin adalah sumbernya, roles
// adalah cadangannya.
export const adalahAdmin = (u: User): boolean => u.is_admin ?? (u.roles?.includes('Admin') ?? false);

// Akun terkunci admin (status locked) ATAU terkunci sementara oleh
// mekanisme brute force (locked_until masih di masa depan walau status
// active). Hanya akun seperti ini yang menampilkan Buka Kunci (B-076).
export const sedangTerkunci = (u: User, sekarang: number): boolean =>
  u.status === 'locked' || (!!u.locked_until && new Date(u.locked_until).getTime() > sekarang);

export const varianStatusPengguna = (status: string): 'success' | 'error' | 'neutral' =>
  status === 'active' ? 'success' : status === 'locked' ? 'error' : 'neutral';
