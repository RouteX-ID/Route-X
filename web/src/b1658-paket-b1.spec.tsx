// B-1658/B-1660/B-1656/B-1664 (Paket B1) — spec pengunci permukaan:
// (1) kartu bersarang diratakan (chip telemetri CircuitBreakers tanpa
//     kotak, ubin langkah/resep QuickStartGuide tanpa bingkai);
// (2) padding ganda Card (akar + badan) hilang di semua pemakai yang
//     terdaftar — padding hidup di bodyClassName saja;
// (3) bilah CLI samar dengan padding baku p-3 sm:p-5;
// (4) deviasi internal Select (input-ringkas, radius sheet 20px,
//     handle 32px); (5) label Segarkan DomainTab tampil di ponsel.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR_SRC = join(__dirname);
const baca = (rel: string) => readFileSync(join(AKAR_SRC, rel), 'utf8');

describe('B-1658: kartu bersarang diratakan', () => {
  it('chip telemetri CircuitBreakers tanpa kotak berbingkai', () => {
    const s = baca('components/routing/CircuitBreakersPanel.tsx');
    expect(s).not.toContain('rounded-lg bg-bg-surface-1 border border-border/60 text-center');
    expect(s).not.toContain('bg-bg-surface-1/90');
    expect(s).toContain('Provider Dipantau');
  });

  it('ubin langkah & resep QuickStartGuide tanpa bingkai sendiri', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).not.toContain('bg-bg-surface-1/60 border border-border/80');
  });
});

describe('B-1660: padding ganda Card hilang (padding hanya di badan)', () => {
  const berkasBadan: Array<[string, string]> = [
    ['components/observability/SystemHealthSection.tsx', 'bodyClassName="p-3 sm:p-5 space-y-3"'],
    ['components/cli/CLIEnvBanner.tsx', 'bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between"'],
    ['components/budgets/BudgetCard.tsx', 'bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between"'],
    ['components/budgets/RateLimitCard.tsx', 'bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between"'],
    ['pages/Users.tsx', 'bodyClassName="p-3 sm:p-5 space-y-3"'],
    ['pages/Budgets.tsx', 'bodyClassName="p-3 sm:p-5 space-y-4"'],
    ['pages/Egress.tsx', 'bodyClassName="p-8 sm:p-12 text-center"'],
    ['pages/APIKeys.tsx', 'bodyClassName="p-8 text-center text-xs text-text-muted"'],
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

  it('bilah filter & kunci CLI samar + padding baku', () => {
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
    const cocok = s().match(/input-ringkas w-full bg-transparent/g) ?? [];
    expect(cocok.length).toBe(2);
  });

  it('radius sheet 20px + handle 32px', () => {
    expect(s()).toContain('rounded-t-[20px]');
    expect(s()).not.toContain('rounded-t-2xl');
    expect(s()).toContain('w-8 h-1 bg-white/[0.2]');
    expect(s()).not.toContain('w-12');
  });
});

describe('B-1664 (sebagian): label Segarkan DomainTab tampil di semua lebar', () => {
  it('span Segarkan tidak lagi disembunyikan di ponsel', () => {
    const s = baca('components/settings/DomainTab.tsx');
    expect(s).not.toContain('<span className="hidden sm:inline">Segarkan</span>');
    expect(s).toContain('<span>Segarkan</span>');
  });
});
