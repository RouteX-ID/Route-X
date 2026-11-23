// Putaran Bersih UI/UX #24 — truncasi + jalur baca penuh (B-1206, B-1207).
//
// B-1206: label opsi Select yang panjang (mis. label model
// `${display_name} (${model_id})` 50+ karakter di CreateRuleDrawer /
// EditRuleDrawer) terpotong di pemicu + daftar dropdown desktop + sheet
// mobile tanpa jalur baca penuh — pola B-997/B-890 yang sudah ada di
// berkas yang sama (title pada nilai yatim / deskripsi opsi) belum
// diterapkan ke label opsi itu sendiri.
// B-1207: pesan diagnostik CLI (CLIToolCard) terpotong tanpa title —
// kotak pembungkusnya bukan elemen interaktif dan tidak ada tampilan
// lain yang menggema pesan galat itu, jadi span-nya wajib membawa
// title == pesan penuh (pola B-890).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Select } from './components/common/Select';
import { CLIToolCard } from './components/cli/CLIToolCard';
import type { CLITool, Model } from './types';
import type { ToolConfig } from './components/cli/types';

// Label model realistis dari CreateRuleDrawer/EditRuleDrawer:
// `${display_name} (${model_id})` — 50+ karakter, ekornya (model_id)
// adalah pembeda varian/versi model.
const LABEL_PANJANG = 'Llama 3.3 70B Instruct (meta-llama/llama-3.3-70b-instruct:free)';
const OPSI_PANJANG = [
  { value: 'llama-3.3-70b', label: LABEL_PANJANG, description: 'Tersedia di: Intern-AI' },
  { value: 'gpt-5', label: 'GPT-5', description: 'Tersedia di: OpenAI' },
];

function aturLebarJendela(lebar: number) {
  Object.defineProperty(window, 'innerWidth', {
    value: lebar,
    configurable: true,
    writable: true,
  });
}

function tombolTrigger(): HTMLElement {
  const tombol = screen.getByText('Pilih Model').closest('button');
  expect(tombol).not.toBeNull();
  return tombol!;
}

// ---------------------------------------------------------------- B-1206
describe('Select — title label opsi panjang (B-1206)', () => {
  afterEach(() => {
    aturLebarJendela(1024);
  });

  it('B-1206: label opsi dropdown desktop membawa title == label penuh', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI_PANJANG} value="" onChange={vi.fn()} placeholder="Pilih Model" label="Model" />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const label = screen.getByText(LABEL_PANJANG);
    expect(label.getAttribute('title')).toBe(LABEL_PANJANG);
    // Visual tidak berubah: label tetap truncate satu baris.
    expect(label.className).toContain('truncate');
  });

  it('B-1206: label opsi sheet mobile membawa title == label penuh', () => {
    aturLebarJendela(375);
    render(
      <Select options={OPSI_PANJANG} value="" onChange={vi.fn()} placeholder="Pilih Model" label="Model" />,
    );
    fireEvent.click(tombolTrigger());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const label = screen.getByText(LABEL_PANJANG);
    expect(label.getAttribute('title')).toBe(LABEL_PANJANG);
    expect(label.className).toContain('truncate');
  });

  it('B-1206: pemicu terpilih membawa title == label opsi terpilih', () => {
    aturLebarJendela(1280);
    render(
      <Select
        options={OPSI_PANJANG}
        value="llama-3.3-70b"
        onChange={vi.fn()}
        placeholder="Pilih Model"
        label="Model"
      />,
    );
    const label = screen.getByText(LABEL_PANJANG);
    expect(label.getAttribute('title')).toBe(LABEL_PANJANG);
  });

  it('B-1206: kontrol — pemicu tanpa nilai terpilih tidak membawa title', () => {
    aturLebarJendela(1280);
    render(
      <Select options={OPSI_PANJANG} value="" onChange={vi.fn()} placeholder="Pilih Model" label="Model" />,
    );
    expect(screen.getByText('Pilih Model').getAttribute('title')).toBeNull();
  });
});

// ---------------------------------------------------------------- B-1207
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

const PESAN_GALAT_PANJANG =
  'Gagal terhubung ke gateway: kunci API untuk model gpt-5 sudah kedaluwarsa (401 Unauthorized) — perbarui kunci di halaman Provider';

function renderKartuDiag(diag: React.ComponentProps<typeof CLIToolCard>['diag']) {
  return render(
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
}

describe('CLIToolCard — title pesan diagnostik (B-1207)', () => {
  it('B-1207: span pesan diagnostik gagal membawa title == pesan penuh', () => {
    renderKartuDiag({ testing: false, ok: false, message: PESAN_GALAT_PANJANG });
    const span = screen.getByText(PESAN_GALAT_PANJANG);
    expect(span.tagName).toBe('SPAN');
    expect(span.getAttribute('title')).toBe(PESAN_GALAT_PANJANG);
    // Visual tidak berubah: pesan tetap truncate satu baris.
    expect(span.className).toContain('truncate');
  });

  it('B-1207: span pesan diagnostik sukses membawa title == pesan penuh', () => {
    renderKartuDiag({ testing: false, ok: true, message: '200 OK • Terhubung (42ms)', latency: 42 });
    const span = screen.getByText('200 OK • Terhubung (42ms)');
    expect(span.getAttribute('title')).toBe('200 OK • Terhubung (42ms)');
  });

  it('B-1207: saat testing, span tidak membawa title pesan lama', () => {
    renderKartuDiag({ testing: true });
    const span = screen.getByText('Menguji sambungan inferensi…');
    expect(span.getAttribute('title')).toBeNull();
  });
});
