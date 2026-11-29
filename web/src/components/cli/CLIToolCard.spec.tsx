import type React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CLIToolCard } from './CLIToolCard';
import type { CLITool, Model } from '../../types';
import type { ToolConfig } from './types';

// B-841: dua label yatim kartu CLI kini terhubung ke kontrolnya —
// label target membawa htmlFor ke Select per-tool (id cli-target-<id>)
// dan label "Kunci API Khusus:" ke input per-tool (id cli-apikey-<id>).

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
  env_var_api_key: 'ANTHROPIC_API_KEY',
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

const CONFIG: ToolConfig = { mode: 'model_only', target: '', apiKey: '' };

const renderKartu = () =>
  render(
    <CLIToolCard
      tool={TOOL}
      config={CONFIG}
      models={MODELS}
      rules={[]}
      dynamicComboOptions={[]}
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

describe('CLIToolCard — label terhubung ke kontrol (B-841)', () => {
  it('label "Target Model:" menunjuk Select target per-tool', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Buka konfigurasi target' }));
    const kontrol = screen.getByLabelText(/Target Model:/);
    expect(kontrol).toHaveAttribute('id', 'cli-target-claude-code');
  });

  it('label "Kunci API Khusus:" menunjuk input kunci per-tool', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Buka konfigurasi target' }));
    const input = screen.getByLabelText(/Kunci API Khusus:/);
    expect(input).toHaveAttribute('id', 'cli-apikey-claude-code');
  });
});

describe('CLIToolCard — judul grup mode bukan label yatim (B-938)', () => {
  it('"Mode Konfigurasi:" bukan elemen <label> tanpa target (pola B-831: <span>)', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Buka konfigurasi target' }));
    const judul = screen.getByText('Mode Konfigurasi:');
    expect(judul.tagName).not.toBe('LABEL');
    expect(judul.tagName).toBe('SPAN');
  });
});

describe('CLIToolCard — disclosure konfigurasi target (B-859)', () => {
  it('pemicu konfigurasi membawa aria-expanded yang mengikuti state', () => {
    renderKartu();
    const pemicu = screen.getByRole('button', { name: 'Buka konfigurasi target' });
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(pemicu);
    expect(screen.getByRole('button', { name: 'Ciutkan konfigurasi target' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});

// B-969 (Putaran #16): umpan-balik apply (sukses/peringatan, termasuk
// pesan berumur 4 detik) dan hasil diagnostik muncul asinkron —
// wadahnya wajib live region sopan role="status" + aria-live="polite"
// (pola DashboardHero/BackupTab) agar terumumkan ke teknologi bantu.
describe('CLIToolCard — live region umpan-balik apply & diagnostik (B-969)', () => {
  const renderDengan = (extra: Partial<React.ComponentProps<typeof CLIToolCard>>) =>
    render(
      <CLIToolCard
        tool={TOOL}
        config={CONFIG}
        models={MODELS}
        rules={[]}
        dynamicComboOptions={[]}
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
        {...extra}
      />,
    );

  it('pesan sukses apply berada di live region sopan', () => {
    renderDengan({ successMsg: 'Konfigurasi diterapkan ke Claude Code' });
    const cocok = screen
      .getAllByRole('status')
      .find((el) => el.textContent?.includes('Konfigurasi diterapkan'));
    expect(cocok).toBeDefined();
    expect(cocok).toHaveAttribute('aria-live', 'polite');
  });

  it('pesan peringatan apply berada di live region sopan', () => {
    renderDengan({ warningMsg: 'Verifikasi sesudah apply tidak cocok' });
    const cocok = screen
      .getAllByRole('status')
      .find((el) => el.textContent?.includes('Verifikasi sesudah apply'));
    expect(cocok).toBeDefined();
    expect(cocok).toHaveAttribute('aria-live', 'polite');
  });

  it('hasil diagnostik yang tiba sesudah render awal berada di live region sopan', () => {
    const { rerender } = render(
      <CLIToolCard
        tool={TOOL}
        config={CONFIG}
        models={MODELS}
        rules={[]}
        dynamicComboOptions={[]}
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
    rerender(
      <CLIToolCard
        tool={TOOL}
        config={CONFIG}
        models={MODELS}
        rules={[]}
        dynamicComboOptions={[]}
        userApiKey=""
        publicBaseURL=""
        isApplying={false}
        successMsg={undefined}
        diag={{ testing: false, ok: true, message: 'Sambungan inferensi OK', latency: 42 }}
        copiedKey={null}
        onModeChange={vi.fn()}
        onTargetChange={vi.fn()}
        onApiKeyChange={vi.fn()}
        onApply={vi.fn()}
        onTestConnection={vi.fn()}
        onCopy={vi.fn()}
      />,
    );
    const cocok = screen
      .getAllByRole('status')
      .find((el) => el.textContent?.includes('Sambungan inferensi OK'));
    expect(cocok).toBeDefined();
    expect(cocok).toHaveAttribute('aria-live', 'polite');
  });
});

// B-917: mode konfigurasi adalah kelompok pilihan bersegmen — keadaan
// aktif wajib terumumkan lewat aria-pressed, bukan warna saja.
describe('CLIToolCard — aria-pressed mode konfigurasi (B-917)', () => {
  it('mode aktif ber-aria-pressed true, lainnya false', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Buka konfigurasi target' }));
    expect(screen.getByRole('button', { name: '1. Model' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '2. Perutean' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '3. Combo' })).toHaveAttribute('aria-pressed', 'false');
  });
});
