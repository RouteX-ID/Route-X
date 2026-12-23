// Spec pengunci B-1090 (Putaran Bersih UI/UX #21) — keluarga
// reset/toggle confirm-gated tanpa pending: Budgets.handleResetBudget,
// RoutingRules.handleResetBreaker, Users.handleStatus.
// (Refaktor UI/UX Des 2026: reset breaker pindah ke Kesehatan Sistem;
// B1090-C/D kini mengunci ketiadaannya di Perutean.)
//
// Pola kanonis B-1050/B-1072: (lapis 1) REF sinkron per target SEBELUM
// confirmModal; (lapis 2) state pending yang menonaktifkan tombol target
// selama aksi menggantung.
//
// Koreksi penting atas klaim F-01 Perbaikan #20: lubang nyata adalah
// jalur SEQUENSIAL pasca-konfirmasi (tombol tidak nonaktif selagi aksi
// pertama menggantung → konfirmasi kedua menerbitkan panggilan kedua),
// BUKAN batch — dedup confirmModal sudah menahan dua klik dalam satu
// batch (probe Lane 3 A/C/E = 1x). Karena itu spec ini WAJIB membuktikan
// dengan probe SEQUENSIAL (klik -> konfirmasi -> klik lagi selagi
// menggantung -> tetap 1 panggilan), bukan hanya probe batch; probe batch
// dipertahankan sebagai penjaga perilaku yang sudah benar. Temuan
// metode M-01: guard berbasis STATE berpotensi hijau-palsu untuk lapis 1
// (dua dispatch satu batch lolos guard state) — lapis 1 di sini REF.
//
// Pustaka ASLI: ToastProvider + focus-trap-react nyata (tanpa mock);
// yang dimock hanya ./api/client sebagai batas jaringan, seperti spec halaman.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Budgets } from './pages/Budgets';
import { RoutingRules } from './pages/RoutingRules';
import { UsersPage } from './pages/Users';
import { ToastProvider } from './context/ToastContext';
import type { Budget, RateLimit, APIKey, Model, Provider, RoutingRule, User } from './types';

const tangguh = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const BUDGET: Budget = {
  id: 'b-1', name: 'Budget Uji', scope: 'global', scope_id: undefined, period: 'monthly',
  max_spend_usd: '100.00', spent_usd: '25.00', alert_threshold: 80, action: 'block',
  period_start: '2026-09-01T00:00:00Z', period_end: '2026-10-01T00:00:00Z',
  enabled: true, created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
};
const LIMIT: RateLimit = {
  id: 'rl-1', scope: 'api_key', scope_id: 'key-1', requests_per_minute: 60,
  tokens_per_minute: 100000, requests_per_second: 10, enabled: true,
  created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
};
const KEY: APIKey = {
  id: 'key-1', name: 'Kunci Uji', masked_key: 'rx-***', scopes: ['read'],
  allowed_models: [], allowed_providers: [], enabled: true,
  created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
};
const MODEL: Model = {
  id: 'm-1', model_id: 'gpt-4o', display_name: 'GPT-4o', capabilities: ['chat'],
  enabled: true, routing_priority: 1, created_at: '', updated_at: '',
};
const PROVIDER_A: Provider = {
  id: 'prov-a', name: 'Provider A', display_name: 'Provider A', kind: 'openai',
  base_url: 'https://a.test', enabled: true, priority: 1, weight: 1,
  timeout_ms: 10000, max_retries: 2, consecutive_failures: 0, created_at: '', updated_at: '',
};
const USER_AKTIF: User = {
  id: 'u-1', email: 'uji@contoh.id', display_name: 'Uji', status: 'active',
  must_change_password: false, is_admin: false,
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
};
const BREAKER_OPEN = { provider_id: 'prov-a', model: 'gpt-5', state: 'open' as const, failure_count: 7 };

const mockResetBudget = vi.fn();
const mockDeleteBudget = vi.fn();
const mockBreakerReset = vi.fn();
const mockUsersUpdate = vi.fn();
const mockUsersList = vi.fn();

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      budgets: {
        listAll: vi.fn(async () => ({ items: [BUDGET] })),
        create: vi.fn(async () => ({ id: 'b-baru' })),
        reset: (id: string) => mockResetBudget(id),
        toggle: vi.fn(async () => ({})),
        delete: (id: string) => mockDeleteBudget(id),
      },
      rateLimits: {
        list: vi.fn(async () => ({ items: [LIMIT] })),
        create: vi.fn(async () => ({ id: 'rl-baru' })),
        delete: vi.fn(async () => undefined),
      },
      apiKeys: { list: vi.fn(async () => ({ items: [KEY] })), listAll: vi.fn(async () => ({ items: [KEY] })) },
      models: { list: vi.fn(async () => ({ items: [MODEL] })), listAll: vi.fn(async () => ({ items: [MODEL] })) },
      routing: {
        list: vi.fn(async () => ({ items: [] as RoutingRule[] })),
        listAll: vi.fn(async () => ({ items: [] as RoutingRule[] })),
        create: vi.fn(async () => ({ id: 'r-baru' })),
        update: vi.fn(async () => ({})),
        delete: vi.fn(async () => undefined),
        toggle: vi.fn(async () => ({})),
        setProviders: vi.fn(async () => ({})),
      },
      providers: { list: vi.fn(async () => ({ items: [PROVIDER_A] })), listAll: vi.fn(async () => ({ items: [PROVIDER_A] })) },
      breakers: {
        list: vi.fn(async () => ({ items: [BREAKER_OPEN] })),
        reset: (...args: unknown[]) => mockBreakerReset(...args),
      },
      users: {
        list: () => mockUsersList(),
        listAll: () => mockUsersList(),
        get: vi.fn(async () => ({ roles: [], permissions: [] })),
        create: vi.fn(async () => ({})),
        update: (...args: unknown[]) => mockUsersUpdate(...args),
        delete: vi.fn(async () => ({})),
        forceResetPassword: vi.fn(async () => ({})),
        revokeSessions: vi.fn(async () => ({ status: 'revoked', count: 0 })),
        unlock: vi.fn(async () => ({})),
      },
    },
  };
});

const bungkus = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );

// Klik tombol konfirmasi yang sedang tampil di modal ToastContext.
const klikKonfirmasi = async (pola: RegExp) => {
  const btn = await screen.findByRole('button', { name: pola });
  fireEvent.click(btn);
};

// Beri satu tick agar handler sinkron (ref) + render ulang (state
// pending) sempat jalan sebelum asersi lapis 2 dibaca.
const satuTick = () => new Promise((r) => setTimeout(r, 50));

describe('UI/UX #21 — pengunci B-1090 (reset/toggle confirm-gated berpending)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsersList.mockResolvedValue({ items: [USER_AKTIF] });
  });

  it('B1090-A Budgets.reset: dua klik DALAM SATU act -> reset 1x (dedup confirm dipertahankan)', async () => {
    const d = tangguh<unknown>();
    mockResetBudget.mockImplementation(() => d.promise);
    bungkus(<Budgets />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Detail anggaran/ }))[0]);
    const tombol = await screen.findByRole('button', { name: /Setel Ulang Periode/ });
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    await klikKonfirmasi(/Ya, Setel Ulang/);
    await waitFor(() => expect(mockResetBudget).toHaveBeenCalledTimes(1));
    d.resolve({});
  });

  it('B1090-B Budgets.reset SEQUENSIAL: klik -> konfirmasi -> klik lagi selagi reset menggantung -> tetap 1x, tombol nonaktif', async () => {
    const d = tangguh<unknown>();
    mockResetBudget.mockImplementation(() => d.promise);
    bungkus(<Budgets />);
    fireEvent.click((await screen.findAllByRole('button', { name: /^Detail anggaran/ }))[0]);
    const tombol = await screen.findByRole('button', { name: /Setel Ulang Periode/ });
    fireEvent.click(tombol);
    await klikKonfirmasi(/Ya, Setel Ulang/);
    await waitFor(() => expect(mockResetBudget).toHaveBeenCalledTimes(1));
    // Lapis 2: tombol Setel Ulang kartu itu nonaktif selagi reset berjalan.
    expect(tombol.hasAttribute('disabled')).toBe(true);
    fireEvent.click(tombol);
    await satuTick();
    // Lapis 1: klik kedua tidak membuka konfirmasi tandingan.
    expect(screen.queryByRole('button', { name: /Ya, Setel Ulang/ })).not.toBeInTheDocument();
    expect(mockResetBudget).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  // B1090-C/D dulu mengunci penjaga reset breaker di halaman Perutean.
  // Refaktor UI/UX Des 2026: panel pemutus sirkuit + handleResetBreaker
  // pindah ke Kesehatan Sistem (WP1 mengunci B-1090 di sana). Di sini
  // dikunci bahwa Perutean tidak lagi punya jalur reset sama sekali —
  // breaker open di server tidak memunculkan tombol maupun konfirmasi.
  it('B1090-C RoutingRules: breaker open di server -> tidak ada tombol Pulihkan, reset tak pernah terpanggil', async () => {
    bungkus(<RoutingRules />);
    await screen.findByText('Belum Ada Aturan Perutean Aktif');
    expect(screen.queryByRole('button', { name: /Pulihkan sirkuit untuk penyedia/i })).not.toBeInTheDocument();
    expect(mockBreakerReset).not.toHaveBeenCalled();
  });

  it('B1090-D RoutingRules: tanpa konfirmasi "Setel Ulang Pemutus Sirkuit" — jalur reset pindah ke Kesehatan Sistem', async () => {
    bungkus(<RoutingRules />);
    await screen.findByText('Belum Ada Aturan Perutean Aktif');
    await satuTick();
    expect(screen.queryByRole('button', { name: /Ya, Setel Ulang Pemutus Sirkuit/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Pemutus sirkuit ada di Kesehatan Sistem/ })).toHaveAttribute(
      'href',
      '#/system/health',
    );
    expect(mockBreakerReset).toHaveBeenCalledTimes(0);
  });

  // Tahap 5 Sistem: ubah status tinggal di drawer Kelola, bukan di baris.
  const bukaTombolNonaktifkan = async () => {
    fireEvent.click((await screen.findAllByRole('button', { name: 'Kelola' }))[0]);
    return screen.findByRole('button', { name: /^Nonaktifkan$/ });
  };

  it('B1090-E Users.status: dua klik DALAM SATU act -> update 1x', async () => {
    const d = tangguh<unknown>();
    mockUsersUpdate.mockImplementation(() => d.promise);
    bungkus(<UsersPage />);
    const tombol = await bukaTombolNonaktifkan();
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    await klikKonfirmasi(/Ya, Nonaktifkan/);
    await waitFor(() => expect(mockUsersUpdate).toHaveBeenCalledTimes(1));
    d.resolve({});
  });

  it('B1090-F Users.status SEQUENSIAL: klik -> konfirmasi -> klik lagi selagi update menggantung -> tetap 1x, tombol nonaktif', async () => {
    const d = tangguh<unknown>();
    mockUsersUpdate.mockImplementation(() => d.promise);
    bungkus(<UsersPage />);
    const tombol = await bukaTombolNonaktifkan();
    fireEvent.click(tombol);
    await klikKonfirmasi(/Ya, Nonaktifkan/);
    await waitFor(() => expect(mockUsersUpdate).toHaveBeenCalledTimes(1));
    // Lapis 2: tombolnya nonaktif selama PUT menggantung.
    const semua = await screen.findAllByRole('button', { name: /^Nonaktifkan$/ });
    for (const t of semua) expect(t.hasAttribute('disabled')).toBe(true);
    fireEvent.click(tombol);
    await satuTick();
    expect(screen.queryByRole('button', { name: /Ya, Nonaktifkan/ })).not.toBeInTheDocument();
    expect(mockUsersUpdate).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('B1090-G Users.status: toast sukses memakai label Indonesia, bukan nilai mentah', async () => {
    const d = tangguh<unknown>();
    mockUsersUpdate.mockImplementation(() => d.promise);
    bungkus(<UsersPage />);
    const tombol = await bukaTombolNonaktifkan();
    fireEvent.click(tombol);
    await klikKonfirmasi(/Ya, Nonaktifkan/);
    await waitFor(() => expect(mockUsersUpdate).toHaveBeenCalledTimes(1));
    d.resolve({});
    // Toast sukses: "Status uji@contoh.id menjadi Nonaktif." — bukan 'disabled'.
    await screen.findByText(/menjadi Nonaktif/);
    expect(screen.queryByText(/menjadi disabled/)).not.toBeInTheDocument();
  });

  it('KONTROL B-1072 Budgets.delete SEQUENSIAL: klik -> konfirmasi -> klik lagi selagi DELETE menggantung -> delete tetap 1x', async () => {
    const d = tangguh<unknown>();
    mockDeleteBudget.mockImplementation(() => d.promise);
    bungkus(<Budgets />);
    // Tahap 4: Hapus hidup di drawer Detail anggaran.
    fireEvent.click((await screen.findAllByRole('button', { name: /^Detail anggaran/ }))[0]);
    const tombol = await screen.findByRole('button', { name: /Hapus anggaran/i });
    fireEvent.click(tombol);
    await klikKonfirmasi(/Ya, Hapus Anggaran/);
    await waitFor(() => expect(mockDeleteBudget).toHaveBeenCalledTimes(1));
    // Lapis 2: tombol hapus kartu ini nonaktif selagi DELETE berjalan.
    expect(tombol.hasAttribute('disabled')).toBe(true);
    d.resolve({});
  });
});
