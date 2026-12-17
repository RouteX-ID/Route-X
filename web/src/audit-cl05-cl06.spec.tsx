import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CLIEnvBanner } from './components/cli/CLIEnvBanner';
import { CLIToolCard } from './components/cli/CLIToolCard';
import { aturBahasaAktif } from './lib/bahasa/inti';
import type { CLITool } from './types';
import type { DiagStatus } from './components/cli/types';

// Audit Astra CL05 (B-1952) + CL06 (B-1953): banner pemuatan-otomatis
// tidak boleh mengklaim hook sudah terpasang tanpa status pemeriksaan
// (tingkat sistem best-effort di shell_env.go, DTO pindai tidak
// membuktikan pemasangan), dan latensi hasil Uji tampil tepat sekali.

const TOOL: CLITool = {
  id: 'goose',
  name: 'Goose',
  description: 'CLI uji',
  category: 'cli',
  installed: true,
  supported_modes: ['model_only'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: {},
  env_var_api_key: '',
  export_snippet: '',
  gateway_supported: true,
};

const renderBanner = () =>
  render(
    <CLIEnvBanner
      installedCount={1}
      totalCount={2}
      publicBaseURL="https://gateway.example.test"
      copiedKey={null}
      onCopy={vi.fn()}
      onOpenExportModal={vi.fn()}
    />,
  );

const renderKartuDiag = (diag: DiagStatus) =>
  render(
    <CLIToolCard
      tool={TOOL}
      config={{ mode: 'model_only', target: '', apiKey: '' }}
      models={[]}
      rules={[]}
      dynamicComboOptions={[]}
      userApiKey=""
      publicBaseURL=""
      isApplying={false}
      successMsg={undefined}
      diag={diag}
      copiedKey={null}
      onModeChange={vi.fn()}
      onTargetChange={vi.fn()}
      onApiKeyChange={vi.fn()}
      onApply={vi.fn()}
      onTestConnection={vi.fn()}
      onCopy={vi.fn()}
    />,
  );

const kotakDiag = () => {
  const cocok = screen
    .getAllByRole('status')
    .find((el) => /Terhubung|Connected|Koneksi gagal/.test(el.textContent ?? ''));
  if (!cocok) throw new Error('kotak diagnostik tidak ditemukan');
  return cocok;
};

afterEach(() => {
  aturBahasaAktif('id');
});

describe('CL05 (B-1952) — banner pemuatan-otomatis bersyarat', () => {
  it('ID: status belum diperiksa + aktivasi manual, tanpa klaim sudah terpasang', () => {
    aturBahasaAktif('id');
    const { container } = renderBanner();
    const teks = container.textContent ?? '';
    expect(teks).toContain('belum diperiksa');
    expect(teks).toContain('Jika');
    expect(teks).toContain('aktifkan manual');
    expect(teks).toContain('source ~/.routex/cli-env.sh');
    expect(teks).not.toContain('sudah dilengkapi');
    expect(teks).not.toContain('seluruh konfigurasi CLI otomatis aktif');
  });

  it('EN: not checked + manual activation, no already-installed claim', () => {
    aturBahasaAktif('en');
    const { container } = renderBanner();
    const teks = container.textContent ?? '';
    expect(teks).toContain('has not been checked');
    expect(teks).toContain('If');
    expect(teks).toContain('activate it manually');
    expect(teks).toContain('source ~/.routex/cli-env.sh');
    expect(teks).not.toContain('already has');
    expect(teks).not.toContain('becomes active automatically:');
  });
});

describe('CL06 (B-1953) — latensi tepat sekali', () => {
  it('sukses 14 ms: angka tampil satu kali sebagai label durasi', () => {
    aturBahasaAktif('id');
    renderKartuDiag({ testing: false, ok: true, status: 200, latency: 14 });
    const teks = kotakDiag().textContent ?? '';
    expect(teks).toContain('200 OK • Terhubung');
    expect(teks.split('14').length - 1).toBe(1);
    expect(teks).toContain('14 ms');
  });

  it('sukses 0 ms dan nilai panjang tetap satu label', () => {
    aturBahasaAktif('id');
    const pertama = renderKartuDiag({ testing: false, ok: true, status: 201, latency: 0 });
    let teks = kotakDiag().textContent ?? '';
    expect(teks).toContain('201 • Terhubung');
    expect(teks.split('0 ms').length - 1).toBe(1);
    pertama.unmount();
    renderKartuDiag({ testing: false, ok: true, status: 200, latency: 123456 });
    teks = kotakDiag().textContent ?? '';
    expect(teks.split('123456').length - 1).toBe(1);
    expect(teks).toContain('123456 ms');
  });

  it('EN sukses: Connected tanpa angka, satu label durasi', () => {
    aturBahasaAktif('en');
    renderKartuDiag({ testing: false, ok: true, status: 200, latency: 15 });
    const teks = kotakDiag().textContent ?? '';
    expect(teks).toContain('200 OK • Connected');
    expect(teks.split('15').length - 1).toBe(1);
    expect(teks).toContain('15 ms');
  });

  it('galat tanpa durasi: tidak ada label ms karangan', () => {
    aturBahasaAktif('id');
    renderKartuDiag({ testing: false, ok: false, message: 'Koneksi gagal' });
    const teks = kotakDiag().textContent ?? '';
    expect(teks).toContain('Koneksi gagal');
    expect(teks).not.toContain('ms');
  });
});
