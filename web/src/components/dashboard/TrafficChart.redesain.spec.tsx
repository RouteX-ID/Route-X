import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TrafficChart, usePrefersReducedMotion } from './TrafficChart';
import type { TimeSeriesPoint } from '../../types';

// Spec pengunci Tahap Redesain untuk grafik Dashboard:
// - W2-09: grafik punya alternatif teks role="img" + aria-label
//   berisi metrik + rentang + nilai terakhir + puncak.
// - W4-B09: hook reduced-motion membaca matchMedia — animasi
//   Recharts (JS) dimatikan lewat isAnimationActive bila cocok.

vi.mock('recharts', async () => {
  const original = await vi.importActual<Record<string, unknown>>('recharts');
  return {
    ...original,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="responsive-container" style={{ width: 800, height: 400 }}>
        {children}
      </div>
    ),
  };
});

const titik = (overrides: Partial<TimeSeriesPoint>): TimeSeriesPoint => ({
  timestamp: '2026-11-06T00:00:00Z',
  requests: 0,
  errors: 0,
  tokens: 0,
  cost_usd: '0',
  p50_latency_ms: 0,
  p95_latency_ms: 0,
  ...overrides,
});

const noop = () => {};

describe('TrafficChart — alternatif teks grafik (W2-09)', () => {
  it('grafik dibungkus role="img" dengan label metrik + rentang + terakhir + puncak', () => {
    render(
      <TrafficChart
        series={[
          titik({ requests: 10 }),
          titik({ timestamp: '2026-11-06T01:00:00Z', requests: 42 }),
          titik({ timestamp: '2026-11-06T02:00:00Z', requests: 17 }),
        ]}
        metricType="requests"
        setMetricType={noop}
        timeWindow="1h"
        setTimeWindow={noop}
      />,
    );

    const grafik = screen.getByRole('img', { name: /Grafik Permintaan rentang 1 Jam/ });
    expect(grafik.getAttribute('aria-label')).toContain('nilai terakhir 17');
    expect(grafik.getAttribute('aria-label')).toContain('puncak 42');
  });
});

describe('usePrefersReducedMotion (W4-B09)', () => {
  it('mengikuti matchMedia (prefers-reduced-motion: reduce)', () => {
    const asli = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      let nilai: boolean | null = null;
      const Probe: React.FC = () => {
        nilai = usePrefersReducedMotion();
        return null;
      };
      render(<Probe />);
      expect(nilai).toBe(true);
    } finally {
      window.matchMedia = asli;
    }
  });
});
