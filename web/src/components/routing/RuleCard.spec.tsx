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
