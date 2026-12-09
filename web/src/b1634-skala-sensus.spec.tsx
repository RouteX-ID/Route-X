/**
 * b1634-skala-sensus.spec.tsx — spesifikasi pengunci B-1634 (S-01…S-05).
 *
 * Sensus skala mobile keseluruhan proyek (22 Nov 2026) menemukan lima
 * penyimpangan dari standar skala mobile yang dikunci B-1632/B-1633:
 *  S-01 input pencarian Command Palette berfon 16px di ponsel (terlewat
 *       dari rollout `input-ringkas`; fon rancangannya text-sm desktop).
 *  S-02 kotak pencarian Permintaan setinggi 44px di ponsel
 *       (`min-h-[44px]`), sedangkan kotak pencarian/filter lain 30–34px.
 *  S-03 cangkang Modal bersama ber-padding dalam 20px di ponsel
 *       (kepala px-5, isi p-5, kaki px-5) — paling terasa pada Inspector
 *       Permintaan yang berupa bottom-sheet lebar penuh bermargin 0.
 *  S-04 bar ciut Panduan Cepat ber-padding horizontal 14px (px-3.5) —
 *       satu-satunya panel samar yang bukan 12px di ponsel.
 *  S-05 tombol label aksi pada kartu entri audit mobile setinggi ±16px
 *       (text-xs tanpa padding) — target sentuh terkecil di proyek.
 * S-06 (sakelar/chip CLI yang lebih KECIL dari acuan) TERCATAT tanpa
 * perbaikan — arahnya berlawanan dengan keluhan (terlalu besar).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const baca = (rel: string) =>
  readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

describe('B-1634 skala mobile hasil sensus', () => {
  it('S-01: input Command Palette ringkas di ponsel, ukuran desktop utuh', () => {
    const src = baca('components/layout/CommandPalette.tsx');
    expect(src).toContain('input-ringkas');
    expect(src).toContain('text-xs sm:text-sm');
  });

  it('S-02: kotak pencarian Permintaan tidak lagi min-h 44px di ponsel', () => {
    const src = baca('components/requests/RequestFilterBar.tsx');
    expect(src).toContain('input-ringkas w-full min-h-[34px] sm:min-h-[36px]');
    expect(src).not.toContain('input-ringkas w-full min-h-[44px]');
  });

  it('S-03: cangkang Modal ber-padding simetris Drawer (diperbarui B-1636)', () => {
    // B-1634 menyetel Modal ke 12/20 mengikuti standar panel saat itu.
    // Standar Tata Letak B-1636 baris 7 (putusan pemilik 22 Nov 2026)
    // menaikkan padding dialog/drawer ke 16 ponsel / 24 desktop,
    // identik Drawer — asersi ini kini mengunci nilai standar baru;
    // yang tetap dari S-03: padding 20px rata di ponsel sudah hilang.
    // B-1674 (25 Nov 2026): vertikal kepala/kaki 14px (py-3.5, luar
    // grid 4px) dinaikkan ke 16px (py-4) — kini sungguh 16/24.
    const src = baca('components/common/Modal.tsx');
    expect(src).toContain('px-4 py-4 sm:px-6 sm:py-4 border-b border-border');
    expect(src).toContain('p-4 sm:p-6 overflow-y-auto');
    expect(src).toContain('px-4 py-4 sm:px-6 sm:py-4');
    expect(src).not.toContain('justify-between px-5 py-4');
    expect(src).not.toContain('className="p-5 overflow-y-auto flex-1 scrollbar-thin"');
  });

  it('S-04: bar ciut Panduan Cepat px-3 di ponsel, px-5 di desktop', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).toContain('h-10 px-3 sm:px-5 bg-bg-surface-1/40');
    expect(src).not.toContain('h-10 px-3.5 bg-bg-surface-1/40');
  });

  it('S-05: tombol label aksi audit mobile punya kawasan sentuh 44px (B-1863)', () => {
    // B-1863 (9 Des 2026): kawasan sentuh vertikal kartu ponsel naik
    // dari 28px ke 44px. Ronde 1 Neon PR #83: kompensasi dibatasi
    // -my-3 (12px = padding kartu py-3) agar tidak menembus batas
    // kartu, dan min-w-[44px] agar label pendek tetap 44px lebarnya.
    // Instans tabel desktop (min-h-[28px]) sengaja tidak diubah (DS-10).
    const src = baca('pages/AuditLogs.tsx');
    expect(src).toContain('py-1.5 -my-3 min-h-[44px] min-w-[44px]');
    expect(src).not.toContain('py-1.5 -my-1.5 min-h-[28px]');
    expect(src).not.toContain('-my-3.5');
  });
});
