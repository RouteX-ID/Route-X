import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Requests } from './Requests';
import type { RequestLog } from '../types';

// FASE 31 — B-668 (permukaan daftar Requests): pembacaan W5
// Putaran #18 — error muat ulang dipertahankan di atas baris
// lama tanpa satu kalimat yang mengaitkan baris sebagai data
// terakhir (PeringatanBasi tabel hanya terbit untuk kursor basi
// pada filter/paginasi, bukan untuk kegagalan ini). Spec ini
// mengunci penanda standar B-650 kini mengaitkannya.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn(async () => true),
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: {
      success: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    },
    confirmModal: vi.fn(async () => true),
  }),
}));

const REQUEST_LAMA: RequestLog = {
  id: 'req-b668',
  request_id: 'req-uuid-b668',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  ttft_ms: 95,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
} as RequestLog;

const mockListFn = vi.fn();
const mockProvidersFn = vi.fn();

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
    }
  },
  api: {
    requests: {
      list: (params: Record<string, string | number>) => mockListFn(params),
      get: vi.fn(),
      events: vi.fn(async () => ({ events: [] })),
      payload: vi.fn(async () => ({})),
    },
    providers: {
      list: (params?: Record<string, unknown>) => mockProvidersFn(params),
    },
  },
}));

describe('Requests — penanda data terakhir (B-668)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [REQUEST_LAMA], next_cursor: undefined });
    mockProvidersFn.mockResolvedValue({ items: [{ id: 'openai-main', name: 'OpenAI Production' }] });
  });

  it('Segarkan gagal → baris lama tampil DAN penanda data terakhir muncul', async () => {
    render(<Requests />);

    expect((await screen.findAllByText('req-uuid-b668')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    mockListFn.mockRejectedValue(new Error('daftar permintaan 502'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan/i }));

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getAllByText('req-uuid-b668').length).toBeGreaterThan(0);
  });

  it('muat pertama gagal (tanpa data lama) → tanpa penanda data terakhir', async () => {
    mockListFn.mockRejectedValue(new Error('daftar permintaan 502'));
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
    });
    expect(screen.queryByText('req-uuid-b668')).not.toBeInTheDocument();
  });
});
