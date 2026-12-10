import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './Client';
import { ToastProvider } from '../context/ToastContext';
import type { APIKey } from '../types';

// Putaran Bersih UI/UX #19 — B-1050 (Lane 3 K-09): Rotasi kunci API
// tanpa lapis 1 DAN tanpa lapis 2 — selama rotasi pertama berjalan,
// klik Rotasi lagi membuka konfirmasi kedua yang menerbitkan
// rotasi kedua dan MEMBATALKAN kunci baru hasil rotasi pertama
// (yang sedang ditampilkan/disalin operator). Spec ini mengunci
// kedua lapis: penjaga handler dipasang SEBELUM konfirmasi (klik
// kedua tidak membuka konfirmasi baru) dan tombol Rotasi nonaktif
// selama pending. MERAH di basis, HIJAU sesudah perbaikan.

const KEY: APIKey = {
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const mockKeysList = vi.fn(async () => ({ items: [KEY] as APIKey[] }));
const mockModelsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockBudgetsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockRotate = vi.fn();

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
    cli: { detected: vi.fn(async () => ({ tools: [] })) },
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
    apiKeys: {
      listAll: () => mockKeysList(),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => ({})),
      toggle: vi.fn(async () => ({})),
      rotate: (...a: unknown[]) => mockRotate(...a),
      remove: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    models: {
      listAll: () => mockModelsList(),
    },
    budgets: {
      list: () => mockBudgetsList(),
      listAll: () => mockBudgetsList(),
    },
  },
}));

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Client />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

describe('APIKeys — penjaga rotasi kunci (B-1050)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [KEY] });
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [] });
    mockRotate.mockResolvedValue({ raw_key: 'sk-raw-hasil-rotasi' });
  });

  it('klik Rotasi kedua selama konfirmasi pertama terbuka tidak membuka konfirmasi tandingan', async () => {
    renderHalaman();
    const tombol = await screen.findByRole('button', {
      name: 'Rotasi kunci API untuk Kunci Uji',
    });

    fireEvent.click(tombol);
    expect(await screen.findByRole('button', { name: 'Ya, Putar Kunci' })).toBeInTheDocument();
    // Lapis 2 aktif SEJAK konfirmasi terbuka (penjaga dipasang
    // sebelum confirmModal): tombol Rotasi sudah nonaktif.
    expect(tombol).toBeDisabled();

    fireEvent.click(tombol);
    // Konfirmasi tetap SATU: tombol konfirmasi tidak digandakan dan
    // tidak ada dialog kedua yang menimpa (yang akan menyelesaikan
    // janji pertama sebagai batal menurut V-FF-24).
    expect(screen.getAllByRole('button', { name: 'Ya, Putar Kunci' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Ya, Putar Kunci' })).toBeNull();
    });
    expect(mockRotate).not.toHaveBeenCalled();
  });

  it('rotasi berjalan: tombol nonaktif, klik ulang tidak memanggil rotate kedua; kunci baru tampil utuh', async () => {
    let resolve!: (v: { raw_key: string }) => void;
    const promise = new Promise<{ raw_key: string }>((r) => {
      resolve = r;
    });
    mockRotate.mockImplementation(() => promise);

    renderHalaman();
    const tombol = await screen.findByRole('button', {
      name: 'Rotasi kunci API untuk Kunci Uji',
    });

    fireEvent.click(tombol);
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Putar Kunci' }));

    await waitFor(() => {
      expect(mockRotate).toHaveBeenCalledTimes(1);
    });
    expect(mockRotate).toHaveBeenCalledWith('key-1');
    expect(tombol).toBeDisabled();

    fireEvent.click(tombol);
    expect(mockRotate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Ya, Putar Kunci' })).toBeNull();
    // Dua klik dalam SATU batch act selagi rotasi berjalan: tombol
    // belum sempat dirender nonaktif di antara keduanya — hanya
    // lapis 1 (ref sinkron) yang menahan konfirmasi/rotasi kedua.
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(mockRotate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Ya, Putar Kunci' })).toBeNull();

    await act(async () => {
      resolve({ raw_key: 'sk-raw-hasil-rotasi' });
    });

    // Kunci baru hasil rotasi pertama tampil dan TIDAK dibatalkan
    // rotasi kedua (tidak ada rotate kedua sama sekali).
    expect(await screen.findByText(/sk-raw-hasil-rotasi/)).toBeInTheDocument();
    expect(mockRotate).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(tombol).not.toBeDisabled();
    });
  });

  it('B-1865: rotasi selesai lalu halaman dilepas sebelum timer 50ms — timer tidak menyala sesudah unmount', async () => {
    // Timer 50ms memanggil document.getElementById lebih dulu — bila
    // tidak dibatalkan, panggilan itu TETAP terjadi sesudah unmount
    // (getElementById mengembalikan null, jadi `?.scrollIntoView`
    // tidak terpanggil — memata-matai scrollIntoView saja TIDAK
    // membedakan kode lama dan baru). Di lingkungan uji yang sudah
    // dirobohkan, panggilan yang sama melempar `document is not
    // defined` sebagai unhandled error (flake run 2 PR #83).
    //
    // Ronde 2 (tinjauan Sonnet PR #85): janji rotasi ditahan manual
    // agar momen "rotasi selesai → timer terjadwal" dikendalikan
    // penuh oleh uji ini. Versi sebelumnya menunggu teks hasil lewat
    // findByText — jajak pendapatnya bisa lebih lambat dari 50ms,
    // sehingga timer bisa keburu menyala SEBELUM unmount dan uji
    // lolos kosong. Mata-mata juga disaring ke argumen
    // 'wizard-klien' saja agar panggilan pihak lain tidak terhitung.
    const cari = vi.spyOn(document, 'getElementById');
    const panggilanWizard = () =>
      cari.mock.calls.filter((c) => c[0] === 'wizard-klien').length;
    let resolve!: (v: { raw_key: string }) => void;
    mockRotate.mockImplementation(
      () =>
        new Promise<{ raw_key: string }>((r) => {
          resolve = r;
        }),
    );

    const { unmount } = renderHalaman();
    const tombol = await screen.findByRole('button', {
      name: 'Rotasi kunci API untuk Kunci Uji',
    });

    fireEvent.click(tombol);
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Putar Kunci' }));
    await waitFor(() => {
      expect(mockRotate).toHaveBeenCalledTimes(1);
    });

    // Rotasi dituntaskan di dalam act: handler menyelesaikan
    // await-nya dan menjadwalkan timer gulir 50ms selagi komponen
    // MASIH terpasang — belum ada waktu nyata yang lewat sejak
    // penjadwalan (act hanya menguras microtask), jadi timer belum
    // mungkin menyala di titik ini.
    await act(async () => {
      resolve({ raw_key: 'sk-raw-hasil-rotasi' });
    });
    // Saksi sinkron bahwa handler SUDAH tuntas: blok finally
    // mengaktifkan tombol lagi. Tanpa saksi ini uji bisa lolos
    // kosong bila handler belum sempat menjadwalkan timernya.
    expect(tombol).not.toBeDisabled();
    const panggilanSebelumLepas = panggilanWizard();
    unmount();
    // Lewati jendela 50ms: timer yang tidak dibatalkan akan menyala
    // dan memanggil getElementById('wizard-klien') sesudah unmount.
    await new Promise((r) => setTimeout(r, 150));
    expect(panggilanWizard()).toBe(panggilanSebelumLepas);
    cari.mockRestore();
  });

  it('B-1865 ronde 2: halaman dilepas SELAGI rotasi masih menunggu — timer tidak pernah dijadwalkan sesudah unmount', async () => {
    // Temuan Sonnet PR #85 (Sedang): handler rotasi menjadwalkan
    // timer gulir SESUDAH beberapa await (konfirmasi → putar → muat
    // ulang daftar). Bila unmount terjadi selama await itu, cleanup
    // sudah lewat; tanpa penjaga terpasangRef, timer terjadwal
    // sesudah unmount dan tidak pernah dibatalkan — getElementById
    // menyala di komponen yang sudah mati.
    const cari = vi.spyOn(document, 'getElementById');
    const panggilanWizard = () =>
      cari.mock.calls.filter((c) => c[0] === 'wizard-klien').length;
    let resolve!: (v: { raw_key: string }) => void;
    mockRotate.mockImplementation(
      () =>
        new Promise<{ raw_key: string }>((r) => {
          resolve = r;
        }),
    );

    const { unmount } = renderHalaman();
    const tombol = await screen.findByRole('button', {
      name: 'Rotasi kunci API untuk Kunci Uji',
    });

    fireEvent.click(tombol);
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Putar Kunci' }));
    await waitFor(() => {
      expect(mockRotate).toHaveBeenCalledTimes(1);
    });

    // Halaman dilepas SELAGI janji rotasi masih menggantung.
    const panggilanSaatLepas = panggilanWizard();
    unmount();
    // Rotasi baru selesai SESUDAH unmount: handler melanjutkan
    // await-nya di komponen yang sudah mati.
    await act(async () => {
      resolve({ raw_key: 'sk-raw-hasil-rotasi' });
    });
    // Lewati jendela 50ms: timer yang (keliru) dijadwalkan sesudah
    // unmount akan menyala dan memanggil getElementById di sini.
    await new Promise((r) => setTimeout(r, 150));
    expect(panggilanWizard()).toBe(panggilanSaatLepas);
    cari.mockRestore();
  });
});
