import { describe, it, expect, afterEach } from 'vitest';
import { aturBahasaAktif } from '../../lib/bahasa/inti';
import { render, screen } from '@testing-library/react';
import { RateLimitCard } from './RateLimitCard';
import { BudgetCard } from './BudgetCard';
import type { Budget, RateLimit } from '../../types';

// Spec pengunci Tahap Redesain untuk kartu anggaran:
// - W2-03: lencana + kaki RateLimitCard mengikuti limit.enabled.
// - W2-05: batang BudgetCard isian POLOS (tanpa gradien/glow).
// - W2-17: batang BudgetCard bersemantik progressbar.

const noop = () => {};
const scopeDisplay = { label: 'Global', isRaw: false };

const buatLimit = (overrides: Partial<RateLimit>): RateLimit => ({
  id: 'rl-1',
  scope: 'global',
  scope_id: 'global',
  requests_per_minute: 60,
  tokens_per_minute: 100000,
  requests_per_second: 10,
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
  ...overrides,
});

const buatBudget = (overrides: Partial<Budget>): Budget => ({
  id: 'b-1',
  name: 'Anggaran Uji',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '25.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-09-01T00:00:00Z',
  period_end: '2026-10-01T00:00:00Z',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
  ...overrides,
});

describe('RateLimitCard — status mengikuti enabled (W2-03)', () => {
  it('enabled → lencana Aktif + klaim Pelindung Token Aktif', () => {
    render(
      <RateLimitCard limit={buatLimit({ enabled: true })} scopeDisplay={scopeDisplay} onDelete={noop} />,
    );
    expect(screen.getByText('Aktif')).toBeInTheDocument();
    expect(screen.getByText('Pelindung Token Aktif')).toBeInTheDocument();
    expect(screen.queryByText('Nonaktif')).not.toBeInTheDocument();
  });

  it('nonaktif → lencana Nonaktif netral, TANPA klaim guard aktif', () => {
    render(
      <RateLimitCard limit={buatLimit({ enabled: false })} scopeDisplay={scopeDisplay} onDelete={noop} />,
    );
    expect(screen.getByText('Nonaktif')).toBeInTheDocument();
    expect(screen.getByText('Pelindung Token Nonaktif')).toBeInTheDocument();
    expect(screen.queryByText('Pelindung Token Aktif')).not.toBeInTheDocument();
    expect(screen.queryByText('Aktif')).not.toBeInTheDocument();
  });
});

describe('BudgetCard — batang polos + progressbar (W2-05/W2-17)', () => {
  it('pemakaian sehat: isian aksen polos, role progressbar dengan nilai terukur', () => {
    render(
      <BudgetCard
        budget={buatBudget({ spent_usd: '25.00' })}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    const bar = screen.getByRole('progressbar', { name: /Pemakaian anggaran Anggaran Uji/ });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '25');
    const isian = bar.firstElementChild as HTMLElement;
    expect(isian.className).toContain('bg-accent');
    expect(isian.className).not.toContain('gradient');
    expect(isian.className).not.toContain('shadow');
  });

  it('pemakaian melewati ambang 80% tapi <100%: amber polos (B-1901 ambang menggerakkan warna)', () => {
    render(
      <BudgetCard
        budget={buatBudget({ spent_usd: '95.00' })}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '95');
    const isian = bar.firstElementChild as HTMLElement;
    expect(isian.className).toContain('bg-amber-400');
    expect(isian.className).not.toContain('gradient');
  });

  it('pemakaian 75% di bawah ambang 80%: aksen polos (B-1901)', () => {
    render(
      <BudgetCard
        budget={buatBudget({ spent_usd: '75.00' })}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    const isian = screen.getByRole('progressbar').firstElementChild as HTMLElement;
    expect(isian.className).toContain('bg-accent');
    expect(isian.className).not.toContain('gradient');
  });
});

describe('BudgetCard — periode total jujur (FE-24)', () => {
  it("period 'total' → label 'Total' + 'Tanpa Setel Ulang Otomatis', BUKAN Bulanan", () => {
    render(
      <BudgetCard
        budget={buatBudget({ period: 'total' })}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('Tanpa Setel Ulang Otomatis')).toBeInTheDocument();
    expect(screen.queryByText('Bulanan')).not.toBeInTheDocument();
    expect(screen.queryByText('Setel Ulang Bulanan')).not.toBeInTheDocument();
  });

  it("period 'monthly' tetap 'Bulanan' + 'Setel Ulang Bulanan' (kontrol)", () => {
    render(
      <BudgetCard
        budget={buatBudget({ period: 'monthly' })}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    expect(screen.getByText('Bulanan')).toBeInTheDocument();
    expect(screen.getByText('Setel Ulang Bulanan')).toBeInTheDocument();
  });
});

// D12 (studi zip kedua): sisa/kelebihan dinyatakan sebagai teks di
// bawah batang, bukan hanya persen berwarna; batas 0/tidak sah tidak
// ditampilkan sebagai "tanpa batas = sisa penuh".
describe('BudgetCard — sisa/kelebihan teks (D12)', () => {
  afterEach(() => aturBahasaAktif('id'));

  const renderBudget = (overrides: Partial<Budget>) =>
    render(
      <BudgetCard
        budget={buatBudget(overrides)}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );

  it('nol terpakai: Sisa penuh sebesar batas', () => {
    renderBudget({ spent_usd: '0', max_spend_usd: '100.00' });
    expect(screen.getByText('Sisa $100')).toBeInTheDocument();
  });

  it('hampir habis: sisa desimal eksak kecil tetap terbaca', () => {
    renderBudget({ spent_usd: '99.9999', max_spend_usd: '100.00' });
    expect(screen.getByText('Sisa $0.0001')).toBeInTheDocument();
  });

  it('tepat batas: Sisa $0, bukan melebihi', () => {
    renderBudget({ spent_usd: '100.00', max_spend_usd: '100.00' });
    expect(screen.getByText('Sisa $0')).toBeInTheDocument();
    expect(screen.queryByText(/Melebihi batas/)).not.toBeInTheDocument();
  });

  it('melampaui: Melebihi batas sebesar kelebihannya', () => {
    renderBudget({ spent_usd: '112.50', max_spend_usd: '100.00' });
    expect(screen.getByText('Melebihi batas $12.5')).toBeInTheDocument();
    expect(screen.queryByText(/^Sisa /)).not.toBeInTheDocument();
  });

  it('batas 0: baris sisa disembunyikan', () => {
    renderBudget({ spent_usd: '0', max_spend_usd: '0' });
    expect(screen.queryByText(/^Sisa /)).not.toBeInTheDocument();
    expect(screen.queryByText(/Melebihi batas/)).not.toBeInTheDocument();
  });

  it('batas tidak sah: baris sisa disembunyikan', () => {
    renderBudget({ spent_usd: '10', max_spend_usd: 'abc' });
    expect(screen.queryByText(/^Sisa /)).not.toBeInTheDocument();
    expect(screen.queryByText(/Melebihi batas/)).not.toBeInTheDocument();
  });

  it('en: Remaining / Over limit by', () => {
    aturBahasaAktif('en');
    renderBudget({ spent_usd: '25.00', max_spend_usd: '100.00' });
    expect(screen.getByText('Remaining $75')).toBeInTheDocument();
  });

  it('en melampaui: Over limit by', () => {
    aturBahasaAktif('en');
    renderBudget({ spent_usd: '112.50', max_spend_usd: '100.00' });
    expect(screen.getByText('Over limit by $12.5')).toBeInTheDocument();
  });
});
