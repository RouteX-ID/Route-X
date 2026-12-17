import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Client } from './Client';
import { api } from '../api/client';
import type { APIKey } from '../types';

// UI13 (audit Astra e175746): pembuatan kunci berhasil tetapi
// pengambilan ulang daftar sesudahnya gagal — daftar lama tertinggal
// tanpa penanda, sehingga baris baru belum terlihat dan operator
// bisa mengulangi operasi yang sebenarnya sudah selesai. Yang
// dikunci: konfirmasi sukses mutasi dipertahankan, daftar ditandai
// belum sinkron dengan coba-lagi khusus pembacaan, dan sesudah
// pembacaan pulih penanda hilang + entri baru tampil tepat satu.

const KUNCI_LAMA: APIKey = {
  id: 'k-lama',
  name: 'Kunci Lama Uji',
  masked_key: 'sk_test_••••1234',
  prefix: 'sk_test_',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  last_used_at: '2026-11-20T00:00:00Z',
};

const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return {
    useToast: buatUseToastMock(() => ({
      success: toastSuccessMock,
      error: toastErrorMock,
      confirmModal: vi.fn(async () => true),
    })),
  };
});

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      budgets: { listAll: vi.fn(async () => ({ items: [] })) },
      cli: { detected: vi.fn(async () => ({ tools: [] })) },
      models: { listAll: vi.fn(async () => ({ items: [] })) },
      observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      apiKeys: {
        listAll: vi.fn(async () => ({ items: [KUNCI_LAMA] })),
        create: vi.fn(async (data: { name: string; scopes: string[] }) => ({
          key: { ...KUNCI_LAMA, id: 'k-baru', name: data.name, scopes: data.scopes },
          masked: 'sk_test_••••9999',
          raw_key: 'sk_test_RAWBARU123',
        })),
        update: vi.fn(async () => KUNCI_LAMA),
        remove: vi.fn(async () => ({ status: 'ok' })),
        toggle: vi.fn(async () => KUNCI_LAMA),
        rotate: vi.fn(async () => ({ key: KUNCI_LAMA, raw_key: 'sk_test_RAW' })),
        getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
        setAllowed: vi.fn(async () => KUNCI_LAMA),
      },
    },
  };
});

describe('Client — UI13 daftar tertinggal sesudah pembuatan berhasil', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.apiKeys.listAll).mockResolvedValue({ items: [KUNCI_LAMA] });
    vi.mocked(api.apiKeys.create).mockImplementation(
      async (data: { name?: string; scopes?: string[] }) => ({
        key: { ...KUNCI_LAMA, id: 'k-baru', name: data.name || '', scopes: data.scopes || [] },
        masked: 'sk_test_••••9999',
        raw_key: 'sk_test_RAWBARU123',
      }),
    );
  });

  it('buat sukses + baca ulang gagal → penanda belum sinkron; coba lagi membaca saja, entri baru tampil satu', async () => {
    render(<Client />);
    expect((await screen.findAllByText('Kunci Lama Uji')).length).toBeGreaterThan(0);

    // Pembacaan ulang sesudah pembuatan gagal sekali.
    vi.mocked(api.apiKeys.listAll).mockRejectedValueOnce(new Error('daftar 502'));

    fireEvent.click(screen.getByRole('button', { name: /Hubungkan Perangkat Baru/i }));
    fireEvent.change(await screen.findByPlaceholderText(/Laptop Pribadi/i), {
      target: { value: 'Laptop Uji UI13' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Buat Kunci Perangkat/i }));

    // Mutasi tepat satu dan konfirmasi suksesnya dipertahankan —
    // kegagalan membaca daftar tidak mengubahnya jadi kegagalan buat.
    await waitFor(() => expect(api.apiKeys.create).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalled());
    expect(toastErrorMock).not.toHaveBeenCalled();

    // Daftar lama ditandai belum sinkron (bukan diam tertinggal).
    expect(await screen.findByText(/belum sinkron/i)).toBeInTheDocument();

    // Coba lagi khusus pembacaan: daftar pulih memuat entri baru,
    // penanda hilang, dan pembuatan TIDAK diulang.
    vi.mocked(api.apiKeys.listAll).mockResolvedValueOnce({
      items: [KUNCI_LAMA, { ...KUNCI_LAMA, id: 'k-baru', name: 'Laptop Uji UI13' }],
    });
    fireEvent.click(screen.getByRole('button', { name: /Coba Lagi/i }));
    await waitFor(() => {
      expect(screen.queryByText(/belum sinkron/i)).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('Laptop Uji UI13').length).toBeGreaterThan(0);
    expect(api.apiKeys.create).toHaveBeenCalledTimes(1);
  });

  it('UI13 zip kedua: dua Coba Lagi berurutan terbalik — gagal lama tidak memasang lagi banner atas daftar segar', async () => {
    render(<Client />);
    expect((await screen.findAllByText('Kunci Lama Uji')).length).toBeGreaterThan(0);
    vi.mocked(api.apiKeys.listAll).mockRejectedValueOnce(new Error('daftar 502'));
    fireEvent.click(screen.getByRole('button', { name: /Hubungkan Perangkat Baru/i }));
    fireEvent.change(await screen.findByPlaceholderText(/Laptop Pribadi/i), {
      target: { value: 'Laptop Urutan UI13' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Buat Kunci Perangkat/i }));
    expect(await screen.findByText(/belum sinkron/i)).toBeInTheDocument();

    // Coba Lagi pertama ditahan lalu akan gagal; kedua berhasil
    // lebih dulu membawa daftar segar.
    let gagalkanPertama!: (e: Error) => void;
    vi.mocked(api.apiKeys.listAll).mockImplementationOnce(
      () => new Promise((_r, rej) => { gagalkanPertama = rej; }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Coba Lagi/i }));
    vi.mocked(api.apiKeys.listAll).mockResolvedValueOnce({
      items: [KUNCI_LAMA, { ...KUNCI_LAMA, id: 'k-baru', name: 'Laptop Urutan UI13' }],
    });
    fireEvent.click(screen.getByRole('button', { name: /Coba Lagi/i }));
    await waitFor(() => {
      expect(screen.queryByText(/belum sinkron/i)).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('Laptop Urutan UI13').length).toBeGreaterThan(0);

    // Kegagalan bacaan lama yang pulang belakangan tidak boleh
    // memasang lagi banner atas daftar yang sudah segar.
    await act(async () => { gagalkanPertama(new Error('daftar lama 502')); });
    expect(screen.queryByText(/belum sinkron/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Laptop Urutan UI13').length).toBeGreaterThan(0);
    expect(api.apiKeys.create).toHaveBeenCalledTimes(1);
  });
});
