import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook } from '../types';

// Tahap 5 Sistem: strip KPI Webhook dan drawer detail sebagai rumah
// aksi Ubah, Uji, dan Hapus.

const buat = (id: string, x: Partial<Webhook>): Webhook => ({
  id,
  name: `Webhook ${id}`,
  url: `https://contoh.test/${id}`,
  events: ['request.failed'],
  masked_hint: '****abcd',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...x,
});

const mockList = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      webhooks: {
        list: () => mockList(),
        getDeliveries: async () => ({ items: [] }),
      },
    },
  };
});

const renderHalaman = () =>
  render(
    <ToastProvider>
      <Webhooks />
    </ToastProvider>,
  );

const selKpi = (label: string) => {
  const strip = screen.getByTestId('ringkasan-webhook');
  return within(strip).getByText(label).parentElement as HTMLElement;
};

describe('Webhook — strip KPI dan drawer detail (tahap 5)', () => {
  beforeEach(() => {
    mockList.mockReset();
  });

  it('KPI dihitung dari daftar yang sama dengan panelnya', async () => {
    mockList.mockResolvedValue({
      items: [
        buat('a', { last_delivery_at: '2026-12-02T00:00:00Z', last_delivery_status: 'delivered' }),
        buat('b', { last_delivery_at: '2026-12-02T00:00:00Z', last_delivery_status: 'failed' }),
        buat('c', { enabled: false }),
      ],
    });
    renderHalaman();
    await screen.findByText('Webhook a');
    expect(selKpi('Total webhook')).toHaveTextContent('3');
    expect(selKpi('Webhook aktif')).toHaveTextContent('2');
    expect(selKpi('Terakhir gagal')).toHaveTextContent('1');
    expect(selKpi('Belum mengirim')).toHaveTextContent('1');
  });

  it('daftar gagal dimuat: KPI "—", bukan 0', async () => {
    mockList.mockRejectedValue(new Error('daftar webhook 502'));
    renderHalaman();
    await screen.findAllByText(/daftar webhook 502/);
    expect(selKpi('Total webhook')).toHaveTextContent('—');
    expect(selKpi('Terakhir gagal')).toHaveTextContent('—');
  });

  it('Ubah, Uji, dan Hapus hanya ada di drawer detail', async () => {
    mockList.mockResolvedValue({ items: [buat('a', {})] });
    renderHalaman();
    await screen.findByText('Webhook a');
    expect(screen.queryByRole('button', { name: /^(Ubah|Uji|Hapus)/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Detail webhook Webhook a' }));
    const drawer = await screen.findByRole('dialog');
    for (const nama of [/^Ubah/, /^Uji/, /^Hapus/]) {
      expect(within(drawer).getByRole('button', { name: nama })).toBeInTheDocument();
    }
    expect(within(drawer).getByText('https://contoh.test/a')).toBeInTheDocument();
  });
});
