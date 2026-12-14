import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TooltipKartuObs } from './pages/Observability';
import { formatTanggalWaktu } from './lib/formatWaktu';

// Spec pengunci B-1628 (W13-01 + W13-02, Sensus Polesan #13):
// W13-01 — grafik Deret Waktu Observabilitas diselaraskan ke mekanisme
// grafik TrafficChart Dasbor (yang Arpay nilai "perfect"): wadah
// responsif h-52 sm:h-64 (plot 164px @390 / 208px @1440), pita sumbu-y
// 40px, dan tooltip BERKARTU (bukan teks telanjang tooltip bawaan).
// W13-02 — cincin fokus beralfa dilarang kunci B-896/B-900; satu-satunya
// sumber alfa yang tersisa adalah box-shadow :focus-visible checkbox/
// radio di index.css (di luar jangkauan sapuan TSX B-900) — kini opak.
// Di main murni spec ini MERAH oleh asersi.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf-8');

describe('B-1628 W13-01 — grafik Observabilitas menyamai mekanisme Dasbor', () => {
  const obs = baca('pages/Observability.tsx');
  const dasbor = baca('components/dashboard/TrafficChart.tsx');

  it('tinggi: wadah grafik Obs memakai kelas wadah Dasbor persis; h-72 gugur', () => {
    // Acuan: wadah TrafficChart (h-52 sm:h-64 + pt-1 sm:pt-2).
    expect(dasbor).toContain('h-52 sm:h-64 w-full pt-1 sm:pt-2');
    expect(obs).toContain('h-52 sm:h-64 w-full pt-1 sm:pt-2');
    expect(obs).not.toContain('h-72 w-full pt-4');
  });

  it('sumbu-y: YAxis Obs berlebar 40 dan margin grafik meniadakan pita ekstra', () => {
    const yAxis = obs.match(/<YAxis[\s\S]*?\/>/);
    expect(yAxis).not.toBeNull();
    expect(yAxis![0]).toContain('width={40}');
    // Margin atas 10 + bawah 0 menyamai TrafficChart: plot =
    // SVG − 40 di kedua lebar (164 @390, 208 @1440).
    expect(obs).toContain('margin={{ top: 10, right: 10, left: 0, bottom: 0 }}');
  });

  it('tooltip: Obs memakai konten tooltip berkartu, bukan tooltip bawaan ber-contentStyle', () => {
    expect(obs).toContain('content={<TooltipKartuObs');
    expect(obs).not.toContain('contentStyle');
    expect(obs).not.toContain('formatter={formatTooltipValue}');
  });

  it('tooltip berkartu: render memuat tanggal, nilai terformat, dan nama metrik di dalam kartu', () => {
    const { container } = render(
      <TooltipKartuObs
        active
        payload={[{ value: 40, dataKey: 'requests', graphicalItemId: 'area-obs' }]}
        label="2026-11-22T11:00:00+08:00"
        metrikObs="requests"
        warnaObs="#5BACE6"
      />,
    );
    const kartu = container.firstElementChild as HTMLElement;
    expect(kartu).not.toBeNull();
    // Kartu yang sama dengan CustomDarkTooltip Dasbor: latar surface-1
    // 95% (rgba(31,31,31,0.95) terhitung di sensus) + radius 6px.
    expect(kartu.classList.contains('bg-bg-surface-1/95')).toBe(true);
    expect(kartu.classList.contains('rounded-md')).toBe(true);
    expect(kartu.classList.contains('border')).toBe(true);
    // Baris tanggal/waktu terformat penuh dari formatter terpusat
    // (bukan string ISO mentah), sesuai isi kartu Dasbor di sensus.
    expect(kartu.textContent).toContain(formatTanggalWaktu('2026-11-22T11:00:00+08:00'));
    expect(kartu.textContent).not.toContain('2026-11-22T11:00');
    expect(kartu.textContent).toContain('40 permintaan');
    expect(kartu.textContent).toContain('Permintaan');
  });

  it('tooltip berkartu: format per metrik dipertahankan (error_rate memakai %)', () => {
    const { container } = render(
      <TooltipKartuObs
        active
        payload={[{ value: 35, dataKey: 'error_rate', graphicalItemId: 'area-obs' }]}
        label="2026-11-22T11:00:00+08:00"
        metrikObs="error_rate"
        warnaObs="#F26D6D"
      />,
    );
    expect(container.textContent).toContain('35,00%');
    expect(container.textContent).toContain('Tingkat Kesalahan');
  });

  it('tooltip berkartu: tidak aktif tidak me-render apa pun', () => {
    const { container } = render(
      <TooltipKartuObs active={false} payload={[]} label="" metrikObs="requests" />,
    );
    expect(container.firstElementChild).toBeNull();
  });
});

describe('B-1628 W13-02 — fokus Login tanpa cincin beralfa', () => {
  const css = baca('index.css');
  const login = baca('pages/Login.tsx');

  it('index.css bebas box-shadow fokus beralfa rgba(0, 112, 224, 0.4)', () => {
    expect(css).not.toContain('rgba(0, 112, 224, 0.4)');
  });

  it('cincin fokus checkbox aksen opak penuh (radio mati dihapus B-1901)', () => {
    const cincinOpak = 'box-shadow: 0 0 0 2px #181818, 0 0 0 4px #0070E0;';
    expect(css.split(cincinOpak).length - 1).toBe(1);
  });

  it('input Login mempertahankan bingkai fokus tunggal focus:border-accent', () => {
    // Pola aplikasi untuk input teks (86 situs): bingkai tunggal
    // focus:border-accent — penjaga agar perbaikan W13-02 tidak
    // mengganti pola input Login menjadi ring terpisah.
    expect(login.split('focus:border-accent').length - 1).toBeGreaterThanOrEqual(2);
    expect(login).not.toContain('ring-accent/');
  });
});
