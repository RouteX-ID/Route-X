import { kamusId } from './lib/bahasa/kamus-id';
// B-1666 + B-1669 — spec pengunci Paket Bahasa: teks terlihat memakai
// padanan Bahasa Indonesia; kunci API internal ('1h', 'provider', dst)
// TIDAK berubah. Perilaku lama dinyatakan tiada.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { labelRentangWaktu } from './lib/formatWaktu';
import { labelKategoriCli } from './components/cli/types';
import { TrafficChart } from './components/dashboard/TrafficChart';
import { CLIToolCard } from './components/cli/CLIToolCard';
import type { CLITool, Model } from './types';
import type { ToolConfig } from './components/cli/types';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

describe('B-1666: padanan Bahasa Indonesia', () => {
  it('ribbon KPI: berhasil/galat + Masuk/Keluar', () => {
    const s = baca('components/dashboard/PerformanceMetricsRibbon.tsx');
    expect(s).toContain("t('dasbor.berhasilJumlah'");
    expect(s).toContain("t('dasbor.galatKosong')");
    expect(s).toContain("t('dasbor.masukKeluar'");
    expect(s).not.toContain('} ok</span>');
    expect(s).not.toContain('In: {formatToken');
  });

  it('rentang waktu memakai label Indonesia di TrafficChart + Observability', () => {
    const lib = baca('lib/formatWaktu.ts');
    expect(lib).toContain("'1h': '1 Jam'");
    expect(lib).toContain("'30d': '30 Hari'");
    const tc = baca('components/dashboard/TrafficChart.tsx');
    expect(tc).toContain('{labelRentangWaktu(w)}');
    const obs = baca('pages/Observability.tsx');
    expect(obs).toContain('{labelRentangWaktu(w)}');
    expect(obs).toContain("t('observabilitas.belumAdaRincian')");
    expect(obs).not.toContain('data breakdown untuk kategori');
  });

  it('istilah tunggal: CLI Hub, Circuit Breaker, backup, Spotlight, User Agent', () => {
    // Refaktor UI/UX Des 2026: tombol "Integrasi CLI" dibuang dari baris
    // status Dasbor (sudah ada di bilah sisi + Panduan Cepat); istilah
    // tunggal "Integrasi CLI" tetap dikunci pada label menu navigasi.
    expect(baca('lib/navigasi.ts')).toContain("label: 'navigasi.integrasiCli'");
    expect(baca('components/dashboard/DashboardHero.tsx')).not.toContain('CLI Hub');
    const shs = baca('components/health/pemeriksaan.ts');
    expect(shs).not.toContain('Circuit Breaker Upstream');
    expect(shs).toContain("'observabilitas.cekBreakerNama'");
    expect(baca('components/settings/BackupTab.tsx')).toContain(
      "t('pengaturan.sistemSiapDicadangkan')",
    );
    expect(kamusId['pengaturan.sistemSiapDicadangkan']).toBe('Sistem siap dicadangkan');
    // Refaktor UI/UX Des 2026: pemutus sirkuit pindah ke Kesehatan
    // Sistem — deskripsi Perutean tidak lagi menjanjikan pemantauan
    // sirkuit; padanan "rantai cadangan" (bukan "fallback") dikunci.
    expect(baca('pages/RoutingRules.tsx')).toContain('perutean.deskripsi'); expect(kamusId['perutean.deskripsi']).toContain('rantai cadangan saat penyedia gagal');
    expect(kamusId['perutean.deskripsi']).not.toContain('pemutus sirkuit');
    // PR-I5: label kini kunci kamus; nilai id identik literal lama.
    expect(baca('pages/AuditLogs.tsx')).toContain(">{t('audit.agenPengguna')}</dt>");
    expect(kamusId['audit.agenPengguna']).toBe('Agen Pengguna');
    expect(baca('components/layout/CommandPalette.tsx')).toContain(
      'Palet Perintah Route-X',
    );
    expect(baca('components/cli/CLIFilterToolbar.tsx')).toContain(
      "t('cli.cariAlatCli')",
    );
    expect(kamusId['cli.cariAlatCli']).toBe('Cari alat CLI');
  });

  it('QSG + Client + fallback kunci', () => {
    const qsg = baca('components/dashboard/QuickStartGuide.tsx');
    expect(qsg).toContain("t('dasbor.panduanFailoverOtomatis')");
    expect(qsg).toContain("t('dasbor.panduanAsistenKode')");
    expect(qsg).not.toContain('Auto Failover');
    // B-1904 R7 Client tahap 4: penjaga membaca halaman + hook kelola.
    const cl = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    // B-1904 R7 Client tahap 3: wizard pindah ke SeksiHubungkanPerangkat.
    const anak = baca('components/client/SeksiHubungkanPerangkat.tsx');
    expect(anak).toContain("t('client.paketPenyiapanUntuk'");
    expect(kamusId['client.paketPenyiapanUntuk']).toContain('Paket Penyiapan');
    expect(cl + anak).not.toContain('Paket Setup');
    expect(baca('components/cli/CLIToolCard.tsx')).toContain(
      "|| t('cli.kunciApiPlaceholder')",
    );
    expect(kamusId['cli.kunciApiPlaceholder']).toBe('Kunci API');
  });
});

describe('B-1669: CTA kosong Dasbor + aria-label Salin', () => {
  it('CTA tambah penyedia berlantai 44px ponsel + label Indonesia', () => {
    const s = baca('components/dashboard/ProviderHealthMatrix.tsx');
    expect(s).toContain('min-h-[44px] px-1');
    expect(s).toContain("t('dasbor.tambahPenyedia')");
    expect(s).not.toContain('Tambahkan provider sekarang');
  });

  it('tombol Salin CLIToolCard bernama aksesibel + lebar sentuh ponsel', () => {
    const s = baca('components/cli/CLIToolCard.tsx');
    // PR-I5: aria-label kini kunci kamus berparameter {nama}.
    expect(s).toContain("t('cli.salinVariabelAria', { nama: tool.name })");
    expect(kamusId['cli.salinVariabelAria']).toBe('Salin variabel lingkungan {nama}');
    expect(s).toContain("t('cli.variabelTersalinAria', { nama: tool.name })");
    expect(kamusId['cli.variabelTersalinAria']).toBe('Variabel lingkungan {nama} tersalin');
    expect(s).toContain('min-w-[44px]');
  });

  it('tidak ada kunci rentang mentah di teks terlihat TrafficChart/Observability', () => {
    const tc = baca('components/dashboard/TrafficChart.tsx');
    expect(tc).toContain('rentang: labelRentangWaktu(timeWindow)');
    expect(tc).not.toContain('rentang waktu ${timeWindow}');
    const obs = baca('pages/Observability.tsx');
    expect(obs).toContain('labelRentangWaktu(windowTime)');
    expect(obs).toContain("t('observabilitas.rincianBelumDimuat')");
    expect(obs).not.toContain('Data breakdown belum');
  });

  it('judul modal Failover Otomatis + paket penyiapan konsisten di Client', () => {
    expect(baca('components/dashboard/QuickStartGuide.tsx')).toContain(
      "t('dasbor.panduanResepUptimeJudul')",
    );
    // B-1904 R7 Client tahap 4: komentar paket penyiapan pindah ke hook.
    const cl = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    expect(cl + baca('components/client/SeksiHubungkanPerangkat.tsx')).not.toContain('paket setup');
    expect(cl).toContain('paket penyiapan');
  });
});

describe('B-1666 (unit): labelRentangWaktu', () => {
  it('memetakan kelima kunci API ke label Indonesia', () => {
    expect(labelRentangWaktu('1h')).toBe('1 Jam');
    expect(labelRentangWaktu('6h')).toBe('6 Jam');
    expect(labelRentangWaktu('24h')).toBe('24 Jam');
    expect(labelRentangWaktu('7d')).toBe('7 Hari');
    expect(labelRentangWaktu('30d')).toBe('30 Hari');
  });

  it('kunci tak dikenal dikembalikan apa adanya (tidak pernah kosong)', () => {
    expect(labelRentangWaktu('15m')).toBe('15m');
    expect(labelRentangWaktu('')).toBe('');
  });

  it('labelKategoriCli memetakan ketujuh kategori katalog + fallback mentah', () => {
    expect(labelKategoriCli('Coding Agent')).toBe('Agen Koding');
    expect(labelKategoriCli('Developer Agent')).toBe('Agen Pengembang');
    expect(labelKategoriCli('Terminal Assistant')).toBe('Asisten Terminal');
    expect(labelKategoriCli('Local LLM')).toBe('LLM Lokal');
    expect(labelKategoriCli('Git Automation')).toBe('Otomasi Git');
    expect(labelKategoriCli('Workflow & Prompts')).toBe('Alur Kerja & Prompt');
    expect(labelKategoriCli('DevOps & SRE')).toBe('DevOps & SRE');
    expect(labelKategoriCli('Kategori Lain')).toBe('Kategori Lain');
  });
});

describe('B-1666 (render): kontrak klik rentang + nama aksesibel Salin', () => {
  it('TrafficChart: label Indonesia, klik meneruskan kunci mentah', () => {
    const setTimeWindow = vi.fn();
    render(
      <TrafficChart
        series={[]}
        metricType="requests"
        setMetricType={vi.fn()}
        timeWindow="24h"
        setTimeWindow={setTimeWindow}
      />,
    );
    const tombol = screen.getByRole('button', { name: 'Rentang waktu 7 Hari' });
    expect(tombol).toHaveTextContent('7 Hari');
    fireEvent.click(tombol);
    expect(setTimeWindow).toHaveBeenCalledWith('7d');
  });

  it('CLIToolCard: aria-label Salin dinamis mengikuti status tersalin', () => {
    const tool: CLITool = {
      id: 'claude-code',
      name: 'Claude Code',
      description: 'CLI uji',
      category: 'Coding Agent',
      installed: true,
      supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only',
      active_target: '',
      env_vars: {},
      env_var_api_key: 'ANTHROPIC_API_KEY',
      export_snippet: 'export ANTHROPIC_API_KEY=...',
      gateway_supported: true,
    } as CLITool;
    const models: Model[] = [
      {
        id: 'm-1',
        model_id: 'gpt-5',
        display_name: 'GPT-5',
        capabilities: [],
        enabled: true,
        routing_priority: 0,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      } as Model,
    ];
    const config: ToolConfig = { mode: 'model_only', target: '', apiKey: '' };
    const onCopy = vi.fn();
    const dasar = {
      tool,
      config,
      models,
      rules: [],
      dynamicComboOptions: [],
      userApiKey: 'sk_test_x',
      publicBaseURL: 'https://contoh.invalid',
      isApplying: false,
      successMsg: undefined,
      diag: undefined,
      onModeChange: vi.fn(),
      onTargetChange: vi.fn(),
      onApiKeyChange: vi.fn(),
      onApply: vi.fn(),
      onTestConnection: vi.fn(),
      onCopy,
    };
    const { rerender } = render(<CLIToolCard {...dasar} copiedKey={null} />);
    // Label kategori kartu dirender dari peta bersama, bukan nilai mentah.
    expect(screen.getByText(/^Agen Koding · /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    const tombol = screen.getByRole('button', {
      name: 'Salin variabel lingkungan Claude Code',
    });
    fireEvent.click(tombol);
    expect(onCopy).toHaveBeenCalled();
    rerender(<CLIToolCard {...dasar} copiedKey="snippet-claude-code" />);
    expect(
      screen.getByRole('button', {
        name: 'Variabel lingkungan Claude Code tersalin',
      }),
    ).toBeInTheDocument();
  });
});
