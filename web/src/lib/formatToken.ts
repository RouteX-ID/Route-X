import { localeAktif } from './bahasa/inti';
// Polesan P-07: satu aturan format jumlah token untuk semua
// permukaan — <1000 angka penuh, >=1000 ringkas satu desimal
// mengikuti locale id-ID ("1,2k"), >=1jt "M" dengan aturan sama.
const ringkas = (n: number, pembagi: number) =>
  (n / pembagi).toLocaleString(localeAktif(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

export function formatToken(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${ringkas(n, 1_000_000)}M`;
  if (n >= 1000) return `${ringkas(n, 1000)}k`;
  return n.toLocaleString(localeAktif());
}

// Polesan Q-04 (Putaran Polesan UI/UX #2): angka penuh, persen, dan
// ukuran berkas ikut dipusatkan di sini. Sebelumnya permukaan memakai
// toLocaleString() TANPA locale (hasilnya mengikuti locale peramban —
// "100,000" en-US pada peramban Inggris) dan toFixed(1) ("55.0%",
// "273.5 KB" berdesimal titik). Kini semuanya id-ID: ribuan bertanda
// titik, desimal koma.

/** Angka penuh id-ID: 100000 → "100.000". */
export function formatAngka(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString(localeAktif());
}

/** Desimal id-ID polos: 2.5 → "2,5" (untuk satuan seperti MB/s, inti). */
export function formatDesimal(n: number, desimal = 1): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString(localeAktif(), {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  });
}

/** Persen id-ID: 55 → "55,0%". */
export function formatPersen(n: number, desimal = 1): string {
  if (!Number.isFinite(n)) return '0%';
  return `${formatDesimal(n, desimal)}%`;
}

/** Ukuran berkas id-ID tangga 1024: 280320 → "273,8 KB". */
export function formatByte(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    sizes.length - 1,
  );
  if (i === 0) return `${Math.round(bytes)} B`;
  return `${(bytes / Math.pow(k, i)).toLocaleString(localeAktif(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} ${sizes[i]}`;
}
