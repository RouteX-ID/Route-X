import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { Model, RoutingRule } from '../types';

// FASE 32 — B-674 (PB19-07, Putaran Bersih #19): nama model/
// provider pada RuleCard diturunkan dari array models/providers
// — sumber TERPISAH dari rules. Bila hanya refetch sumber
// sekunder gagal sementara rules segar: penanda B-668 tak
// terpicu, dan satu-satunya penanda adalah banner B-449 yang
// berbunyi "daftar terkait belum terukur, bukan kosong" —
// rumusan yang KELIRU untuk cabang refetch (nama lama tetap
// dirender definitif) dan tak konsisten dengan banner B-554
// Budgets yang eksplisit "data terakhir". Spec ini mengunci:
// (1) rumusan banner sadar-keadaan per sumber — basi disebut
// "data terakhir yang berhasil dimuat", kosong tetap "belum
// terukur"; (2) nama basi pada kartu ikut berpenanda.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    showToast: vi.fn(),
    confirmModal: vi.fn(async () => true),
  }),
}));

const MODEL: Model = {
  id: 'model-uuid-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
} as unknown as Model;

const RULE_LAMA: RoutingRule = {
  id: 'r-b674',
  name: 'aturan-b674',
  description: '',
  priority: 10,
  match_model_id: 'model-uuid-1',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 1,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
} as RoutingRule;

const mockRulesListAll = vi.fn();
const mockModelsListAll = vi.fn();
const mockToggle = vi.fn();

vi.mock('../api/client', () => ({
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
      list: () => mockRulesListAll(),
      listAll: () => mockRulesListAll(),
      create: vi.fn(async () => ({ id: 'r-baru' })),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => undefined),
      toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
      setProviders: vi.fn(async () => ({})),
    },
    models: {
      list: () => mockModelsListAll(),
      listAll: () => mockModelsListAll(),
      addAlias: vi.fn(async () => ({})),
    },
    providers: {
      list: vi.fn(async () => ({ items: [] })),
      listAll: vi.fn(async () => ({ items: [] })),
    },
    breakers: {
      list: vi.fn(async () => ({ items: [] })),
      reset: vi.fn(async () => undefined),
    },
  },
}));

describe('RoutingRules — banner + nama basi per sumber sekunder (B-674)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRulesListAll.mockResolvedValue({ items: [RULE_LAMA] });
    mockModelsListAll.mockResolvedValue({ items: [MODEL] });
    mockToggle.mockResolvedValue({});
  });

  it('refetch model gagal sesudah daftar termuat: banner menyebut data terakhir (bukan "belum terukur") dan nama pada kartu berpenanda', async () => {
    render(<RoutingRules />);

    expect(await screen.findByText('aturan-b674')).toBeInTheDocument();
    expect(screen.getByText(/GPT-5 \(gpt-5\)/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir/)).not.toBeInTheDocument();

    // Toggle memicu loadRules ulang; kali ini model gagal,
    // rules + provider tetap sukses — daftar model lama bertahan.
    mockModelsListAll.mockRejectedValue(new Error('daftar model 502'));
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));

    expect(await screen.findByText(/memakai data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.queryByText(/daftar terkait belum terukur/)).not.toBeInTheDocument();
    // Nama lama tetap tampil, kini berpenanda di kartu.
    expect(screen.getByText(/GPT-5 \(gpt-5\)/)).toBeInTheDocument();
    expect(screen.getByText(/Nama model pada kartu ini berasal dari data terakhir/)).toBeInTheDocument();
  });

  it('muat pertama model gagal (daftar kosong): banner tetap "belum terukur, bukan kosong"', async () => {
    mockModelsListAll.mockRejectedValue(new Error('daftar model 502'));
    render(<RoutingRules />);

    expect(await screen.findByText(/daftar terkait belum terukur, bukan kosong/)).toBeInTheDocument();
    expect(screen.queryByText(/memakai data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nama model pada kartu ini berasal dari data terakhir/)).not.toBeInTheDocument();
  });
});
