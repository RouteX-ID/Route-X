// Tumpukan overlay bersama (audit3 V-FF-20).
//
// Modul ini menyimpan urutan lapisan overlay (Drawer/Modal/
// CommandPalette/sidebar mobile) yang sedang terbuka. Konsumen
// aktifnya kini satu: penjaga pintasan global di App memakai
// adaLapisanTerbuka() agar Ctrl/⌘+K tidak membuka palet perintah di
// atas lapisan lain yang sedang terbuka (B-809).
//
// Riwayat: tumpukan ini lahir untuk semantik Escape — dulu setiap
// lapisan memasang listener Escape sendiri di window sehingga satu
// tekanan Escape menutup SEMUA lapisan sekaligus; penanda.teratas()
// adalah penjaga yang membuat hanya lapisan teratas yang menanggapi.
// B-1522 (keputusan Arpay 18 Nov 2026) menghilangkan fitur Escape
// dari seluruh aplikasi: seluruh handler Escape dan API teratas()
// dibuang, yang tersisa hanya pendaftaran masuk/keluar lapisan.

const tumpukan: symbol[] = [];

/** Penanda satu lapisan: masuk/keluar tumpukan selama lapisan terbuka. */
export function buatPenandaOverlay(): { id: symbol; masuk: () => void; keluar: () => void } {
  const id = Symbol('overlay');
  return {
    id,
    masuk: () => {
      if (!tumpukan.includes(id)) tumpukan.push(id);
    },
    keluar: () => {
      const idx = tumpukan.indexOf(id);
      if (idx >= 0) tumpukan.splice(idx, 1);
    },
  };
}

/** Benar bila saat ini ada lapisan overlay yang terbuka. Dipakai penjaga
 *  pintasan global (Ctrl/⌘+K di App) agar tidak membuka lapisan baru di
 *  atas lapisan yang sedang terbuka (B-809). */
export function adaLapisanTerbuka(): boolean {
  return tumpukan.length > 0;
}
