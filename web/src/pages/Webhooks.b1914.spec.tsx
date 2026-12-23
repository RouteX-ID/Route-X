import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Webhooks } from './Webhooks';
import { ToastProvider } from '../context/ToastContext';
import type { Webhook } from '../types';

// B-1914: reset formulir webhook tanpa syarat saat penyimpanan
// selesai bisa menghapus draf berikutnya. Bila pengguna menutup
// formulir A selagi simpan A berjalan, lalu membuka + mengisi
// formulir B sebelum respons A tiba, respons A tidak boleh
// menutup/mereset formulir B. Reset normal (formulir yang sama)
// tetap wajib berjalan.

const WH_A: Webhook = {
  id: 'wh-a',
  name: 'Webhook A',
  url: 'https://example.com/a-lama',
  events: ['request.completed'],
  masked_hint: '****aaaa',
  enabled: true,
  max_retries: 3,
  timeout_ms: 5000,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const WH_B: Webhook = {
  ...WH_A,
  id: 'wh-b',
  name: 'Webhook B',
  url: 'https://example.com/b',
  masked_hint: '****bbbb',
};

const mockList = vi.fn(async () => ({ items: [] as Webhook[] }));
const mockCreate = vi.fn(async (_data: unknown) => ({}));
const mockUpdate = vi.fn(async (_id: string, _data: unknown) => ({}));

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
        test: async () => ({ status: 'ok', duration_ms: 10 }),
        create: (data: unknown) => mockCreate(data),
        update: (id: string, data: unknown) => mockUpdate(id, data),
        testDraft: async () => ({ status: 'ok', status_code: 200, duration_ms: 42 }),
        toggle: async () => ({}),
        delete: async () => ({}),
        getDelivery: async () => ({}),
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

const isiFormulir = (nama: string, url: string, rahasia: string) => {
  fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: nama } });
  fireEvent.change(screen.getByLabelText(/^URL Endpoint/), { target: { value: url } });
  fireEvent.change(screen.getByLabelText(/^Rahasia/), { target: { value: rahasia } });
};

// Tahap 5 Sistem: Ubah tinggal di drawer detail webhook.
const bukaDetail = async (indeks: number) => {
  fireEvent.click((await screen.findAllByRole('button', { name: /^Detail webhook/ }))[indeks]);
  await screen.findByRole('dialog');
};

const tutupDrawerKotor = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Ya, Buang Perubahan' }));
  await waitFor(() => expect(screen.queryByLabelText(/^Nama/)).toBeNull());
};

describe('Webhooks — reset formulir berpenjaga versi (B-1914)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [] });
    mockCreate.mockResolvedValue({});
    mockUpdate.mockResolvedValue({});
  });

  it('respons simpan A yang tertunda tidak menghapus draf B yang sudah terisi', async () => {
    let selesaikanA: (nilai: Record<string, never>) => void = () => {};
    mockCreate.mockImplementationOnce(
      () => new Promise<Record<string, never>>((resolve) => { selesaikanA = resolve; }),
    );
    renderHalaman();

    // Formulir A diisi lalu disimpan; responsnya ditahan.
    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    isiFormulir('Formulir A', 'https://example.com/a', 'rahasia-a');
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));

    // Pengguna menutup formulir A (konfirmasi buang draf) selagi
    // simpan A masih berjalan.
    await tutupDrawerKotor();

    // Formulir B dibuka dan diisi sebelum respons A tiba.
    fireEvent.click(screen.getByRole('button', { name: 'Buat Webhook Pertama' }));
    isiFormulir('Draf B', 'https://example.com/b', 'rahasia-b');

    // Respons A akhirnya tiba: draf B wajib utuh dan drawer B
    // tetap terbuka.
    await act(async () => { selesaikanA({}); });

    expect(mockList).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Webhook baru berhasil didaftarkan.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nama/)).toHaveValue('Draf B');
    expect(screen.getByLabelText(/^URL Endpoint/)).toHaveValue('https://example.com/b');
    expect(screen.getByLabelText(/^Rahasia/)).toHaveValue('rahasia-b');
    expect(screen.getByRole('button', { name: 'Simpan Webhook' })).toBeEnabled();
  });

  it('reset normal tetap jalan: simpan selesai menutup drawer dan formulir berikutnya kosong', async () => {
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: 'Buat Webhook Pertama' }));
    isiFormulir('Formulir A', 'https://example.com/a', 'rahasia-a');
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Webhook' }));

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByLabelText(/^Nama/)).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Buat Webhook Pertama' }));
    expect(await screen.findByLabelText(/^Nama/)).toHaveValue('');
    expect(screen.getByLabelText(/^URL Endpoint/)).toHaveValue('');
    expect(screen.getByLabelText(/^Rahasia/)).toHaveValue('');
  });

  it('Ubah webhook yang sama terkunci selama PUT dan GET penyegaran, lalu menampilkan URL baru', async () => {
    mockList.mockResolvedValue({ items: [WH_A] });
    let selesaikanUpdate: (nilai: Record<string, never>) => void = () => {};
    mockUpdate.mockImplementationOnce(
      () => new Promise<Record<string, never>>((resolve) => { selesaikanUpdate = resolve; }),
    );
    renderHalaman();

    await bukaDetail(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Ubah' }));
    fireEvent.change(screen.getByLabelText(/^URL Endpoint/), {
      target: { value: 'https://example.com/a-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockUpdate).toHaveBeenCalledWith(
      WH_A.id,
      expect.objectContaining({ url: 'https://example.com/a-baru' }),
    );

    // Tutup drawer selagi PUT tertahan: membuka ulang ID yang
    // sama dari baris basi tidak boleh terjadi, Buat tetap bisa.
    await tutupDrawerKotor();
    await bukaDetail(0);
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Buat Webhook' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    expect(screen.queryByLabelText(/^Nama/)).toBeNull();

    // PUT selesai tetapi GET penyegaran tertahan: kunci ID yang
    // sama bertahan sampai GET selesai.
    let selesaikanList: (nilai: { items: Webhook[] }) => void = () => {};
    mockList.mockImplementationOnce(
      () => new Promise<{ items: Webhook[] }>((resolve) => { selesaikanList = resolve; }),
    );
    selesaikanUpdate({});
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    expect(screen.queryByLabelText(/^Nama/)).toBeNull();

    selesaikanList({ items: [{ ...WH_A, url: 'https://example.com/a-baru' }] });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ubah' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    expect(await screen.findByLabelText(/^URL Endpoint/)).toHaveValue('https://example.com/a-baru');
  });

  it('simpan A tertunda tidak menghalangi Ubah B dan draf B bertahan sesudah A selesai', async () => {
    mockList.mockResolvedValue({ items: [WH_A, WH_B] });
    let selesaikanA: (nilai: Record<string, never>) => void = () => {};
    mockUpdate.mockImplementationOnce(
      () => new Promise<Record<string, never>>((resolve) => { selesaikanA = resolve; }),
    );
    renderHalaman();

    await bukaDetail(0);
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: 'Webhook A Baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect(mockUpdate).toHaveBeenCalledWith(WH_A.id, expect.objectContaining({ name: 'Webhook A Baru' }));

    await tutupDrawerKotor();
    expect(screen.getByRole('button', { name: 'Buat Webhook' })).toBeEnabled();
    await bukaDetail(0);
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));

    await bukaDetail(1);
    expect(screen.getByRole('button', { name: 'Ubah' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    expect(await screen.findByLabelText(/^Nama/)).toHaveValue('Webhook B');
    fireEvent.change(screen.getByLabelText(/^Nama/), { target: { value: 'Draf B Baru' } });

    // PUT A selesai tetapi GET penyegaran (kedua) ditahan:
    // formulir B tidak boleh ikut terkunci Menyimpan menunggu
    // GET itu — Simpan Perubahan B aktif sebelum GET dilepas.
    let selesaikanList: (nilai: { items: Webhook[] }) => void = () => {};
    mockList.mockImplementationOnce(
      () => new Promise<{ items: Webhook[] }>((resolve) => { selesaikanList = resolve; }),
    );
    await act(async () => { selesaikanA({}); });
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));

    expect(screen.getByLabelText(/^Nama/)).toHaveValue('Draf B Baru');
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).toBeEnabled();

    await act(async () => { selesaikanList({ items: [{ ...WH_A, name: 'Webhook A Baru' }, WH_B] }); });

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(2));
    expect(mockUpdate).toHaveBeenLastCalledWith(
      WH_B.id,
      expect.objectContaining({ name: 'Draf B Baru' }),
    );
    await waitFor(() => expect(screen.queryByLabelText(/^Nama/)).toBeNull());
  });
});
