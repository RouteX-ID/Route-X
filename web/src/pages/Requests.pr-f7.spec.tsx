import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Requests } from './Requests';
import type { RequestLog } from '../types';

// FE-34 (PR-F7): tombol X pencarian memicu muatan berkunci lama.
// RequestFilterBar memanggil onSearchChange('') lalu onSearchSubmit()
// berurutan; loadRequests membaca state `search` dari closure render
// lama sehingga tembakan pertama memakai kata kunci yang baru saja
// dihapus, lalu debounce menembak ulang ±400ms kemudian (double-fetch).
// Kini X meneruskan kata kunci eksplisit '' ke loadRequests, dan
// debounce melewati kata kunci yang sudah dimuat lewat submit.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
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
};

const mockListFn = vi.fn(async (_params: Record<string, string | number>) => ({
  items: [MOCK_REQUEST] as RequestLog[],
  next_cursor: undefined as string | undefined,
}));
const mockProvidersFn = vi.fn(async (_params?: Record<string, unknown>) => ({ items: [] }));

vi.mock('../api/client', () => ({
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
    requests: {
      list: (params: Record<string, string | number>) => mockListFn(params),
      get: vi.fn(),
      events: vi.fn(async () => ({ items: [] })),
      payload: vi.fn(async () => null),
    },
    providers: {
      list: (params?: Record<string, unknown>) => mockProvidersFn(params),
    },
  },
}));

describe('FE-34 — tombol X pencarian memuat tanpa kata kunci lama', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [MOCK_REQUEST], next_cursor: undefined });
    mockProvidersFn.mockResolvedValue({ items: [] });
  });

  it('klik X: satu muatan langsung tanpa parameter search, tanpa muatan debounce kedua', async () => {
    render(<Requests />);

    // Muatan awal tanpa kata kunci.
    await waitFor(() => expect(mockListFn).toHaveBeenCalledTimes(1));
    expect(mockListFn.mock.calls[0][0]).not.toHaveProperty('search');

    // Ketik kata kunci → debounce 400ms menembak dengan kata kunci itu.
    const input = screen.getByPlaceholderText('Cari permintaan…');
    fireEvent.change(input, { target: { value: 'gpt' } });
    await waitFor(
      () => {
        const panggilan = mockListFn.mock.calls;
        expect(panggilan[panggilan.length - 1][0]).toHaveProperty('search', 'gpt');
      },
      { timeout: 4000 },
    );

    mockListFn.mockClear();

    // Klik X → muatan langsung TANPA search (bukan kata kunci lama),
    // dan debounce tidak menembak kedua kalinya.
    fireEvent.click(screen.getByRole('button', { name: 'Hapus kata kunci pencarian' }));
    await waitFor(() => expect(mockListFn).toHaveBeenCalledTimes(1));
    expect(mockListFn.mock.calls[0][0]).not.toHaveProperty('search');

    await new Promise((r) => setTimeout(r, 900));
    expect(mockListFn).toHaveBeenCalledTimes(1);
  }, 15000);

  it('ketik lalu Enter sebelum 400ms: timer debounce yang sudah terjadwal dibatalkan, tepat satu muatan', async () => {
    render(<Requests />);

    await waitFor(() => expect(mockListFn).toHaveBeenCalledTimes(1));
    mockListFn.mockClear();

    // Ketik 'gpt' lalu langsung Enter — submit eksplisit harus
    // membatalkan timer debounce yang telanjur terjadwal; bila tidak,
    // timer menembak muatan kedua ±400ms kemudian. (Enter ditangani
    // onKeyDown input, bukan form submit.)
    const input = screen.getByPlaceholderText('Cari permintaan…');
    fireEvent.change(input, { target: { value: 'gpt' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(mockListFn).toHaveBeenCalledTimes(1));
    expect(mockListFn.mock.calls[0][0]).toHaveProperty('search', 'gpt');

    await new Promise((r) => setTimeout(r, 900));
    expect(mockListFn).toHaveBeenCalledTimes(1);
  }, 15000);
});
