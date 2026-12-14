import { bahasaAktif, localeAktif } from './bahasa/inti';
// Formatter tanggal/waktu TERPUSAT id-ID 24 jam (Polesan P-01,
// Putaran Polesan UI/UX #1). Sebelum modul ini ada, permukaan web
// terbagi dua: sebagian memakai locale bawaan peramban (en-US —
// "4:07:24 PM", "Nov 20, 2026", "11/20/2026") dan sebagian sudah
// id-ID, sehingga fakta yang sama tampil dalam tiga rupa berbeda.
// Kini seluruh permukaan memakai satu pola Indonesia:
//   tanggal         "20 Nov 2026"
//   tanggal singkat "20 Nov"
//   waktu           "16.07.24"  (24 jam, pemisah titik)
//   waktu singkat   "16.07"
//   gabungan        "20 Nov 2026, 16.07"
// Permukaan yang sejak semula sudah id-ID (kartu Permintaan ponsel,
// Cadangan & Pemulihan, dsb.) TIDAK diubah perilakunya oleh modul ini.
// Input cacat dikembalikan apa adanya — pola permukaan lama — agar
// string mentah dari API tetap terlihat, bukan disembunyikan.

const dtfTanggal = (): Intl.DateTimeFormat => formatterTercache('dtfTanggal', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const dtfTanggalSingkat = (): Intl.DateTimeFormat => formatterTercache('dtfTanggalSingkat', {
  day: 'numeric',
  month: 'short',
});

const dtfWaktu = (): Intl.DateTimeFormat => formatterTercache('dtfWaktu', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const dtfWaktuSingkat = (): Intl.DateTimeFormat => formatterTercache('dtfWaktuSingkat', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dtfTanggalWaktu = (): Intl.DateTimeFormat => formatterTercache('dtfTanggalWaktu', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

// PR-I1: instans Intl per locale (cache dua bahasa) — saklar
// bahasa mengubah format seketika tanpa reload; en-GB 24 jam.
const cacheFormatter = new Map<string, Intl.DateTimeFormat>();
function formatterTercache(
  nama: string,
  opsi: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const kunci = `${localeAktif()}:${nama}`;
  let dtf = cacheFormatter.get(kunci);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat(localeAktif(), { ...opsi, hour12: false });
    cacheFormatter.set(kunci, dtf);
  }
  return dtf;
}

const keTanggal = (nilai: string | Date): Date | null => {
  if (nilai instanceof Date) return isNaN(nilai.getTime()) ? null : nilai;
  if (!nilai) return null;
  const d = new Date(nilai);
  return isNaN(d.getTime()) ? null : d;
};

const denganFormatter =
  (dtf: () => Intl.DateTimeFormat) =>
  (nilai: string | Date): string => {
    const d = keTanggal(nilai);
    if (!d) return typeof nilai === 'string' ? nilai : '';
    return dtf().format(d);
  };

/** "20 Nov 2026" */
export const formatTanggal = denganFormatter(dtfTanggal);

/** "20 Nov" — sumbu grafik rentang multi-hari. */
export const formatTanggalSingkat = denganFormatter(dtfTanggalSingkat);

/** "16.07.24" — 24 jam dengan detik. */
export const formatWaktu = denganFormatter(dtfWaktu);

/** "16.07" — 24 jam tanpa detik. */
export const formatWaktuSingkat = denganFormatter(dtfWaktuSingkat);

/** "20 Nov 2026, 16.07" */
export const formatTanggalWaktu = denganFormatter(dtfTanggalWaktu);

// Polesan Q-04 (Putaran Polesan UI/UX #2): durasi dan waktu relatif
// dipusatkan di sini dengan satuan Indonesia yang konsisten —
// dtk/mnt/jam/hari, mengikuti konvensi yang sudah dipakai panel
// Pemutus Sirkuit ("13 dtk"). Sebelumnya formatter di
// components/dashboard/utils.ts memakai singkatan Inggris
// ("17m 11s", "16m lalu", "5j lalu") bercampur kata penuh
// ("30 detik lalu", "3 hari lalu").

/** Durasi dari detik: 1031 → "17 mnt 11 dtk", 90061 → "1 hari 1 jam 1 mnt". */
export function formatDurasi(totalDetik?: number): string {
  const en = bahasaAktif() === 'en';
  if (!totalDetik || totalDetik < 0) return en ? '0s' : '0 dtk';
  const d = Math.floor(totalDetik / 86400);
  const h = Math.floor((totalDetik % 86400) / 3600);
  const m = Math.floor((totalDetik % 3600) / 60);
  const s = Math.floor(totalDetik % 60);
  if (d > 0) return en ? `${d}d ${h}h ${m}m` : `${d} hari ${h} jam ${m} mnt`;
  if (h > 0) return en ? `${h}h ${m}m ${s}s` : `${h} jam ${m} mnt ${s} dtk`;
  if (m > 0) return en ? `${m}m ${s}s` : `${m} mnt ${s} dtk`;
  return en ? `${s}s` : `${s} dtk`;
}

/**
 * Interval pekerjaan latar (Q-07): backend mengirim jadwal sebagai
 * string "every 12h" / "every 1m" / "every 1s" (formatSchedule di
 * internal/worker/worker.go; cadangan terakhirnya string durasi Go
 * seperti "1h30m0s", dan "manual" untuk interval <= 0). Di sini ia
 * diterjemahkan ke bentuk Indonesia "setiap 12 jam" / "setiap 1
 * menit" / "setiap 1 jam 30 menit" dengan satuan panjang. Bentuk
 * yang tidak dikenal dikembalikan apa adanya (jujur, tidak
 * dikarang) — sama seperti aturan helper label.
 */
export function formatIntervalPekerjaan(interval?: string | null): string {
  if (!interval) return '';
  const cocok = /^every\s+(.+)$/.exec(interval.trim());
  if (!cocok) return interval;
  const badan = cocok[1].trim();
  let total = 0;
  let sisa = badan;
  const pola: Array<[RegExp, number]> = [
    [/^(\d+(?:\.\d+)?)h/, 3600],
    [/^(\d+(?:\.\d+)?)m(?!s)/, 60],
    [/^(\d+(?:\.\d+)?)s/, 1],
    [/^(\d+(?:\.\d+)?)ms/, 0.001],
  ];
  for (const [re, pengali] of pola) {
    const m = re.exec(sisa);
    if (m) {
      total += parseFloat(m[1]) * pengali;
      sisa = sisa.slice(m[0].length);
    }
  }
  if (sisa !== '' || total <= 0) return interval;
  const en = bahasaAktif() === 'en';
  if (total < 1) {
    return en
      ? `every ${total} seconds`
      : `setiap ${String(total).replace('.', ',')} detik`;
  }
  const hari = Math.floor(total / 86400);
  const jam = Math.floor((total % 86400) / 3600);
  const menit = Math.floor((total % 3600) / 60);
  const detik = Math.round(total % 60);
  const bagian: string[] = [];
  if (en) {
    if (hari > 0) bagian.push(`${hari} ${hari === 1 ? 'day' : 'days'}`);
    if (jam > 0) bagian.push(`${jam} ${jam === 1 ? 'hour' : 'hours'}`);
    if (menit > 0) bagian.push(`${menit} ${menit === 1 ? 'minute' : 'minutes'}`);
    if (detik > 0) bagian.push(`${detik} ${detik === 1 ? 'second' : 'seconds'}`);
    return `every ${bagian.join(' ')}`;
  }
  if (hari > 0) bagian.push(`${hari} hari`);
  if (jam > 0) bagian.push(`${jam} jam`);
  if (menit > 0) bagian.push(`${menit} menit`);
  if (detik > 0) bagian.push(`${detik} detik`);
  return `setiap ${bagian.join(' ')}`;
}

/**
 * Polesan T-02 (Putaran Polesan UI/UX #5): durasi milidetik untuk
 * permukaan Permintaan dan KPI Dasbor. Di bawah 60 detik bentuk ms
 * yang sudah berjalan dipertahankan ("723 ms"); pada 60 detik ke atas
 * angka ms mentah tidak terbaca ("7234000 ms" untuk ±2 jam), jadi
 * dialihkan ke formatDurasi di atas ("2 jam 0 mnt 34 dtk"). Nilai
 * cacat/kosong jujur sebagai "-" (pola teksLatensiEvent inspektur).
 */
export function formatDurasiMs(ms?: number | null): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '-';
  if (ms < 60_000) return `${Math.round(ms)} ms`;
  return formatDurasi(ms / 1000);
}

/** Waktu relatif: "baru saja", "13 dtk lalu", "16 mnt lalu", "3 hari lalu". */
export function formatRelatif(nilai: string | Date): string {
  const d = keTanggal(nilai);
  if (!d) return bahasaAktif() === 'en' ? 'unknown time' : 'waktu tak dikenal';
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  const en = bahasaAktif() === 'en';
  if (diff < 5) return en ? 'just now' : 'baru saja';
  if (diff < 60) return en ? `${diff}s ago` : `${diff} dtk lalu`;
  const m = Math.floor(diff / 60);
  if (m < 60) return en ? `${m}m ago` : `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return en ? `${h}h ago` : `${h} jam lalu`;
  const hari = Math.floor(h / 24);
  return en ? `${hari}d ago` : `${hari} hari lalu`;
}

/** B-1666: label rentang waktu Bahasa Indonesia untuk kunci API —
 * satu sumber kebenaran bagi Dasbor dan Observabilitas. Kunci tak
 * dikenal dikembalikan apa adanya agar tidak pernah tampil kosong. */
const LABEL_RENTANG_WAKTU: Record<string, string> = {
  '1h': '1 Jam',
  '6h': '6 Jam',
  '24h': '24 Jam',
  '7d': '7 Hari',
  '30d': '30 Hari',
};

const LABEL_RENTANG_WAKTU_EN: Record<string, string> = {
  '1h': '1 Hour',
  '6h': '6 Hours',
  '24h': '24 Hours',
  '7d': '7 Days',
  '30d': '30 Days',
};

export function labelRentangWaktu(kunci: string): string {
  const peta =
    bahasaAktif() === 'en' ? LABEL_RENTANG_WAKTU_EN : LABEL_RENTANG_WAKTU;
  return peta[kunci] ?? kunci;
}
