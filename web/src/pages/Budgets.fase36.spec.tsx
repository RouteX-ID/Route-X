import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget, RateLimit } from '../types';

// FASE 36 — B-713 (W4-K2, Putaran Bersih #23): sensus mekanis
// gerbang aksi destruktif Budgets per SUMBER. Fase 35 (B-691)
// hanya membekukan toggle kartu; Reset + Hapus anggaran atas
// kartu basi dan Hapus batas atas daftar basi tetap menembak
// (modal konfirmasi aktif, tulis terkirim). Fase 36 menutup
// akar yang sama per aksi × per sumber: budgetsBasi
// menggerbang Reset/Hapus anggaran; keadaan basi PER SUMBER
// untuk limits (baru — sebelumnya tidak ada sama sekali)
// menggerbang Hapus batas. Tabel sensus menegaskan dua arah:
// aksi atas sumber basi TERKUNCI (tombol nonaktif DAN tulis
// tidak terkirim), aksi atas sumber segar TIDAK ikut terkunci.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

const BUDGET_LAMA: Budget = {
  id: 'b-w23',
  name: 'Anggaran-W23',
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

const LIMIT_LAMA: RateLimit = {
  id: 'rl-w23',
  scope: 'global',
  scope_id: '',
  requests_per_minute: 60,
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
} as RateLimit;

const mockListBudgets = vi.fn();
const mockListRateLimits = vi.fn();
const mockToggleBudget = vi.fn();
const mockResetBudget = vi.fn();
const mockDeleteBudget = vi.fn();
const mockDeleteLimit = vi.fn();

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
        reset: (id: string) => mockResetBudget(id),
        toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
        delete: (id: string) => mockDeleteBudget(id),
      },
      rateLimits: {
        list: () => mockListRateLimits(),
        create: vi.fn(async () => ({ id: 'rl-baru' })),
        delete: (id: string) => mockDeleteLimit(id),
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
// (2) Induksi basi (jadikanSumberBasi) menutup akar flake yang
// terbukti lewat instrumentasi: keadaan basi produk dihitung
// dari budgetsAdaRef/limitsAdaRef yang diisi PASSIVE effect
// (useEffect atas daftar). Di bawah kelaparan CPU, klik
// induksi bisa mendahului flush effect muatan awal — muat
// ulang lalu membaca ref yang masih false dan keadaan basi
// TIDAK PERNAH ter-set, sehingga waitFor sepanjang apa pun
// gagal (teramati: waitFor 5000 ms dan polling 15 dtk sama-
// sama gagal; jejak loadData membaca budgetsRef=false tepat
// sebelum effect len=1 berjalan). act() memaksa flush effect
// itu secara deterministik sebelum klik. Flake tercatat pada
// pipeline 3046857111 (uji B-713 berkas ini) dan 3046802688
// (berkas fase35). Asersi yang ditunggu TIDAK berubah.
const TUNGGU_MENETAP_MS = 5000;

// Induksi basi: toggle pertama berhasil → loadData ulang →
// sumber yang dipilih gagal sementara daftar lamanya tampil.
async function jadikanSumberBasi(sumber: 'budgets' | 'limits') {
  renderHalaman();
  expect(await screen.findByText('Anggaran-W23')).toBeInTheDocument();
  // B-760 lapis (2): paksa flush passive effect muatan awal
  // (pengisi budgetsAdaRef/limitsAdaRef) sebelum klik induksi,
  // agar muat ulang tidak membaca ref yang belum terisi.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  if (sumber === 'budgets') {
    mockListBudgets.mockRejectedValue(new Error('daftar anggaran 502'));
  } else {
    mockListRateLimits.mockRejectedValue(new Error('daftar limits 502'));
  }
  fireEvent.click(screen.getByRole('switch', { name: /^Nonaktifkan anggaran/ }));
  expect(mockToggleBudget).toHaveBeenCalledTimes(1);
  // Reload sesudah toggle wajib benar-benar sudah dicoba (panggilan
  // daftar ke-2) sebelum keadaan basi dinilai — sinkronisasi pada
  // mekanismenya, bukan pada teks banner yang bisa tampil lebih dulu.
  const daftarDipanggil = sumber === 'budgets' ? mockListBudgets : mockListRateLimits;
  // B-760: timeout eksplisit (lihat TUNGGU_MENETAP_MS).
  await waitFor(() => expect(daftarDipanggil).toHaveBeenCalledTimes(2), { timeout: TUNGGU_MENETAP_MS });
  // Ronde 1 Neon PR #71 (3): PenandaDataTerakhir terikat tab aktif —
  // penanda sumber 'limits' hanya tampil di tab Batas Laju Trafik.
  if (sumber === 'limits') {
    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
  }
  expect(
    await screen.findByText(/data terakhir yang berhasil dimuat/, {}, { timeout: TUNGGU_MENETAP_MS }),
  ).toBeInTheDocument();
  // Kembalikan ke tab budgets agar pascakondisi helper sama seperti
  // sebelumnya bagi pemanggil (uji gerbang membaca tombol anggaran
  // dulu sebelum beralih tab sendiri).
  if (sumber === 'limits') {
    fireEvent.click(screen.getByRole('tab', { name: /Batas Anggaran \(USD\)/ }));
  }
}

describe('Budgets — sensus gerbang aksi destruktif per sumber (B-713)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [BUDGET_LAMA] });
    mockListRateLimits.mockResolvedValue({ items: [LIMIT_LAMA] });
    mockToggleBudget.mockResolvedValue({ success: true });
    mockResetBudget.mockResolvedValue({ success: true });
    mockDeleteBudget.mockResolvedValue({});
    mockDeleteLimit.mockResolvedValue({});
  });

  it('budgets basi → Setel Ulang Periode + Hapus anggaran TERKUNCI dan tidak menulis', async () => {
    await jadikanSumberBasi('budgets');

    // Keadaan basi menetap sesudah banner tampil (ref penanda
    // "pernah ada" diisi effect) — tunggu menetapnya, jangan
    // berlomba dengan flush effect di mesin lambat.
    fireEvent.click(screen.getAllByRole('button', { name: /^Detail anggaran/ })[0]);
    const reset = screen.getByRole('button', { name: /Setel Ulang Periode/ });
    await waitFor(() => expect(reset).toBeDisabled(), { timeout: TUNGGU_MENETAP_MS });
    fireEvent.click(reset);
    expect(mockResetBudget).not.toHaveBeenCalled();

    const hapus = screen.getByRole('button', { name: 'Hapus Anggaran' });
    await waitFor(() => expect(hapus).toBeDisabled(), { timeout: TUNGGU_MENETAP_MS });
    fireEvent.click(hapus);
    expect(mockDeleteBudget).not.toHaveBeenCalled();
  });

  it('budgets basi → Hapus batas (sumber limits segar) TIDAK ikut terkunci', async () => {
    await jadikanSumberBasi('budgets');

    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
    const hapusLimit = await screen.findByRole('button', { name: /^Hapus batas/ });
    expect(hapusLimit).not.toBeDisabled();
  });

  it('limits basi → Hapus batas TERKUNCI dan tidak menulis; Reset/Hapus anggaran tetap aktif', async () => {
    await jadikanSumberBasi('limits');

    fireEvent.click(screen.getAllByRole('button', { name: /^Detail anggaran/ })[0]);
    const reset = screen.getByRole('button', { name: /Setel Ulang Periode/ });
    expect(reset).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hapus Anggaran' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
    const hapusLimit = await screen.findByRole('button', { name: /^Hapus batas/ });
    await waitFor(() => expect(hapusLimit).toBeDisabled(), { timeout: TUNGGU_MENETAP_MS });
    fireEvent.click(hapusLimit);
    expect(mockDeleteLimit).not.toHaveBeenCalled();
  });

  it('semua sumber segar → Setel Ulang/Hapus anggaran dan Hapus batas aktif', async () => {
    renderHalaman();
    expect(await screen.findByText('Anggaran-W23')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /^Detail anggaran/ })[0]);
    expect(screen.getByRole('button', { name: /Setel Ulang Periode/ })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hapus Anggaran' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
    expect(await screen.findByRole('button', { name: /^Hapus batas/ })).not.toBeDisabled();
  });
});
