import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import type { ObservabilitySummary, RequestLog } from './types';

// Batch V (Polesan UI/UX #7, kandidat V-01 + V-02):
// V-01 — nilai KPI ESTIMASI BIAYA ekstrem ("$22,345,678.9012",
// lebar 193px) meluber dari sel grid ponsel (132px @320 /
// 152px @360 / 167px @390) tanpa elipsis/title dan bertabrakan
// dengan nilai LATENSI P95: sel grid tidak bisa menyusut di
// bawah isi (min-width auto) dan elemen nilai ber-overflow
// visible. Perbaikan: sel membawa min-w-0, elemen nilai
// truncate ber-title nilai penuh — nilai wajar tidak berubah
// tampilannya di lebar mana pun.
// V-02 — lencana "SSE" umpan Permintaan Langsung menimpa teks
// latensi pada baris streaming (irisan 20px dari 21px @320;
// 8px @1440): seluruh anak grup kiri shrink-0 sehingga nama
// model tidak pernah menyusut dan grup kanan terdesak menimpa
// slot lencana. Perbaikan: nama model min-w-0 tanpa shrink-0 —
// lebar w-24 (P-13) tetap saat ruang cukup, menyusut lebih
// dulu saat terdesak; slot SSE dan grup kanan tidak berubah.

const diSini = path.dirname(fileURLToPath(import.meta.url));
const sumberFeed = readFileSync(
  path.join(diSini, 'components/dashboard/LiveRequestsFeed.tsx'),
  'utf8',
);

const kelas = (el: Element) => el.className.split(/\s+/);

const RINGKASAN_EKSTREM: ObservabilitySummary = {
  window: '24h',
  total_requests: 1250,
  success_requests: 1230,
  error_requests: 20,
  error_rate: 1.6,
  total_tokens: 450000,
  prompt_tokens: 300000,
  completion_tokens: 150000,
  total_cost_usd: '22345678.9012',
  avg_latency_ms: 180,
  p95_latency_ms: 320,
  active_providers: 0,
  circuit_breakers_open: 0,
};

describe('V-01 — nilai KPI Dasbor menyusut jujur, tidak meluber', () => {
  it('render: nilai biaya ekstrem truncate + title nilai penuh', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_EKSTREM} />);
    const nilai = screen.getByText('$22,345,678.9012');
    expect(kelas(nilai)).toContain('truncate');
    expect(nilai.getAttribute('title')).toBe('$22,345,678.9012');
  });

  it('render: sel grid KPI membawa min-w-0 agar bisa menyusut', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_EKSTREM} />);
    const nilai = screen.getByText('$22,345,678.9012');
    const sel = nilai.parentElement;
    expect(sel).not.toBeNull();
    expect(kelas(sel!)).toContain('min-w-0');
  });

  it('render: nilai P95 pun truncate + title (struktur nilai yang sama)', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN_EKSTREM} />);
    const nilai = screen.getByText('320 ms');
    expect(kelas(nilai)).toContain('truncate');
    expect(nilai.getAttribute('title')).toBe('320 ms');
  });

  it('penjaga: nilai wajar tampil utuh persis seperti sebelumnya', () => {
    render(
      <PerformanceMetricsRibbon
        summary={{ ...RINGKASAN_EKSTREM, total_cost_usd: '0.04500000' }}
      />,
    );
    expect(screen.getByText('$0.045')).toBeInTheDocument();
    expect(screen.getByText('1.250')).toBeInTheDocument();
  });
});

const buatRequest = (overrides: Partial<RequestLog>): RequestLog => ({
  id: 'req-1',
  request_id: 'req-1',
  model_id: 'model-dengan-nama-sangat-panjang-sekali',
  requested_model: 'model-dengan-nama-sangat-panjang-sekali',
  status_code: 200,
  duration_ms: 9,
  prompt_tokens: 10,
  completion_tokens: 5,
  total_tokens: 15,
  cost_usd: '0.001',
  client_ip: '127.0.0.1',
  is_stream: false,
  created_at: new Date().toISOString(),
  ...overrides,
});

describe('V-02 — lencana SSE tidak menimpa latensi baris streaming', () => {
  // SUPERSESI B-1673: lebar tetap w-24 diganti flex-1 (nama tertekan
  // 19px di panel sempit); niat V-02 — nama menyusut lebih dulu,
  // lencana tidak menimpa latensi — dipertahankan asersi di bawah.
  it('sumber: span nama model flex-1 + min-w-0 tanpa shrink-0 (truncate dipertahankan)', () => {
    const barisModel = sumberFeed
      .split('\n')
      .find((b) => b.includes('truncate') && b.includes('flex-1') && b.includes('className'));
    expect(barisModel).toBeDefined();
    expect(barisModel!).toContain('min-w-0');
    expect(barisModel!).not.toContain('shrink-0');
    expect(barisModel!).not.toContain('w-24');
  });

  it('render: nama model baris streaming bisa menyusut, title penuh utuh', () => {
    const { container } = render(
      <LiveRequestsFeed
        recentRequests={[buatRequest({ is_stream: true })]}
        onNavigate={vi.fn()}
      />,
    );
    const spanModel = container.querySelector(
      'span[title="model-dengan-nama-sangat-panjang-sekali"]',
    );
    expect(spanModel).not.toBeNull();
    expect(kelas(spanModel!)).toContain('min-w-0');
    expect(kelas(spanModel!)).not.toContain('shrink-0');
    expect(kelas(spanModel!)).toContain('truncate');
    expect(kelas(spanModel!)).toContain('flex-1');
    expect(kelas(spanModel!)).not.toContain('w-24');
  });

  it('penjaga: lencana SSE di aliran fleksibel (bukan slot lebar tetap) dan latensi tampil', () => {
    render(
      <LiveRequestsFeed
        recentRequests={[buatRequest({ is_stream: true })]}
        onNavigate={vi.fn()}
      />
    );
    const lencana = screen.getByText('SSE');
    // B-1673: pembungkus lencana kini inline-flex shrink-0 tanpa
    // lebar tetap — lencana berada di aliran normal sehingga tidak
    // menimpa latensi (niat V-02) dan tidak memakan ruang saat
    // baris bukan streaming.
    expect(kelas(lencana.parentElement!)).toContain('shrink-0');
    expect(kelas(lencana.parentElement!)).not.toContain('w-[34px]');
    // Audit UI/UX Des 2026: satuan berspasi ("9 ms").
    expect(screen.getByText('9 ms')).toBeInTheDocument();
  });

  it('penjaga: baris unary tidak berubah (tanpa SSE, latensi tampil)', () => {
    render(
      <LiveRequestsFeed
        recentRequests={[buatRequest({ is_stream: false })]}
        onNavigate={vi.fn()}
      />,
    );
    expect(screen.queryByText('SSE')).toBeNull();
    // Audit UI/UX Des 2026: satuan berspasi ("9 ms").
    expect(screen.getByText('9 ms')).toBeInTheDocument();
  });
});
