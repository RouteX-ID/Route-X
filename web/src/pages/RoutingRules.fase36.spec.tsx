import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { RoutingRule } from '../types';

// FASE 36 — B-714 (W4-K3, Putaran Bersih #23): sensus mekanis
// gerbang aksi kartu RoutingRules atas sumber utama basi.
// Fase 35 (B-691) hanya membekukan toggle; Hapus (via modal)
// dan Edit (simpan drawer) atas kartu basi tetap menembak —
// penjaga drawer tidak membaca rulesError. Fase 36: tombol
// Edit/Kelola Provider/Hapus pada kartu NONAKTIF saat
// rulesBasi, handler hapus + buka drawer menolak di lapis
// kedua, dan penjaga simpan drawer ikut membaca keadaan basi
// (sumberGagalDrawer). Tabel sensus mengenumerasi ketiga
// aksi tulis kartu × keadaan sumber.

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
  id: 'r-w23',
  name: 'aturan-w23',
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
const mockDelete = vi.fn();
const mockUpdate = vi.fn();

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
      update: (id: string, data: unknown) => mockUpdate(id, data),
      delete: (id: string) => mockDelete(id),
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

// Tabel sensus aksi tulis kartu RoutingRules.
const AKSI_KARTU: Array<{ nama: string; label: string }> = [
  { nama: 'Ubah', label: 'Ubah aturan aturan-w23' },
  { nama: 'Kelola Provider', label: 'Kelola penyedia untuk aturan aturan-w23' },
  { nama: 'Hapus', label: 'Hapus aturan aturan-w23' },
];

describe('RoutingRules — sensus gerbang aksi kartu atas rules basi (B-714)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [RULE_LAMA] });
    mockToggle.mockResolvedValue({});
    mockDelete.mockResolvedValue(undefined);
    mockUpdate.mockResolvedValue({});
  });

  it('rules segar → ketiga aksi kartu aktif', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-w23')).toBeInTheDocument();
    for (const aksi of AKSI_KARTU) {
      expect(screen.getByRole('button', { name: aksi.label })).not.toBeDisabled();
    }
  });

  it('muat ulang rules gagal → ketiga aksi kartu TERKUNCI dan Hapus tidak menulis', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-w23')).toBeInTheDocument();

    mockListAll.mockRejectedValue(new Error('daftar aturan 502'));
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(mockToggle).toHaveBeenCalledTimes(1);

    for (const aksi of AKSI_KARTU) {
      const tombol = screen.getByRole('button', { name: aksi.label });
      expect(tombol).toBeDisabled();
      fireEvent.click(tombol);
    }
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('PR-8: selama muat ulang sesudah toggle berjalan ketiga aksi baris lama NONAKTIF', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-w23')).toBeInTheDocument();

    let selesaikan!: (v: { items: RoutingRule[] }) => void;
    mockListAll.mockImplementation(
      () => new Promise<{ items: RoutingRule[] }>((r) => { selesaikan = r; }),
    );
    // Toggle sukses memicu loadRules (refresh) — selama refresh itu
    // baris lama tidak boleh dibuka untuk diedit.
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));
    await waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Ubah aturan aturan-w23' })).toBeDisabled(),
    );
    for (const aksi of AKSI_KARTU) {
      expect(screen.getByRole('button', { name: aksi.label })).toBeDisabled();
    }

    await act(async () => { selesaikan({ items: [RULE_LAMA] }); });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Ubah aturan aturan-w23' })).not.toBeDisabled(),
    );
  });
});
