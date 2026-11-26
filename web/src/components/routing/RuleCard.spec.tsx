import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RuleCard } from './RuleCard';
import type { RoutingRule } from '../../types';

// B-1517 O-5: renderStrategyVisual di RuleCard menjatuhkan semua
// strategi di luar cabang yang dikenal ke label "Round Robin" —
// label konkret yang SALAH untuk strategi tak dikenal. Fallback
// yang jujur menampilkan nama strategi mentahnya.
const buatRule = (strategy: string): RoutingRule => ({
  id: 'r-1',
  name: 'Aturan Uji',
  priority: 1,
  match_capabilities: [],
  strategy,
  max_attempts: 3,
  backoff_ms: 100,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 1,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [],
});

const renderKartu = (strategy: string) =>
  render(
    <RuleCard
      rule={buatRule(strategy)}
      models={[]}
      providers={[]}
      onEdit={vi.fn()}
      onConfigureProviders={vi.fn()}
      onToggle={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

describe('RuleCard deskripsi auto Failover dua awalan (B-1677 putaran 3)', () => {
  const renderDeskripsi = (description: string) =>
    render(
      <RuleCard
        rule={{ ...buatRule('priority'), description }}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

  it('deskripsi auto BARU berawalan "Failover multi-penyedia" disembunyikan', () => {
    renderDeskripsi('Failover multi-penyedia: utamakan penyedia A, cadangan B.');
    expect(
      screen.queryByText('Failover multi-penyedia: utamakan penyedia A, cadangan B.'),
    ).not.toBeInTheDocument();
  });

  it('deskripsi auto LAMA berawalan "Failover multi-provider" tetap disembunyikan (aturan lama di basis data)', () => {
    renderDeskripsi('Failover multi-provider: utamakan penyedia A, cadangan B.');
    expect(
      screen.queryByText('Failover multi-provider: utamakan penyedia A, cadangan B.'),
    ).not.toBeInTheDocument();
  });

  it('deskripsi kustom asli tetap tampil sebagai kotak deskripsi', () => {
    renderDeskripsi('Catatan khusus operator untuk aturan ini.');
    expect(screen.getByText('Catatan khusus operator untuk aturan ini.')).toBeInTheDocument();
  });
});

describe('RuleCard renderStrategyVisual (B-1517 O-5)', () => {
  it('strategi yang dikenal memakai label resminya', () => {
    renderKartu('priority');
    expect(screen.getByText('Prioritas')).toBeInTheDocument();
  });

  it('round_robin tampil sebagai Round Robin', () => {
    renderKartu('round_robin');
    expect(screen.getByText('Round Robin')).toBeInTheDocument();
  });

  it('strategi tak dikenal TIDAK dilabeli Round Robin', () => {
    renderKartu('least_connections');
    expect(screen.queryByText('Round Robin')).not.toBeInTheDocument();
    expect(screen.getByText('least_connections')).toBeInTheDocument();
  });

  it('strategi tak dikenal lain juga tampil apa adanya', () => {
    renderKartu('sticky_sessions');
    expect(screen.queryByText('Round Robin')).not.toBeInTheDocument();
    expect(screen.getByText('sticky_sessions')).toBeInTheDocument();
  });
});
