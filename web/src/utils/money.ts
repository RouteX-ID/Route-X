import { t } from '../lib/bahasa/inti';
import type { KunciBahasa } from '../lib/bahasa/kamus-id';

const DECIMAL_RE = /^(-?)(\d+)(?:\.(\d+))?$/;
const MAX_FRACTION_DIGITS = 20;

// B-1501: String(number) untuk bilangan finite yang sangat besar/kecil
// menghasilkan notasi ilmiah ("1e+21", "5e-8") yang tidak cocok dengan
// DECIMAL_RE, sehingga nilai sah jatuh ke cabang "tak sah" dan tampil
// $0. Perluas notasi ilmiah menjadi string desimal persis (geser titik
// desimal pada digit mantissa — tanpa aritmetika biner) sebelum
// pencocokan, agar pembulatan half-up string di bawah tetap berlaku.
const NOTASI_ILMIAH_RE = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/;

function perluasNotasiIlmiah(s: string): string {
  const m = s.match(NOTASI_ILMIAH_RE);
  if (!m) return s;
  const [, sign, whole, frac = '', expStr] = m;
  const digits = whole + frac;
  const titik = whole.length + Number(expStr);
  if (titik <= 0) return `${sign}0.${'0'.repeat(-titik)}${digits}`;
  if (titik >= digits.length) return `${sign}${digits}${'0'.repeat(titik - digits.length)}`;
  return `${sign}${digits.slice(0, titik)}.${digits.slice(titik)}`;
}

// digitMinimum: pecahan yang selalu ditampilkan walau nol. Bawaan 0
// membuang nol ekor; jumlah uang yang dibandingkan berdampingan (kartu
// anggaran) memakai 2 agar terbaca sebagai dolar dan sen.
export function formatUSD(
  value?: string | number | null,
  fractionDigits = 4,
  digitMinimum = 0,
): string {
  const digits = Number.isInteger(fractionDigits)
    ? Math.min(MAX_FRACTION_DIGITS, Math.max(0, fractionDigits))
    : 4;
  const normalized = perluasNotasiIlmiah(typeof value === 'number'
    ? (Number.isFinite(value) ? String(value) : '')
    : String(value ?? '0').trim());
  const match = normalized.match(DECIMAL_RE);
  if (!match) return digits === 0 ? '$0' : '$0.' + '0'.repeat(digits);

  const [, sign, rawWhole, rawFraction = ''] = match;

  // Pembulatan half-up pada STRING desimal (audit3 V-FJ-08): versi lama
  // memotong pecahan begitu saja, sehingga biaya selalu tampil lebih kecil
  // dari nilai sebenarnya (1.999 pada 2 digit menjadi $1.99, bukan $2.00).
  // Bekerja pada string — bukan Number — agar presisi nilai uang tidak
  // hilang ke galat biner. Digit pertama yang terpotong >= '5' menaikkan
  // digit terakhir yang dipertahankan, merambat sampai ke bagian bulat.
  const wholeDigits = rawWhole.replace(/^0+(?=\d)/, '').split('').map((c) => c.charCodeAt(0) - 48);
  const keptFraction = rawFraction.slice(0, digits).padEnd(digits, '0');
  const fracDigits = keptFraction.split('').map((c) => c.charCodeAt(0) - 48);
  const dropped = rawFraction.length > digits ? rawFraction[digits] : undefined;
  if (dropped !== undefined && dropped >= '5') {
    let carry = 1;
    for (let i = fracDigits.length - 1; i >= 0 && carry === 1; i--) {
      const next = fracDigits[i] + 1;
      fracDigits[i] = next % 10;
      carry = next === 10 ? 1 : 0;
    }
    for (let i = wholeDigits.length - 1; i >= 0 && carry === 1; i--) {
      const next = wholeDigits[i] + 1;
      wholeDigits[i] = next % 10;
      carry = next === 10 ? 1 : 0;
    }
    if (carry === 1) wholeDigits.unshift(1);
  }

  const groupedWhole = wholeDigits.join('').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (digits === 0) return `$${sign}${groupedWhole}`;

  const fraction = fracDigits.join('').replace(/0+$/, '').padEnd(Math.min(digitMinimum, digits), '0');
  return fraction.length > 0 ? `$${sign}${groupedWhole}.${fraction}` : `$${sign}${groupedWhole}`;
}

export type HasilParseJumlahUsd =
  | { ok: true; nilai: number }
  // PR-I3 (temuan Blacksmith #3): kunci galat bertipe agar
  // pemanggil menyimpan kunci (mengikuti ganti bahasa); pesan
  // dipertahankan untuk pemanggil lama pada bahasa saat parse.
  | { ok: false; kunci: KunciBahasa; pesan: string };

const galatJumlah = (kunci: KunciBahasa): HasilParseJumlahUsd => ({
  ok: false,
  kunci,
  pesan: t(kunci),
});

/**
 * Mengurai jumlah USD yang diketik operator (audit3 V-FF-07).
 *
 * Versi lama memakai Number(teks) mentah: "10,5" (koma desimal yang wajar
 * diketik operator Indonesia) menjadi NaN lalu diperlakukan sebagai "tanpa
 * anggaran" — kunci lahir tanpa batas anggaran sementara toast menyatakan
 * sukses penuh. Fungsi ini menerima titik ATAU koma sebagai pemisah desimal
 * (satu saja), menolak notasi ilmiah/teks/ribuan ambigu, dan mengembalikan
 * pesan galat yang bisa ditampilkan apa adanya.
 */
export function parseJumlahUsd(teks: string): HasilParseJumlahUsd {
  const t = teks.trim();
  if (t === '') {
    return galatJumlah('umum.jumlahAnggaranWajib');
  }
  if (!/^\d+(?:[.,]\d+)?$/.test(t)) {
    return galatJumlah('umum.formatJumlahTidakValid');
  }
  const nilai = Number(t.replace(',', '.'));
  if (!Number.isFinite(nilai) || nilai <= 0) {
    return galatJumlah('umum.jumlahAnggaranHarusPositif');
  }
  return { ok: true, nilai };
}

function parseDesimalNonNegatif(
  value: string,
): { whole: string; fraction: string } | null {
  const match = value.trim().match(DECIMAL_RE);
  if (!match || match[1] === '-') return null;
  return { whole: match[2], fraction: match[3] || '' };
}

// Skala kedua operand ke BigInt pada presisi penuhnya (tanpa
// pembulatan/pemotongan digit), atau null bila salah satu tak sah.
function skalaDesimal(
  spent: string,
  limit: string,
): { numerator: bigint; denominator: bigint; skala: number } | null {
  const a = parseDesimalNonNegatif(spent || '0');
  const b = parseDesimalNonNegatif(limit || '0');
  if (a === null || b === null) return null;
  const skala = Math.max(a.fraction.length, b.fraction.length, 1);
  const faktor = 10n ** BigInt(skala);
  const toScaled = (p: { whole: string; fraction: string }): bigint =>
    BigInt(p.whole) * faktor + BigInt(p.fraction.padEnd(skala, '0'));
  return { numerator: toScaled(a), denominator: toScaled(b), skala };
}

export function percentageOfDecimal(spent: string, limit: string): number {
  const diskala = skalaDesimal(spent, limit);
  if (diskala === null) return 0;
  const { numerator, denominator } = diskala;

  // B-1517 O-6: versi lama menskala kedua operand ke 8 digit
  // pecahan dengan MEMOTONG digit selebihnya, sehingga persen bisa
  // meleset dari nilai sebenarnya (0.111666667/0.333333333 tampil
  // 33, seharusnya 34; spent 0.000000005 terhadap limit 0.00000001
  // tampil 0, seharusnya 50). Membulatkan operand ke 8 digit lebih
  // dulu juga salah (pembulatan ganda: 0.334999995/1 menjadi 34,
  // seharusnya 33). Kini kedua operand diskala pada presisi
  // penuhnya — satu-satunya pembulatan adalah pembulatan half-up
  // persen akhir di bawah, sama seperti yang diklaim spec fungsi
  // ini (33.333 -> 33, 66.666 -> 67).
  if (denominator === 0n) return 0;
  const rounded = (numerator * 100n + denominator / 2n) / denominator;
  return Number(rounded > 100n ? 100n : rounded);
}

/**
 * Persen pemakaian untuk TEKS: pembulatan yang sama dengan
 * percentageOfDecimal tetapi tanpa dipotong di 100 — pemakaian 250%
 * harus terbaca 250%, bukan 100%. Lebar batang tetap memakai
 * percentageOfDecimal.
 */
export function persenTanpaBatasAtas(value: string, total: string): number {
  const diskala = skalaDesimal(value, total);
  if (diskala === null || diskala.denominator === 0n) return 0;
  const { numerator, denominator } = diskala;
  return Number((numerator * 100n + denominator / 2n) / denominator);
}

/**
 * Apakah pemakaian mentah sudah mencapai ambang persen tertentu —
 * perbandingan cross-multiply eksak spent*100 >= limit*ambang,
 * sama seperti ShouldAlertThreshold backend (policy/budgets.go).
 * Berbeda dari percentageOfDecimal yang MEMBULATKAN untuk tampilan:
 * 79,6% tampil "80%" tetapi belum mencapai ambang 80, dan 99,6%
 * tampil "100%" tetapi belum terlampaui. Ambang <= 0 berarti
 * peringatan mati (semantik backend), limit 0/tak sah = belum.
 */
export function persenMentahMencapai(
  spent: string,
  limit: string,
  ambangPersen: number,
): boolean {
  if (!Number.isFinite(ambangPersen) || ambangPersen <= 0) return false;
  const diskala = skalaDesimal(spent, limit);
  if (diskala === null || diskala.denominator === 0n) return false;
  // Ambang anggaran adalah bilangan bulat 1-100; pecahan ambang
  // diskalakan ke per-mille agar cross-multiply tetap eksak.
  const ambangMili = BigInt(Math.round(ambangPersen * 1000));
  return diskala.numerator * 100n * 1000n >= diskala.denominator * ambangMili;
}

/**
 * Selisih anggaran eksak (D12): sisa bila terpakai <= batas, kelebihan
 * bila di atasnya, dihitung BigInt di atas skalaDesimal yang sama —
 * bukan aritmetika Number untuk uang (0.3 - 0.1 tidak boleh menjadi
 * 0.19999999999999998). Nilai dikembalikan sebagai string desimal
 * persis untuk diformat formatUSD pemanggil. Batas 0/tidak sah atau
 * terpakai tidak sah/negatif = null: pemanggil menyembunyikan baris
 * sisa, bukan menampilkannya sebagai "tanpa batas = sisa penuh".
 */
export function selisihAnggaranUsd(
  spent: string,
  limit: string,
): { jenis: 'sisa' | 'melebihi'; nilai: string } | null {
  const diskala = skalaDesimal(spent, limit);
  if (diskala === null || diskala.denominator === 0n) return null;
  const selisih = diskala.denominator - diskala.numerator;
  const mutlak = selisih < 0n ? -selisih : selisih;
  const digit = mutlak.toString().padStart(diskala.skala + 1, '0');
  const bulat = digit.slice(0, digit.length - diskala.skala);
  const pecahan = digit.slice(digit.length - diskala.skala).replace(/0+$/, '');
  return {
    jenis: selisih < 0n ? 'melebihi' : 'sisa',
    nilai: pecahan ? `${bulat}.${pecahan}` : bulat,
  };
}
