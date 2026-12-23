import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget } from '../types';

// FASE 35 — B-691a (W5-K2 permukaan a, Putaran Bersih #22):
// halaman Budgets adalah loader manual — penanda "data
// terakhir" (B-668) menyatakan kartu anggaran sebagai data
// basi sesudah muat ulang gagal, tetapi toggle pada kartu
// basi tetap mengeksekusi tulis. Perbaikan = pola gerbang
// aksi per sumber utama × kelas halaman loader-manual
// (B-691): keadaan basi dihitung PER SUMBER (daftar anggaran
// sendiri yang gagal, bukan kegagalan daftar limits yang
// berbagi loadError yang sama); selama basi, toggle kartu
// NONAKTIF dan handler menolak di lapis kedua.
//
// B-738 (Fase 37): sinkronisasi test pada spec ini disamakan
// dengan pola fase36 — tunggu panggilan daftar ke-2 (mekanisme
// muat ulangnya) lalu waitFor atas asersi gerbang. Versi lama
// memakai banner "data terakhir…" (dari loadError) sebagai
// penanda menetap lalu asersi toBeDisabled() telanjang: banner
// dan gerbang budgetsBasi adalah state terpisah yang menetap
// belakangan (ref + effect), jadi di mesin CI lambat asersi
// bisa berlomba dan merah-palsu — pola B-730 persis, terbukti
// flake pada pipeline 3045125967 untuk spec fase36 lamanya.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const BUDGET_LAMA: Budget = {
  id: 'b-w22',
  name: 'Anggaran-W22',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '25.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-09-01T00:00:00Z',
  period_end: '2026-10-01T00:00:00Z',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
} as Budget;

const mockListBudgets = vi.fn();
const mockListRateLimits = vi.fn();
const mockToggleBudget = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      budgets: {
        listAll: () => mockListBudgets(),
        create: vi.fn(async () => ({ id: 'b-baru' })),
        reset: vi.fn(async () => ({ success: true })),
        toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
        delete: vi.fn(async () => ({})),
      },
      rateLimits: {
        list: () => mockListRateLimits(),
        create: vi.fn(async () => ({ id: 'rl-baru' })),
        delete: vi.fn(async () => ({})),
      },
      apiKeys: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
      },
      models: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
      },
    },
  };
});

const renderHalaman = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Budgets />
    </QueryClientProvider>,
  );

// B-760: pengerasan spec keluarga Budgets dua lapis.
// (1) Penantian keadaan-menetap memakai timeout eksplisit
// 5000 ms, BUKAN bawaan @testing-library (1000 ms): di job web
// CI saat box menanggung dua pipeline bersamaan, rantai yang
// sah bisa membutuhkan >1000 ms jam-dinding. Angka ini tetap
// jauh di bawah testTimeout vitest (15000 ms).
// (2) tungguMuatAwalMenetap() menutup akar flake yang terbukti
// lewat instrumentasi: keadaan basi produk dihitung dari
// budgetsAdaRef/limitsAdaRef yang diisi PASSIVE effect
// (useEffect atas daftar). Di bawah kelaparan CPU, klik
// induksi bisa mendahului flush effect muatan awal — muat
// ulang lalu membaca ref yang masih false dan keadaan basi
// TIDAK PERNAH ter-set, sehingga waitFor sepanjang apa pun
// gagal (teramati: waitFor 5000 ms dan polling 15 dtk sama-
// sama gagal; jejak loadData membaca budgetsRef=false tepat
// sebelum effect len=1 berjalan). act() memaksa flush effect
// itu secara deterministik sebelum klik. Flake tercatat pada
// pipeline 3046802688 (berkas ini) dan 3046857111 (uji B-713
// fase36). Asersi yang ditunggu TIDAK berubah oleh keduanya.
const TUNGGU_MENETAP_MS = 5000;

const tungguMuatAwalMenetap = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};

describe('Budgets — gerbang toggle atas sumber utama basi (B-691)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [BUDGET_LAMA] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    mockToggleBudget.mockResolvedValue({ success: true });
  });

  it('muat ulang daftar anggaran gagal → toggle kartu basi NONAKTIF dan tidak mengeksekusi tulis kedua', async () => {
    renderHalaman();
    expect(await screen.findByText('Anggaran-W22')).toBeInTheDocument();
    // B-760: paksa flush effect muatan awal sebelum induksi.
    await tungguMuatAwalMenetap();

    // Toggle pertama berhasil → loadData ulang → daftar
    // anggaran gagal: kartu lama menjadi basi.
    mockListBudgets.mockRejectedValue(new Error('daftar anggaran 502'));
    fireEvent.click(screen.getByRole('switch', { name: /^Nonaktifkan anggaran/ }));
    expect(mockToggleBudget).toHaveBeenCalledTimes(1);
    // B-738: sinkronisasi pada MEKANISME muat ulang (panggilan
    // daftar ke-2 sudah dicoba), bukan pada banner — banner
    // berasal dari loadError dan bisa tampil sebelum keadaan
    // basi menetap.
    await waitFor(() => expect(mockListBudgets).toHaveBeenCalledTimes(2), { timeout: TUNGGU_MENETAP_MS });
    expect(
      await screen.findByText(/data terakhir yang berhasil dimuat/, {}, { timeout: TUNGGU_MENETAP_MS }),
    ).toBeInTheDocument();

    const toggle = screen.getByRole('switch', { name: /^Nonaktifkan anggaran/ });
    // Keadaan basi menetap sesudah banner tampil (ref penanda
    // diisi effect) — tunggu menetapnya, jangan berlomba.
    // B-760: timeout eksplisit (lihat TUNGGU_MENETAP_MS).
    await waitFor(() => expect(toggle).toBeDisabled(), { timeout: TUNGGU_MENETAP_MS });
    fireEvent.click(toggle);
    expect(mockToggleBudget).toHaveBeenCalledTimes(1);
  });

  it('kegagalan daftar LIMITS saja (anggaran segar) → toggle anggaran tetap aktif', async () => {
    renderHalaman();
    expect(await screen.findByText('Anggaran-W22')).toBeInTheDocument();
    // B-760: paksa flush effect muatan awal sebelum induksi.
    await tungguMuatAwalMenetap();

    // Muat ulang dipicu toggle yang berhasil; kali ini budgets
    // segar tetapi limits gagal — loadError halaman terisi dari
    // limits (penanda halaman B-668 memang menyala karena
    // berbagi loadError), TETAPI gerbang AKSI per sumber:
    // toggle anggaran TIDAK boleh membeku karena kegagalan
    // sumber lain — daftar anggarannya sendiri termuat segar.
    mockListRateLimits.mockRejectedValue(new Error('daftar limits 502'));
    fireEvent.click(screen.getByRole('switch', { name: /^Nonaktifkan anggaran/ }));
    expect(mockToggleBudget).toHaveBeenCalledTimes(1);
    // B-738: tunggu muat ulang benar-benar dicoba (panggilan
    // daftar limits ke-2), lalu gerbang aksi anggaran lepas.
    await waitFor(() => expect(mockListRateLimits).toHaveBeenCalledTimes(2), { timeout: TUNGGU_MENETAP_MS });
    expect(screen.getByText('Anggaran-W22')).toBeInTheDocument();
    await waitFor(
      () => expect(screen.getByRole('switch', { name: /^Nonaktifkan anggaran/ })).not.toBeDisabled(),
      { timeout: TUNGGU_MENETAP_MS },
    );
    // Tahap 4: galat limits tampil di tab Batas Laju, bukan di sini.
    expect(screen.queryByText(/daftar limits 502/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
    expect(await screen.findByText(/daftar limits 502/, {}, { timeout: TUNGGU_MENETAP_MS })).toBeInTheDocument();
  });
});
