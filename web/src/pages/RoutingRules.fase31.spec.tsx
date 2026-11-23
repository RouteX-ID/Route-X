import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { RoutingRule } from '../types';

// FASE 31 — B-668 (permukaan daftar RoutingRules): pembacaan
// W5 Putaran #18 — kegagalan daftar aturan dipertahankan di
// atas kartu lama (pola sendiri sumberGagal khusus daftar
// PENUNJANG; aturan utama tanpa penanda basi sama sekali).
// Spec ini mengunci penanda standar B-650 kini mengaitkan
// kartu-kartu aturan lama.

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

const RULE_LAMA: RoutingRule = {
  id: 'r-b668',
  name: 'aturan-b668',
  description: '',
  priority: 10,
  match_model_id: undefined,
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

const mockListAll = vi.fn();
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
      list: () => mockListAll(),
      listAll: () => mockListAll(),
      create: vi.fn(async () => ({ id: 'r-baru' })),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => undefined),
      toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
      setProviders: vi.fn(async () => ({})),
    },
    models: {
      list: vi.fn(async () => ({ items: [] })),
      listAll: vi.fn(async () => ({ items: [] })),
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

describe('RoutingRules — penanda data terakhir (B-668)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [RULE_LAMA] });
    mockToggle.mockResolvedValue({});
  });

  it('muat ulang gagal sesudah toggle → kartu lama tampil DAN penanda data terakhir muncul', async () => {
    render(<RoutingRules />);

    expect(await screen.findByText('aturan-b668')).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    // Toggle berhasil memicu loadRules ulang; muatan ulang gagal.
    mockListAll.mockRejectedValue(new Error('daftar aturan 502'));
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getByText('aturan-b668')).toBeInTheDocument();
  });

  it('muat pertama gagal (tanpa data lama) → tanpa penanda data terakhir', async () => {
    mockListAll.mockRejectedValue(new Error('daftar aturan 502'));
    render(<RoutingRules />);

    expect(await screen.findByText(/daftar aturan 502/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });
});
