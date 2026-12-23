import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook, WebhookDelivery } from '../types';

// B-984 + B-985 (Putaran Bersih UI/UX #17, L3-K01/K-02): toggle
// webhook dan tombol Uji tanpa penjaga pending. Klik ganda pada
// toggle mengirim dua PUT toggle; klik ganda pada Uji mengirim
// DUA pengiriman uji ke endpoint pelanggan (bukan idempotent).
// Spec ini mengunci penjaga pending pada keduanya: selama aksi
// berjalan kontrol nonaktif dan klik ulang tidak mengirim aksi
// kedua; sesudah selesai kontrol aktif kembali.

const WH: Webhook = {
  id: 'wh-1',
  name: 'Webhook Uji',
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

const mockList = vi.fn(async () => ({ items: [WH] as Webhook[] }));
const mockDeliveries = vi.fn(async (_id: string) => ({ items: [] as WebhookDelivery[] }));
const mockToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));
const mockTest = vi.fn(async (_id: string) => ({ status: 'success', duration_ms: 12 }));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      webhooks: {
        list: () => mockList(),
        getDeliveries: (id: string) => mockDeliveries(id),
        test: (id: string) => mockTest(id),
        create: async () => ({}),
        toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
        delete: async () => ({}),
        getDelivery: async () => ({}),
      },
    },
  };
});

function renderHalaman() {
  return render(
    <ToastProvider>
      <Webhooks />
    </ToastProvider>,
  );
}

describe('Webhooks — penjaga pending toggle + uji (B-984/B-985)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
    mockDeliveries.mockResolvedValue({ items: [] });
    mockToggle.mockResolvedValue({});
    mockTest.mockResolvedValue({ status: 'success', duration_ms: 12 });
  });

  it('B-984: selama toggle berjalan tombol nonaktif, klik ulang tidak mengirim PUT kedua', async () => {
    let resolve!: (v: Record<string, never>) => void;
    const promise = new Promise<Record<string, never>>((r) => {
      resolve = r;
    });
    mockToggle.mockImplementation(() => promise);
    renderHalaman();

    const tombol = await screen.findByRole('switch', { name: 'Webhook Webhook Uji' });
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(mockToggle).toHaveBeenCalledWith('wh-1', false);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    expect(tombol).not.toBeDisabled();
  });

  it('B-985: selama uji berjalan tombol Uji nonaktif + aria-busy, klik ulang tidak mengirim uji kedua', async () => {
    let resolve!: (v: { status: string; duration_ms: number }) => void;
    const promise = new Promise<{ status: string; duration_ms: number }>((r) => {
      resolve = r;
    });
    mockTest.mockImplementation(() => promise);
    renderHalaman();

    // Tahap 5 Sistem: Uji tinggal di drawer detail.
    fireEvent.click(await screen.findByRole('button', { name: /^Detail webhook/ }));
    const tombol = await screen.findByRole('button', { name: /^uji$/i });
    fireEvent.click(tombol);
    expect(mockTest).toHaveBeenCalledTimes(1);
    expect(mockTest).toHaveBeenCalledWith('wh-1');
    expect(tombol).toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(tombol);
    expect(mockTest).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({ status: 'success', duration_ms: 12 });
    });
    expect(tombol).not.toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'false');
  });
});
