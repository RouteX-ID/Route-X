import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import { ProviderHealthMatrix } from './components/dashboard/ProviderHealthMatrix';
import type { Provider, RequestLog } from './types';
import { bacaSumber as baca } from './test/mock-bersama';

// Spec pengunci Batch Panel Samar (B-1623, instruksi Arpay 22 Nov 2026):
// sembilan seksi yang sebelumnya polos dibungkus panel tembus pandang
// yang sama dengan panel grafik TrafficChart — pasangan kelas
// `bg-bg-surface-1/40` + `border-border/60` (perlakuan B-1614) — dan
// garis internal yang menjadi dobel terhadap border panel disingkirkan
// (divide-y antarbaris dipertahankan). P-01/P-02 diasertikan lewat
// render komponen; P-03..P-09 lewat pindai sumber karena wadahnya
// berada di halaman penuh. Di main murni spec ini MERAH oleh asersi.

function expectPanel(el: HTMLElement) {
  expect(el.classList.contains('bg-bg-surface-1/40')).toBe(true);
  expect(el.classList.contains('border-border/60')).toBe(true);
  expect(el.classList.contains('rounded-xl')).toBe(true);
}

const REQ: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  status_code: 200,
  requested_model: 'gpt-4o',
  model_id: 'gpt-4o',
  provider_name: 'openai-main',
  duration_ms: 180,
  total_tokens: 350,
  prompt_tokens: 150,
  completion_tokens: 200,
  cost_usd: '0.0007',
  client_ip: '127.0.0.1',
  is_stream: false,
  created_at: new Date().toISOString(),
};

const PROV: Provider = {
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Production',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('Panel Samar B-1623 — render komponen Dasbor', () => {
  it('P-01: akar Umpan Permintaan Langsung berpanel; daftar berisi melepas border-y', () => {
    const { container } = render(
      <LiveRequestsFeed recentRequests={[REQ]} onNavigate={() => {}} />,
    );
    expectPanel(container.firstElementChild as HTMLElement);
    const daftar = container.querySelector('.divide-y');
    expect(daftar).not.toBeNull();
    expect(daftar!.classList.contains('divide-y')).toBe(true);
    expect(daftar!.classList.contains('border-y')).toBe(false);
  });

  it('P-01: kerangka muat ikut di dalam panel dan melepas border-y', () => {
    const { container } = render(
      <LiveRequestsFeed recentRequests={[]} onNavigate={() => {}} memuat />,
    );
    expectPanel(container.firstElementChild as HTMLElement);
    const kerangka = container.querySelector('.divide-y');
    expect(kerangka).not.toBeNull();
    expect(kerangka!.classList.contains('border-y')).toBe(false);
  });

  it('P-02: akar Matriks Kesehatan Provider berpanel; daftar melepas border-y, divide-y utuh', () => {
    const { container } = render(
      <ProviderHealthMatrix providers={[PROV]} onNavigate={() => {}} providersTerukur />,
    );
    expectPanel(container.firstElementChild as HTMLElement);
    const daftar = container.querySelector('.divide-y');
    expect(daftar).not.toBeNull();
    expect(daftar!.classList.contains('divide-y')).toBe(true);
    expect(daftar!.classList.contains('border-y')).toBe(false);
  });

  it('P-02: keadaan kosong terukur — wadah kosong melepas border-y', () => {
    const { container } = render(
      <ProviderHealthMatrix providers={[]} onNavigate={() => {}} providersTerukur />,
    );
    expectPanel(container.firstElementChild as HTMLElement);
    const teks = screen.getByText(/Belum ada penyedia upstream/);
    const wadah = teks.closest('div');
    expect(wadah).not.toBeNull();
    expect(wadah!.className.includes('border-y')).toBe(false);
  });
});

describe('Panel Samar B-1623 — pindai sumber halaman', () => {
  const dasbor = baca('pages/Dashboard.tsx');
  const obs = baca('pages/Observability.tsx');
  const prov = baca('components/providers/ShowcasePreset.tsx');

  it('P-03: pembungkus lipatan Runtime Telemetri berpanel; hover kepala kontras di atas panel', () => {
    expect(dasbor).toContain(
      '<div className="bg-bg-surface-1/40 border border-border/60 rounded-xl">',
    );
    expect(dasbor).not.toContain('<div className="border-y border-border/60">');
    // Hover lama hover:bg-bg-surface-1/40 tak terlihat di atas panel
    // berwarna sama — tombol kepala memakai varian surface lebih kuat.
    expect(dasbor).toContain('px-3 sm:px-5 py-3 hover:bg-bg-surface-2/40');
    expect(dasbor).not.toContain('px-1 py-3 hover:bg-bg-surface-1/40');
    // Isi terbentang mempertahankan pemisah kepala↔isi di dalam panel.
    expect(dasbor).toContain('p-3 sm:p-5 border-t border-border/60');
  });

  it('P-04: strip KPI Observabilitas — 4 sel menyalin kelas final ribbon Dasbor', () => {
    const sel =
      'min-w-0 bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5';
    expect(obs.split(sel).length - 1).toBe(4);
    expect(obs).toContain('grid grid-cols-2 lg:grid-cols-4 gap-4');
    expect(obs).not.toContain('lg:border-l lg:border-border/60 lg:pl-6');
  });

  it('P-05/P-06/P-07: ketiga section Observabilitas berpanel; kepala melepas border-b', () => {
    expect(obs).toContain(
      '<section aria-label={t(\'observabilitas.deretJudul\')} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">',
    );
    expect(obs).toContain(
      'className="lg:col-span-2 bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5"',
    );
    expect(obs).toContain(
      '<section aria-label={t(\'observabilitas.serverPoolJudul\')} className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">',
    );
    expect(obs).not.toContain('sm:justify-between border-b border-border pb-2');
    expect(obs).not.toContain('<div className="border-b border-border pb-2">');
  });

  it('P-08/P-09: strip ringkasan + band katalog Penyedia berpanel; garis dobel hilang', () => {
    // B-1636 DS-03: padding vertikal desktop strip naik 16 → 20px
    // mengikuti Standar Tata Letak baris 3 (panel 12/20/20).
    expect(prov).toContain(
      'bg-bg-surface-1/40 border border-border/60 rounded-xl px-3 py-3 sm:px-5 sm:py-5',
    );
    expect(prov).not.toContain('border-b border-border/60 pb-4');
    expect(prov).toContain(
      '<div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">',
    );
    expect(prov).not.toContain('<div className="border-y border-border/60 py-4">');
    expect(prov).not.toContain('divide-y divide-border/60 mt-2 border-b border-border/60');
    expect(prov).toContain('divide-y divide-border/60 mt-2');
  });

  it('B-1856: tabel desktop Pengguna dibungkus panel samar standar', () => {
    // B-1904 R7 Users tahap 1: tabel pindah ke TabelPengguna —
    // pembungkus panel samar (keputusan Arpay 9 Des 2026, membalik
    // penyimpangan sadar W3-24) dikunci di anak, bukan lagi halaman.
    const tabel = baca('components/users/TabelPengguna.tsx');
    expect(tabel).toContain(
      '<div className="hidden sm:block bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">',
    );
    expect(tabel).not.toContain('<div className="hidden sm:block">');
  });

  it('B-1625: panel grafik TrafficChart mengisi tinggi baris grid penuh (h-full)', () => {
    const grafik = baca('components/dashboard/TrafficChart.tsx');
    expect(grafik).toContain('lg:col-span-2 h-full bg-bg-surface-1/40');
  });
});
