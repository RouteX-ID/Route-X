import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Requests } from './Requests';
import { ApiError } from '../api/client';
import type { RequestLog, RequestEvent, RequestPayload } from '../types';
import { copyTextToClipboard } from '../utils/clipboard';
import { ID_REGION_HASIL_PERMINTAAN } from '../components/requests/RequestFilterBar';

// Mock focus-trap-react untuk jsdom
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

// Mock clipboard
vi.mock('../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn().mockResolvedValue(undefined),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, error: mockToastError })) };
});

const MOCK_REQUEST_SUCCESS: RequestLog = {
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
  is_stream: true,
  created_at: '2026-09-25T10:00:00Z',
};

const MOCK_REQUEST_ERROR: RequestLog = {
  id: 'req-2',
  request_id: 'req-uuid-2',
  provider_id: 'anthropic-backup',
  provider_name: 'Anthropic Secondary',
  model_id: 'claude-3-5-sonnet',
  requested_model: 'claude-3-5-sonnet',
  status_code: 500,
  duration_ms: 850,
  prompt_tokens: 100,
  completion_tokens: 20,
  total_tokens: 120,
  cost_usd: '0.000300',
  client_ip: '192.168.1.20',
  is_stream: false,
  error_message: 'Provider upstream 500 internal server error',
  created_at: '2026-09-25T10:05:00Z',
};

const MOCK_EVENTS: RequestEvent[] = [
  {
    seq: 1,
    kind: 'upstream_attempt',
    provider_id: 'openai-main',
    status_code: 200,
    latency_ms: 120,
    created_at: '2026-09-25T10:00:01Z',
  },
  {
    seq: 2,
    kind: 'stream_chunk',
    provider_id: 'openai-main',
    latency_ms: 60,
    created_at: '2026-09-25T10:00:02Z',
  },
];

const MOCK_PAYLOAD: RequestPayload = {
  request_body: {
    messages: [{ role: 'user', content: 'What is Route-X architecture?' }],
  },
  response_body: {
    choices: [
      {
        message: {
          role: 'assistant',
          content: 'Route-X is a high-performance AI Gateway in Go.',
        },
      },
    ],
  },
  truncated: false,
  size_bytes: 512,
};

const mockListFn = vi.fn();
const mockEventsFn = vi.fn();
const mockPayloadFn = vi.fn();
const mockProvidersFn = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    // Kelas ApiError tiruan dengan bentuk yang sama seperti aslinya
    // (status + code) agar pembedaan 404 vs error nyata bisa diuji (B-078).
    ApiError: ApiErrorMock,
    api: {
      requests: {
        list: (params: Record<string, string | number>) => mockListFn(params),
        get: vi.fn(),
        events: (id: string, createdAt?: string) => mockEventsFn(id, createdAt),
        payload: (id: string, createdAt?: string) => mockPayloadFn(id, createdAt),
      },
      providers: {
        list: (params?: Record<string, unknown>) => mockProvidersFn(params),
        listAll: () => mockProvidersFn(),
      },
    },
  };
});

// "Semua Waktu" dikirim sebagai from epoch agar labelnya jujur
// (audit3 V-FJ-03).
const DARI_SEMUA_WAKTU = '1970-01-01T00:00:00Z';

describe('Requests Page — Modular Architecture & Integration Spec', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({
      items: [MOCK_REQUEST_SUCCESS, MOCK_REQUEST_ERROR],
      next_cursor: undefined,
    });
    mockEventsFn.mockResolvedValue({ events: MOCK_EVENTS });
    mockPayloadFn.mockResolvedValue(MOCK_PAYLOAD);
    mockProvidersFn.mockResolvedValue({
      items: [
        { id: 'openai-main', name: 'OpenAI Production' },
        { id: 'anthropic-backup', name: 'Anthropic Secondary' },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('merender daftar request dengan mock data secara lengkap', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(screen.getAllByText('req-uuid-1').length).toBeGreaterThan(0);
    });

    // Cek header dan filter tabs — judul halaman kini milik Header (App);
    // halaman membuktikan diri lewat deskripsi PageHeader-nya (W4-B01/B02).
    expect(
      screen.getByText('Telusuri riwayat permintaan yang melewati gateway beserta status, model, dan latensinya.')
    ).toBeInTheDocument();
    expect(screen.getByText('Semua Permintaan')).toBeInTheDocument();
    expect(screen.getByText('Sukses')).toBeInTheDocument();
    expect(screen.getByText('Galat')).toBeInTheDocument();

    // Verifikasi baris request tampil di desktop & mobile
    expect(screen.getAllByText('req-uuid-2').length).toBeGreaterThan(0);
    expect(screen.getAllByText('gpt-4o').length).toBeGreaterThan(0);
    expect(screen.getAllByText('claude-3-5-sonnet').length).toBeGreaterThan(0);
  });

  it('B-876: aria-controls tombol filter menunjuk region hasil yang benar-benar ada', async () => {
    render(<Requests />);
    await waitFor(() => {
      expect(screen.getAllByText('req-uuid-1').length).toBeGreaterThan(0);
    });
    const tombolSukses = screen.getByRole('button', { name: 'Filter Sukses' });
    expect(tombolSukses).toHaveAttribute('aria-controls', ID_REGION_HASIL_PERMINTAAN);
    const region = document.getElementById(ID_REGION_HASIL_PERMINTAAN);
    expect(region).not.toBeNull();
    expect(region!.tagName).toBe('SECTION');
    // Region memuat daftar hasil sungguhan.
    expect(region!.contains(screen.getAllByText('req-uuid-1')[0])).toBe(true);
    // Keadaan pressed mengikuti filter aktif di tingkat halaman.
    expect(screen.getByRole('button', { name: 'Filter Semua Permintaan' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(tombolSukses);
    expect(tombolSukses).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Filter Semua Permintaan' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('B-887: header kolom token & biaya berbahasa Indonesia, bukan "Cost"', async () => {
    // Refaktor UI/UX Des 2026: kolom gabungan "Token & Biaya" dipecah
    // menjadi kolom "Token" dan "Biaya" (satu nilai per kolom, rata
    // kanan); kolom latensi berlabel persis "Latensi". Maksud B-887
    // (tanpa "Cost" Inggris) tetap dikunci.
    render(<Requests />);
    await waitFor(() => {
      expect(screen.getAllByText('req-uuid-1').length).toBeGreaterThan(0);
    });
    expect(screen.getByRole('columnheader', { name: 'Token' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Biaya' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Latensi' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Cost/ })).not.toBeInTheDocument();
  });

  it('menampilkan empty state ketika daftar request kosong', async () => {
    mockListFn.mockResolvedValueOnce({ items: [] });
    render(<Requests />);

    await waitFor(() => {
      expect(screen.getByText('Tidak ada catatan permintaan')).toBeInTheDocument();
      expect(
        screen.getByText(/Belum ada permintaan inferensi yang cocok/i)
      ).toBeInTheDocument();
    });
  });

  it('menangani filter tab (Sukses, Error, Semua) dan pencarian teks', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({ limit: 25, from: DARI_SEMUA_WAKTU });
    });

    // 1. Klik tab "Sukses"
    fireEvent.click(screen.getByText('Sukses'));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({
        limit: 25,
        from: DARI_SEMUA_WAKTU,
        status_class: 'success',
      });
    });

    // 2. Klik tab "Galat"
    fireEvent.click(screen.getByText('Galat'));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({
        limit: 25,
        from: DARI_SEMUA_WAKTU,
        status_class: 'error',
      });
    });

    // 3. Pencarian teks dengan tombol Enter
    const searchInput = screen.getByPlaceholderText('Cari permintaan…');
    fireEvent.change(searchInput, { target: { value: 'gpt-4o' } });
    fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'gpt-4o',
        })
      );
    });
  });

  it('FE-13: filter kode dan tab saling menyelaraskan dua arah', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({ limit: 25, from: DARI_SEMUA_WAKTU });
    });

    // Pilih kode 500 → tab ikut berpindah ke Galat, dan params
    // membawa status_code + status_class yang konsisten.
    fireEvent.click(screen.getByLabelText('Filter berdasarkan kode status HTTP'));
    fireEvent.click(await screen.findByRole('option', { name: '500 Galat Server' }));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({
        limit: 25,
        from: DARI_SEMUA_WAKTU,
        status_class: 'error',
        status_code: '500',
      });
    });

    // Pindah ke tab Sukses → filter kode yang bertentangan dibuang,
    // params berikutnya tanpa status_code (tab Sukses tidak lagi
    // menampilkan baris 500 secara diam-diam).
    fireEvent.click(screen.getByText('Sukses'));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({
        limit: 25,
        from: DARI_SEMUA_WAKTU,
        status_class: 'success',
      });
    });
  });
  it('FE-13 (Neon ronde 3 PR #53): pindah ke tab Semua Permintaan membersihkan filter kode', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({ limit: 25, from: DARI_SEMUA_WAKTU });
    });

    // Pilih kode 500 → tab ikut berpindah ke Galat.
    fireEvent.click(screen.getByLabelText('Filter berdasarkan kode status HTTP'));
    fireEvent.click(await screen.findByRole('option', { name: '500 Galat Server' }));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({
        limit: 25,
        from: DARI_SEMUA_WAKTU,
        status_class: 'error',
        status_code: '500',
      });
    });

    // Pindah ke tab Semua Permintaan → filter kode dibuang (tanpa
    // ini status_code=500 menang atas status_class dan tab "Semua"
    // tetap hanya menampilkan galat 500).
    fireEvent.click(screen.getByText('Semua Permintaan'));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({ limit: 25, from: DARI_SEMUA_WAKTU });
    });
  });

  it('membuka RequestInspectorModal saat baris request diklik dan menampilkan metrics & event timeline', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalled();
    });

    // Klik baris request pertama
    const row = await screen.findByTestId('request-row-req-uuid-1');
    fireEvent.click(row);

    // Modal terbuka
    await waitFor(() => {
      expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    });

    // API events dan payload dipanggil
    expect(mockEventsFn).toHaveBeenCalledWith('req-1', MOCK_REQUEST_SUCCESS.created_at);
    expect(mockPayloadFn).toHaveBeenCalledWith('req-1', MOCK_REQUEST_SUCCESS.created_at);

    // Verifikasi Quick Metrics dalam modal
    await waitFor(() => {
      expect(screen.getByText('Total Durasi')).toBeInTheDocument();
      expect(screen.getByText('Jejak Latensi Inferensi')).toBeInTheDocument();
      expect(screen.getByText('upstream_attempt')).toBeInTheDocument();
      expect(screen.getByText('stream_chunk')).toBeInTheDocument();
    });
  });

  it('menangani aksi salin perintah cURL dan menampilkan isi JSON payload', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalled();
    });

    // Buka modal untuk request 1
    const row = await screen.findByTestId('request-row-req-uuid-1');
    fireEvent.click(row);

    await waitFor(() => {
      expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    });

    // Verifikasi isi payload ditampilkan
    expect(
      screen.getByText(/What is Route-X architecture\?/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Route-X is a high-performance AI Gateway in Go\./)
    ).toBeInTheDocument();

    // Klik tombol Salin cURL
    const copyButton = screen.getByRole('button', { name: /Salin.*cURL/i });
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(copyTextToClipboard).toHaveBeenCalled();
    });

    const copiedArg = (copyTextToClipboard as unknown as { mock: { calls: [string][] } })
      .mock.calls[0][0];
    expect(copiedArg).toContain('curl -X POST');
    expect(copiedArg).toContain('What is Route-X architecture?');
    expect(copiedArg).toContain('gpt-4o');

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Perintah cURL disalin.',
      'Disalin'
    );
  });

  it('menampilkan penjelasan netral (bukan error) bila payload tidak tersimpan (404)', async () => {
    // Keadaan normal di produksi: endpoint payload menjawab 404 karena
    // payload memang tidak pernah disimpan (B-078).
    mockPayloadFn.mockRejectedValueOnce(
      new ApiError(404, 'not_found', 'payload request tidak ditemukan')
    );
    render(<Requests />);

    const row = await screen.findByTestId('request-row-req-uuid-1');
    fireEvent.click(row);

    await waitFor(() => {
      expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    });

    // Penjelasan netral tampil di tab Payload...
    await waitFor(() => {
      expect(screen.getByText(/Payload permintaan tidak disimpan/)).toBeInTheDocument();
    });
    // ...dan TIDAK ada banner error inspector untuk keadaan ini.
    expect(screen.queryByText('Data gagal dimuat')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sebagian data inspector gagal dimuat/)).not.toBeInTheDocument();
  });

  it('tetap menampilkan error inspector bila payload gagal dimuat sungguhan (500)', async () => {
    mockPayloadFn.mockRejectedValueOnce(
      new ApiError(500, 'internal_error', 'Terjadi kesalahan internal pada server.')
    );
    render(<Requests />);

    const row = await screen.findByTestId('request-row-req-uuid-1');
    fireEvent.click(row);

    // Kegagalan muat nyata tetap dilaporkan sebagai error inspector...
    await waitFor(() => {
      expect(screen.getByText('Data gagal dimuat')).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Sebagian data inspector gagal dimuat — payload:/)
    ).toBeInTheDocument();
    // ...dan penjelasan netral tak-tersimpan TIDAK boleh tampil.
    expect(screen.queryByText(/Payload permintaan tidak disimpan/)).not.toBeInTheDocument();
  });

  it('mendukung toggle tombol Live Feed Polling', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalled();
    });

    // Refaktor UI/UX Des 2026: sakelar kini Toggle sungguhan
    // (role="switch") berlabel TETAP yang terlihat — bukan tombol pil
    // yang labelnya berganti "Aktif"/"Nonaktif".
    const liveBtn = screen.getByRole('switch', { name: 'Segarkan otomatis' });
    expect(liveBtn).toBeInTheDocument();
    expect(screen.getByText('Segarkan otomatis')).toBeVisible();

    // B-966: keadaan sakelar wajib terumumkan (kini aria-checked).
    expect(liveBtn).toHaveAttribute('aria-checked', 'false');

    // Toggle On
    fireEvent.click(liveBtn);
    expect(screen.getByRole('switch', { name: 'Segarkan otomatis' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // Toggle Off — klik label teks terlihat juga menyalakan/mematikan.
    fireEvent.click(screen.getByText('Segarkan otomatis'));
    expect(screen.getByRole('switch', { name: 'Segarkan otomatis' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('B-970: jumlah hasil filter terumumkan lewat live region sopan di region hasil', async () => {
    render(<Requests />);
    await waitFor(() => {
      expect(screen.getAllByText('req-uuid-1').length).toBeGreaterThan(0);
    });
    const region = document.getElementById(ID_REGION_HASIL_PERMINTAAN);
    expect(region).not.toBeNull();
    const pengumum = region!.querySelector('[role="status"][aria-live="polite"]');
    expect(pengumum).not.toBeNull();
    expect(pengumum!.textContent).toMatch(/2 permintaan/);
  });

  it('B-970: live region mengumumkan keadaan hasil kosong', async () => {
    mockListFn.mockResolvedValue({ items: [] });
    render(<Requests />);
    await waitFor(() => {
      expect(screen.getByText('Tidak ada catatan permintaan')).toBeInTheDocument();
    });
    const region = document.getElementById(ID_REGION_HASIL_PERMINTAAN);
    const pengumum = region!.querySelector('[role="status"][aria-live="polite"]');
    expect(pengumum).not.toBeNull();
    expect(pengumum!.textContent).toMatch(/0 permintaan|Tidak ada/);
  });

  it('menangani pagination Muat Lebih Banyak jika next_cursor tersedia', async () => {
    mockListFn.mockResolvedValueOnce({
      items: [MOCK_REQUEST_SUCCESS],
      next_cursor: 'cursor-page-2',
    });

    render(<Requests />);

    await waitFor(() => {
      expect(screen.getByText('Muat Lebih Banyak…')).toBeInTheDocument();
    });

    mockListFn.mockResolvedValueOnce({
      items: [MOCK_REQUEST_ERROR],
      next_cursor: undefined,
    });

    fireEvent.click(screen.getByText('Muat Lebih Banyak…'));

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith({
        limit: 25,
        from: DARI_SEMUA_WAKTU,
        cursor: 'cursor-page-2',
      });
    });
  });

  it('UI12: kursor halaman lama tidak dapat dipakai saat filter berubah dan halaman pertama belum tiba', async () => {
    mockListFn.mockResolvedValueOnce({
      items: [MOCK_REQUEST_SUCCESS],
      next_cursor: 'kursor-a',
    });
    render(<Requests />);
    expect(await screen.findByText('Muat Lebih Banyak…')).toBeInTheDocument();

    // Halaman pertama penyedia B ditahan: selama ia belum tiba,
    // kursor milik filter A tidak boleh terkirim bersama filter B
    // (klik Muat Lebih dulu menaikkan penjaga urutan sehingga
    // halaman pertama B dibuang dan baris dua filter tercampur).
    let selesaikanB!: (v: { items: RequestLog[]; next_cursor?: string }) => void;
    mockListFn.mockImplementationOnce(
      () => new Promise((r) => { selesaikanB = r; }),
    );
    fireEvent.click(await screen.findByLabelText('Filter berdasarkan penyedia upstream'));
    fireEvent.click(await screen.findByRole('option', { name: 'Anthropic Secondary' }));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith(
        expect.objectContaining({ provider_id: 'anthropic-backup' }),
      );
    });
    const muatLebihLama = screen.queryByText('Muat Lebih Banyak…');
    if (muatLebihLama) fireEvent.click(muatLebihLama);
    expect(mockListFn).toHaveBeenCalledTimes(2);
    for (const call of mockListFn.mock.calls) {
      expect(call[0]).not.toMatchObject({ provider_id: 'anthropic-backup', cursor: 'kursor-a' });
    }

    // Halaman pertama B tiba membawa kursornya sendiri — kursor
    // itulah yang sah dipakai untuk filter B.
    await act(async () => {
      selesaikanB({ items: [MOCK_REQUEST_ERROR], next_cursor: 'kursor-b' });
    });
    expect((await screen.findAllByText('req-uuid-2')).length).toBeGreaterThan(0);
    mockListFn.mockResolvedValueOnce({ items: [], next_cursor: undefined });
    fireEvent.click(screen.getByText('Muat Lebih Banyak…'));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith(
        expect.objectContaining({ provider_id: 'anthropic-backup', cursor: 'kursor-b' }),
      );
    });
  });

  it('UI12: halaman pertama filter baru gagal → kursor lama tetap tidak dapat dipakai', async () => {
    mockListFn.mockResolvedValueOnce({
      items: [MOCK_REQUEST_SUCCESS],
      next_cursor: 'kursor-a',
    });
    render(<Requests />);
    expect(await screen.findByText('Muat Lebih Banyak…')).toBeInTheDocument();

    mockListFn.mockRejectedValueOnce(new Error('halaman pertama B 502'));
    fireEvent.click(await screen.findByLabelText('Filter berdasarkan penyedia upstream'));
    fireEvent.click(await screen.findByRole('option', { name: 'Anthropic Secondary' }));
    expect(await screen.findByText('halaman pertama B 502')).toBeInTheDocument();

    const muatLebihLama = screen.queryByText('Muat Lebih Banyak…');
    if (muatLebihLama) fireEvent.click(muatLebihLama);
    expect(mockListFn).toHaveBeenCalledTimes(2);
    for (const call of mockListFn.mock.calls) {
      expect(call[0]).not.toHaveProperty('cursor');
    }
  });

  it('dropdown provider berisi provider operator nyata dan mengirim provider_id (audit3 V-FJ-03)', async () => {
    render(<Requests />);

    // B-1649: filter kini Select kustom proyek (bukan elemen select
    // native) — opsi tampil di listbox aplikasi sesudah pemicu diklik,
    // dan pilihan dikirim lewat klik opsi, bukan fireEvent.change.
    const pemicu = await screen.findByLabelText('Filter berdasarkan penyedia upstream');
    fireEvent.click(pemicu);
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'OpenAI Production' })).toBeInTheDocument();
    });
    // Slug vendor karangan lama tidak boleh muncul lagi.
    expect(screen.queryByRole('option', { name: 'Groq Cloud' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: 'Anthropic Secondary' }));
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith(
        expect.objectContaining({ provider_id: 'anthropic-backup' })
      );
    });
    // Parameter slug 'provider' tidak pernah dikirim lagi.
    for (const call of mockListFn.mock.calls) {
      expect(call[0]).not.toHaveProperty('provider');
    }
  });

  it('mode Live menggabungkan item baru tanpa membuang halaman yang sudah dimuat (audit3 V-FJ-14)', async () => {
    vi.useFakeTimers();
    try {
      mockListFn.mockResolvedValueOnce({
        items: [MOCK_REQUEST_SUCCESS],
        next_cursor: 'cursor-page-2',
      });
      render(<Requests />);

      // B-138: dengan fake timers, vi.waitFor memolling tanpa act —
      // kelanjutan async loadRequests (setRequests/setNextCursor/
      // setIsLoading) mendarat di luar act dan memancarkan peringatan
      // act(...). Pola tunggu di test ini karena itu: kosongkan antrean
      // promise di dalam act(async), lalu asersi sinkron seperti biasa
      // (vi.waitFor di dalam act justru membekukan polling-nya sendiri).
      await act(async () => {});
      expect(screen.getByText('Muat Lebih Banyak…')).toBeInTheDocument();

      // Muat halaman kedua.
      mockListFn.mockResolvedValueOnce({
        items: [MOCK_REQUEST_ERROR],
        next_cursor: undefined,
      });
      fireEvent.click(screen.getByText('Muat Lebih Banyak…'));
      await act(async () => {});
      expect(screen.getAllByText('req-uuid-2').length).toBeGreaterThan(0);

      // Polling live: halaman pertama kini memuat item yang lebih baru.
      const BARU: RequestLog = {
        ...MOCK_REQUEST_SUCCESS,
        id: 'req-3',
        request_id: 'req-uuid-3',
        created_at: '2026-09-25T10:10:00Z',
      };
      mockListFn.mockResolvedValue({
        items: [BARU, MOCK_REQUEST_SUCCESS],
        next_cursor: 'cursor-page-2',
      });
      fireEvent.click(screen.getByRole('switch', { name: 'Segarkan otomatis' }));
      // Interval polling Live menembak loadRequests asinkron: majukan
      // timer di dalam act(async) agar seluruh rantai (interval → fetch
      // tiruan → setRequests penggabungan + setLoadError) selesai di
      // dalam act, bukan mendarat telanjang di luarnya (B-138).
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });

      // Item baru tampil DAN item halaman kedua tidak hilang.
      expect(screen.getAllByText('req-uuid-3').length).toBeGreaterThan(0);
      expect(screen.getAllByText('req-uuid-2').length).toBeGreaterThan(0);
      expect(screen.getAllByText('req-uuid-1').length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refresh eksplisit gagal + adopsi kursor senyap: Muat Lebih Banyak tidak menduplikasi halaman kedua (tinjauan CodeRabbit PR #281)', async () => {
    vi.useFakeTimers();
    try {
      // Dua halaman termuat: [req-1] lalu [req-2], kursor terdalam
      // menunjuk halaman ketiga.
      mockListFn.mockResolvedValueOnce({
        items: [MOCK_REQUEST_SUCCESS],
        next_cursor: 'cursor-page-2',
      });
      render(<Requests />);
      await act(async () => {});
      mockListFn.mockResolvedValueOnce({
        items: [MOCK_REQUEST_ERROR],
        next_cursor: 'cursor-page-3',
      });
      fireEvent.click(screen.getByText('Muat Lebih Banyak…'));
      await act(async () => {});
      expect(screen.getAllByTestId('request-row-req-uuid-2')).toHaveLength(1);

      // Refresh eksplisit GAGAL: nextCursor terhapus tetapi daftar
      // multi-halaman dipertahankan.
      mockListFn.mockRejectedValueOnce(new Error('segarkan gagal 502'));
      fireEvent.click(screen.getByRole('button', { name: 'Segarkan' }));
      await act(async () => {});
      expect(screen.queryByText('Muat Lebih Banyak…')).not.toBeInTheDocument();
      expect(screen.getAllByTestId('request-row-req-uuid-2')).toHaveLength(1);

      // Refresh senyap live mengadopsi kembali kursor halaman
      // PERTAMA di atas daftar multi-halaman (butir 9).
      mockListFn.mockResolvedValue({
        items: [MOCK_REQUEST_SUCCESS],
        next_cursor: 'cursor-page-2',
      });
      fireEvent.click(screen.getByRole('switch', { name: 'Segarkan otomatis' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      expect(screen.getByText('Muat Lebih Banyak…')).toBeInTheDocument();

      // Muat Lebih Banyak mengambil halaman kedua yang SUDAH tampil
      // — deduplikasi id||request_id membuat tiap permintaan tetap
      // tampil sekali, dan kursor maju ke halaman ketiga.
      mockListFn.mockResolvedValueOnce({
        items: [MOCK_REQUEST_ERROR],
        next_cursor: 'cursor-page-3',
      });
      fireEvent.click(screen.getByText('Muat Lebih Banyak…'));
      await act(async () => {});
      expect(mockListFn).toHaveBeenLastCalledWith(
        expect.objectContaining({ cursor: 'cursor-page-2' }),
      );
      expect(screen.getAllByTestId('request-row-req-uuid-1')).toHaveLength(1);
      expect(screen.getAllByTestId('request-row-req-uuid-2')).toHaveLength(1);
      expect(screen.getByText('Muat Lebih Banyak…')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('dapat membuka inspector modal melalui kartu mobile dan mendukung keyboard navigation', async () => {
    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalled();
    });

    const mobileCard = await screen.findByTestId('request-card-mobile-req-uuid-2');
    // Audit tahap 2 butir 13: kartu adalah <button> asli — Enter/
    // Space adalah aktivasi bawaan peramban (jsdom tidak
    // mensintesis klik dari keyDown), jadi yang dikunci di sini
    // elemen tombolnya + klik membuka inspector.
    expect(mobileCard.tagName).toBe('BUTTON');
    fireEvent.click(mobileCard);

    await waitFor(() => {
      expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    });

    // Request 2 memiliki pesan kesalahan
    expect(screen.getByText('Pesan Kesalahan:')).toBeInTheDocument();
    expect(
      screen.getByText('Provider upstream 500 internal server error')
    ).toBeInTheDocument();
  });

  it('menampilkan QueryError dan mendukung tombol Coba Lagi saat loadRequests gagal', async () => {
    mockListFn.mockRejectedValueOnce(new Error('Gagal menghubungi gateway'));

    render(<Requests />);

    await waitFor(() => {
      expect(screen.getByText('Gagal menghubungi gateway')).toBeInTheDocument();
    });

    mockListFn.mockResolvedValueOnce({
      items: [MOCK_REQUEST_SUCCESS],
    });

    const retryBtn = screen.getByRole('button', { name: /Coba Lagi/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getAllByText('req-uuid-1').length).toBeGreaterThan(0);
    });
  });

  it('B-454: daftar penyedia untuk filter gagal dimuat → penanda gagal tampil di filter', async () => {
    mockProvidersFn.mockRejectedValue(new Error('jaringan putus'));
    render(<Requests />);

    expect((await screen.findAllByText('Daftar penyedia gagal dimuat')).length).toBeGreaterThan(0);
  });

  it('menangani kegagalan fungsi copyTextToClipboard dengan notifikasi toast error', async () => {
    (copyTextToClipboard as unknown as { mockRejectedValueOnce: (err: Error) => void }).mockRejectedValueOnce(
      new Error('Clipboard ditolak oleh izin sistem')
    );

    render(<Requests />);

    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalled();
    });

    const row = await screen.findByTestId('request-row-req-uuid-1');
    fireEvent.click(row);

    await waitFor(() => {
      expect(screen.getByText('Detail Permintaan & Linimasa Peristiwa')).toBeInTheDocument();
    });

    const copyBtn = screen.getByRole('button', { name: /Salin.*cURL/i });
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        expect.stringContaining('Gagal menyalin perintah cURL: Clipboard ditolak oleh izin sistem')
      );
    });
  });
});

// D04 (studi zip kedua): tujuan tab dari URL (?tab=errors dari KPI
// Dasbor) — pola initialTab Anggaran.
describe('Requests — initialTab dari URL (D04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: [MOCK_REQUEST_ERROR], next_cursor: undefined });
    mockEventsFn.mockResolvedValue({ events: MOCK_EVENTS });
    mockPayloadFn.mockResolvedValue(MOCK_PAYLOAD);
    mockProvidersFn.mockResolvedValue({ items: [] });
  });

  it('initialTab errors mengirim status_class=error sejak muatan pertama', async () => {
    render(<Requests initialTab="errors" />);
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledWith(
        expect.objectContaining({ status_class: 'error' }),
      );
    });
    expect(screen.getByRole('button', { name: 'Filter Galat' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
