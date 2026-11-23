import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import type { ObservabilitySummary } from './types';

// Spec pengunci label "Latensi" (instruksi Arpay 22 Nov 2026):
// label KPI latensi di Dasbor terbaca persis "Latensi" — TANPA
// embel-embel "P95". Nilai/semantik TIDAK berubah: angka yang
// ditampilkan tetap persentil 95 (p95_latency_ms dari API).
// String label lama "Latensi P95" tidak boleh muncul lagi di
// berkas produksi web/src (spec dikecualikan — judul/riwayat uji
// boleh menyebut metriknya).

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

describe('label KPI latensi = "Latensi" (bukan "Latensi P95")', () => {
  it('ribbon Dasbor: label terbaca persis "Latensi", nilai tetap dari p95_latency_ms', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_ADA} />);
    expect(screen.getByText('Latensi', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByText('Latensi P95')).not.toBeInTheDocument();
    // Semantik utuh: nilai yang tampil adalah p95 (320), sub-info
    // rata-rata tetap dari avg_latency_ms (180).
    expect(screen.getByText('320 ms')).toBeInTheDocument();
    expect(screen.getByText(/Rata-rata: 180 ms/)).toBeInTheDocument();
  });

  it('ribbon keadaan kosong (summary null): label tetap "Latensi"', () => {
    render(<PerformanceMetricsRibbon summary={null} />);
    expect(screen.getByText('Latensi', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByText('Latensi P95')).not.toBeInTheDocument();
  });

  it('string "Latensi P95" tidak muncul di berkas produksi web/src', () => {
    const akar = join(process.cwd(), 'src');
    const tumpukan: string[] = [akar];
    const berkas: string[] = [];
    while (tumpukan.length > 0) {
      const dir = tumpukan.pop() as string;
      for (const entri of readdirSync(dir, { withFileTypes: true })) {
        const penuh = join(dir, entri.name);
        if (entri.isDirectory()) tumpukan.push(penuh);
        else if (/\.tsx?$/.test(entri.name) && !/\.spec\.tsx?$/.test(entri.name)) berkas.push(penuh);
      }
    }
    const pelanggar = berkas.filter((b) => readFileSync(b, 'utf8').includes('Latensi P95'));
    expect(pelanggar).toEqual([]);
  });
});
