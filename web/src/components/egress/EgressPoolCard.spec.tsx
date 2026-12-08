import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EgressPoolCard } from './EgressPoolCard';
import type { EgressPool } from '../../types';

// EgressPoolCard — B-651 (diperbarui B-1841): pool healthy TANPA latensi
// terukur tidak boleh dirender "Terhubung (0 ms)" — dulu 0 adalah
// penanda backend yang tak terbedakan dari latensi terukur. Sejak
// B-1841 backend menulis nil bila tidak terukur (egress sudah begitu
// sejak awal; provider kini sama), jadi 0 berarti terukur dan tampil
// "(0 ms)"; hanya null yang tanpa angka.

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

  it('healthy dengan last_latency_ms null eksplisit → "Terhubung" tanpa angka ms (B-1841 ronde 1 Neon: API mengirim null, bukan properti hilang)', () => {
    renderKartu({ ...POOL, last_latency_ms: null });
    expect(screen.getByText('Terhubung')).toBeInTheDocument();
    expect(screen.queryByText(/\(.* ms\)/)).not.toBeInTheDocument();
  });

  it('healthy dengan latensi terukur → angka tampil apa adanya', () => {
    renderKartu({ ...POOL, last_latency_ms: 42 });
    expect(screen.getByText('Terhubung (42 ms)')).toBeInTheDocument();
  });

  it('healthy dengan latensi 0 terukur → "Terhubung (0 ms)" (B-1841: 0 kini berarti terukur)', () => {
    renderKartu({ ...POOL, last_latency_ms: 0 });
    expect(screen.getByText('Terhubung (0 ms)')).toBeInTheDocument();
  });
});
