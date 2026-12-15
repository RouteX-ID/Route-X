import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';

// B-848 — CreateRateLimitDrawer adalah satu-satunya formulir bermutasi
// tanpa noValidate (kelas B-847): field targetnya `required` dan ketiga
// field batasnya `type="number" min="0"`, sementara seluruh pesan
// validasi rancangan hidup di handler induk handleCreateLimit
// (pages/Budgets.tsx) sebagai toast. Tanpa noValidate, pada jalur
// klik/Enter sungguhan validasi native peramban menghentikan kirim
// SEBELUM rantai handler berjalan: pesan "Pilih atau masukkan target
// scope." (target kosong) dan "RPM/TPM/RPS tidak boleh negatif."
// (nilai negatif) tidak pernah tampil. Saudara sehalamannya
// CreateBudgetDrawer memakai noValidate sehingga pesan-pesannya
// terjangkau. Spec ini memakai jalur KLIK pada tombol submit
// footer (terasosiasi form=): jsdom menerapkan validasi interaktif
// pada klik tombol submit, jadi tanpa noValidate toast tidak akan
// muncul (merah di basis), dengan noValidate handler yang berjalan.
// Daftar kunci API dikosongkan agar cabang target drawer adalah
// input teks `required` (cabang yang kalah); pesan ketiga
// (semua batas 0) memang sudah terjangkau dan dikunci sekalian.

const renderBudgets = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  );

// Mock focus-trap-react untuk lingkungan jsdom (pola Budgets.spec.tsx)
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockConfirmModal = vi.fn();

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, error: mockToastError, confirmModal: mockConfirmModal })) };
});

const mockListBudgets = vi.fn();
const mockCreateBudget = vi.fn();
const mockResetBudget = vi.fn();
const mockToggleBudget = vi.fn();
const mockDeleteBudget = vi.fn();

const mockListRateLimits = vi.fn();
const mockCreateRateLimit = vi.fn();
const mockDeleteRateLimit = vi.fn();

const mockListApiKeys = vi.fn();
const mockListModels = vi.fn();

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
      reset: (id: string) => mockResetBudget(id),
      toggle: (id: string, enabled: boolean) => mockToggleBudget(id, enabled),
      delete: (id: string) => mockDeleteBudget(id),
    },
    rateLimits: {
      list: () => mockListRateLimits(),
      create: (data: unknown) => mockCreateRateLimit(data),
      delete: (id: string) => mockDeleteRateLimit(id),
    },
    apiKeys: {
      list: () => mockListApiKeys(),
      listAll: () => mockListApiKeys(),
    },
    models: {
      list: () => mockListModels(),
      listAll: () => mockListModels(),
    },
  },
}));

const formLimit = (): HTMLFormElement => {
  const form = document.getElementById('create-rate-limit-form');
  if (!form) throw new Error('formulir create-rate-limit-form tidak ditemukan');
  return form as HTMLFormElement;
};

const fieldById = (id: string): HTMLElement => {
  const elemen = document.getElementById(id);
  if (!elemen) throw new Error(`field #${id} tidak ditemukan`);
  return elemen;
};

// Buka tab Batas Laju lalu drawer Tambah Batas Laju; daftar kunci API
// kosong sehingga target cakupan api_key adalah input teks required.
const bukaDrawerLimit = async (): Promise<void> => {
  renderBudgets(<Budgets />);
  const tab = await screen.findByRole('tab', { name: /Batas Laju Trafik/ });
  fireEvent.click(tab);
  const tombol = await screen.findAllByRole('button', { name: /Tambah Batas Laju/ });
  fireEvent.click(tombol[0]);
  await waitFor(() => {
    expect(document.getElementById('create-rate-limit-form')).not.toBeNull();
  });
};

const klikSimpan = (): void => {
  fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/ }));
};

describe('Budgets — validasi rancangan rate limit tampil pada jalur klik sungguhan (B-848)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    mockListApiKeys.mockResolvedValue({ items: [] });
    mockListModels.mockResolvedValue({ items: [] });
    mockConfirmModal.mockResolvedValue(true);
    mockCreateRateLimit.mockResolvedValue({ id: 'rl-new' });
  });

  it('formulir create-rate-limit-form ber-noValidate', async () => {
    await bukaDrawerLimit();
    expect(formLimit().noValidate).toBe(true);
  });

  it('target kosong: klik Simpan menampilkan pesan rancangan target cakupan, API tidak terpanggil', async () => {
    await bukaDrawerLimit();
    klikSimpan();
    await waitFor(() => {
      // B-1613: asersi toast di berkas ini kini menyertakan judul
      // "Data Anggaran Tidak Lengkap" (argumen kedua baru) — pesan dan
      // kekuatan asersi tidak berubah.
      expect(mockToastError).toHaveBeenCalledWith('Pilih atau masukkan target cakupan.', 'Data Batas Laju Tidak Lengkap');
    });
    expect(mockCreateRateLimit).not.toHaveBeenCalled();
  });

  it('RPM negatif: galat per-field + submit ditahan, API tidak terpanggil (B-1846)', async () => {
    await bukaDrawerLimit();
    fireEvent.change(fieldById('rate-limit-target-kunci'), { target: { value: 'key-uuid-1' } });
    fireEvent.change(fieldById('rate-limit-rpm'), { target: { value: '-5' } });
    // B-1846: negatif kini ditolak per-field saat mengetik (pesan
    // "Nilai minimal 0.") dan submit ditahan saluran FE-21 — pesan
    // rancangan induk tidak lagi tercapai (API tetap tidak terpanggil).
    await screen.findByText('Nilai minimal 0.');
    klikSimpan();
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Masih ada kolom angka yang tidak sah — perbaiki isian yang ditandai galat sebelum menyimpan.', 'Data Batas Laju Tidak Lengkap');
    });
    expect(mockCreateRateLimit).not.toHaveBeenCalled();
  });

  it('semua batas 0: klik Simpan menampilkan pesan rancangan minimal satu batas, API tidak terpanggil', async () => {
    await bukaDrawerLimit();
    fireEvent.change(fieldById('rate-limit-target-kunci'), { target: { value: 'key-uuid-1' } });
    fireEvent.change(fieldById('rate-limit-rpm'), { target: { value: '0' } });
    fireEvent.change(fieldById('rate-limit-tpm'), { target: { value: '0' } });
    fireEvent.change(fieldById('rate-limit-rps'), { target: { value: '0' } });
    klikSimpan();
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.', 'Data Batas Laju Tidak Lengkap');
    });
    expect(mockCreateRateLimit).not.toHaveBeenCalled();
  });
});

// Disposisi Neon ronde 1 PR #81 (temuan 3): #budget-batas-usd kini
// type="text" — "1e3"/"0x10" dulu lolos Number() lalu gagal 400 di
// backend (ParseUSD menolak); kini ditolak di klien dengan galat
// inline, sementara koma desimal ("10,5") diterima dan dinormalisasi.
describe('Budgets — batas anggaran menolak notasi ilmiah di klien (disposisi Neon ronde 1 PR #81)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    mockListApiKeys.mockResolvedValue({ items: [] });
    mockListModels.mockResolvedValue({ items: [] });
    mockConfirmModal.mockResolvedValue(true);
    mockCreateBudget.mockResolvedValue({ id: 'b-new' });
  });

  const bukaDrawerBudget = async (): Promise<void> => {
    renderBudgets(<Budgets />);
    const tombol = await screen.findByRole('button', { name: /Alokasikan Anggaran/i });
    fireEvent.click(tombol);
    await waitFor(() => {
      expect(document.getElementById('create-budget-form')).not.toBeNull();
    });
  };

  const isiNama = (): void => {
    fireEvent.change(screen.getByPlaceholderText('Anggaran Bulanan Tim Internal'), {
      target: { value: 'Budget Uji' },
    });
  };

  it('"1e3" ditolak inline dengan galat format, API tidak terpanggil', async () => {
    await bukaDrawerBudget();
    isiNama();
    fireEvent.change(fieldById('budget-batas-usd'), { target: { value: '1e3' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    const galat = await screen.findByText(
      'Format jumlah tidak valid — gunakan angka biasa, mis. 10.5 atau 10,5 (tanpa pemisah ribuan).',
      { selector: '#budget-batas-galat' },
    );
    expect(galat).toHaveAttribute('role', 'alert');
    expect(mockToastError).toHaveBeenCalledWith(
      'Format jumlah tidak valid — gunakan angka biasa, mis. 10.5 atau 10,5 (tanpa pemisah ribuan).',
      'Data Anggaran Tidak Lengkap',
    );
    expect(mockCreateBudget).not.toHaveBeenCalled();
  });

  it('"0x10" ditolak inline, API tidak terpanggil', async () => {
    await bukaDrawerBudget();
    isiNama();
    fireEvent.change(fieldById('budget-batas-usd'), { target: { value: '0x10' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await screen.findByText('Format jumlah tidak valid — gunakan angka biasa, mis. 10.5 atau 10,5 (tanpa pemisah ribuan).', {
      selector: '#budget-batas-galat',
    });
    expect(mockCreateBudget).not.toHaveBeenCalled();
  });

  it('"10,5" diterima dan dikirim ternormalisasi sebagai "10.5"', async () => {
    await bukaDrawerBudget();
    isiNama();
    fireEvent.change(fieldById('budget-batas-usd'), { target: { value: '10,5' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await waitFor(() => {
      expect(mockCreateBudget).toHaveBeenCalledWith(
        expect.objectContaining({ limit_usd: '10.5' }),
      );
    });
  });
});

// B-948 (Putaran Bersih UI/UX #16): pesan validasi induk yang sama kini
// JUGA tampil inline terasosiasi ke field target di dalam drawer
// (GalatField pola B-812) — toast di atas tetap terpicu persis seperti
// sebelumnya. Cabang target di sini input teks (daftar kunci kosong).
describe('Budgets — galat inline drawer rate limit (B-948)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    mockListApiKeys.mockResolvedValue({ items: [] });
    mockListModels.mockResolvedValue({ items: [] });
    mockConfirmModal.mockResolvedValue(true);
    mockCreateRateLimit.mockResolvedValue({ id: 'rl-new' });
  });

  it('target kosong: galat inline terhubung ke rate-limit-target-kunci, toast tetap terpicu', async () => {
    await bukaDrawerLimit();
    klikSimpan();
    const galat = await screen.findByText('Pilih atau masukkan target cakupan.', {
      selector: '#rate-limit-target-galat',
    });
    expect(galat).toHaveAttribute('role', 'alert');
    const target = fieldById('rate-limit-target-kunci');
    expect(target).toHaveAttribute('aria-invalid', 'true');
    expect(target.getAttribute('aria-describedby')).toContain('rate-limit-target-galat');
    expect(mockToastError).toHaveBeenCalledWith('Pilih atau masukkan target cakupan.', 'Data Batas Laju Tidak Lengkap');
    expect(mockCreateRateLimit).not.toHaveBeenCalled();
  });

  it('semua batas 0: galat grup inline terhubung ke ketiga field batas', async () => {
    await bukaDrawerLimit();
    fireEvent.change(fieldById('rate-limit-target-kunci'), { target: { value: 'key-uuid-1' } });
    fireEvent.change(fieldById('rate-limit-rpm'), { target: { value: '0' } });
    fireEvent.change(fieldById('rate-limit-tpm'), { target: { value: '0' } });
    fireEvent.change(fieldById('rate-limit-rps'), { target: { value: '0' } });
    klikSimpan();
    const galat = await screen.findByText('Isi minimal satu batas (RPM/TPM/RPS) lebih dari 0.', {
      selector: '#rate-limit-batas-galat',
    });
    expect(galat).toHaveAttribute('role', 'alert');
    for (const id of ['rate-limit-rpm', 'rate-limit-tpm', 'rate-limit-rps']) {
      const field = fieldById(id);
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field.getAttribute('aria-describedby')).toContain('rate-limit-batas-galat');
    }
    expect(mockCreateRateLimit).not.toHaveBeenCalled();
  });
});
