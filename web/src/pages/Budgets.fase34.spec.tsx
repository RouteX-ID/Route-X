import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { APIKey, Budget } from '../types';

// FASE 34 — B-683 (W5-K2, Putaran Bersih #21): gerbang Simpan
// drawer Budgets atas sumber sekunder yang basi. Probe W21
// membuktikan cacatnya secara dinamis: muat ulang dengan apiKeys
// GAGAL (banner B-554 halaman tampil) → drawer Buat Anggaran →
// cakupan "Per Kunci API" → target basi tetap dapat dipilih →
// Simpan TIDAK nonaktif → budgets.create terpanggil dengan
// scope_id dari daftar basi. Banner halaman tertutup di belakang
// drawer selama interaksi itu, jadi drawer wajib membawa
// penandanya sendiri (BannerSumberGagal) dan Simpan wajib
// digerbang PER CAKUPAN: cakupan yang bergantung pada sumber
// yang gagal terkunci; global/ip tetap dapat disimpan.
//
// SENSUS per sumber data × dimensi untuk permukaan Budgets
// #18a/#18a2 (melengkapi peta B-554/B-668):
//   budgets/limits (utama)  → label: QueryError + PenandaDataTerakhir
//                             (Budgets.fase31.spec); aksi kartu:
//                             halaman sendiri (sumbernya sendiri).
//   apiKeys (sekunder)      → label kartu + halaman: banner B-554
//                             (Budgets.spec/fase24); GERBANG AKSI
//                             drawer: spec ini (B-683) — anggaran
//                             cakupan api_key + rate limit cakupan
//                             api_key (jalur bawaan drawer limit).
//   models (sekunder)       → label: banner B-554; GERBANG AKSI
//                             drawer: spec ini — anggaran cakupan
//                             model.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: {
      success: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
    },
    confirmModal: vi.fn(async () => true),
  }),
}));

const ANGGARAN: Budget = {
  id: 'b-w34',
  name: 'Anggaran-W34',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '10.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-09-01T00:00:00Z',
  period_end: '2026-10-01T00:00:00Z',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
} as Budget;

const KUNCI_LAMA = {
  id: 'key-w34',
  name: 'Kunci-W34-Lama',
  masked_key: 'sk-****w34',
} as unknown as APIKey;

const mockListBudgets = vi.fn();
const mockListLimits = vi.fn();
const mockListKeys = vi.fn();
const mockListModels = vi.fn();
const mockToggleBudget = vi.fn();
const mockCreateBudget = vi.fn(async (_data: unknown) => ({ id: 'b-baru' }));
const mockCreateLimit = vi.fn(async (_data: unknown) => ({ id: 'rl-baru' }));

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
    budgets: {
      list: () => mockListBudgets(),
      create: (data: unknown) => mockCreateBudget(data),
      reset: vi.fn(async () => ({ success: true })),
      toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
      delete: vi.fn(async () => ({})),
    },
    rateLimits: {
      list: () => mockListLimits(),
      create: (data: unknown) => mockCreateLimit(data),
      delete: vi.fn(async () => ({})),
    },
    apiKeys: {
      listAll: () => mockListKeys(),
    },
    models: {
      listAll: () => mockListModels(),
    },
  },
}));

const renderHalaman = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Budgets />
    </QueryClientProvider>,
  );

// Muat awal sukses penuh, lalu muat ulang (pemicu toggle) dengan
// apiKeys gagal — keadaan probe W21 persis: daftar kunci lama
// bertahan dan sumberGagal halaman mencatat 'kunci API'.
const siapkanApiKeysBasi = async () => {
  renderHalaman();
  expect(await screen.findByText('Anggaran-W34')).toBeInTheDocument();
  mockListKeys.mockRejectedValue(new Error('daftar kunci w34 503'));
  fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan anggaran' }));
  expect(await screen.findByText(/Daftar referensi gagal dimuat: kunci API/)).toBeInTheDocument();
};

describe('Budgets — gerbang Simpan drawer atas sumber sekunder basi (B-683)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [ANGGARAN] });
    mockListLimits.mockResolvedValue({ items: [] });
    mockListKeys.mockResolvedValue({ items: [KUNCI_LAMA] });
    mockListModels.mockResolvedValue({ items: [] });
    mockToggleBudget.mockResolvedValue({ success: true });
    mockCreateBudget.mockResolvedValue({ id: 'b-baru' });
    mockCreateLimit.mockResolvedValue({ id: 'rl-baru' });
  });

  it('drawer Anggaran: banner sadar-keadaan di dalam drawer + Simpan terkunci untuk cakupan api_key, bebas untuk global', async () => {
    await siapkanApiKeysBasi();

    fireEvent.click(screen.getByRole('button', { name: /Alokasikan Anggaran/ }));
    const dialog = await screen.findByRole('dialog');
    const dalam = within(dialog);

    // Banner di DALAM drawer (banner halaman tertutup di
    // belakangnya): cabang basi menyebut data terakhir.
    expect(
      dalam.getByText(/Daftar gagal dimuat: kunci API — pilihan di bawah memakai data terakhir/),
    ).toBeInTheDocument();

    // Cakupan bawaan global: Simpan tetap aktif walau apiKeys basi.
    const simpan = dalam.getByRole('button', { name: 'Simpan Anggaran' });
    expect(simpan).not.toBeDisabled();

    // Pindah ke cakupan Per Kunci API → target basi tampil, Simpan TERKUNCI.
    fireEvent.click(dalam.getByText('Global Gateway'));
    fireEvent.click(await dalam.findByRole('option', { name: /Per Kunci API/ }));
    fireEvent.click(dalam.getByText('-- Pilih Kunci API --'));
    fireEvent.click(await dalam.findByRole('option', { name: /Kunci-W34-Lama/ }));
    expect(dalam.getByRole('button', { name: 'Simpan Anggaran' })).toBeDisabled();

    // Kembali ke global → Simpan bebas lagi dan create global
    // benar-benar terkirim (gerbang per cakupan, bukan total).
    fireEvent.click(dalam.getByText('Per Kunci API'));
    fireEvent.click(await dalam.findByRole('option', { name: /Global Gateway/ }));
    const nama = dialog.querySelector('input[type="text"]') as HTMLInputElement;
    fireEvent.change(nama, { target: { value: 'Anggaran Global W34' } });
    fireEvent.click(dalam.getByRole('button', { name: 'Simpan Anggaran' }));
    await waitFor(() => {
      expect(mockCreateBudget).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'global', name: 'Anggaran Global W34' }),
      );
    });
  });

  it('drawer Batas Laju: cakupan bawaan api_key terkunci saat apiKeys basi; cakupan ip tetap dapat disimpan', async () => {
    await siapkanApiKeysBasi();

    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju/ }));
    // Tombol "Tambah Batas Laju" tampil dua kali (header +
    // keadaan kosong tab limits) — keduanya membuka drawer yang
    // sama; klik yang pertama.
    fireEvent.click(screen.getAllByRole('button', { name: /Tambah Batas Laju/ })[0]);
    const dialog = await screen.findByRole('dialog');
    const dalam = within(dialog);

    expect(
      dalam.getByText(/Daftar gagal dimuat: kunci API — pilihan di bawah memakai data terakhir/),
    ).toBeInTheDocument();
    // Scope bawaan drawer limit adalah api_key — jalur target
    // basi adalah jalur bawaannya (W5-K2).
    expect(dalam.getByRole('button', { name: 'Simpan Batas Laju' })).toBeDisabled();

    // Pindah ke cakupan IP → bebas sumber sekunder → dapat disimpan.
    fireEvent.click(dalam.getByText(/Per Kunci API/));
    fireEvent.click(await dalam.findByRole('option', { name: /Per Alamat IP/ }));
    const ip = dialog.querySelector('input[placeholder*="192.168"]') as HTMLInputElement;
    fireEvent.change(ip, { target: { value: '192.0.2.34' } });
    expect(dalam.getByRole('button', { name: 'Simpan Batas Laju' })).not.toBeDisabled();
    fireEvent.click(dalam.getByRole('button', { name: 'Simpan Batas Laju' }));
    await waitFor(() => {
      expect(mockCreateLimit).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'ip', scope_id: '192.0.2.34' }),
      );
    });
  });

  it('semua sumber segar → tidak ada banner di drawer dan Simpan bebas untuk cakupan api_key', async () => {
    renderHalaman();
    expect(await screen.findByText('Anggaran-W34')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Alokasikan Anggaran/ }));
    const dialog = await screen.findByRole('dialog');
    const dalam = within(dialog);
    expect(dalam.queryByText(/Daftar gagal dimuat/)).not.toBeInTheDocument();

    fireEvent.click(dalam.getByText('Global Gateway'));
    fireEvent.click(await dalam.findByRole('option', { name: /Per Kunci API/ }));
    expect(dalam.getByRole('button', { name: 'Simpan Anggaran' })).not.toBeDisabled();
  });
});
