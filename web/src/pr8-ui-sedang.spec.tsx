import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BudgetCard } from './components/budgets/BudgetCard';
import { RestoreConfirmModal } from './components/settings/RestoreConfirmModal';

// PR-8 paket audit (B-1901 + B-1907 + B-1908): uji pengunci
// kejujuran angka + sensus kelas situs yang diperbaiki.
const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

describe('PR-8 — kejujuran angka', () => {
  it('BudgetCard: ambang 50% + pakai 60% = peringatan, bukan hijau', () => {
    render(
      <BudgetCard
        budget={{
          id: 'b1',
          name: 'Uji',
          scope: 'global',
          period: 'monthly',
          max_spend_usd: '100',
          spent_usd: '60',
          alert_threshold: 50,
          enabled: true,
        } as never}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onToggle={vi.fn()}
        onReset={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const batang = document.querySelector('[role="progressbar"] > div');
    expect(batang?.className).toContain('bg-amber-400');
    expect(screen.getByText('60%').className).not.toContain('emerald');
  });

  it('RestoreConfirmModal tanpa databaseName tidak mengarang routex_prod', () => {
    render(
      <RestoreConfirmModal
        isOpen
        isRestoring={false}
        selectedBackupFile={new File(['x'], 'cadangan.sql.gz')}
        onClose={vi.fn()}
        onConfirmRestore={vi.fn()}
      />,
    );
    expect(screen.queryByText('routex_prod')).toBeNull();
    expect(screen.getByText(/Belum terukur/)).toBeInTheDocument();
  });
});

describe('PR-8 — sensus situs', () => {
  it.each([
    ['index.css', 'input[type="checkbox"]:not(.sr-only)'],
    ['components/observability/SystemHealthSection.tsx', 'col-span-full p-3 sm:p-5'],
    ['components/common/QueryError.tsx', 'className="p-4 rounded-xl'],
    ['pages/Egress.tsx', 'isLoading && pools.length === 0'],
    ['pages/RoutingRules.tsx', 'isRulesLoading && rules.length === 0'],
    ['pages/Users.tsx', 'isLoading && users.length === 0'],
    ['pages/Budgets.tsx', 'isLoading && budgets.length === 0'],
    ['pages/Budgets.tsx', 'isLoading && limits.length === 0'],
    ['pages/AuditLogs.tsx', 'useState(true)'],
    ['pages/AuditLogs.tsx', 'min-h-[44px] sm:min-h-[36px]'],
    ['components/cli/CLIApiKeyToolbar.tsx', 'lg:flex-row'],
    ['components/cli/CLIApiKeyToolbar.tsx', 'lg:w-80'],
    ['components/dashboard/LiveRequestsFeed.tsx', 'flex flex-wrap items-center justify-between'],
    ['pages/Webhooks.tsx', 'mintaTutupDrawerForm'],
    ['pages/Users.tsx', 'mintaTutupBuat'],
    ['pages/Client.tsx', 'mintaTutupUbah'],
    ['components/layout/CommandPalette.tsx', "id: 'nav-egress'"],
    ['components/layout/CommandPalette.tsx', "id: 'nav-users'"],
    ['components/layout/CommandPalette.tsx', "id: 'nav-webhooks'"],
  ])('%s memuat %s', (rel, pola) => {
    expect(baca(rel)).toContain(pola);
  });

  it.each([
    ['index.css', 'input[type="radio"]'],
    ['components/providers/ModelsTab.tsx', "context = '200K'"],
    ['components/cli/CLIToolCard.tsx', 'Tier 1 (Cepat)'],
    ['components/settings/RestoreConfirmModal.tsx', 'routex_prod'],
    ['components/requests/RequestTableRow.tsx', 'text-accent-text opacity-60'],
    ['components/dashboard/QuickStartGuide.tsx', 'Perutean Cerdas'],
    ['pages/Webhooks.tsx', 'role="button"'],
  ])('%s tidak lagi memuat %s', (rel, pola) => {
    expect(baca(rel)).not.toContain(pola);
  });
});
