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
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    const kontrol = screen.getByLabelText(/Target Model:/);
    expect(kontrol).toHaveAttribute('id', 'cli-target-claude-code');
  });

  it('label "Kunci API Khusus:" menunjuk input kunci per-tool', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    const input = screen.getByLabelText(/Kunci API Khusus:/);
    expect(input).toHaveAttribute('id', 'cli-apikey-claude-code');
  });
});

describe('CLIToolCard — judul grup mode bukan label yatim (B-938)', () => {
  it('"Mode Konfigurasi:" bukan elemen <label> tanpa target (pola B-831: <span>)', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    const judul = screen.getByText('Mode Konfigurasi:');
    expect(judul.tagName).not.toBe('LABEL');
    expect(judul.tagName).toBe('SPAN');
  });
});

describe('CLIToolCard — pengaturan target di drawer (B-859, tahap 4)', () => {
  it('pemicu mengumumkan dialog; isi pengaturan baru ada sesudah dibuka dan hilang saat ditutup', () => {
    renderKartu();
    const pemicu = screen.getByRole('button', { name: 'Ubah target Claude Code' });
    expect(pemicu).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.queryByText('Mode Konfigurasi:')).toBeNull();
    fireEvent.click(pemicu);
    expect(screen.getByRole('dialog')).toHaveTextContent('Mode Konfigurasi:');
    fireEvent.click(screen.getByText('Tutup'));
    expect(screen.queryByRole('dialog')).toBeNull();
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
    // PR-I5: successMsg adalah deskriptor kunci kamus; kunci nyata
    // yang dipasang CLIIntegrations sesudah apply terverifikasi.
    renderDengan({ successMsg: { kunci: 'cli.konfigurasiTersimpanTerverifikasi' } });
    const cocok = screen
      .getAllByRole('status')
      .find((el) => el.textContent?.includes('Konfigurasi berhasil disimpan dan terverifikasi'));
    expect(cocok).toBeDefined();
    expect(cocok).toHaveAttribute('aria-live', 'polite');
  });

  it('pesan peringatan apply berada di live region sopan', () => {
    // Blacksmith ronde 1 PR #170 temuan 5: warningMsg adalah ALASAN
    // berkunci; kartu membungkusnya dengan kalimat belum-terverifikasi.
    renderDengan({
      warningMsg: {
        kunci: 'cli.verifikasiBerbeda',
        nilai: { mode: 'routing', target: 'model-lain' },
      },
    });
    const cocok = screen
      .getAllByRole('status')
      .find((el) => el.textContent?.includes('belum terverifikasi'));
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
        diag={{ testing: false, ok: true, status: 200, latency: 42 }}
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
      .find((el) => el.textContent?.includes('200 OK • Terhubung') && el.textContent?.includes('42 ms'));
    expect(cocok).toBeDefined();
    expect(cocok).toHaveAttribute('aria-live', 'polite');
  });

  // Batch sesudah zip kedua butir 2: diag ok tanpa status tidak
  // boleh mengarang "200 OK" — label "Terhubung" polos saja.
  it('diag ok tanpa status menampilkan Terhubung polos, bukan 200 OK karangan', () => {
    renderDengan({ diag: { testing: false, ok: true, latency: 42 } });
    expect(screen.getByText('Terhubung')).toBeInTheDocument();
    expect(screen.queryByText(/200 OK/)).not.toBeInTheDocument();
    expect(screen.getByText('Latensi 42 ms')).toBeInTheDocument();
  });
});

// B-917: mode konfigurasi adalah kelompok pilihan bersegmen — keadaan
// aktif wajib terumumkan lewat aria-pressed, bukan warna saja.
describe('CLIToolCard — aria-pressed mode konfigurasi (B-917)', () => {
  it('mode aktif ber-aria-pressed true, lainnya false', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    expect(screen.getByRole('button', { name: '1. Model' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '2. Perutean' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '3. Combo' })).toHaveAttribute('aria-pressed', 'false');
  });
});

// B-1833: tombol mata "Tampilkan kunci API" per-tool di kartu CLI
// halaman /#/cli-integrations dulu h-7 w-7 (28x28px di ponsel, di bawah
// lantai sentuh 44px DS-10). Kini min-h-[44px] min-w-[44px] di ponsel,
// kembali h-7 w-7 di desktop (sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7).
// jsdom tidak menghitung gaya Tailwind, jadi bukti berupa kelas yang
// dirender (preseden B-1704, B-819). Tombol ini ada di dalam disclosure
// konfigurasi target, jadi disclosure dibuka dulu seperti B-841.
describe('CLIToolCard — tombol mata kunci per-tool 44px di ponsel (B-1833)', () => {
  it('tombol "Tampilkan kunci API" punya lantai 44px di ponsel, 28px di desktop', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    const tombol = screen.getByRole('button', { name: 'Tampilkan kunci API' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-0');
    expect(kelas).toContain('sm:pointer-fine:min-w-0');
    expect(kelas).toContain('sm:pointer-fine:h-7');
    expect(kelas).toContain('sm:pointer-fine:w-7');
    // Tidak ada lagi ukuran 28px tanpa prefiks (keadaan lama).
    expect(kelas).not.toContain('h-7');
    expect(kelas).not.toContain('w-7');
  });

  it('input kunci per-tool berlantai 44px/38px + pr-12 ponsel agar teks tak masuk bawah tombol mata (Neon ronde 1, butir 1–2)', () => {
    renderKartu();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    const input = screen.getByLabelText(/Kunci API Khusus:/);
    const kelas = input.className.split(/\s+/);
    // Kontrol formulir: 44px ponsel / 38px desktop (Standar Tata Letak
    // baris 12) — selaras input kunci global; tombol mata 44px tidak
    // lagi meluap keluar kotak input.
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-[38px]');
    expect(kelas).not.toContain('min-h-[28px]');
    // pr-12 (48px) ponsel menampung tombol 44px + right 1px = 45px;
    // desktop kembali pr-8 (32px) untuk tombol 28px.
    expect(kelas).toContain('pr-12');
    expect(kelas).toContain('sm:pointer-fine:pr-8');
    expect(kelas).not.toContain('pr-8');
  });
});
