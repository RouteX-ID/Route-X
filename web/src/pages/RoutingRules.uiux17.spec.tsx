import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { RoutingRule } from '../types';

// B-984 (Putaran Bersih UI/UX #17, L3-K01): Toggle aturan di
// RuleCard tanpa penjaga pending — klik ganda mengirim dua PUT
// toggle + dua toast sukses. Pembanding sehat: Toggle
// ProviderCard ber-disabled={isToggling}. Spec ini mengunci
// penjaga yang sama: selama toggle berjalan switch nonaktif dan
// klik ulang tidak mengirim aksi kedua; sesudah selesai switch
// aktif kembali. Keadaan visual switch tidak berubah selama
// pending (nilai enabled lama tetap tampil sampai muat ulang).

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

const RULE: RoutingRule = {
  id: 'r-uji',
  name: 'aturan-uji',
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

const mockListAll = vi.fn(async () => ({ items: [RULE] as RoutingRule[] }));
const mockToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));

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

describe('RoutingRules — penjaga pending toggle aturan (B-984)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [RULE] });
    mockToggle.mockResolvedValue({});
  });

  it('selama toggle berjalan: switch nonaktif, klik ulang tidak mengirim PUT kedua', async () => {
    let resolve!: (v: Record<string, never>) => void;
    const promise = new Promise<Record<string, never>>((r) => {
      resolve = r;
    });
    mockToggle.mockImplementation(() => promise);
    render(<RoutingRules />);

    const tombol = await screen.findByRole('switch', { name: 'Nonaktifkan aturan' });
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(mockToggle).toHaveBeenCalledWith('r-uji', false);
    expect(tombol).toBeDisabled();
    expect(tombol).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    // Muat ulang sesudah toggle memasang ulang kartu (loadRules
    // mengangkat isRulesLoading) — raih switch segar, bukan
    // referensi lama yang sudah terlepas dari DOM.
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Nonaktifkan aturan' })).not.toBeDisabled();
    });
  });
});
