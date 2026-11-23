import { describe, it, expect } from 'vitest';
import { formatToken } from './formatToken';

// Polesan P-07 (Putaran Polesan UI/UX #1): satu aturan format jumlah
// token untuk Dasbor + Observabilitas. Pohon lama: Dasbor memformat
// lokal "(n/1000).toFixed(1)k" (48 token tampil "0.0k") sementara
// Observabilitas memakai angka penuh + akhiran " tok" — fakta yang
// sama tampil dua rupa. Modul ini belum ada di pohon lama.

describe('formatToken bersama (P-07)', () => {
  it('di bawah 1000: angka penuh id-ID', () => {
    expect(formatToken(0)).toBe('0');
    expect(formatToken(48)).toBe('48');
    expect(formatToken(999)).toBe('999');
  });

  it('ribuan: ringkas satu desimal koma id-ID + akhiran k', () => {
    expect(formatToken(1000)).toBe('1,0k');
    expect(formatToken(1234)).toBe('1,2k');
    expect(formatToken(999_499)).toBe('999,5k');
  });

  it('jutaan: ringkas satu desimal + akhiran M', () => {
    expect(formatToken(1_000_000)).toBe('1,0M');
    expect(formatToken(2_540_000)).toBe('2,5M');
  });

  it('tak hingga / NaN jatuh ke 0', () => {
    expect(formatToken(Number.NaN)).toBe('0');
    expect(formatToken(Number.POSITIVE_INFINITY)).toBe('0');
  });
});
