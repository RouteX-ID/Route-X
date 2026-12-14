import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook, WebhookDelivery } from '../types';

// B-1014/B-1028/B-1030 (Putaran Bersih UI/UX #18, Lane 4):
// spec pengunci render — ditulis MERAH-DULU atas basis c98e62e6.
//
// - B-1028: kartu webhook merender labelStatusPengiriman untuk
//   last_delivery_status (Indonesia), bukan nilai mentah API,
//   di kedua cabang render (dengan/sans last_delivery_at).
// - B-1030: Badge pengiriman berstatus 'delivered' mendapat
//   varian sukses (emerald), bukan warn (amber).
// - B-1014: bidang "Respons / Galat" modal detail berwarna
//   emerald saat pengiriman berhasil (status 'delivered', isi
//   'Berhasil') dan merah saat gagal — tidak lagi text-red-300
//   statis untuk semua keadaan.

const WH_TERKIRIM: Webhook = {
  id: 'wh-1',
  name: 'Webhook Uji',
  url: 'https://example.com/hook',
  events: ['*'],
  masked_hint: '****abcd',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  last_delivery_at: new Date().toISOString(),
  last_delivery_status: 'delivered',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const WH_GAGAL_TANPA_WAKTU: Webhook = {
  ...WH_TERKIRIM,
  id: 'wh-2',
  name: 'Webhook Gagal',
  last_delivery_at: undefined,
  last_delivery_status: 'failed',
};

const DELIVERY_OK: WebhookDelivery = {
  id: 1,
  webhook_id: 'wh-1',
  event: 'request.completed',
  status: 'delivered',
  attempt_count: 1,
  next_attempt_at: new Date().toISOString(),
  response_status_code: 200,
  created_at: new Date().toISOString(),
};

const DELIVERY_GAGAL: WebhookDelivery = {
  ...DELIVERY_OK,
  id: 2,
  status: 'failed',
  response_status_code: 500,
  error_message: 'koneksi ditolak upstream',
};

const mockList = vi.fn();
const mockDeliveries = vi.fn();
const mockGetDelivery = vi.fn();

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
      getDeliveries: (id: string) => mockDeliveries(id),
      test: async () => ({ status: 'success', duration_ms: 12 }),
      create: async () => ({}),
      toggle: async () => ({}),
      delete: async () => ({}),
      getDelivery: (id: number) => mockGetDelivery(id),
    },
  },
}));

const renderHalaman = () =>
  render(
    <ToastProvider>
      <Webhooks />
    </ToastProvider>
  );

describe('Webhooks — status terakhir kartu terlokalisasi (B-1028)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH_TERKIRIM, WH_GAGAL_TANPA_WAKTU] });
    mockDeliveries.mockResolvedValue({ items: [] });
  });

  it('cabang dengan waktu: "Terakhir: Terkirim", bukan mentah delivered', async () => {
    renderHalaman();
    expect(await screen.findByText(/Terakhir: Terkirim/)).toBeInTheDocument();
    expect(screen.queryByText(/Terakhir: delivered/)).toBeNull();
  });

  it('cabang tanpa waktu: "Terakhir: Gagal", bukan mentah failed', async () => {
    renderHalaman();
    expect(await screen.findByText(/Terakhir: Gagal/)).toBeInTheDocument();
    expect(screen.queryByText(/Terakhir: failed/)).toBeNull();
  });
});

describe('Webhooks — varian Badge delivered sukses (B-1030) & warna Respons/Error (B-1014)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH_TERKIRIM] });
  });

  const bukaDetail = async (delivery: WebhookDelivery) => {
    mockDeliveries.mockResolvedValue({ items: [delivery] });
    mockGetDelivery.mockResolvedValue(delivery);
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ })); // B-1901
    const tombolDetail = await screen.findByRole('button', {
      name: 'Lihat detail pengiriman request.completed',
    });
    fireEvent.click(tombolDetail);
  };

  it('Badge riwayat delivered bervarian sukses (emerald), bukan warn (amber)', async () => {
    mockDeliveries.mockResolvedValue({ items: [DELIVERY_OK] });
    renderHalaman();
    fireEvent.click(await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ })); // B-1901
    const badge = await screen.findByText('Terkirim');
    expect(badge.className).toContain('text-emerald-400');
    expect(badge.className).not.toContain('text-amber-400');
  });

  it('bidang Respons/Error berhasil berwarna emerald, bukan merah', async () => {
    await bukaDetail(DELIVERY_OK);
    const isi = await screen.findByText('Berhasil');
    expect(isi.className).toContain('text-emerald-300');
    expect(isi.className).not.toContain('text-red-300');
    // Badge modal detail untuk delivered juga bervarian sukses
    // (Badge riwayat di drawer di belakang modal ikut terhitung —
    // keduanya wajib emerald).
    const badges = screen.getAllByText('Terkirim');
    expect(badges.length).toBeGreaterThanOrEqual(2);
    for (const badge of badges) {
      expect(badge.className).toContain('text-emerald-400');
    }
  });

  it('bidang Respons/Error gagal tetap berwarna merah', async () => {
    await bukaDetail(DELIVERY_GAGAL);
    const isi = await screen.findByText('koneksi ditolak upstream');
    expect(isi.className).toContain('text-red-300');
    expect(isi.className).not.toContain('text-emerald-300');
  });
});
