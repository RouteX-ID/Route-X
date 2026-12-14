import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook, WebhookDelivery } from '../types';

// FE-31 (PR-F7): dua cacat kejujuran status pengiriman webhook.
// (1) Blok detail memakai cadangan teks 'Berhasil' untuk semua status
//     tanpa error_message — pengiriman pending/delivering/failed tanpa
//     pesan tampil sebagai keberhasilan semu. Teks kini mengikuti
//     status; error_message server tetap menang bila ada.
// (2) Badge memetakan 'abandoned' ke varian 'warn' (kuning) padahal
//     pengiriman ditinggalkan adalah kegagalan akhir — kini 'error'
//     (rose), selaras warna teks blok detail yang sudah merah.

const WH: Webhook = {
  id: 'wh-f7',
  name: 'Webhook F7',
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

const buatDelivery = (sebagian: Partial<WebhookDelivery>): WebhookDelivery => ({
  id: 1,
  webhook_id: 'wh-f7',
  event: 'request.completed',
  status: 'delivered',
  attempt_count: 1,
  next_attempt_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  ...sebagian,
});

const mockList = vi.fn(async () => ({ items: [WH] as Webhook[] }));
const mockDeliveries = vi.fn();
const mockGetDelivery = vi.fn();

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec).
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
      getDeliveries: (id: string, params?: { limit?: number; cursor?: string }) =>
        mockDeliveries(id, params),
      test: vi.fn(async () => ({ status: 'ok', duration_ms: 1 })),
      create: async () => ({}),
      toggle: async () => ({}),
      delete: async () => ({}),
      getDelivery: (id: string) => mockGetDelivery(id),
    },
  },
}));

const renderDanBuka = async (delivery: WebhookDelivery) => {
  mockDeliveries.mockResolvedValue({ items: [delivery] });
  mockGetDelivery.mockResolvedValue(delivery);
  render(
    <ToastProvider>
      <Webhooks />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: /Riwayat pengiriman webhook/ })); // B-1901
  await screen.findByText(delivery.event);
};

const bukaDetail = async (delivery: WebhookDelivery) => {
  fireEvent.click(
    await screen.findByRole('button', { name: `Lihat detail pengiriman ${delivery.event}` }),
  );
};

describe('FE-31 — badge abandoned bervarian error, bukan warn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('badge daftar untuk abandoned memakai kelas rose (error), bukan amber (warn)', async () => {
    const d = buatDelivery({ id: 7, status: 'abandoned' });
    await renderDanBuka(d);
    const badge = screen.getByText('Ditinggalkan');
    expect(badge.className).toContain('text-rose-400');
    expect(badge.className).not.toContain('text-amber-400');
  });

  it('badge modal Detail Pengiriman untuk abandoned juga rose (varian kedua yang diubah PR ini)', async () => {
    const d = buatDelivery({ id: 9, status: 'abandoned' });
    await renderDanBuka(d);
    await bukaDetail(d);
    // Tunggu isi modal selesai dimuat (badge modal hanya lahir
    // sesudah detail tiba), lalu hitung kedua badge.
    expect(
      await screen.findByText('Ditinggalkan — server tidak menyertakan pesan galat.'),
    ).toBeInTheDocument();
    // Dua badge 'Ditinggalkan' tampil bersamaan: daftar + modal
    // detail — keduanya wajib rose.
    const badges = screen.getAllByText('Ditinggalkan');
    expect(badges.length).toBe(2);
    for (const b of badges) {
      expect(b.className).toContain('text-rose-400');
      expect(b.className).not.toContain('text-amber-400');
    }
  });

  it('kontrol: badge delivered tetap emerald', async () => {
    const d = buatDelivery({ id: 10, status: 'delivered' });
    await renderDanBuka(d);
    const badge = screen.getByText('Terkirim');
    expect(badge.className).toContain('text-emerald-400');
  });

  it('kontrol: badge pending tetap amber', async () => {
    const d = buatDelivery({ id: 8, status: 'pending' });
    await renderDanBuka(d);
    const badge = screen.getByText('Menunggu');
    expect(badge.className).toContain('text-amber-400');
  });
});

describe('FE-31 — teks detail mengikuti status, bukan selalu Berhasil', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [WH] });
  });

  it('abandoned tanpa pesan galat: teks ditinggalkan, bukan Berhasil', async () => {
    const d = buatDelivery({ id: 11, status: 'abandoned' });
    await renderDanBuka(d);
    await bukaDetail(d);
    expect(
      await screen.findByText('Ditinggalkan — server tidak menyertakan pesan galat.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Berhasil')).toBeNull();
  });

  it('pending tanpa pesan galat: teks menunggu pengiriman', async () => {
    const d = buatDelivery({ id: 12, status: 'pending' });
    await renderDanBuka(d);
    await bukaDetail(d);
    expect(await screen.findByText('Menunggu pengiriman.')).toBeInTheDocument();
    expect(screen.queryByText('Berhasil')).toBeNull();
  });

  it('failed tanpa pesan galat: teks gagal, bukan Berhasil', async () => {
    const d = buatDelivery({ id: 13, status: 'failed' });
    await renderDanBuka(d);
    await bukaDetail(d);
    expect(
      await screen.findByText('Gagal — server tidak menyertakan pesan galat.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Berhasil')).toBeNull();
  });

  it('kontrol: delivered tanpa pesan galat tetap Berhasil', async () => {
    const d = buatDelivery({ id: 14, status: 'delivered' });
    await renderDanBuka(d);
    await bukaDetail(d);
    expect(await screen.findByText('Berhasil')).toBeInTheDocument();
  });

  it('kontrol: error_message server selalu menang atas teks status', async () => {
    const d = buatDelivery({ id: 15, status: 'failed', error_message: 'SMTP timeout 30s' });
    await renderDanBuka(d);
    await bukaDetail(d);
    expect(await screen.findByText('SMTP timeout 30s')).toBeInTheDocument();
  });
});
