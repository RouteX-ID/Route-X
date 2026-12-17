import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

// Galat field: kunci kamus (mengikuti saklar bahasa) atau pesan
// mentah backend apa adanya (pola Requests). Dipakai bersama
// halaman Users + kedua drawer anaknya.
export type GalatTampil = { kunci: KunciBahasa } | { mentah: string };
