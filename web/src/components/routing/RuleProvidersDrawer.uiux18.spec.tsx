import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RuleProvidersDrawer } from './RuleProvidersDrawer';
import { api } from '../../api/client';
import type { Model, Provider, RoutingRule } from '../../types';

// B-1022 (Putaran Bersih UI/UX #18, Lane 3 K-04): cermin penolakan
// server V-FF-11 di drawer ini hanya toast — dua cermin lain
// (CreateRuleDrawer/EditRuleDrawer) sudah inline via setGalatProvider.
// Spec ini MERAH di basis (penolakan hanya toast, tanpa role="alert",
// checkbox tanpa aria-invalid) dan HIJAU sesudah cermin ketiga dibuat
// inline dengan pola yang sama.

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('../../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    routing: {
      setProviders: vi.fn(async () => ({})),
    },
  },
}));

const buatProvider = (id: string, display_name: string): Provider => ({
  id,
  name: display_name.toLowerCase(),
  display_name,
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 0,
  weight: 1,
  timeout_ms: 1000,
  max_retries: 0,
  consecutive_failures: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
});

const PROVIDERS: Provider[] = [buatProvider('prov-1', 'OpenAI'), buatProvider('prov-2', 'Anthropic')];

// Model target hanya memetakan prov-1; aturan memilih prov-2 (yang
// tidak memetakan) — persis keadaan yang ditolak server V-FF-11.
const MODELS: Model[] = [
  {
    id: 'model-1',
    model_id: 'gpt-uji',
    providers: [{ provider_id: 'prov-1', upstream_model_name: 'gpt-uji-upstream' }],
  } as unknown as Model,
];

const RULE: RoutingRule = {
  id: 'rule-1',
  name: 'Aturan Uji',
  priority: 1,
  match_model_id: 'model-1',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 0,
  failure_threshold: 3,
  open_duration_ms: 0,
  half_open_probes: 1,
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  providers: [{ provider_id: 'prov-2', position: 0, weight: 1 }],
};

describe('RuleProvidersDrawer — cermin V-FF-11 inline (B-1022)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('simpan dengan provider tak-memetakan: API tidak terpanggil, galat inline menyebut provider dan terasosiasi ke checkbox-nya', () => {
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={RULE}
        models={MODELS}
        providers={PROVIDERS}
        onSuccess={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Penyedia/ }));

    expect(api.routing.setProviders).not.toHaveBeenCalled();
    const galat = screen.getByRole('alert');
    expect(galat.id).toBe('rule-providers-galat');
    expect(galat.textContent).toContain('Anthropic');
    expect(galat.textContent).toContain('gpt-uji');

    const kotakAnthropic = screen.getByRole('checkbox', { name: 'Pilih penyedia Anthropic' });
    expect(kotakAnthropic.getAttribute('aria-invalid')).toBe('true');
    expect(kotakAnthropic.getAttribute('aria-describedby')).toBe('rule-providers-galat');
    const kotakOpenAI = screen.getByRole('checkbox', { name: 'Pilih penyedia OpenAI' });
    expect(kotakOpenAI.getAttribute('aria-invalid')).toBeNull();
  });

  it('lepas centang provider bermasalah membersihkan galat; simpan berikutnya memanggil API', async () => {
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={RULE}
        models={MODELS}
        providers={PROVIDERS}
        onSuccess={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Penyedia/ }));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Pilih penyedia Anthropic' }));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Simpan Penyedia/ }));
    expect(api.routing.setProviders).toHaveBeenCalledTimes(1);
  });
});
