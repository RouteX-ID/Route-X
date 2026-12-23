import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { kamusId } from './lib/bahasa/kamus-id';

// Sapuan triase VL PR #70–72 (B-1834, B-1835+B-1855, B-1837, B-1838) —
// penugasan [TUGAS-EKSEKUSI — ANTRIAN BERIKUTNYA] Agen A, issue #28
// komentar 7548464119, 9 Des 2026. Pengunci statis per butir: baca
// sumber produksi dan kunci kelas/teks hasil perbaikan
// (pola sensus B-1649 / sapuan 7 Des).
const baca = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf-8');

describe('Sapuan triase VL PR #70–72', () => {
  it('B-1834: tombol filter kategori CLI 44px di ponsel, 34px di desktop', () => {
    const s = baca('src/components/cli/CLIFilterToolbar.tsx');
    // KOREKSI Agen A (komentar 7551946569, disposisi Neon ronde 1):
    // desktop 34px sejajar bilah pencarian (B-1848), bukan 32px.
    expect(s).toContain('triggerClassName="min-h-[44px] sm:pointer-fine:min-h-[34px]"');
    expect(s).not.toContain('triggerClassName="min-h-[44px] sm:pointer-fine:min-h-[32px]"');
    expect(s).not.toContain('triggerClassName="min-h-[34px]"');
    // Kolom cari CLI: amendemen B-1759 (15 Des 2026) menaikkan input
    // teks pencarian ke 44px ponsel, desktop tetap 34px.
    expect(s).toContain('className="input-ringkas min-h-[44px] sm:pointer-fine:min-h-[34px] w-full');
  });

  it('B-1835+B-1855: area sentuh sakelar + tombol salin URL dasar kartu penyedia 44px di ponsel', () => {
    const s = baca('src/components/providers/ProviderCard.tsx');
    // Sakelar: visual tetap h-[28px] (Toggle); area sentuh diperluas
    // ::before 8px atas/bawah di ponsel (28px → 44px), mati di
    // desktop (sm:pointer-fine:before:hidden). Audit UI/UX Des 2026: token pindah
    // ke komponen bersama Toggle agar berlaku untuk semua sakelar.
    expect(baca('src/components/common/Toggle.tsx')).toContain(
      "before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 sm:pointer-fine:before:hidden",
    );
    // Tombol salin URL dasar: 44px di ponsel, 32px di desktop.
    // Sudah di main lewat PR #81 — di sini dikunci.
    expect(s).toContain('min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-[32px] sm:pointer-fine:min-w-[32px]');
    // Desktop tidak berubah: sakelar tetap tanpa min-h, tombol salin
    // tetap sm: 32px.
    expect(s).toContain("aria-label={t('penyedia.salinUrlDasarAria', { nama: p.display_name || p.name })}");
  });

  it('B-1837: pesan pemetaan model drawer memakai "Penyedia", bukan "Provider"', () => {
    for (const rel of [
      'src/components/routing/CreateRuleDrawer.tsx',
      'src/components/routing/EditRuleDrawer.tsx',
    ]) {
      const s = baca(rel);
      expect(s, rel).toContain('perutean.penyediaTidakMemetakan');
      expect(kamusId['perutean.penyediaTidakMemetakan']).toContain('Penyedia "{penyedia}"');
      expect(kamusId['perutean.penyediaTidakMemetakan']).toContain('Pilih penyedia yang menyediakan model ini');
      // Disposisi Neon ronde 1 PR #84: ujung kalimat juga diselaraskan
      // ("kosongkan target penyedia", selaras label "Target Penyedia
      // (Opsional)") — sisa "target provider" tidak boleh lolos.
      expect(kamusId['perutean.penyediaTidakMemetakan']).toContain('kosongkan target penyedia.');
      expect(s, rel).not.toContain('Provider "${');
      expect(s, rel).not.toContain('Pilih provider yang menyediakan model ini');
      expect(s, rel).not.toContain('target provider');
    }
  });

  it('B-1837: detail mode combo memakai "Endpoint Virtual:", bukan "Virtual Endpoint:"', () => {
    const s = baca('src/components/routing/types.ts');
    expect(s).toContain('perutean.detailEndpointVirtual'); expect(kamusId['perutean.detailEndpointVirtual']).toContain('Endpoint Virtual: {alias} · {jumlah} model');
    expect(s).not.toContain('Virtual Endpoint: ${alias}');
  });

  it('B-1838: EmptyState tanpa penimpaan py-6 — padding kembali standar panel', () => {
    const s = baca('src/components/common/EmptyState.tsx');
    // Disposisi Neon ronde 1 PR #84: bodyClassName hanya "text-center"
    // — padding badan mengikuti bawaan Card p-3 sm:p-5 sepenuhnya
    // (tanpa px-3 sm:px-5 redundan di samping bawaan Card).
    expect(s).toContain('bodyClassName="text-center"');
    expect(s).not.toContain('bodyClassName="px-3 sm:px-5 text-center"');
    expect(s).not.toContain('bodyClassName="px-3 py-6 sm:px-5 sm:py-6 text-center"');
    // Vertikal mengikuti bawaan Card p-3 sm:p-5 (12px ponsel /
    // 20px desktop); kedua halaman (Anggaran + Batas Laju di
    // Budgets.tsx) memakai EmptyState bersama tanpa penimpaan
    // per halaman — sensus: tidak ada py-6 di Budgets.tsx.
    expect(baca('src/components/common/Card.tsx')).toContain("cn('p-3 sm:p-5', bodyClassName)");
    const budgets = baca('src/pages/Budgets.tsx');
    expect(budgets).toContain('data-testid="budgets-empty-state"');
    expect(budgets).toContain('data-testid="limits-empty-state"');
    expect(budgets).not.toContain('py-6');
  });
});
