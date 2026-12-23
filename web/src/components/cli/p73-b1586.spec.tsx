import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CLIToolCard } from './CLIToolCard';
import { getToolCompleteSnippet } from './types';
import type { CLITool, Model } from '../../types';
import type { ToolConfig } from './types';

// PENUNTAS P73 — B-1586 (disetujui Arpay 20 Nov 2026): kartu tool
// TANPA permukaan env sama sekali (env_vars kosong DAN tanpa nama
// var kunci sendiri — opencode, crush, cline) tidak boleh
// menampilkan kotak snippet maupun tombol Salin snippet: snippet
// satu-satunya yang bisa dirakit untuk mereka adalah fallback
// `export OPENAI_API_KEY=...` yang tidak dibaca tool itu untuk
// konfigurasi Route-X (bukti P72: jalur OpenCode adalah berkas
// opencode.json), jadi menampilkannya mengesankan konfigurasi env
// yang tidak terjadi. Aksi Terapkan ke CLI (jalur berkas) tetap
// ditawarkan. Sub-keputusan Arpay: tool ber-env_vars kosong TETAPI
// punya nama var kunci sendiri (codex, grok-build, hermes) TETAP
// menampilkan kotak snippet berisi var kuncinya yang asli; tool
// ber-env normal (claude) tidak berubah.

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
const BASE_URL = 'http://localhost:8080';

const buatTool = (sebagian: Partial<CLITool>): CLITool => ({
  id: 'opencode',
  name: 'OpenCode CLI',
  description: 'CLI uji',
  category: 'cli',
  installed: true,
  supported_modes: ['model_only', 'routing', 'combo'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: {},
  export_snippet: '',
  gateway_supported: true,
  ...sebagian,
});

const renderKartu = (tool: CLITool) =>
  render(
    <CLIToolCard
      tool={tool}
      config={CONFIG}
      models={MODELS}
      rules={[]}
      dynamicComboOptions={[]}
      userApiKey=""
      publicBaseURL={BASE_URL}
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

const tombolSalinSnippet = () => screen.queryByRole('button', { name: /^Salin variabel lingkungan/ });
// Tahap 4: cuplikan + tombol salinnya ada di drawer pengaturan.
const bukaPengaturan = () => fireEvent.click(screen.getByRole('button', { name: /^Ubah target/ }));

describe('B-1586 — getToolCompleteSnippet per kategori permukaan env', () => {
  it('opencode (env kosong, tanpa var kunci) menghasilkan snippet kosong', () => {
    const tool = buatTool({ id: 'opencode' });
    expect(getToolCompleteSnippet(tool, CONFIG, MODELS, '', BASE_URL)).toBe('');
  });

  it('crush dan cline (env kosong, tanpa var kunci) menghasilkan snippet kosong', () => {
    for (const id of ['crush', 'cline']) {
      const tool = buatTool({ id, name: id });
      expect(getToolCompleteSnippet(tool, CONFIG, MODELS, '', BASE_URL)).toBe('');
    }
  });

  it('codex (env kosong, var kunci sendiri) tetap menghasilkan snippet var kuncinya', () => {
    const tool = buatTool({ id: 'codex', name: 'OpenAI Codex CLI', env_var_api_key: 'OPENAI_API_KEY' });
    const snippet = getToolCompleteSnippet(tool, CONFIG, MODELS, '', BASE_URL);
    expect(snippet).toBe("export OPENAI_API_KEY='<KUNCI_API_ROUTEX_ANDA>'");
  });

  it('P1 Codex PR #55: cuplikan Codex TIDAK mengekspor base URL apa pun', () => {
    // Codex tidak membaca OPENAI_API_BASE (maupun OPENAI_BASE_URL
    // sebagai jalur resmi) — endpoint-nya hidup di config.toml.
    // Cuplikan per perkakas yang mengekspor baris base URL untuk
    // Codex akan mengesankan dukungan yang tidak ada dan berisiko
    // mengirim kunci ke endpoint bawaan OpenAI.
    const tool = buatTool({ id: 'codex', name: 'OpenAI Codex CLI', env_var_api_key: 'OPENAI_API_KEY' });
    const snippet = getToolCompleteSnippet(tool, CONFIG, MODELS, 'sk_test_KUNCI', BASE_URL);
    expect(snippet).not.toContain('OPENAI_API_BASE');
    expect(snippet).not.toContain('OPENAI_BASE_URL');
    expect(snippet).toBe("export OPENAI_API_KEY='sk_test_KUNCI'");
  });

  it('grok-build (env kosong, var kunci XAI_API_KEY) tetap menghasilkan snippet var kuncinya', () => {
    const tool = buatTool({ id: 'grok-build', name: 'Grok Build', env_var_api_key: 'XAI_API_KEY' });
    const snippet = getToolCompleteSnippet(tool, CONFIG, MODELS, '', BASE_URL);
    expect(snippet).toBe("export XAI_API_KEY='<KUNCI_API_ROUTEX_ANDA>'");
  });

  it('claude tetap trio utuh (BASE_URL, MODEL, API_KEY)', () => {
    const tool = buatTool({
      id: 'claude',
      name: 'Claude Code',
      env_vars: { ANTHROPIC_BASE_URL: '', ANTHROPIC_MODEL: '' },
      env_var_api_key: 'ANTHROPIC_API_KEY',
    });
    const snippet = getToolCompleteSnippet(tool, CONFIG, MODELS, '', BASE_URL);
    expect(snippet).toContain(`export ANTHROPIC_BASE_URL='${BASE_URL}'`);
    expect(snippet).toContain("export ANTHROPIC_MODEL='gpt-5'");
    expect(snippet).toContain("export ANTHROPIC_API_KEY='<KUNCI_API_ROUTEX_ANDA>'");
  });
});

describe('B-1586 — kartu tool tanpa permukaan env', () => {
  it.each([
    ['opencode', 'OpenCode CLI'],
    ['crush', 'Crush'],
    ['cline', 'Cline CLI'],
  ])('%s: tanpa kotak snippet, tanpa tombol salin snippet, Terapkan tetap ada', (id, name) => {
    renderKartu(buatTool({ id, name }));
    expect(screen.getByRole('button', { name: /Terapkan ke CLI/ })).toBeInTheDocument();
    bukaPengaturan();
    // Kotak snippet 1-baris di muka kartu hilang (tombol salinnya
    // ber-aria-label "Salin perintah untuk <nama>").
    expect(screen.queryByRole('button', { name: `Salin perintah untuk ${name}` })).not.toBeInTheDocument();
    // Tombol "Salin" snippet di deret aksi bawah hilang.
    expect(tombolSalinSnippet()).not.toBeInTheDocument();
    // Tidak ada teks fallback OPENAI_API_KEY yang dirender kartu.
    expect(screen.queryByText(/export OPENAI_API_KEY/)).not.toBeInTheDocument();
  });

  it('codex: kotak snippet tetap tampil berisi var kuncinya; salin lewat tombol bar aksi', () => {
    renderKartu(buatTool({ id: 'codex', name: 'OpenAI Codex CLI', env_var_api_key: 'OPENAI_API_KEY' }));
    bukaPengaturan();
    // B-1673: tombol salin ikon di dalam kotak DIHAPUS (dulu dua
    // kontrol salin per kartu); satu-satunya jalur salin adalah
    // tombol "Salin" bar aksi di bawah.
    expect(
      screen.queryByRole('button', { name: 'Salin perintah untuk OpenAI Codex CLI' }),
    ).not.toBeInTheDocument();
    expect(tombolSalinSnippet()).toBeInTheDocument();
    expect(screen.getByText(/export OPENAI_API_KEY=/)).toBeInTheDocument();
  });

  it('claude: kotak snippet tetap tampil dengan baris pertama ANTHROPIC_BASE_URL', () => {
    renderKartu(
      buatTool({
        id: 'claude',
        name: 'Claude Code',
        env_vars: { ANTHROPIC_BASE_URL: '', ANTHROPIC_MODEL: '' },
        env_var_api_key: 'ANTHROPIC_API_KEY',
      }),
    );
    bukaPengaturan();
    // B-1673: sama seperti codex — ikon salin kotak tiada, tombol
    // bar aksi adalah satu-satunya kontrol salin.
    expect(screen.queryByRole('button', { name: 'Salin perintah untuk Claude Code' })).not.toBeInTheDocument();
    expect(tombolSalinSnippet()).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`export ANTHROPIC_BASE_URL='${BASE_URL}'`))).toBeInTheDocument();
  });
});
