import { describe, it, expect } from 'vitest';
import { formatUSD } from './money';

// Pengunci regresi (Putaran Bersih #41): formatUSD menormalisasi input `number` lewat String(value).
// Untuk bilangan finite yang sangat besar/kecil, String() menghasilkan
// notasi ilmiah ("1e+21", "5e-8") yang TIDAK cocok dengan DECIMAL_RE,
// sehingga fungsi jatuh ke cabang "tak sah" dan menampilkan $0 —
// angka uang yang salah total untuk nilai yang sah.
describe('B-1501 formatUSD × notasi ilmiah bawaan Number', () => {
  it('KONTROL: nilai desimal biasa terformat benar', () => {
    expect(formatUSD(1234.56, 2)).toBe('$1,234.56');
    expect(formatUSD('1.999', 2)).toBe('$2');
  });

  it('bilangan besar finite tidak tampil $0', () => {
    expect(formatUSD(1e21)).toBe('$1,000,000,000,000,000,000,000');
  });

  it('bilangan kecil finite pada 8 digit tidak tampil $0', () => {
    expect(formatUSD(0.00000005, 8)).toBe('$0.00000005');
  });
});
