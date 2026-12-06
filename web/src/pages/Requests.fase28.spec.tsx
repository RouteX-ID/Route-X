import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Requests } from './Requests';
import type { RequestLog, RequestPayload } from '../types';

// Spec pengunci B-612 (level halaman): wiring `inspectorMemuat` di
// `handleInspect` — promise events+payload yang DITAHAN (belum
// resolve) harus membuat modal menampilkan "Memuat…" di timeline +
// tab payload; sesudah promise dilepas, klaim kosong sah tampil.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: {
      success: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    },
  }),
}));

const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
};

const MOCK_PAYLOAD: RequestPayload = {
  request_body: { messages: [{ role: 'user', content: 'ping' }] },
  response_body: { choices: [{ message: { role: 'assistant', content: 'pong' } }] },
  truncated: false,
  size_bytes: 128,
};

const mockListFn = vi.fn();
const mockEventsFn = vi.fn();
const mockPayloadFn = vi.fn();
const mockProvidersFn = vi.fn();

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    param?: string;
    constructor(status: number, code: string, message: string, param?: string) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.param = param;
    }
  },
  api: {
    requests: {
      list: (params: Record<string, string | number>) => mockListFn(params),
      get: vi.fn(),
      events: (id: string, createdAt?: string) => mockEventsFn(id, createdAt),
      payload: (id: string, createdAt?: string) => mockPayloadFn(id, createdAt),
    },
    providers: {
      list: (params?: Record<string, unknown>) => mockProvidersFn(params),
    },
  },
}));

describe('Requests — status muat inspector saat fetch ditahan (B-612)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [MOCK_REQUEST], next_cursor: undefined });
    mockProvidersFn.mockResolvedValue({
      items: [{ id: 'openai-main', name: 'OpenAI Production' }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('events+payload ditahan → "Memuat…" tampil, klaim kosong TIDAK tampil; sesudah dilepas klaim kosong sah tampil', async () => {
    let lepasEvents: (v: { events: never[] }) => void = () => {};
    let lepasPayload: (v: RequestPayload) => void = () => {};
    mockEventsFn.mockImplementation(
      () => new Promise<{ events: never[] }>((resolve) => { lepasEvents = resolve; }),
    );
    mockPayloadFn.mockImplementation(
      () => new Promise<RequestPayload>((resolve) => { lepasPayload = resolve; }),
    );

    render(<Requests />);
    const row = await screen.findByTestId('request-row-req-uuid-1');
    fireEvent.click(row);
    await waitFor(() => {
      expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    });

    // Jendela dalam-penerbangan: belum satu pun data terukur.
    expect(screen.getAllByText('Memuat…').length).toBe(2);
    expect(screen.queryByText('Tidak ada rekaman event sekunder.')).not.toBeInTheDocument();
    expect(screen.queryByText('Payload tidak tersedia untuk permintaan ini.')).not.toBeInTheDocument();

    // Lepas promise: events kosong sah + payload ada → klaim kosong
    // timeline tampil, "Memuat…" hilang.
    lepasEvents({ events: [] });
    lepasPayload(MOCK_PAYLOAD);
    expect(
      await screen.findByText('Tidak ada rekaman event sekunder.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Memuat…')).not.toBeInTheDocument();
  });
});
