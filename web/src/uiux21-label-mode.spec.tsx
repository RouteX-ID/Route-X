import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CLIToolCard } from './components/cli/CLIToolCard';
import { extractDynamicComboOptions } from './components/cli/types';
import type { ToolConfig } from './components/cli/types';
import { Select } from './components/common/Select';
import { CreateProviderModal } from './components/providers/CreateProviderModal';
import { KNOWN_PROVIDERS } from './components/providers/ProviderIcons';
import { ToastProvider } from './context/ToastContext';
import { kamusId } from './lib/bahasa/kamus-id';
import type { CLITool, Model, RoutingRule } from './types';
import type { api as ApiClient } from './api/client';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #21 — MR-1 Label mode & kartu
// (B-1084, B-1086, B-1087, B-1088, B-1089, B-1101):
// spec pengunci ditulis MERAH-DULU di atas basis fad439b0.
// Pola sensus sumber mengikuti uiux20-bahasa.spec.tsx
// (per berkas: frasa lama hilang, padanan Indonesia tampil),
// ditambah render nyata tanpa mock: CLIToolCard + Select +
// CreateProviderModal dirender lewat @testing-library/react
// dengan pustaka asli (FocusTrap/Select apa adanya), dan
// extractDynamicComboOptions diuji sebagai fungsi murni.
// Batas yang TIDAK disentuh ikut dikunci sebagai penjaga:
// "Perutean Langsung" SystemTelemetrySection (label keadaan
// tunnel, bukan pemilih mode), "Auto-Failover" (glos), dan
// label tombol mode CLIToolCard ("1. Model"/"2. Routing"/"3. Combo").

const TOOL: CLITool = {
  id: 'claude-code',
  name: 'Claude Code',
  description: 'CLI uji',
  category: 'cli',
  installed: true,
  supported_modes: ['model_only', 'routing', 'combo'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: {},
  env_var_api_key: '',
  export_snippet: '',
  gateway_supported: true,
};

const MODELS: Model[] = [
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

const renderKartu = (mode: ToolConfig['mode'], dynamicComboOptions: Array<{ value: string; label: string; description: string }>) =>
  render(
    <CLIToolCard
      tool={TOOL}
      config={{ mode, target: '', apiKey: '' } satisfies ToolConfig}
      models={MODELS}
      rules={[]}
      dynamicComboOptions={dynamicComboOptions}
      userApiKey=""
      publicBaseURL=""
      isApplying={false}
      successMsg={undefined}
      diag={undefined}
      copiedKey={null}
      onModeChange={vi.fn()}
      onTargetChange={vi.fn()}
      onApiKeyChange={vi.fn()}
      onApply={vi.fn()}
      onTestConnection={vi.fn()}
      onCopy={vi.fn()}
    />,
  );

const bukaKonfigurasi = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Buka konfigurasi target' }));
};

// Aturan combo tanpa pipeline/model dan tanpa deskripsi bersih:
// tepat jalur fallback B-1088 (tag [combo:] lolos filter,
// parsePipeline null, cleanDesc kosong).
const aturanComboTanpaIsi = (): RoutingRule =>
  ({
    id: 'r-1',
    name: 'Aturan Hemat',
    description: '[combo:alias=hemat]',
    priority: 1,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 0,
    failure_threshold: 0,
    open_duration_ms: 0,
    half_open_probes: 0,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }) as RoutingRule;

describe('B-1084: satu mode = satu label kanonis', () => {
  it('CLIToolCard modeLabels: "Model Langsung"/"Kaskade Combo" hilang, kanonis tampil', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain("model_only: 'Model Langsung'");
    expect(src).not.toContain("combo: 'Kaskade Combo'");
    expect(src).toContain("model_only: t('cli.modeModelSaja')"); expect(kamusId['cli.modeModelSaja']).toBe('Model Saja');
    expect(src).toContain("combo: t('cli.modeCombo')"); expect(kamusId['cli.modeCombo']).toBe('Failover & Kaskade Combo');
    expect(src).toContain("routing: t('cli.modePeruteanCerdas')"); expect(kamusId['cli.modePeruteanCerdas']).toBe('Perutean Cerdas');
  });

  it('types.ts: badge/drawer sudah kanonis — "Model Saja" + "Failover & Kaskade Combo"', () => {
    const src = baca('components/routing/types.ts');
    expect(src).toContain('perutean.modeCombo'); expect(kamusId['perutean.modeCombo']).toContain('Failover & Kaskade Combo');
    expect(src).toContain('perutean.modeModelSaja'); expect(kamusId['perutean.modeModelSaja']).toContain('Model Saja');
    expect(src).toContain('perutean.modePeruteanCerdas'); expect(kamusId['perutean.modePeruteanCerdas']).toContain('Perutean Cerdas');
  });

  it('strategi priority: satu label "Prioritas" dari LABEL_STRATEGI — hardcode "Failover Prioritas" hilang', () => {
    const kartu = baca('components/routing/RuleCard.tsx');
    expect(kartu).not.toContain('<span>Failover Prioritas</span>');
    expect(kartu).toContain('{t(LABEL_STRATEGI.priority.label)}');
    const provider = baca('components/providers/ProviderCard.tsx');
    expect(provider).not.toContain("'Failover Prioritas'");
    expect(provider).toContain("t('penyedia.strategiPrioritas')");
    expect(baca('lib/rulePipeline.ts')).toContain('perutean.strategiPrioritas'); expect(kamusId['perutean.strategiPrioritas']).toContain('Prioritas');
  });

  it('QuickStartGuide: varian "Kaskade Combo"/"Failover" hilang, kanonis tampil di kedua langkah', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('pilih mode Kaskade Combo');
    expect(src).not.toContain('pilih mode Failover.');
    expect(src.match(/t\('dasbor\.panduanMenuPeruteanAkhir'\)/g)?.length).toBe(2);
  });

  it('penjaga: "Perutean Langsung" SystemTelemetrySection TIDAK diubah (label keadaan tunnel)', () => {
    // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
    // Runtime Kesehatan Sistem; label keadaan tunnel ikut pindah utuh.
    expect(baca('components/health/PanelRuntime.tsx')).toContain("t('dasbor.peruteanLangsung')");
  });

  it('render: ringkasan kartu menampilkan label kanonis per mode', () => {
    const { unmount } = renderKartu('combo', []);
    expect(screen.getByText('Failover & Kaskade Combo')).toBeInTheDocument();
    expect(screen.queryByText('Kaskade Combo')).not.toBeInTheDocument();
    unmount();
    renderKartu('model_only', []);
    expect(screen.getByText('Model Saja')).toBeInTheDocument();
    expect(screen.queryByText('Model Langsung')).not.toBeInTheDocument();
  });
});

describe('B-1086: "Tier 2 (Flagship)" + "model flagship" menjadi "Unggulan"', () => {
  it('CLIToolCard: diagram kaskade statis Tier dihapus, nama combo terpilih tampil (B-1901)', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain('Tier 2 (Flagship)');
    expect(src).not.toContain('Tier 2 (Unggulan)');
    expect(src).not.toContain('Tier 1 (Cepat)');
    expect(src).toContain("config.target || t('cli.comboTerpilih')"); expect(kamusId['cli.comboTerpilih']).toBe('Combo terpilih');
  });

  it('QuickStartGuide: kedua "model flagship" hilang, "model unggulan" tampil', () => {
    const src = baca('components/dashboard/QuickStartGuide.tsx');
    expect(src).not.toContain('model flagship');
    // PR-I3: hitungan se-berkas kini ikut memuat deskripsi preset
    // OpenAI; sensus dipersempit ke dua kunci panduan dasbor ini.
    expect(kamusId['dasbor.panduanHematBiayaIsi']).toContain('model unggulan');
    expect(kamusId['dasbor.panduanHematIsiAkhir']).toContain('model unggulan');
  });

  it('render: diagram kaskade kartu combo menampilkan target terpilih, bukan Tier statis (B-1901)', () => {
    renderKartu('combo', [{ value: 'hemat', label: 'Aturan Hemat (hemat)', description: 'Aturan Kaskade Combo Cerdas' }]);
    bukaKonfigurasi();
    expect(screen.queryByText('Tier 2 (Unggulan)')).not.toBeInTheDocument();
    expect(screen.queryByText('Tier 2 (Flagship)')).not.toBeInTheDocument();
  });
});

describe('B-1087: "Alur Cascade:" menjadi "Alur Kaskade:" ("Auto-Failover" tetap)', () => {
  it('sumber: label berubah, glos "Auto-Failover" di sampingnya tetap', () => {
    const src = baca('components/cli/CLIToolCard.tsx');
    expect(src).not.toContain('<span>Alur Cascade:</span>');
    expect(src).toContain("<span>{t('cli.alurKaskade')}</span>"); expect(kamusId['cli.alurKaskade']).toBe('Alur Kaskade:');
    expect(src).toContain('>Auto-Failover<');
  });

  it('render: diagram kaskade menampilkan "Alur Kaskade:" + "Auto-Failover"', () => {
    renderKartu('combo', [{ value: 'hemat', label: 'Aturan Hemat (hemat)', description: 'Aturan Kaskade Combo Cerdas' }]);
    bukaKonfigurasi();
    expect(screen.getByText('Alur Kaskade:')).toBeInTheDocument();
    expect(screen.getByText('Auto-Failover')).toBeInTheDocument();
    expect(screen.queryByText('Alur Cascade:')).not.toBeInTheDocument();
  });
});

describe('B-1088: deskripsi fallback combo berbahasa Indonesia + terrender di opsi Select', () => {
  it('sumber: fallback Inggris hilang, "Aturan Kaskade Combo Cerdas" tampil', () => {
    const src = baca('components/cli/types.ts');
    expect(src).not.toContain("'Smart Tiered Cascade Rule'");
    // PR-I5: fallback kini kunci kamus; nilai id identik.
    expect(src).toContain("let description = t('cli.deskripsiComboKaskade');");
    expect(kamusId['cli.deskripsiComboKaskade']).toBe('Aturan Kaskade Combo Cerdas');
  });

  it('unit: aturan combo tanpa pipeline/model/deskripsi memakai fallback Indonesia', () => {
    const opsi = extractDynamicComboOptions([aturanComboTanpaIsi()]);
    expect(opsi).toHaveLength(1);
    expect(opsi[0].label).toBe('Aturan Hemat (hemat)');
    expect(opsi[0].description).toBe('Aturan Kaskade Combo Cerdas');
  });

  it('unit kontrol: aturan combo berdeskripsi bersih tetap memakai deskripsinya sendiri', () => {
    const aturan = aturanComboTanpaIsi();
    aturan.description = '[combo:alias=hemat] Hemat token harian';
    const opsi = extractDynamicComboOptions([aturan]);
    expect(opsi[0].description).toBe('Hemat token harian');
  });

  it('render: Select merender opt.description fallback di dropdown (jalur tampil B-1088)', () => {
    const opsi = extractDynamicComboOptions([aturanComboTanpaIsi()]);
    render(<Select options={opsi} value="" onChange={vi.fn()} placeholder="Pilih target" label="Target" />);
    const pemicu = screen.getByText('Pilih target').closest('button');
    expect(pemicu).not.toBeNull();
    fireEvent.click(pemicu!);
    expect(screen.getByText('Aturan Kaskade Combo Cerdas')).toBeInTheDocument();
    expect(screen.queryByText('Smart Tiered Cascade Rule')).not.toBeInTheDocument();
  });

  it('sumber: CLIToolCard meneruskan opsi dinamis ke Select target combo', () => {
    expect(baca('components/cli/CLIToolCard.tsx')).toContain('options={dynamicComboOptions}');
  });
});

describe('B-1089: tag preset "OAuth Fallback Multi-Account" menjadi "OAuth Cadangan Multi-Akun"', () => {
  it('sumber: tag Inggris hilang, tag Indonesia tampil; deskripsi mati dirapikan ke Indonesia penuh', () => {
    const src = baca('components/providers/ProviderIcons.tsx');
    expect(src).not.toContain("tag: 'OAuth Fallback Multi-Account'");
    // PR-I3: teks preset kini kunci kamus — nilai id dikunci di kamus.
    expect(kamusId['penyedia.presetAntigravityTag']).toBe('OAuth Cadangan Multi-Akun');
    expect(src).not.toContain('multi-account pooling');
    expect(src).not.toContain('auto-refresh token otomatis');
    expect(kamusId['penyedia.presetAntigravityDeskripsi']).toContain('pengumpulan multi-akun');
    expect(kamusId['penyedia.presetAntigravityDeskripsi']).toContain('penyegaran token otomatis');
    // Deskripsi real-time mati (:435, :458) ikut dirapikan.
    expect(src).not.toContain('pencarian web real-time');
    expect(src).not.toContain('akses data real-time');
    expect(kamusId['penyedia.presetPerplexityDeskripsi']).toContain('pencarian web waktu-nyata');
    expect(kamusId['penyedia.presetXaiDeskripsi']).toContain('akses data waktu-nyata');
  });

  it('render: banner modal preset Antigravity menampilkan tag Indonesia', () => {
    const preset = KNOWN_PROVIDERS.find((p) => p.id === 'antigravity');
    expect(preset).toBeDefined();
    render(
      <ToastProvider>
        <CreateProviderModal
          isOpen={true}
          onClose={vi.fn()}
          selectedPreset={preset!}
          providers={[]}
          egressPools={[]}
          loadData={vi.fn(async () => undefined)}
          handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }}
          api={{} as unknown as typeof ApiClient}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/OAuth Cadangan Multi-Akun/)).toBeInTheDocument();
    expect(screen.queryByText(/OAuth Fallback Multi-Account/)).not.toBeInTheDocument();
  });
});

describe('B-1101: "Highlight Model:" menjadi "Model Unggulan:"', () => {
  it('sumber: label Inggris hilang, label Indonesia tampil', () => {
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/PemilihPresetProvider.tsx');
    expect(src).not.toContain('Highlight Model:');
    expect(src).toContain("t('penyedia.modelUnggulan')");
  });

  it('render: banner preset menampilkan "Model Unggulan:" + 2 model unggulan', () => {
    const preset = KNOWN_PROVIDERS.find((p) => p.id === 'antigravity');
    expect(preset).toBeDefined();
    render(
      <ToastProvider>
        <CreateProviderModal
          isOpen={true}
          onClose={vi.fn()}
          selectedPreset={preset!}
          providers={[]}
          egressPools={[]}
          loadData={vi.fn(async () => undefined)}
          handleOpenDrawer={vi.fn()}
          toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }}
          api={{} as unknown as typeof ApiClient}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Model Unggulan:')).toBeInTheDocument();
    expect(screen.queryByText('Highlight Model:')).not.toBeInTheDocument();
    expect(screen.getByText('gemini-3-flash, gemini-pro-agent')).toBeInTheDocument();
  });
});
