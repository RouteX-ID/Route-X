import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PerformanceMetricsRibbon } from './PerformanceMetricsRibbon';
import type { ObservabilitySummary } from '../../types';

// Spec pengunci B-617 (Dashboard): sel error-rate/P95 digerbang
// `total_requests > 0` — summary nol-trafik menampilkan "—" netral,
// BUKAN "0.0% galat" emerald + P95 "0 ms" + rata-rata "0 ms".

const RINGKASAN_NOL: ObservabilitySummary = {
  window: '24h',
  total_requests: 0,
  success_requests: 0,
  error_requests: 0,
  error_rate: 0,
  total_tokens: 0,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_cost_usd: '0.00000000',
  // FE-30 (PR-F5): kontrak API nyata untuk jendela tanpa sampel
  // latensi adalah null (B-1383), bukan 0 — fixture diselaraskan;
  // gerbang "—" kini dari null, bukan dari total_requests.
  avg_latency_ms: null,
  p95_latency_ms: null,
  active_providers: 0,
  circuit_breakers_open: 0,
};

const RINGKASAN_ADA: ObservabilitySummary = {
  ...RINGKASAN_NOL,
  total_requests: 1250,
  success_requests: 1230,
  error_requests: 20,
  error_rate: 1.6,
  total_tokens: 450000,
  prompt_tokens: 300000,
  completion_tokens: 150000,
  total_cost_usd: '0.04500000',
  avg_latency_ms: 180,
  p95_latency_ms: 320,
};

describe('PerformanceMetricsRibbon — gerbang nol-trafik (B-617)', () => {
  it('total_requests 0 → "galat —" + P95 "—" + "Rata-rata: —", TANPA "0.0% galat" / "0 ms" emerald', () => {
    const { container } = render(<PerformanceMetricsRibbon summary={RINGKASAN_NOL} />);

    expect(screen.getByText('galat —')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText(/Rata-rata: —/)).toBeInTheDocument();
    expect(screen.queryByText('0.0% galat')).not.toBeInTheDocument();
    expect(screen.queryByText('0 ms')).not.toBeInTheDocument();
    // Tidak ada klaim sehat dari nol pengukuran: tidak satu pun
    // span error-rate berwarna emerald.
    expect(container.querySelector('.text-emerald-400')).toBeNull();
  });

  it('kontrol: ada trafik → "1,6% galat" emerald + P95 "320 ms" + "Rata-rata: 180 ms"', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_ADA} />);

    expect(screen.getByText('1,6% galat')).toBeInTheDocument();
    expect(screen.getByText('320 ms')).toBeInTheDocument();
    expect(screen.getByText(/Rata-rata: 180 ms/)).toBeInTheDocument();
  });

  it('kontrol: hitungan "0" permintaan tetap tampil (angka cacah adalah fakta, bukan rasio)', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_NOL} />);

    // Polesan P-07: token 0 kini juga tampil polos "0" (formatToken),
    // jadi pencocok tunggal ambigu — kontrolnya: setidaknya satu "0"
    // persis tampil (hitungan permintaan di antaranya) + "0 berhasil".
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('0 berhasil')).toBeInTheDocument();
  });
});

// D04 (studi zip kedua): sub-teks galat KPI tertaut ke daftar galat
// terfilter (≤2 interaksi) — tombol hanya bila ada permintaan terukur
// dan onNavigate tersedia; nol-trafik tetap teks netral.
describe('PerformanceMetricsRibbon — tautan daftar galat (D04)', () => {
  it('ada trafik + onNavigate: klik sub galat menuju /requests?tab=errors', () => {
    const onNavigate = vi.fn();
    render(<PerformanceMetricsRibbon summary={RINGKASAN_ADA} onNavigate={onNavigate} />);
    const tombol = screen.getByRole('button', {
      name: 'Lihat daftar permintaan galat (1,6% galat)',
    });
    expect(tombol.className).toContain('min-h-[44px]');
    expect(tombol.className).toContain('sm:pointer-fine:min-h-[28px]');
    fireEvent.click(tombol);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('/requests?tab=errors');
  });

  it('nol-trafik: sub galat BUKAN tombol', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_NOL} onNavigate={vi.fn()} />);
    expect(screen.getByText('galat —')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('tanpa onNavigate: sub galat tetap teks, bukan tombol mati', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_ADA} />);
    expect(screen.getByText('1,6% galat')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
