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

export function formatUSD(value?: string | number | null, fractionDigits = 4): string {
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

  const fraction = fracDigits.join('').replace(/0+$/, '');
  return fraction.length > 0 ? `$${sign}${groupedWhole}.${fraction}` : `$${sign}${groupedWhole}`;
}

export type HasilParseJumlahUsd =
  | { ok: true; nilai: number }
  | { ok: false; pesan: string };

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
    return { ok: false, pesan: 'Jumlah anggaran wajib diisi.' };
  }
  if (!/^\d+(?:[.,]\d+)?$/.test(t)) {
    return {
      ok: false,
      pesan: 'Format jumlah tidak valid — gunakan angka biasa, mis. 10.5 atau 10,5 (tanpa pemisah ribuan).',
    };
  }
  const nilai = Number(t.replace(',', '.'));
  if (!Number.isFinite(nilai) || nilai <= 0) {
    return { ok: false, pesan: 'Jumlah anggaran harus lebih besar dari 0.' };
  }
  return { ok: true, nilai };
}

export function percentageOfDecimal(spent: string, limit: string): number {
  const parse = (value: string): { whole: string; fraction: string } | null => {
    const match = value.trim().match(DECIMAL_RE);
    if (!match || match[1] === '-') return null;
    return { whole: match[2], fraction: match[3] || '' };
  };

  const a = parse(spent || '0');
  const b = parse(limit || '0');
  if (a === null || b === null) return 0;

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
  const skala = Math.max(a.fraction.length, b.fraction.length, 1);
  const faktor = 10n ** BigInt(skala);
  const toScaled = (p: { whole: string; fraction: string }): bigint =>
    BigInt(p.whole) * faktor + BigInt(p.fraction.padEnd(skala, '0'));

  const numerator = toScaled(a);
  const denominator = toScaled(b);
  if (denominator === 0n) return 0;
  const rounded = (numerator * 100n + denominator / 2n) / denominator;
  return Number(rounded > 100n ? 100n : rounded);
}
