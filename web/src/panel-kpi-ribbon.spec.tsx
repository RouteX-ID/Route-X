import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import type { ObservabilitySummary } from './types';

// Spec pengunci panel KPI Dasbor (instruksi Arpay 22 Nov 2026):
// keempat sel ribbon KPI dibungkus panel samar yang sama dengan
// panel grafik TrafficChart — pasangan kelas `bg-bg-surface-1/40`
// + `border-border/60` (perlakuan B-1614 yang disetujui Arpay),
// radius + padding mengikuti panel grafik. Isi/angka/subteks dan
// tata letak strip (2x2 ponsel, 4 sejajar desktop) tidak berubah.

const RINGKASAN_ADA: ObservabilitySummary = {
  window: '24h',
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
  active_providers: 0,
  circuit_breakers_open: 0,
};

const LABEL_KPI = ['Total Permintaan', 'Total Token', 'Estimasi Biaya', 'Latensi'] as const;

function expectPanelSamar() {
  for (const label of LABEL_KPI) {
    const span = screen.getByText(label, { selector: 'span' });
    const sel = span.parentElement;
    if (!sel) throw new Error(`sel KPI ${label} tidak ditemukan`);
    expect(sel.classList.contains('bg-bg-surface-1/40')).toBe(true);
    expect(sel.classList.contains('border-border/60')).toBe(true);
    expect(sel.classList.contains('rounded-xl')).toBe(true);
  }
}

describe('ribbon KPI Dasbor: keempat sel berpanel samar seperti panel grafik', () => {
  it('keadaan ada data: 4 sel memakai bg-bg-surface-1/40 + border-border/60', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_ADA} />);
    expectPanelSamar();
    // Isi tidak berubah: nilai + subteks tetap terbaca.
    expect(screen.getByText('320 ms')).toBeInTheDocument();
    expect(screen.getByText(/Rata-rata: 180 ms/)).toBeInTheDocument();
  });

  it('keadaan kosong (summary null): 4 sel tetap berpanel yang sama', () => {
    render(<PerformanceMetricsRibbon summary={null} />);
    expectPanelSamar();
  });
});
