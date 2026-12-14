import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook, WebhookDelivery } from '../types';

// B-1442: GET /automation/webhooks/{id}/deliveries menerbitkan
// next_cursor (halaman bawaan 50) dan handler membaca limit+cursor,
// tetapi getDeliveries klien dulu tidak menerima parameter paginasi
// dan drawer riwayat tidak memuat lanjutan — riwayat ke-51+ tidak
// terjangkau. Perilaku yang dikunci: pola AuditLogs — next_cursor
// melahirkan tombol "Muat Lebih Banyak" yang mengambil halaman
// berikutnya dengan kursor itu dan menggabungkannya ke daftar.

const WH: Webhook = {
  id: 'wh-b1442',
  name: 'Webhook B1442',
  url: 'https://example.com/hook',
  events: ['*'],
  masked_hint: '****abcd',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const DELIVERY1: WebhookDelivery = {
  id: 1,
  webhook_id: 'wh-b1442',
  event: 'request.completed',
  status: 'delivered',
  attempt_count: 1,
  next_attempt_at: new Date().toISOString(),
  response_status_code: 200,
  created_at: new Date().toISOString(),
};

const DELIVERY2: WebhookDelivery = {
  ...DELIVERY1,
  id: 2,
  event: 'request.failed',
  status: 'failed',
  response_status_code: 500,
};

const mockList = vi.fn(async () => ({ items: [WH] as Webhook[] }));
const mockDeliveries = vi.fn();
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
    webhooks: {
      list: () => mockList(),
      getDeliveries: (id: string, params?: { limit?: number; cursor?: string }) => mockDeliveries(id, params),
      test: vi.fn(async () => ({ status: 'ok', duration_ms: 1 })),
      create: async () => ({}),
      toggle: async () => ({}),
      delete: async () => ({}),
      getDelivery: async () => DELIVERY1,
    },
  },
}));

const renderDanBuka = async () => {
  render(
    <ToastProvider>
      <Webhooks />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ })); // B-1901
  expect(await screen.findByText('request.completed')).toBeInTheDocument();
};

describe('B-1442 — paginasi riwayat pengiriman webhook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('kontrol: tanpa next_cursor → tidak ada tombol muat lebih banyak', async () => {
    mockDeliveries.mockResolvedValue({ items: [DELIVERY1] });
    await renderDanBuka();
    expect(screen.queryByRole('button', { name: /Muat Lebih Banyak/i })).toBeNull();
  });

  it('next_cursor hadir → tombol tampil; klik memuat halaman berikutnya dengan kursor dan menggabungkannya', async () => {
    mockDeliveries
      .mockResolvedValueOnce({ items: [DELIVERY1], next_cursor: 'kursor-halaman-2' })
      .mockResolvedValueOnce({ items: [DELIVERY2] });
    await renderDanBuka();
    const tombol = await screen.findByRole('button', { name: /Muat Lebih Banyak/i });
    fireEvent.click(tombol);
    expect(await screen.findByText('request.failed')).toBeInTheDocument();
    expect(mockDeliveries).toHaveBeenCalledWith('wh-b1442', { cursor: 'kursor-halaman-2' });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Muat Lebih Banyak/i })).toBeNull()
    );
  });
});
