/**
 * b1636-padding-dialog.spec.tsx — spesifikasi pengunci B-1636 baris 7
 * Standar Tata Letak (docs/standar-tata-letak.md).
 *
 * Putusan pemilik 22 Nov 2026: padding dalam dialog/drawer mengikuti
 * rentang referensi resmi (Material 3 dialog 24dp; Carbon 16px) —
 * **16px di ponsel, 24px di desktop** — dan cangkang Modal memakai
 * angka yang PERSIS sama dengan Drawer, agar kedua primitif overlay
 * simetris. Ini membalik sebagian B-1634 (yang menyetel Modal ke
 * 12/20 mengikuti standar panel); spec B-1634 S-03 diselaraskan.
 * Panel halaman TIDAK berubah (12px ponsel, putusan baris 3).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const baca = (rel: string) =>
  readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

describe('B-1636 padding dialog/drawer 16/24 simetris', () => {
  it('kepala Modal identik dengan kepala Drawer (16 ponsel / 24 desktop)', () => {
    const modal = baca('components/common/Modal.tsx');
    const drawer = baca('components/common/Drawer.tsx');
    // B-1674: py-3.5 (14px) -> py-4 (16px) agar vertikal kepala
    // sungguh 16px sesuai judul standar baris ini.
    const kepala = 'px-4 py-4 sm:px-6 sm:py-4';
    expect(modal).toContain(`justify-between ${kepala} border-b border-border`);
    expect(drawer).toContain(`justify-between ${kepala} border-b border-border`);
  });

  it('isi Modal 16px di ponsel, 24px di desktop', () => {
    const modal = baca('components/common/Modal.tsx');
    expect(modal).toContain('p-4 sm:p-6 overflow-y-auto');
    expect(modal).not.toContain('p-3 sm:p-5 overflow-y-auto');
  });

  it('kaki Modal identik dengan kaki Drawer', () => {
    const modal = baca('components/common/Modal.tsx');
    const drawer = baca('components/common/Drawer.tsx');
    const kaki = 'px-4 py-4 sm:px-6 sm:py-4';
    expect(modal).toContain(kaki);
    expect(drawer).toContain(kaki);
    expect(modal).not.toContain('px-3 py-3 sm:px-5 sm:py-3.5');
  });
});
