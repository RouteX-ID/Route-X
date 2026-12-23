// Identitas sesi masuk kini di tingkat modul (review
// 6462316853): kerja tertunda yang hidup di registry modul
// (rantai tulis egress per kredensial di CredentialsTab)
// melintasi remount komponen, jadi ia tidak bisa membaca
// identitas sesi dari hook/context instance mana pun —
// instance pemrakarsanya bisa sudah unmount saat pilihan
// antreannya akhirnya diterbitkan. AuthContext mencatat
// identitas sesi (session_id principal) ke registri ini pada
// login, refresh /me, logout, dan kematian sesi; kerja
// tertunda mengikat dirinya ke identitas saat pilihan
// diterima dan membuang pilihan yang belum terkirim begitu
// identitas itu berubah/berakhir, agar PUT-nya tidak pernah
// terbit memakai cookie/CSRF sesi penerus di dokumen yang
// sama. Null berarti tidak ada sesi yang diketahui (belum
// masuk, sudah keluar, atau permukaan uji tanpa AuthProvider).
import { useSyncExternalStore } from 'react';

let identitasKini: string | null = null;
// Ronde 12 temuan 3: generasi numerik sesi — naik pada
// setiap perubahan identitas nyata (termasuk ke/dari null).
// Lapis dedup GET memisahkan promise per generasi agar
// respons sesi A tidak diserahkan ke halaman sesi B;
// ID sesi mentah tidak masuk kunci/log/URL.
let generasiSesi = 0;
export const generasiSesiKini = (): number => generasiSesi;

const pendengarPerubahan = new Set<(identitas: string | null) => void>();

export const identitasSesiKini = (): string | null => identitasKini;

// Catat identitas sesi kini; pendengar hanya dipanggil bila
// identitas benar-benar berubah (refresh /me berkala dengan
// sesi yang sama tidak mengganggu kerja tertunda sesi itu).
export const catatIdentitasSesi = (identitas: string | null): void => {
  if (identitas === identitasKini) return;
  generasiSesi += 1;
  identitasKini = identitas;
  for (const pendengar of [...pendengarPerubahan]) {
    pendengar(identitas);
  }
};

export const dengarkanPerubahanIdentitasSesi = (
  pendengar: (identitas: string | null) => void,
): (() => void) => {
  pendengarPerubahan.add(pendengar);
  return () => {
    pendengarPerubahan.delete(pendengar);
  };
};

// Ronde 11 temuan 2: identitas sesi sebagai batas umur
// state halaman/lapisan — komponen yang memakainya sebagai
// key/effect mereset pilihan, drawer, dan draf sesi lama
// begitu identitas berganti tanpa unmount halaman.
// Refresh sesi yang sama tidak memicu render ulang
// (catatIdentitasSesi hanya memberi tahu perubahan nyata).
export const useIdentitasSesi = (): string | null =>
  useSyncExternalStore(
    (berubah) => dengarkanPerubahanIdentitasSesi(() => berubah()),
    identitasSesiKini,
  );
