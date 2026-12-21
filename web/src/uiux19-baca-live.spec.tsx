import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import { RequestTableRow } from './components/requests/RequestTableRow';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import { KuotaSesiPanel } from './components/providers/KuotaSesiPanel';
import { CLIToolCard } from './components/cli/CLIToolCard';
import { QuickStartGuide } from './components/dashboard/QuickStartGuide';
import { SystemHealth } from './pages/SystemHealth';
import { Login } from './pages/Login';
import { UsersPage } from './pages/Users';
import { CloudProvisionDrawer } from './components/egress/CloudProvisionDrawer';
import { ToastProvider } from './context/ToastContext';
import type { RequestLog, KuotaSesi, CLITool, User } from './types';
import type { ToolConfig } from './components/cli/types';

// Putaran Bersih UI/UX #19 — MR-6 (B-1063, B-1064, B-1066, B-1067,
// B-1068). Spec pengunci merah-dulu: ditulis SEBELUM perbaikan dan
// dibuktikan MERAH di atas basis 21064052, lalu hijau sesudahnya.
// Pustaka asli (ToastProvider/Modal/Drawer/FocusTrap sungguhan);
// yang di-mock hanya lapisan API (api/client), konteks Auth Login,
// dan API clipboard peramban (writeText terkendali) — pola repo.
//  A. B-1063: truncasi model/provider (Requests + LiveRequestsFeed)
//     dan email Pengguna desktop wajib punya jalur baca penuh:
//     title nilai penuh pada elemen terpotong + nilai PENUH tampil
//     di permukaan detail (inspektor / drawer Kelola Pengguna).
//  B. B-1064: baris bucket kuota nonaktif & kartu CLI belum terpasang
//     tidak lagi diredam opacity utuh (angka kontras efektif dikunci
//     di kontras-token.spec.ts).
//  C. B-1066: sukses Uji Langsung Observability terumumkan role="status".
//  D. B-1067: salin QuickStartGuide (2 tombol) & Login bert-toast;
//     klaim "Tersalin!" QuickStartGuide menunggu hasil clipboard —
//     gagal salin = toast galat, TANPA klaim tersalin.
//  E. B-1068: langkah progres CloudProvisionDrawer terumumkan
//     role="status" selama pekerjaan berjalan (pola savingStep).

// ---------- mock lapisan API & auth ----------
const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();
const cacheMock = vi.fn();
const diagMock = vi.fn();
const jobsMock = vi.fn();
const healthMock = vi.fn();
const setupHintMock = vi.fn();
const usersListMock = vi.fn();
const usersGetMock = vi.fn();
const provisionCfMock = vi.fn();

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    ApiError: ApiErrorMock,
    api: {
      observability: {
        series: (...a: unknown[]) => seriesMock(...a),
        breakdown: (...a: unknown[]) => breakdownMock(...a),
        summary: (...a: unknown[]) => summaryMock(...a),
        health: () => healthMock(),
      },
      system: {
        cacheStats: () => cacheMock(),
        diagnostics: () => diagMock(),
        jobs: () => jobsMock(),
        triggerJob: vi.fn(),
        // Refaktor UI/UX Des 2026: Uji Latensi pindah ke halaman
        // Kesehatan Sistem — stub sumber halaman itu.
        overview: vi.fn(async () => null),
      },
      breakers: { list: vi.fn(async () => ({ items: [] })), reset: vi.fn() },
      providers: { listAll: vi.fn(async () => ({ items: [] })) },
      routing: { listAll: vi.fn(async () => ({ items: [] })) },
      models: { listAll: vi.fn(async () => ({ items: [] })) },
      auth: { setupHint: () => setupHintMock() },
      users: {
        list: () => usersListMock(),
        listAll: () => usersListMock(),
        get: (id: string) => usersGetMock(id),
        create: async () => ({}),
        update: async () => ({}),
        delete: async () => ({}),
        forceResetPassword: async () => ({}),
        revokeSessions: async () => ({ status: 'revoked', count: 0 }),
        unlock: async () => ({}),
      },
      egress: {
        provisionCloudflare: (...a: unknown[]) => provisionCfMock(...a),
        provisionDeno: vi.fn(),
      },
    },
  };
});

vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    login: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

// ---------- clipboard terkendali (API peramban, util asli tetap jalan) ----------
let writeTextMock: ReturnType<typeof vi.fn>;
const pasangClipboard = (impl: (teks: string) => Promise<void>) => {
  writeTextMock = vi.fn(impl);
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
  // Jalur fallback util clipboard (execCommand) dibuat deterministik:
  // gagal total, agar penolakan writeText benar-benar menjadi galat.
  document.execCommand = vi.fn(() => false);
};

const MODEL_PANJANG = 'model-dengan-nama-sangat-panjang-sekali-v2';
const PROVIDER_PANJANG = 'Provider Dengan Nama Sangat Panjang Sekali';
const EMAIL_PANJANG = 'pengguna.dengan.alamat.email.sangat.panjang@routex.internal';
const NAMA_PANJANG = 'Pengguna Dengan Nama Tampilan Sangat Panjang';

const REQUEST: RequestLog = {
  id: 'req-1',
  request_id: '3f8a1c2e-9b4d-4e7a-a5c1-0123456789ab',
  provider_id: 'prov-panjang',
  provider_name: PROVIDER_PANJANG,
  model_id: MODEL_PANJANG,
  requested_model: MODEL_PANJANG,
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 10,
  completion_tokens: 5,
  total_tokens: 15,
  cost_usd: '0.001',
  client_ip: '127.0.0.1',
  is_stream: false,
  created_at: '2026-11-13T08:00:00Z',
} as RequestLog;

describe('B-1063 — jalur baca penuh model/provider & email', () => {
  it('RequestCardMobile: model & provider terpotong membawa title nilai penuh', () => {
    render(<RequestCardMobile request={REQUEST} onInspect={vi.fn()} />);
    expect(screen.getByText(MODEL_PANJANG)).toHaveAttribute('title', MODEL_PANJANG);
    expect(screen.getByText(PROVIDER_PANJANG)).toHaveAttribute('title', PROVIDER_PANJANG);
  });

  it('RequestTableRow: provider terpotong membawa title nilai penuh', () => {
    render(
      <table>
        <tbody>
          <RequestTableRow request={REQUEST} onInspect={vi.fn()} />
        </tbody>
      </table>,
    );
    expect(screen.getByText(PROVIDER_PANJANG)).toHaveAttribute('title', PROVIDER_PANJANG);
  });

  it('LiveRequestsFeed: model terpotong membawa title nilai penuh', () => {
    render(<LiveRequestsFeed recentRequests={[REQUEST]} onNavigate={vi.fn()} />);
    expect(screen.getByText(MODEL_PANJANG)).toHaveAttribute('title', MODEL_PANJANG);
  });

  it('RequestInspectorModal: model & provider tampil PENUH sebagai baris detail', () => {
    render(
      <ToastProvider>
        <RequestInspectorModal isOpen onClose={vi.fn()} request={REQUEST} events={[]} payload={null} />
      </ToastProvider>,
    );
    expect(screen.getByText('Model')).toBeInTheDocument();
    expect(screen.getByText(MODEL_PANJANG)).toBeInTheDocument();
    expect(screen.getByText('Penyedia')).toBeInTheDocument();
    expect(screen.getByText(PROVIDER_PANJANG)).toBeInTheDocument();
  });

  it('Users: email/nama desktop ber-title penuh dan drawer Kelola merender email penuh', async () => {
    const pengguna = {
      id: 'user-1',
      email: EMAIL_PANJANG,
      display_name: NAMA_PANJANG,
      status: 'active',
      must_change_password: false,
      is_admin: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as unknown as User;
    usersListMock.mockResolvedValue({ items: [pengguna] });
    usersGetMock.mockResolvedValue({ roles: ['User'], permissions: [] });
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>,
    );
    // title nilai penuh pada elemen terpotong (desktop dan/atau kartu).
    await waitFor(() => {
      const bertitle = screen
        .getAllByText(EMAIL_PANJANG)
        .filter((el) => el.getAttribute('title') === EMAIL_PANJANG);
      expect(bertitle.length).toBeGreaterThanOrEqual(1);
    });
    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(EMAIL_PANJANG)).toBeInTheDocument();
  });
});

describe('B-1064 — tanpa redaman opacity utuh pada konten terbaca', () => {
  it('KuotaSesiPanel: baris bucket nonaktif tidak lagi ber-opacity utuh', () => {
    const data = {
      session_id: 'sess-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: new Date().toISOString(),
      dari_cache: false,
      groups: [
        {
          display_name: 'Grup Uji',
          buckets: [
            {
              bucket_id: 'b-nonaktif',
              display_name: 'Bucket Nonaktif Uji',
              window: '5h',
              remaining_fraction: null,
              reset_time: '',
              disabled: true,
            },
          ],
        },
      ],
    } as unknown as KuotaSesi;
    render(<KuotaSesiPanel data={data} />);
    const label = screen.getByText('Bucket Nonaktif Uji');
    const baris = label.closest('.space-y-1');
    expect(baris).not.toBeNull();
    expect(baris!.className).not.toMatch(/opacity-/);
    // Penanda non-warna keadaan nonaktif tetap ada.
    expect(screen.getByText('Nonaktif')).toBeInTheDocument();
  });

  it('CLIToolCard: kartu tool belum terpasang tidak lagi ber-opacity utuh', () => {
    const tool = {
      id: 'tool-belum',
      name: 'Tool Belum Terpasang',
      description: 'CLI uji belum terpasang',
      category: 'cli',
      installed: false,
      supported_modes: ['model_only'],
      active_mode: 'model_only',
      active_target: '',
      env_vars: {},
      env_var_api_key: '',
      export_snippet: '',
      gateway_supported: true,
    } as unknown as CLITool;
    const config: ToolConfig = { mode: 'model_only', target: '', apiKey: '' };
    const { container } = render(
      <CLIToolCard
        tool={tool}
        config={config}
        models={[]}
        rules={[]}
        dynamicComboOptions={[]}
        userApiKey=""
        publicBaseURL=""
        isApplying={false}
        successMsg={undefined}
        diag={undefined}
        copiedKey={null}
        onModeChange={vi.fn()}
        onTargetChange={vi.fn()}
        onApiKeyChange={vi.fn()}
        onApply={vi.fn()}
        onTestConnection={vi.fn()}
        onCopy={vi.fn()}
      />,
    );
    const kartu = container.firstElementChild as HTMLElement;
    expect(kartu.className).not.toMatch(/opacity-/);
    expect(screen.getByText('Tool Belum Terpasang')).toBeInTheDocument();
  });
});

describe('B-1066 — Uji Langsung Observability mengumumkan sukses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seriesMock.mockResolvedValue({
      points: [{ timestamp: '2026-11-13T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }],
    });
    breakdownMock.mockResolvedValue({ items: [] });
    summaryMock.mockResolvedValue({
      total_requests: 10,
      error_requests: 0,
      error_rate: 0,
      total_tokens: 100,
      total_cost_usd: 0.1,
    });
    cacheMock.mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
    diagMock.mockResolvedValue({
      version: 'v-test',
      num_goroutine: 42,
      db_pool: { max_conns: 10, acquired_conns: 2 },
    });
    jobsMock.mockResolvedValue({ items: [] });
    healthMock.mockResolvedValue({ providers: [] });
  });

  it('sukses uji langsung tampil sebagai role="status" berisi latensi', async () => {
    // Refaktor UI/UX Des 2026: tombol Uji Latensi kini di kepala halaman
    // Kesehatan Sistem (tidak lagi di Observabilitas).
    render(
      <ToastProvider>
        <SystemHealth onNavigate={vi.fn()} />
      </ToastProvider>,
    );
    const tombol = await screen.findByRole('button', { name: /uji latensi gateway/i });
    await waitFor(() => expect(tombol).not.toBeDisabled());
    fireEvent.click(tombol);
    // role="status" tidak mengambil nama aksesibel dari konten
    // (nameFrom: author), jadi yang dicocokkan adalah TEKS di antara
    // elemen-elemen status yang terender.
    await waitFor(() => {
      const ada = screen
        .queryAllByRole('status')
        .some((el) => /Uji latensi berhasil: latensi \d+ ms/.test(el.textContent || ''));
      expect(ada).toBe(true);
    });
  });
});

describe('B-1067 — umpan-balik salin bert-toast & klaim jujur', () => {
  afterEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (window.navigator as any).clipboard;
  });

  it('QuickStartGuide salin kode: klaim "Tersalin!" menunggu clipboard, lalu toast sukses', async () => {
    let selesaikan!: () => void;
    pasangClipboard(
      () =>
        new Promise<void>((resolve) => {
          selesaikan = resolve;
        }),
    );
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Salin Kode/ }));
    // Promise clipboard BELUM selesai: tidak boleh ada klaim tersalin.
    expect(screen.queryByText('Tersalin!')).not.toBeInTheDocument();
    await act(async () => {
      selesaikan();
    });
    expect(await screen.findByText('Tersalin!')).toBeInTheDocument();
    expect(await screen.findByText(/disalin\./)).toBeInTheDocument();
  });

  it('QuickStartGuide salin kode GAGAL: toast galat dan TANPA klaim tersalin', async () => {
    pasangClipboard(() => Promise.reject(new Error('clipboard ditolak')));
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Salin Kode/ }));
    expect(await screen.findByText(/Gagal menyalin/)).toBeInTheDocument();
    expect(screen.queryByText('Tersalin!')).not.toBeInTheDocument();
  });

  it('QuickStartGuide salin resep: sukses bert-toast', async () => {
    pasangClipboard(() => Promise.resolve());
    render(
      <ToastProvider>
        <QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Asisten Kode/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Salin Cuplikan/ }));
    expect(await screen.findByText(/disalin\./)).toBeInTheDocument();
    expect(await screen.findByText('Tersalin!')).toBeInTheDocument();
  });

  it('Login salin email admin: sukses bert-toast', async () => {
    pasangClipboard(() => Promise.resolve());
    setupHintMock.mockResolvedValue({
      has_default_admin: true,
      default_email: 'admin@routex.local',
    });
    render(
      <ToastProvider>
        <Login />
      </ToastProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Salin dan isi email otomatis' }));
    expect(await screen.findByText(/disalin\./)).toBeInTheDocument();
  });

  it('Login salin email GAGAL: toast galat, tanpa klaim tersalin', async () => {
    pasangClipboard(() => Promise.reject(new Error('clipboard ditolak')));
    setupHintMock.mockResolvedValue({
      has_default_admin: true,
      default_email: 'admin@routex.local',
    });
    render(
      <ToastProvider>
        <Login />
      </ToastProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Salin dan isi email otomatis' }));
    expect(await screen.findByText(/Gagal menyalin/)).toBeInTheDocument();
    expect(screen.queryByText('Tersalin')).not.toBeInTheDocument();
  });
});

describe('B-1068 — progres CloudProvisionDrawer ber-live region', () => {
  it('selama provisioning berjalan, langkah tampil sebagai role="status"', async () => {
    let selesaikan!: (v: unknown) => void;
    provisionCfMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          selesaikan = resolve;
        }),
    );
    render(
      <ToastProvider>
        <CloudProvisionDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />
      </ToastProvider>,
    );
    fireEvent.change(document.getElementById('cf-account-id')!, { target: { value: 'akun-123' } });
    fireEvent.change(document.getElementById('cf-api-token')!, { target: { value: 'token-123' } });
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    // Sama seperti B-1066: teks langkah dicocokkan di antara elemen
    // role="status" yang terender (nama aksesibel status bukan dari
    // konten).
    await waitFor(() => {
      const ada = screen
        .queryAllByRole('status')
        .some((el) => /Mendaftarkan AI Gateway di Cloudflare Edge/.test(el.textContent || ''));
      expect(ada).toBe(true);
    });
    await act(async () => {
      selesaikan({ target_url: 'https://gw.example.com', pool: { name: 'Pool Uji' }, already_exist: false });
    });
    expect(await screen.findByText(/Berhasil Dikonfigurasi/)).toBeInTheDocument();
  });
});
