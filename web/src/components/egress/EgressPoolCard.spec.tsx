import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EgressPoolCard } from './EgressPoolCard';
import type { EgressPool } from '../../types';

// EgressPoolCard — B-651: pool healthy TANPA latensi terukur tidak
// boleh dirender "Terhubung (0 ms)" — 0 ms karangan yang tak bisa
// dibedakan dari latensi terukur 0. Gerbang disamakan dengan
// permukaan saudara (ProviderCard: last_latency_ms != null && > 0):
// angka hanya tampil bila latensi sungguh terukur; selain itu teks
// status tampil tanpa angka.

const POOL: EgressPool = {
  id: 'pool-1',
  name: 'Pool Uji',
  description: '',
  kind: 'PROXY',
  enabled: true,
  weight: 1,
  region: 'global',
  last_health_status: 'healthy',
  created_at: '',
};

const renderKartu = (pool: EgressPool) =>
  render(
    <EgressPoolCard
      pool={pool}
      isTesting={false}
      onTestProbe={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

describe('EgressPoolCard — gerbang latensi (B-651)', () => {
  it('healthy tanpa last_latency_ms → "Terhubung" tanpa angka ms', () => {
    renderKartu(POOL);
    expect(screen.getByText('Terhubung')).toBeInTheDocument();
    expect(screen.queryByText(/0 ms/)).not.toBeInTheDocument();
  });

  it('healthy dengan latensi terukur → angka tampil apa adanya', () => {
    renderKartu({ ...POOL, last_latency_ms: 42 });
    expect(screen.getByText('Terhubung (42 ms)')).toBeInTheDocument();
  });

  it('healthy dengan latensi 0 dari backend → tanpa angka (samakan gerbang saudara)', () => {
    renderKartu({ ...POOL, last_latency_ms: 0 });
    expect(screen.getByText('Terhubung')).toBeInTheDocument();
    expect(screen.queryByText(/0 ms/)).not.toBeInTheDocument();
  });
});
