/**
 * b1635-inspector-kartu.spec.tsx — spesifikasi pengunci B-1635.
 *
 * Arahan Arpay 22 Nov 2026 (tangkapan layar Inspector di preview
 * live): "Ukuran dialog atau drawer nya di view mobile besar kali" —
 * Inspector Permintaan adalah satu-satunya overlay full-bleed di
 * ponsel (bottom-sheet lebar penuh, margin 0, sudut atas saja),
 * sedangkan semua dialog/drawer lain berbentuk kartu bermargin
 * (358px, margin 16px). Varian `sheetOnMobile` pada Modal kini
 * berjangkar bawah dengan margin 12px keliling + sudut penuh,
 * sehingga Inspector tampil sebagai kartu seperti overlay lain.
 * Desktop dan varian kartu biasa tidak berubah.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const modal = readFileSync(
  resolve(process.cwd(), 'src/components/common/Modal.tsx'),
  'utf8',
);

describe('B-1635 Inspector sebagai kartu bermargin di ponsel', () => {
  it('pembungkus sheetOnMobile bermargin 12px di ponsel', () => {
    expect(modal).toContain(
      "sheetOnMobile ? 'items-end p-3 sm:items-center sm:p-4' : 'items-center p-4'",
    );
    expect(modal).not.toContain("'items-end p-0 sm:items-center sm:p-4'");
  });

  it('panel sheetOnMobile bersudut penuh + tinggi dibatasi 85dvh di ponsel', () => {
    // B-1636 DS-05: radius kini 20px di SEMUA lebar (sm:rounded-card
    // dihapus — satu komponen tidak lagi dua radius lintas breakpoint);
    // sisa asersi B-1635 (sudut penuh + 85dvh) tidak berubah.
    expect(modal).toContain(
      "sheetOnMobile ? 'rounded-[20px] max-h-[85dvh] sm:max-h-[90dvh] animate-sheet-up sm:animate-fade-in'",
    );
    expect(modal).not.toContain('rounded-t-[20px]');
    expect(modal).not.toContain('max-h-[92dvh]');
  });
});
