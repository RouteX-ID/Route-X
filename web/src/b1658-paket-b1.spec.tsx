// B-1658/B-1660/B-1656/B-1664 (Paket B1) — spec pengunci permukaan:
// (1) kartu bersarang diratakan (chip telemetri CircuitBreakers tanpa
//     kotak, ubin langkah/resep QuickStartGuide tanpa bingkai);
// (2) padding ganda Card (akar + badan) hilang di semua pemakai yang
//     terdaftar — padding hidup di bodyClassName saja;
// (3) bilah CLI samar dengan padding baku p-3 sm:p-5;
// (4) deviasi internal Select (input-ringkas, radius sheet 20px,
//     handle 32px); (5) label Segarkan DomainTab tampil di ponsel.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';

const AKAR_SRC = join(__dirname);
const baca = (rel: string) => readFileSync(join(AKAR_SRC, rel), 'utf8');

// Susulan review PR #15 butir 1/5: pindai SELURUH pohon produksi
// (bukan daftar berkas statis) untuk pola padding akar <Card>,
// dalam bentuk string maupun template literal.
const kumpulkanTsx = (dir: string, awalan = ''): string[] => {
  const hasil: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = awalan ? `${awalan}/${e.name}` : e.name;
    if (e.isDirectory()) hasil.push(...kumpulkanTsx(join(dir, e.name), rel));
    else if (e.name.endsWith('.tsx') && !e.name.endsWith('.spec.tsx')) hasil.push(rel);
  }
  return hasil;
};

describe('B-1658: kartu bersarang diratakan', () => {
  it('chip telemetri CircuitBreakers tanpa kotak berbingkai', () => {
    const s = baca('components/health/CircuitBreakersPanel.tsx');
    expect(s).not.toContain('rounded-lg bg-bg-surface-1 border border-border/60 text-center');
    expect(s).not.toContain('bg-bg-surface-1/90');
    expect(s).toContain('perutean.penyediaDipantau'); expect(kamusId['perutean.penyediaDipantau']).toContain('Penyedia Dipantau');
  });

  it('ubin langkah & resep QuickStartGuide tanpa bingkai sendiri', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).not.toContain('bg-bg-surface-1/60 border border-border/80');
  });
});

describe('B-1660: padding ganda Card hilang (padding hanya di badan)', () => {
  const berkasBadan: Array<[string, string]> = [
    // Refaktor UI/UX Des 2026: SystemHealthSection (Card ber-badan
    // p-3 sm:p-5) dipecah ke panel Kesehatan Sistem tanpa Card — padding
    // baku 12/20px kini pada satu kelas panel bersama.
    ['components/health/kelas.ts', "'rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5'"],
    // Tahap 2 Pantau: Integrasi CLI (Akses) belum migrasi.
    ['components/cli/CLIEnvBanner.tsx', 'bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between"'],
    // Tahap 4 Akses: anggaran & batas laju = baris dalam satu panel
    // daftar (tanpa Card per item); padding baku ada pada barisnya.
    ['components/budgets/BudgetCard.tsx', 'className="p-3 sm:px-5 sm:py-4 grid'],
    ['components/budgets/RateLimitCard.tsx', 'className="p-3 sm:px-5 sm:py-4 grid'],
    ['components/users/TabelPengguna.tsx', 'bodyClassName="p-3 sm:p-5 space-y-3"'],
    ['pages/Budgets.tsx', 'className="p-3 sm:px-5 sm:py-4 grid'],
    ['pages/Egress.tsx', 'bodyClassName="p-3 sm:p-5 text-center"'], // B-1901: ritme panel standar
    ['components/client/DaftarKunciKlien.tsx', 'bodyClassName="p-3 sm:p-5 text-center text-xs text-text-muted"'], // B-1901
  ];

  it.each(berkasBadan)('%s memakai bodyClassName baku', (rel, pola) => {
    expect(baca(rel)).toContain(pola);
  });

  it('tidak ada <Card> dengan padding pada className akar di berkas produksi', () => {
    const pelanggar: string[] = [];
    for (const [rel] of berkasBadan) {
      const s = baca(rel);
      if (/<Card[^>]*className="[^"]*\bp-\d/.test(s)) pelanggar.push(rel);
    }
    expect(pelanggar).toEqual([]);
  });

  it('pindaian global: nol <Card> ber-padding akar di seluruh pohon produksi', () => {
    // Susulan review PR #16: cakupan utilitas diperluas (sisi +
    // awalan md:/lg:/xl:). Batas yang diketahui dan dicatat jujur:
    // (1) [^>]* berhenti pada '>' pertama, jadi prop callback berisi
    // '=>' sebelum className dapat luput; (2) bentuk
    // className={cn(...)} tidak tercakup kedua pola (kutip/template
    // literal saja). Kedua pola itu tidak dipakai pemakai <Card>
    // saat ini — sensus manual PR #15/#16 membuktikannya.
    const polaKutip = /<Card\b[^>]*className="[^"]*\b(?:(?:max-)?(?:sm|md|lg|xl|2xl):)?p[xytrblse]?-(?:\d|\[)/;
    const polaTemplate = /<Card\b[^>]*className=\{`[^`]*\b(?:(?:max-)?(?:sm|md|lg|xl|2xl):)?p[xytrblse]?-(?:\d|\[)/;
    const pelanggar: string[] = [];
    for (const rel of kumpulkanTsx(AKAR_SRC)) {
      const s = baca(rel);
      if (polaKutip.test(s) || polaTemplate.test(s)) pelanggar.push(rel);
    }
    expect(pelanggar).toEqual([]);
  });

  it('EmptyState: padding di badan, bukan akar (susulan review PR #15)', () => {
    const s = baca('components/common/EmptyState.tsx');
    // B-1774 (6 Des 2026, temuan Verifikasi Live PR #54): padding
    // badan mengikuti standar panel di semua sisi (12px/20px);
    // nilai lama p-6 sm:p-8 (24/32px) adalah Penyimpangan Sadar #4
    // yang kini ditutup mengikuti rekomendasi Neon + instruksi Arpay.
    // B-1838 (triase VL PR #70-72, keputusan Agen A mengikat):
    // penimpaan py-6 sm:py-6 dicabut — padding badan mengikuti
    // bawaan Card p-3 sm:p-5 sepenuhnya (12px ponsel / 20px
    // desktop di semua sisi), menggantikan klaim vertikal 24px
    // ronde 2 PR #56. Disposisi Neon ronde 1 PR #84: bodyClassName
    // hanya "text-center" (tanpa px-3 sm:px-5 redundan).
    expect(s).toContain('bodyClassName="text-center"');
    expect(s).not.toContain('bodyClassName="px-3 sm:px-5 text-center"');
    expect(s).not.toContain('bodyClassName="px-3 py-6 sm:px-5 sm:py-6 text-center"');
    expect(s).not.toContain('bodyClassName="p-6 sm:p-8 text-center"');
  });

  it('bawaan badan Card = p-3 sm:p-5 (Standar baris 3)', () => {
    expect(baca('components/common/Card.tsx')).toContain("cn('p-3 sm:p-5', bodyClassName)");
  });

  it('CircuitBreakersPanel: blok status rata berpemisah (B-1668), kartu breaker p-3 sm:p-5, Segarkan 44px', () => {
    const s = baca('components/health/CircuitBreakersPanel.tsx');
    // B-1668: blok status tidak lagi kotak berbingkai di dalam panel.
    expect(s).not.toContain('rounded-xl bg-bg-surface-2/60');
    // Refaktor UI/UX Des 2026: blok status tetap rata berpemisah garis
    // atas; kartu breaker p-3 sm:p-5 diganti BARIS padat (tanpa panel
    // di dalam panel); Segarkan memakai Button sm (44px ponsel).
    expect(s).toContain('mt-3 pt-3 border-t border-border/60');
    expect(s).not.toContain('p-3 sm:p-5 rounded-xl border flex flex-col');
    expect(s).toMatch(/size="sm"[\s\S]{0,200}aria-label=\{t\('perutean\.segarkanSirkuitAria'\)\}/);
  });

  it('DomainTab: tombol Segarkan self-start di ponsel', () => {
    expect(baca('components/settings/DomainTab.tsx')).toContain('self-start md:self-auto');
  });

  it('bilah filter & kunci CLI samar + padding baku', () => {
    // Tahap 2 Pantau: Integrasi CLI (Akses) belum migrasi — asersi perilaku saat ini;
    // bentuk final refaktor menyusul pada tahapnya.
    expect(baca('components/cli/CLIFilterToolbar.tsx')).toContain(
      'bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60',
    );
    expect(baca('components/cli/CLIApiKeyToolbar.tsx')).toContain(
      'bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60',
    );
  });
});

describe('B-1656: internal Select selaras Standar', () => {
  const s = () => baca('components/common/Select.tsx');

  it('kedua input pencarian membawa input-ringkas', () => {
    const cocok = s().match(/input-ringkas min-h-\[44px\] sm:min-h-\[34px\] w-full bg-transparent/g) ?? [];
    expect(cocok.length).toBe(2);
  });

  it('radius sheet 20px + handle 32px', () => {
    expect(s()).toContain('rounded-t-[20px]');
    expect(s()).not.toContain('rounded-t-2xl');
    expect(s()).toContain('w-8 h-1 bg-white/[0.2]');
    expect(s()).not.toContain('w-12 h-1');
  });
});

describe('B-1664 (sebagian): label Segarkan DomainTab tampil di semua lebar', () => {
  it('span Segarkan tidak lagi disembunyikan di ponsel', () => {
    const s = baca('components/settings/DomainTab.tsx');
    expect(s).not.toContain('<span className="hidden sm:inline">');
    // PR-I5: label kini kunci kamus; nilai id identik literal lama.
    expect(s).toContain("<span>{t('umum.segarkan')}</span>");
    expect(kamusId['umum.segarkan']).toBe('Segarkan');
  });
});
