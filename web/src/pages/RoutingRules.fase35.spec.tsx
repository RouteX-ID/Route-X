import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { RoutingRule } from '../types';

// FASE 35 — B-691b (W5-K2 permukaan b, Putaran Bersih #22):
// halaman RoutingRules adalah loader manual — penanda "data
// terakhir" (B-668) menyatakan kartu aturan sebagai data basi
// sesudah muat ulang gagal, tetapi switch toggle pada kartu
// basi tetap mengeksekusi tulis. Perbaikan = pola gerbang
// aksi per sumber utama × kelas halaman loader-manual
// (B-691): selama rulesError ada dan daftar lama tampil,
// switch toggle NONAKTIF dan handler menolak di lapis kedua.
// (Prop modelsBasi/providersBasi yang sudah ada menggerbang
// dimensi nama dari sumber SEKUNDER; yang ini sumber UTAMA
// halaman itu sendiri.)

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
  id: 'r-w22',
  name: 'aturan-w22',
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

describe('RoutingRules — gerbang toggle atas sumber utama basi (B-691)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [RULE_LAMA] });
    mockToggle.mockResolvedValue({});
  });

  it('muat ulang aturan gagal → switch kartu basi NONAKTIF dan tidak mengeksekusi tulis kedua', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-w22')).toBeInTheDocument();

    mockListAll.mockRejectedValue(new Error('daftar aturan 502'));
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(mockToggle).toHaveBeenCalledTimes(1);

    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan aturan' });
    expect(saklar).toBeDisabled();
    fireEvent.click(saklar);
    expect(mockToggle).toHaveBeenCalledTimes(1);
  });

  it('sumber segar → switch aktif dan toggle menulis seperti biasa', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-w22')).toBeInTheDocument();

    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan aturan' });
    expect(saklar).not.toBeDisabled();
    fireEvent.click(saklar);
    expect(mockToggle).toHaveBeenCalledWith('r-w22', false);
  });
});
