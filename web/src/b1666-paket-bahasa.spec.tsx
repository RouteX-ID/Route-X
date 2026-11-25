// B-1666 + B-1669 — spec pengunci Paket Bahasa: teks terlihat memakai
// padanan Bahasa Indonesia; kunci API internal ('1h', 'provider', dst)
// TIDAK berubah. Perilaku lama dinyatakan tiada.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

describe('B-1666: padanan Bahasa Indonesia', () => {
  it('ribbon KPI: berhasil/galat + Masuk/Keluar', () => {
    const s = baca('components/dashboard/PerformanceMetricsRibbon.tsx');
    expect(s).toContain('} berhasil</span>');
    expect(s).toContain("galat` : 'galat —'");
    expect(s).toContain('Masuk: {formatToken');
    expect(s).toContain('Keluar:{');
    expect(s).not.toContain('} ok</span>');
    expect(s).not.toContain('In: {formatToken');
  });

  it('rentang waktu memakai label Indonesia di TrafficChart + Observability', () => {
    const tc = baca('components/dashboard/TrafficChart.tsx');
    expect(tc).toContain("'1h': '1 Jam'");
    expect(tc).toContain("'7d': '7 Hari'");
    expect(tc).toContain('{LABEL_RENTANG[w]}');
    const obs = baca('pages/Observability.tsx');
    expect(obs).toContain("'30d': '30 Hari'");
    expect(obs).toContain('{LABEL_RENTANG_OBS[w] ?? w}');
    expect(obs).toContain('Belum ada data rincian untuk kategori ini.');
    expect(obs).not.toContain('data breakdown untuk kategori');
  });

  it('istilah tunggal: CLI Hub, Circuit Breaker, backup, Spotlight, User Agent', () => {
    expect(baca('components/dashboard/DashboardHero.tsx')).toContain(
      '<span>Integrasi CLI</span>',
    );
    const shs = baca('components/observability/SystemHealthSection.tsx');
    expect(shs).not.toContain('Circuit Breaker Upstream');
    expect(shs).toContain('Pemutus Sirkuit Upstream');
    expect(baca('components/settings/BackupTab.tsx')).toContain(
      "'Sistem siap dicadangkan'",
    );
    expect(baca('pages/RoutingRules.tsx')).toContain(
      'pantau pemutus sirkuit yang memutus rute',
    );
    expect(baca('pages/AuditLogs.tsx')).toContain('>Agen Pengguna</dt>');
    expect(baca('components/layout/CommandPalette.tsx')).toContain(
      'Palet Perintah Route-X',
    );
    expect(baca('components/cli/CLIFilterToolbar.tsx')).toContain(
      'Cari alat CLI',
    );
  });

  it('QSG + Client + fallback kunci', () => {
    const qsg = baca('components/dashboard/QuickStartGuide.tsx');
    expect(qsg).toContain('Failover Otomatis');
    expect(qsg).toContain('Asisten Kode');
    expect(qsg).not.toContain('Auto Failover');
    const cl = baca('pages/Client.tsx');
    expect(cl).toContain('Paket Penyiapan');
    expect(cl).not.toContain('Paket Setup');
    expect(baca('components/cli/CLIToolCard.tsx')).toContain(
      "|| 'Kunci API'",
    );
  });
});

describe('B-1669: CTA kosong Dasbor + aria-label Salin', () => {
  it('CTA tambah penyedia berlantai 44px ponsel + label Indonesia', () => {
    const s = baca('components/dashboard/ProviderHealthMatrix.tsx');
    expect(s).toContain('min-h-[44px] sm:min-h-[36px] px-1');
    expect(s).toContain('Tambahkan penyedia sekarang');
    expect(s).not.toContain('Tambahkan provider sekarang');
  });

  it('tombol Salin CLIToolCard bernama aksesibel + lebar sentuh ponsel', () => {
    const s = baca('components/cli/CLIToolCard.tsx');
    expect(s).toContain('Salin variabel lingkungan ${tool.name}');
    expect(s).toContain('Variabel lingkungan ${tool.name} tersalin');
    expect(s).toContain('min-w-[44px] sm:min-w-0');
  });

  it('tidak ada kunci rentang mentah di teks terlihat TrafficChart/Observability', () => {
    const tc = baca('components/dashboard/TrafficChart.tsx');
    expect(tc).toContain('rentang ${LABEL_RENTANG[timeWindow]}');
    expect(tc).not.toContain('rentang waktu ${timeWindow}');
    const obs = baca('pages/Observability.tsx');
    expect(obs).toContain('LABEL_RENTANG_OBS[windowTime] ?? windowTime');
    expect(obs).toContain('Data rincian belum dapat dimuat.');
    expect(obs).not.toContain('Data breakdown belum');
  });

  it('judul modal Failover Otomatis + paket penyiapan konsisten di Client', () => {
    expect(baca('components/dashboard/QuickStartGuide.tsx')).toContain(
      'Resep: Anti-Gangguan dengan Failover Otomatis Multi-Penyedia',
    );
    const cl = baca('pages/Client.tsx');
    expect(cl).not.toContain('paket setup');
    expect(cl).toContain('paket penyiapan');
  });
});
