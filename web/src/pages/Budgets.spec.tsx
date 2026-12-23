import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './Budgets';
import type { Budget, RateLimit, APIKey, Model } from '../types';

// Budgets kini memakai useQueryClient untuk menginvalidasi cache
// ['budgets'] sesudah mutasi (audit3 V-FJ-09), jadi render uji dibungkus
// QueryClientProvider seperti aplikasi nyata (main.tsx).
const renderBudgets = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>
  );

// Mock focus-trap-react untuk lingkungan jsdom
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

const MOCK_BUDGETS: Budget[] = [
  {
    id: 'b-1',
    name: 'Budget Tim Internal',
    scope: 'global',
    scope_id: undefined,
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
  },
  {
    id: 'b-2',
    name: 'Budget Kunci API Riset',
    scope: 'api_key',
    scope_id: 'key-1',
    period: 'daily',
    max_spend_usd: '50.00',
    spent_usd: '45.00',
    alert_threshold: 80,
    action: 'warn',
    period_start: '2026-09-26T00:00:00Z',
    period_end: '2026-09-27T00:00:00Z',
    enabled: false,
    created_at: '2026-09-26T00:00:00Z',
    updated_at: '2026-09-26T00:00:00Z',
  },
];

const MOCK_LIMITS: RateLimit[] = [
  {
    id: 'rl-1',
    scope: 'api_key',
    scope_id: 'key-1',
    requests_per_minute: 60,
    tokens_per_minute: 100000,
    requests_per_second: 10,
    enabled: true,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  },
  {
    id: 'rl-2',
    scope: 'ip',
    scope_id: '192.168.1.1',
    requests_per_minute: 30,
    tokens_per_minute: 50000,
    requests_per_second: 5,
    enabled: true,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  },
];

const MOCK_API_KEYS: APIKey[] = [
  {
    id: 'key-1',
    name: 'Dev Key Riset',
    masked_key: 'rx-dev-1***',
    scopes: ['read', 'write'],
    allowed_models: [],
    allowed_providers: [],
    enabled: true,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  },
];

const MOCK_MODELS: Model[] = [
  {
    id: 'm-1',
    model_id: 'gpt-4o',
    display_name: 'GPT-4o Omnimodel',
    capabilities: ['chat'],
    enabled: true,
    routing_priority: 1,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
  },
];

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
  };
});

describe('Budgets Page — Modular Architecture & Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: MOCK_BUDGETS });
    mockListRateLimits.mockResolvedValue({ items: MOCK_LIMITS });
    mockListApiKeys.mockResolvedValue({ items: MOCK_API_KEYS });
    mockListModels.mockResolvedValue({ items: MOCK_MODELS });
    mockConfirmModal.mockResolvedValue(true);
    mockCreateBudget.mockResolvedValue({ id: 'b-new' });
    mockCreateRateLimit.mockResolvedValue({ id: 'rl-new' });
    mockResetBudget.mockResolvedValue({ success: true });
    mockToggleBudget.mockResolvedValue({ success: true });
    mockDeleteBudget.mockResolvedValue({ success: true });
    mockDeleteRateLimit.mockResolvedValue({ success: true });
  });

  // B-819: ikon Plus pada tombol primer (header DAN keadaan-kosong)
  // tidak boleh membawa text-black — ikon harus mewarisi text-white
  // tombol; text-black terbukti dari render membuat ikon hitam di
  // atas biru pada varian keadaan-kosong.
  it('B-819: tidak ada ikon text-black pada tombol Alokasikan Anggaran / Tambah Batas Laju (termasuk keadaan kosong)', async () => {
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    renderBudgets(<Budgets />);

    const tombolAnggaran = await screen.findAllByRole('button', { name: /Alokasikan Anggaran/i });
    expect(tombolAnggaran.length).toBeGreaterThanOrEqual(1);
    for (const t of tombolAnggaran) {
      expect(t.querySelector('svg')?.getAttribute('class') ?? '').not.toContain('text-black');
    }
    // Titik rate-limit hidup di tab limits — pindah tab dulu.
    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
    const tombolLimit = await screen.findAllByRole('button', { name: /Tambah Batas Laju/i });
    expect(tombolLimit.length).toBeGreaterThanOrEqual(1);
    for (const t of tombolLimit) {
      expect(t.querySelector('svg')?.getAttribute('class') ?? '').not.toContain('text-black');
    }
  });

  // B-1665: tepat SATU CTA per tab — keadaan kosong membawa CTA-nya
  // sendiri dan CTA kepala bersembunyi; daftar terisi mengembalikan
  // CTA kepala (dan keadaan kosong hilang).
  it('B-1665: CTA Anggaran/Batas Laju tidak ganda (kosong = 1 dari keadaan kosong; terisi = 1 dari kepala)', async () => {
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    renderBudgets(<Budgets />);

    expect(await screen.findByTestId('budgets-empty-state')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Alokasikan Anggaran/i })).toHaveLength(1);

    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));
    expect(await screen.findByTestId('limits-empty-state')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Tambah Batas Laju/i })).toHaveLength(1);
  });

  it('B-1665: daftar terisi → CTA kepala tampil, keadaan kosong tidak', async () => {
    renderBudgets(<Budgets />);

    expect(await screen.findByText('Budget Tim Internal')).toBeInTheDocument();
    expect(screen.queryByTestId('budgets-empty-state')).toBeNull();
    expect(screen.getAllByRole('button', { name: /Alokasikan Anggaran/i })).toHaveLength(1);
  });

  // B-1667: dua keadaan tepi kondisi CTA — muat awal (tanpa kedip)
  // dan gagal muat (CTA kepala menjadi jalan pemulihan).
  it('B-1665/B-1667: selama muat awal CTA kepala Anggaran tidak tampil sama sekali', async () => {
    mockListBudgets.mockImplementation(() => new Promise(() => {}));
    renderBudgets(<Budgets />);

    expect(await screen.findByTestId('budgets-loading-skeleton')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Alokasikan Anggaran/i })).toBeNull();
  });

  it('B-1665/B-1667: gagal muat → CTA kepala Anggaran tampil tepat 1', async () => {
    mockListBudgets.mockRejectedValueOnce(new Error('Koneksi database PostgreSQL terputus'));
    renderBudgets(<Budgets />);

    expect(await screen.findByTestId('budgets-error-state')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Alokasikan Anggaran/i })).toHaveLength(1);
  });

  it('merender daftar alokasi anggaran beserta progress bar dan metrik spend USD', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    expect(screen.getByText('Budget Kunci API Riset')).toBeInTheDocument();

    // Verifikasi label scope
    expect(screen.getByText('Gateway Global')).toBeInTheDocument();
    expect(screen.getByText('Dev Key Riset')).toBeInTheDocument();

    // Verifikasi metrik pemakaian spend USD
    expect(screen.getByText('$25.00 / $100.00')).toBeInTheDocument();
    expect(screen.getByText('$45.00 / $50.00')).toBeInTheDocument();

    // Verifikasi badge persentase
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByText('90%')).toBeInTheDocument();

    // Verifikasi status tombol toggle
    expect(screen.getByText('Aktif')).toBeInTheDocument();
    expect(screen.getByText('Nonaktif')).toBeInTheDocument();
  });

  it('beralih ke tab Batas Laju dan memverifikasi daftar aturan trafik', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    // Klik tab switcher Rate Limits
    const limitTab = screen.getByRole('tab', { name: /Batas Laju Trafik/i });
    fireEvent.click(limitTab);

    await waitFor(() => {
      expect(screen.getByText('IP: 192.168.1.1')).toBeInTheDocument();
    });

    // Verifikasi kartu limit kunci API & IP
    expect(screen.getByText('60')).toBeInTheDocument();
    expect(screen.getByText('100.000')).toBeInTheDocument();
    // B-1673: satuan burst RateLimitCard kini "/dtk" (labelnya
    // sendiri "Burst / Dtk"; sebelumnya nilai memakai "/s").
    expect(screen.getByText('10/dtk')).toBeInTheDocument();

    expect(screen.getByText('30')).toBeInTheDocument();
    expect(screen.getByText('50.000')).toBeInTheDocument();
    expect(screen.getByText('5/dtk')).toBeInTheDocument();
  });

  it('melakukan toggle status aktif anggaran (handleToggleBudget)', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    // Klik tombol toggle aktif pada b-1 (enabled: true -> false)
    const toggleButton = screen.getByLabelText(/^Nonaktifkan anggaran/);
    fireEvent.click(toggleButton);

    await waitFor(() => {
      expect(mockToggleBudget).toHaveBeenCalledWith('b-1', false);
      expect(mockToastSuccess).toHaveBeenCalledWith(
        expect.stringContaining('dinonaktifkan'),
        'Status Anggaran Diubah'
      );
    });
  });

  it('melakukan setel ulang pemakaian anggaran dengan konfirmasi modal', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /^Detail anggaran/ })[0]);
    const resetButtons = screen.getAllByRole('button', { name: /Setel Ulang Periode/i });
    fireEvent.click(resetButtons[0]);

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Setel Ulang Pemakaian Anggaran?',
          danger: true,
        })
      );
      expect(mockResetBudget).toHaveBeenCalledWith('b-1');
      expect(mockToastSuccess).toHaveBeenCalledWith(
        expect.stringContaining('berhasil disetel ulang'),
        'Anggaran Disetel Ulang'
      );
    });
  });

  it('membuka drawer Buat Anggaran dan mengirim formulir dengan valid', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    // Buka drawer via tombol header
    const addBudgetBtn = screen.getByRole('button', { name: /Alokasikan Anggaran/i });
    fireEvent.click(addBudgetBtn);

    expect(screen.getByText('Alokasi Anggaran Moneter Baru')).toBeInTheDocument();

    // Isi formulir
    const nameInput = screen.getByPlaceholderText('Anggaran Bulanan Tim Internal');
    fireEvent.change(nameInput, { target: { value: 'Budget QA Automation' } });

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Simpan Anggaran/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockCreateBudget).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Budget QA Automation',
          scope: 'global',
          period: 'monthly',
          limit_usd: '100.00',
          alert_threshold_pct: 80,
          action_on_exceed: 'block',
        })
      );
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Alokasi anggaran baru berhasil disimpan.',
        'Anggaran Dibuat'
      );
    });
  });

  it('membuka drawer Buat Batas Laju dan mengirim formulir dengan valid', async () => {
    renderBudgets(<Budgets initialTab="limits" />);

    await waitFor(() => {
      expect(screen.getByText('Dev Key Riset')).toBeInTheDocument();
    });

    // Buka drawer via tombol header
    const addLimitBtn = screen.getByRole('button', { name: /Tambah Batas Laju/i });
    fireEvent.click(addLimitBtn);

    expect(screen.getByText('Tambah Aturan Batas Laju Baru')).toBeInTheDocument();

    // Pilih target Kunci API dari dropdown Select
    const selectKeyBtn = screen.getByText('-- Pilih Kunci API --');
    fireEvent.click(selectKeyBtn);

    const option = await screen.findByRole('option', { name: /Dev Key Riset/i });
    fireEvent.click(option);

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Simpan Batas Laju/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockCreateRateLimit).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: 'api_key',
          scope_id: 'key-1',
          requests_per_minute: 60,
          tokens_per_minute: 100000,
          requests_per_second: 10,
        })
      );
      expect(mockToastSuccess).toHaveBeenCalledWith('Aturan batas laju berhasil dibuat', 'Batas Laju Dibuat');
    });
  });
  it('FE-02: dimensi RPM/TPM/RPS kosong dikirim sebagai undefined, bukan 0', async () => {
    renderBudgets(<Budgets initialTab="limits" />);

    await waitFor(() => {
      expect(screen.getByText('Dev Key Riset')).toBeInTheDocument();
    });

    const addLimitBtn = screen.getByRole('button', { name: /Tambah Batas Laju/i });
    fireEvent.click(addLimitBtn);
    expect(screen.getByText('Tambah Aturan Batas Laju Baru')).toBeInTheDocument();

    const selectKeyBtn = screen.getByText('-- Pilih Kunci API --');
    fireEvent.click(selectKeyBtn);
    fireEvent.click(await screen.findByRole('option', { name: /Dev Key Riset/i }));

    // Kosongkan TPM dan RPS, biarkan RPM terisi (60 bawaan).
    // B-1846: "kosong" kini diungkapkan dengan 0 — InputBilangan
    // menolak kolom kosong, dan induk memetakan 0 menjadi undefined
    // (tidak hadir) sebelum dikirim, jadi muatan yang sampai ke
    // backend sama seperti '' dulu (backend menolak 0 eksplisit).
    const inputTpm = document.getElementById('rate-limit-tpm') as HTMLInputElement;
    const inputRps = document.getElementById('rate-limit-rps') as HTMLInputElement;
    fireEvent.change(inputTpm, { target: { value: '0' } });
    fireEvent.change(inputRps, { target: { value: '0' } });

    fireEvent.click(screen.getByRole('button', { name: /Simpan Batas Laju/i }));

    await waitFor(() => {
      expect(mockCreateRateLimit).toHaveBeenCalled();
    });
    const [payload] = mockCreateRateLimit.mock.calls[0] as unknown as [
      { requests_per_minute: number; tokens_per_minute: number | undefined; requests_per_second: number | undefined },
    ];
    expect(payload.requests_per_minute).toBe(60);
    expect(payload.tokens_per_minute).toBeUndefined();
    expect(payload.requests_per_second).toBeUndefined();
  });

  it('menangani dialog konfirmasi dan penghapusan anggaran serta rate limit', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    // 1. Hapus anggaran
    fireEvent.click(screen.getAllByRole('button', { name: /^Detail anggaran/ })[0]);
    const deleteBudgetBtns = screen.getAllByRole('button', { name: 'Hapus Anggaran' });
    fireEvent.click(deleteBudgetBtns[0]);

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Hapus Alokasi Anggaran?',
          danger: true,
        })
      );
      expect(mockDeleteBudget).toHaveBeenCalledWith('b-1');
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Alokasi anggaran berhasil dihapus.',
        'Anggaran Dihapus'
      );
    });

    // 2. Beralih ke limits dan hapus rate limit
    const limitTab = screen.getByRole('tab', { name: /Batas Laju Trafik/i });
    fireEvent.click(limitTab);

    await waitFor(() => {
      expect(screen.getByText('IP: 192.168.1.1')).toBeInTheDocument();
    });

    const deleteLimitBtns = screen.getAllByLabelText(/^Hapus batas/);
    fireEvent.click(deleteLimitBtns[0]);

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Hapus Aturan Batas Laju?',
          danger: true,
        })
      );
      expect(mockDeleteRateLimit).toHaveBeenCalledWith('rl-1');
      expect(mockToastSuccess).toHaveBeenCalledWith('Aturan batas laju berhasil dihapus', 'Batas Laju Dihapus');
    });
  });

  it('menangani error pemuatan API dengan menampilkan QueryError dan tombol retry', async () => {
    mockListBudgets.mockRejectedValueOnce(new Error('Koneksi database PostgreSQL terputus'));

    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText(/Koneksi database PostgreSQL terputus/i)).toBeInTheDocument();
    });

    // Klik tombol Coba Lagi
    const retryBtn = screen.getByRole('button', { name: /Coba Lagi/i });
    mockListBudgets.mockResolvedValueOnce({ items: MOCK_BUDGETS });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });
  });

  it('menangani error notifikasi toast saat aksi toggle atau hapus gagal', async () => {
    renderBudgets(<Budgets />);

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    // Simulasi kegagalan toggle
    mockToggleBudget.mockRejectedValueOnce(new Error('Sinkronisasi Redis gagal'));
    const toggleButton = screen.getByLabelText(/^Nonaktifkan anggaran/);
    fireEvent.click(toggleButton);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        expect.stringContaining('Sinkronisasi Redis gagal')
      );
    });
  });

  it('mutasi anggaran menginvalidasi cache React Query [budgets] (audit3 V-FJ-09)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spyInvalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Budgets />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Budget Tim Internal')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /^Detail anggaran/ })[0]);
    const deleteBudgetBtns = screen.getAllByRole('button', { name: 'Hapus Anggaran' });
    fireEvent.click(deleteBudgetBtns[0]);

    await waitFor(() => {
      expect(mockDeleteBudget).toHaveBeenCalledWith('b-1');
    });
    await waitFor(() => {
      expect(spyInvalidate).toHaveBeenCalledWith({ queryKey: ['budgets'] });
    });
  });
});

// B-873: tab halaman Anggaran kini mengendalikan tabpanel bernama
// pasangannya (pola tab provider B-860) — sebelumnya role="tab"
// menggantung tanpa panel yang dirujuk.
describe('Budgets — tab berpanel (B-873)', () => {
  it('tab mengendalikan tabpanel pasangannya dan panel berganti mengikuti tab aktif', async () => {
    mockListBudgets.mockResolvedValue({ items: [] });
    mockListRateLimits.mockResolvedValue({ items: [] });
    renderBudgets(<Budgets />);

    const tabAnggaran = await screen.findByRole('tab', { name: /Batas Anggaran/ });
    expect(tabAnggaran).toHaveAttribute('aria-controls', 'panel-budgets');
    expect(screen.getByRole('tabpanel', { name: /Batas Anggaran/ })).toHaveAttribute(
      'id',
      'panel-budgets',
    );

    fireEvent.click(screen.getByRole('tab', { name: /Batas Laju Trafik/ }));

    const tabLaju = screen.getByRole('tab', { name: /Batas Laju Trafik/ });
    expect(tabLaju).toHaveAttribute('aria-controls', 'panel-limits');
    expect(screen.getByRole('tabpanel', { name: /Batas Laju Trafik/ })).toHaveAttribute(
      'id',
      'panel-limits',
    );
    expect(screen.queryByRole('tabpanel', { name: /Batas Anggaran/ })).not.toBeInTheDocument();
  });
});

// PR-8 ronde 2 (Blacksmith P2): sesudah reset, refresh daftar
// tertunda — kartu lama masih tampil tetapi Setel Ulang Periode
// kedua wajib terkunci (tombol nonaktif + handler menolak), kalau
// tidak reset kedua menghapus belanja baru pasca-reset pertama.
describe('Budgets — kunci refresh sesudah reset (PR-8 ronde 2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListBudgets.mockResolvedValue({ items: MOCK_BUDGETS });
    mockListRateLimits.mockResolvedValue({ items: MOCK_LIMITS });
    mockListApiKeys.mockResolvedValue({ items: MOCK_API_KEYS });
    mockListModels.mockResolvedValue({ items: MOCK_MODELS });
    mockConfirmModal.mockResolvedValue(true);
    mockResetBudget.mockResolvedValue({ success: true });
  });

  it('respons daftar tertunda → tombol reset nonaktif, klik kedua tidak mereset lagi', async () => {
    renderBudgets(<Budgets />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Detail anggaran/ }))[0]);
    const tombolReset = await screen.findAllByRole('button', { name: 'Setel Ulang Periode' });
    expect(tombolReset[0]).not.toBeDisabled();

    // Refresh sesudah reset: daftar anggaran tertunda.
    let selesaikan!: (v: { items: Budget[] }) => void;
    mockListBudgets.mockImplementationOnce(
      () => new Promise<{ items: Budget[] }>((r) => { selesaikan = r; }),
    );
    fireEvent.click(tombolReset[0]);

    await waitFor(() => expect(mockResetBudget).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      screen.getAllByRole('button', { name: 'Setel Ulang Periode' })
        .forEach((b) => expect(b).toBeDisabled()),
    );

    // Klik kedua selama refresh tertunda: tidak ada konfirmasi
    // maupun reset kedua.
    fireEvent.click(screen.getAllByRole('button', { name: 'Setel Ulang Periode' })[0]);
    expect(mockConfirmModal).toHaveBeenCalledTimes(1);
    expect(mockResetBudget).toHaveBeenCalledTimes(1);

    // Refresh selesai → kunci lepas.
    selesaikan({ items: MOCK_BUDGETS });
    await waitFor(() =>
      screen.getAllByRole('button', { name: 'Setel Ulang Periode' })
        .forEach((b) => expect(b).not.toBeDisabled()),
    );
  });
});
