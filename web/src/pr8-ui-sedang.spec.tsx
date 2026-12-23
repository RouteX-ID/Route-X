import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BudgetCard } from './components/budgets/BudgetCard';
import { RestoreConfirmModal } from './components/settings/RestoreConfirmModal';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// PR-8 paket audit (B-1901 + B-1907 + B-1908): uji pengunci
// kejujuran angka + sensus kelas situs yang diperbaiki.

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

  it.each([
    // [terpakai, ambang, kelas batang, teks persen tampil]
    ['79.6', 80, 'bg-accent', '80%'], // tampil 80% tetapi mentah < ambang
    ['80', 80, 'bg-amber-400', '80%'], // tepat ambang = peringatan
    ['99.6', 80, 'bg-amber-400', '100%'], // tampil 100% tetapi belum terlampaui
    ['100', 80, 'bg-rose-400', '100%'], // tepat batas = terlampaui
    ['0', 0, 'bg-accent', '0%'], // PR8-3: ambang 0 mati, bukan kuning
    ['50', 0, 'bg-accent', '50%'], // ambang mati di pemakaian berapa pun
  ])(
    'BudgetCard: terpakai %s ambang %s dinilai mentah (batang %s, tampil %s)',
    (spent, threshold, kelas, tampil) => {
      render(
        <BudgetCard
          budget={{
            id: 'b-mentah',
            name: 'Mentah',
            scope: 'global',
            period: 'monthly',
            max_spend_usd: '100',
            spent_usd: spent,
            alert_threshold: threshold,
            enabled: true,
          } as never}
          scopeDisplay={{ label: 'Global', isRaw: false }}
          onToggle={vi.fn()}
          onReset={vi.fn()}
          onDelete={vi.fn()}
        />,
      );
      const batang = document.querySelector('[role="progressbar"] > div');
      expect(batang?.className).toContain(kelas);
      expect(screen.getAllByText(tampil).length).toBeGreaterThan(0);
    },
  );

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
    // Refaktor UI/UX Des 2026: keadaan kosong/gagal daftar pekerja kini
    // baris teks di dalam SATU panel Pekerja Latar (bukan kotak kedua).
    ['components/health/PanelPekerjaLatar.tsx', 'mt-3 py-6 text-center text-xs text-text-muted'],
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
    ['pages/Egress.tsx', 'aksiTerkunci = sumberBasi || isLoading'],
    ['pages/RoutingRules.tsx', 'rulesTerkunci = rulesBasi || isRulesLoading'],
    ['components/users/DrawerBuatPengguna.tsx', 'mintaTutupBuat(tutupBuat)'],
    ['pages/Client.tsx', 'useDaftarkanPemeriksaKotor(kunciUbah !== null && formUbah !== null, ubahKotor)'],
    // Tahap 5 Sistem: riwayat dibuka lewat tombol Detail; sakelar memakai
    // Toggle bersama (role=switch) dengan label stabil yang sama.
    ['pages/Webhooks.tsx', "aria-label={t('webhook.bukaDetailAria', { nama: wh.name })}"],
    ['pages/Webhooks.tsx', 'checked={wh.enabled}'],
    ['pages/Webhooks.tsx', "ariaLabel={t('webhook.namaAria', { nama: wh.name })}"],
    ['pages/Budgets.tsx', 'budgetsTerkunci = budgetsBasi || isLoading'],
    ['pages/Users.tsx', 'aksiTerkunci = sumberBasi || isLoading'],
    ['components/dashboard/QuickStartGuide.tsx', 'min-h-[44px] sm:pointer-fine:min-h-[28px] whitespace-nowrap'],
    ['components/cli/CLIToolCard.tsx', "aria-label={t('cli.ujiSambunganAria', { nama: tool.name })}"],
    ['index.css', 'input[type="checkbox"]:not(.sr-only):hover:not(:disabled)'],
    ['index.css', 'input[type="checkbox"]:not(.sr-only):focus-visible'],
    ['index.css', 'input[type="checkbox"]:not(.sr-only):checked {'],
    ['index.css', 'input[type="checkbox"]:not(.sr-only):checked::before'],
    ['index.css', 'input[type="checkbox"]:not(.sr-only):disabled'],
    ['components/budgets/BudgetCard.tsx', 'persenMentahMencapai'],
    // Refaktor UI/UX Des 2026: entri navigasi palet dibangkitkan dari
    // peta navigasi tunggal (id `nav-${nav.id}`) — Egress, Pengguna dan
    // Webhook tetap hadir lewat entrinya di lib/navigasi.ts.
    ['components/layout/CommandPalette.tsx', 'id: `nav-${nav.id}`'],
    ['lib/navigasi.ts', "{ id: 'egress',"],
    ['lib/navigasi.ts', "{ id: 'pengguna',"],
    ['lib/navigasi.ts', "{ id: 'webhook',"],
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
    ['pages/Webhooks.tsx', 'Nonaktifkan webhook ${wh.name}'],
    ['pages/Webhooks.tsx', 'Aktifkan webhook ${wh.name}'],
    ['components/providers/ModelsTab.tsx', 'opacity-70 font-mono'],
  ])('%s tidak lagi memuat %s', (rel, pola) => {
    expect(baca(rel)).not.toContain(pola);
  });

  it('PR-I5: aria-label di atas bernilai id literal lama di kamus', () => {
    expect(kamusId['webhook.bukaDetailAria']).toBe('Detail webhook {nama}');
    expect(kamusId['webhook.namaAria']).toBe('Webhook {nama}');
    expect(kamusId['cli.ujiSambunganAria']).toBe('Uji sambungan {nama}');
  });
});
