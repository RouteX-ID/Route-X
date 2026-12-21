import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import type { ObservabilitySummary } from './types';

// Spec pengunci panel KPI Dasbor. Riwayat: instruksi Arpay 22 Nov 2026
// membungkus TIAP sel ribbon dengan panel samar sendiri. Audit UI/UX
// Des 2026 (standar Calm Console "strip KPI tanpa kartu bertumpuk; satu
// panel samar per seksi") menggantinya: SATU panel samar
// (`bg-bg-surface-1/40` + `border-border/60` + `rounded-xl`) membungkus
// keempat sel, sel berpemisah garis rambut tanpa panel sendiri. Isi/
// angka/subteks dan tata letak (2x2 ponsel, 4 sejajar desktop) tetap.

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
  const sel = LABEL_KPI.map((label) => {
    const span = screen.getByText(label, { selector: 'span' });
    const el = span.parentElement;
    if (!el) throw new Error(`sel KPI ${label} tidak ditemukan`);
    return el;
  });
  const strip = sel[0].parentElement;
  if (!strip) throw new Error('strip KPI tidak ditemukan');
  // Satu panel per seksi: keempat sel bersaudara di bawah strip yang sama.
  for (const el of sel) expect(el.parentElement).toBe(strip);
  expect(strip.classList.contains('bg-bg-surface-1/40')).toBe(true);
  expect(strip.classList.contains('border-border/60')).toBe(true);
  expect(strip.classList.contains('rounded-xl')).toBe(true);
  // Tanpa kartu bertumpuk: sel tidak membawa panel/radius sendiri.
  for (const el of sel) {
    expect(el.classList.contains('bg-bg-surface-1/40')).toBe(false);
    expect(el.classList.contains('rounded-xl')).toBe(false);
  }
}

describe('ribbon KPI Dasbor: satu panel samar membungkus keempat sel (strip, bukan kartu bertumpuk)', () => {
  it('keadaan ada data: strip memakai bg-bg-surface-1/40 + border-border/60, sel tanpa panel', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_ADA} />);
    expectPanelSamar();
    // Isi tidak berubah: nilai + subteks tetap terbaca.
    expect(screen.getByText('320 ms')).toBeInTheDocument();
    expect(screen.getByText(/Rata-rata: 180 ms/)).toBeInTheDocument();
  });

  it('keadaan kosong (summary null): strip panel yang sama', () => {
    render(<PerformanceMetricsRibbon summary={null} />);
    expectPanelSamar();
  });
});
