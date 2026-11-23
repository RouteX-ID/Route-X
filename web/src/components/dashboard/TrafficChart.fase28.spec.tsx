import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TrafficChart } from './TrafficChart';
import type { TimeSeriesPoint } from '../../types';

// Spec pengunci B-617 (grafik Dashboard): metrik latensi atas deret
// NOL permintaan menampilkan penanda netral, bukan garis datar P95 0.
// Hitungan requests/tokens 0 adalah fakta — hanya latensi yang
// digerbang.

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

const TITIK_NOL: TimeSeriesPoint = {
  timestamp: '2026-11-06T00:00:00Z',
  requests: 0,
  errors: 0,
  tokens: 0,
  cost_usd: '0',
  p50_latency_ms: 0,
  p95_latency_ms: 0,
};

const TITIK_ADA: TimeSeriesPoint = {
  ...TITIK_NOL,
  timestamp: '2026-11-06T01:00:00Z',
  requests: 42,
  tokens: 1000,
  p50_latency_ms: 120,
  p95_latency_ms: 320,
};

const noop = () => {};

describe('TrafficChart — gerbang P95 nol-trafik (B-617)', () => {
  it('metrik latensi + semua bucket 0 permintaan → penanda netral, grafik TIDAK dirender', () => {
    render(
      <TrafficChart
        series={[TITIK_NOL, { ...TITIK_NOL, timestamp: '2026-11-06T01:00:00Z' }]}
        metricType="latency"
        setMetricType={noop}
        timeWindow="1h"
        setTimeWindow={noop}
      />,
    );

    expect(
      screen.getByText('Latensi belum terukur — belum ada permintaan pada rentang ini.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('responsive-container')).not.toBeInTheDocument();
  });

  it('kontrol: metrik latensi + ada permintaan → grafik dirender, tanpa penanda belum-terukur', () => {
    render(
      <TrafficChart
        series={[TITIK_NOL, TITIK_ADA]}
        metricType="latency"
        setMetricType={noop}
        timeWindow="1h"
        setTimeWindow={noop}
      />,
    );

    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
    expect(screen.queryByText(/belum terukur/)).not.toBeInTheDocument();
  });

  it('kontrol: metrik requests + semua bucket 0 → grafik tetap dirender (cacah 0 adalah fakta)', () => {
    render(
      <TrafficChart
        series={[TITIK_NOL, { ...TITIK_NOL, timestamp: '2026-11-06T01:00:00Z' }]}
        metricType="requests"
        setMetricType={noop}
        timeWindow="1h"
        setTimeWindow={noop}
      />,
    );

    expect(screen.getByTestId('responsive-container')).toBeInTheDocument();
    expect(screen.queryByText(/belum terukur/)).not.toBeInTheDocument();
  });
});
