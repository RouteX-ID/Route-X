import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RuleProvidersDrawer } from './RuleProvidersDrawer';
import { api } from '../../api/client';
import type { Provider, RoutingRule } from '../../types';

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  }),
}));

vi.mock('focus-trap-react', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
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
      setProviders: vi.fn(async (_id: string, _data: unknown) => ({})),
    },
  },
}));

// B-846 — pengunci sub-butir B-831 yang belum punya spec (preseden
// B-837: perilaku yang sudah benar dikunci agar tidak regresi diam-
// diam): label "Bobot (Weight):" per provider terasosiasi sungguhan
// lewat htmlFor ke input InputBilangan ber-id `bobot-provider-<id>`.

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

const RULE: RoutingRule = {
  id: 'rule-1',
  name: 'Aturan Uji',
  priority: 1,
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
  providers: [{ provider_id: 'prov-1', position: 0, weight: 3 }],
};

const PROVIDERS: Provider[] = [buatProvider('prov-1', 'OpenAI'), buatProvider('prov-2', 'Anthropic')];

describe('RuleProvidersDrawer — label bobot terasosiasi ke input (B-846, mengunci B-831)', () => {
  it('label "Bobot (Weight):" menunjuk input ber-id bobot-provider-<id> milik provider tercentang', () => {
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onSuccess={vi.fn()}
      />,
    );
    const input = screen.getByLabelText('Bobot (Weight):');
    expect(input).toHaveAttribute('id', 'bobot-provider-prov-1');
    expect(input).toHaveAttribute('aria-label', 'Bobot OpenAI');
  });

  it('provider tak tercentang tidak merender input bobot apa pun', () => {
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onSuccess={vi.fn()}
      />,
    );
    expect(document.getElementById('bobot-provider-prov-2')).toBeNull();
    expect(screen.getAllByLabelText('Bobot (Weight):')).toHaveLength(1);
  });
});

// B-910 (Putaran Bersih UI/UX #12): checkbox pilih provider sebelumnya
// tanpa label/aria-label sama sekali — nama penyedia hanya <span>
// saudara di luar label primitif, sehingga nama aksesibel checkbox
// kosong. Kini bernama per provider mengikuti preseden
// APIKeyScopeDrawer ("Pilih model … dari provider …").
describe('RuleProvidersDrawer — checkbox bernama aksesibel per provider (B-910)', () => {
  it('setiap checkbox bernama "Pilih provider <nama>"', () => {
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onSuccess={vi.fn()}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'Pilih provider OpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Pilih provider Anthropic' })).toBeInTheDocument();
  });
});

// FE-21 (issue #49, ronde 2 PR #62): kolom Bobot tak sah WAJIB
// menahan Simpan Provider — sebelum perbaikan, simpan tetap
// memanggil setProviders dengan bobot lama selagi kolom galat.
describe('RuleProvidersDrawer — simpan tertahan saat bobot tak sah (FE-21)', () => {
  beforeEach(() => {
    vi.mocked(api.routing.setProviders).mockClear();
  });

  const renderDrawer = () =>
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={RULE}
        models={[]}
        providers={PROVIDERS}
        onSuccess={vi.fn()}
      />,
    );

  it('bobot dikosongkan → Simpan Provider TIDAK memanggil setProviders', async () => {
    renderDrawer();
    fireEvent.change(screen.getByLabelText('Bobot OpenAI'), { target: { value: '' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Bobot OpenAI')).toHaveAttribute('aria-invalid', 'true');
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Provider/ }));
    expect(api.routing.setProviders).not.toHaveBeenCalled();
  });

  it('bobot sah → Simpan Provider memanggil setProviders dengan bobot baru', async () => {
    renderDrawer();
    fireEvent.change(screen.getByLabelText('Bobot OpenAI'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Provider/ }));
    await waitFor(() => {
      expect(api.routing.setProviders).toHaveBeenCalledTimes(1);
    });
    expect(api.routing.setProviders).toHaveBeenCalledWith('rule-1', {
      provider_ids: ['prov-1'],
      weights: { 'prov-1': 5 },
    });
  });
});
