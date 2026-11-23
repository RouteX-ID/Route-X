// Penjaga putaran reload otomatis akibat kegagalan memuat chunk
// (B-1517 O-2, Putaran Bersih Logika #42): satu reload otomatis per
// jendela 10 detik per kunci, ditandai di sessionStorage.
//
// Kontraknya meniru penjaga yang sudah terbukti di PageErrorBoundary
// (kunci `route_x_chunk_reload_<halaman>`, jendela 10 detik yang
// sama). Modul ini lahir sebagai bentuk pakai-ulangnya untuk
// handler `vite:preloadError` di main.tsx, yang sebelumnya
// me-reload TANPA penjaga apa pun: bila chunk tetap gagal sesudah
// deploy, halaman berputar muat-ulang tanpa henti dan pengguna
// tidak pernah melihat keadaan akhir. Sejak B-1535 PageErrorBoundary
// juga memakai modul ini — satu kontrak, satu tempat.
//
// sessionStorage (bukan localStorage) disengaja: penanda gugur
// bersama tab, jadi kunjungan baru di tab baru tetap mendapat satu
// kesempatan reload otomatisnya.

/** Jendela tahan reload beruntun, sama dengan PageErrorBoundary. */
export const JENDELA_RELOAD_MS = 10_000;

/** Kunci penanda reload otomatis handler `vite:preloadError`. */
export const KUNCI_RELOAD_PRELOAD = 'route_x_preload_reload';

/**
 * Menjawab "bolehkah reload otomatis terjadi sekarang?" sekaligus
 * mencatatnya bila boleh. Mengembalikan `false` — TANPA menggeser
 * penanda — bila reload terakhir untuk `kunci` masih di dalam
 * jendela, sehingga jendela selalu dihitung dari reload yang
 * benar-benar terjadi. Penanda yang rusak (bukan angka) diperlakukan
 * sebagai belum pernah reload. Bila sessionStorage tidak tersedia
 * (diblokir), reload diizinkan: tanpa penanda, putaran tidak dapat
 * dibuktikan maupun ditahan, dan menolak reload justru mengunci
 * pengguna pada halaman yang rusak.
 */
export function bolehReloadChunk(
  sekarang: number = Date.now(),
  kunci: string = KUNCI_RELOAD_PRELOAD,
): boolean {
  try {
    const terakhirMentah = sessionStorage.getItem(kunci);
    const terakhir = terakhirMentah === null ? NaN : parseInt(terakhirMentah, 10);
    if (Number.isFinite(terakhir) && sekarang - terakhir <= JENDELA_RELOAD_MS) {
      return false;
    }
    sessionStorage.setItem(kunci, String(sekarang));
    return true;
  } catch {
    return true;
  }
}
