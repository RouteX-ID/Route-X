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
  // Refaktor UI/UX Des 2026: ShowcasePreset dihapus — strip ringkasan
  // Penyedia kini RingkasanPenyedia (KpiStrip), band katalog preset
  // dibuang (pilih preset hanya di wisaya Tambah Penyedia).
  const prov = baca('components/providers/RingkasanPenyedia.tsx');
  const halamanProv = baca('pages/Providers.tsx');

  it('P-03: pembungkus lipatan Runtime Telemetri berpanel; hover kepala kontras di atas panel', () => {
    // Refaktor UI/UX Des 2026: lipatan Runtime Telemetri dibuang dari
    // Dasbor — runtime kini SATU panel samar (tanpa lipatan, tanpa
    // panel di dalamnya) di halaman Kesehatan Sistem.
    expect(dasbor).not.toContain('<div className="border-y border-border/60">');
    expect(dasbor).not.toContain('px-1 py-3 hover:bg-bg-surface-1/40');
    expect(dasbor).not.toContain('<SystemTelemetrySection');
    const runtime = baca('components/health/PanelRuntime.tsx');
    expect(runtime).toContain('<section aria-labelledby={idJudul} className={kelasPanelKesehatan}>');
    expect(baca('components/health/kelas.ts')).toContain(
      "'rounded-xl bg-bg-surface-1/40 border border-border/60 p-3 sm:p-5'",
    );
  });

  it('P-04: strip KPI Observabilitas — 4 sel memakai komponen strip yang sama dengan ribbon Dasbor', () => {
    // Audit UI/UX Des 2026: per-sel panel diganti SATU panel strip
    // (KpiStrip) berpemisah garis rambut — komponen bersama dengan
    // ribbon Dasbor sehingga keduanya identik.
    expect(obs.split('<KpiCell>').length - 1).toBe(4);
    expect(obs.split('<KpiStrip').length - 1).toBe(1); // butir 10: ber-aria-busy refetch
    expect(baca('components/dashboard/PerformanceMetricsRibbon.tsx')).toContain('<KpiStrip');
    const strip = baca('components/common/KpiStrip.tsx');
    expect(strip).toContain('grid grid-cols-2 lg:grid-cols-4 bg-bg-surface-1/40 border border-border/60 rounded-xl');
    expect(obs).not.toContain('min-w-0 bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5');
    expect(obs).not.toContain('lg:border-l lg:border-border/60 lg:pl-6');
  });

  it('P-05/P-06/P-07: ketiga section Observabilitas berpanel; kepala melepas border-b', () => {
    expect(obs).toContain(
      '<section aria-label={t(\'observabilitas.deretJudul\')} aria-busy={isLoading && seriesAktif.length > 0}',
    );
    // Refaktor UI/UX Des 2026: kartu Server Aktif & Pool Koneksi pindah
    // ke Kesehatan Sistem; seksi komposisi kini selebar halaman (tanpa
    // lg:col-span-2) dengan panel samar yang sama.
    expect(obs).toContain(
      '<section aria-label={t(\'observabilitas.komposisiJudul\')} aria-busy={isLoading && breakdownsAktif.length > 0}',
    );
    expect(obs).not.toContain('observabilitas.serverPoolJudul');
    expect(obs).not.toContain('sm:justify-between border-b border-border pb-2');
    expect(obs).not.toContain('<div className="border-b border-border pb-2">');
  });

  it('P-08/P-09: strip ringkasan + band katalog Penyedia berpanel; garis dobel hilang', () => {
    // B-1636 DS-03: padding vertikal desktop strip naik 16 → 20px
    // mengikuti Standar Tata Letak baris 3 (panel 12/20/20).
    // Refaktor UI/UX Des 2026: strip = SATU panel KpiStrip bersama
    // (panel samar + sel 12/20px); band katalog preset tidak ada lagi
    // di halaman — tanpa panel kedua, tanpa garis dobel.
    expect(prov).toContain('<KpiStrip');
    expect(prov.split('<KpiCell>').length - 1).toBe(4);
    expect(baca('components/common/KpiStrip.tsx')).toContain(
      'grid grid-cols-2 lg:grid-cols-4 bg-bg-surface-1/40 border border-border/60 rounded-xl',
    );
    expect(prov).not.toContain('border-b border-border/60 pb-4');
    expect(halamanProv).toContain('<RingkasanPenyedia');
    expect(halamanProv).not.toContain('ShowcasePreset');
    expect(prov).not.toContain('<div className="border-y border-border/60 py-4">');
    expect(halamanProv).not.toContain('divide-y divide-border/60 mt-2 border-b border-border/60');
    expect(halamanProv).not.toContain('isCatalogExpanded');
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
