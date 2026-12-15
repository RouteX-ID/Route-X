import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuditLogs } from './pages/AuditLogs';
import { Requests } from './pages/Requests';
import { Providers } from './pages/Providers';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from './context/ToastContext';
import type { AuditLogEntry, RequestLog, Provider } from './types';

// Spec pengunci B-1631 (arahan Arpay 22 Nov 2026): hasil Log Audit
// DAN hasil Permintaan dibungkus SATU box samar (bg-bg-surface-1/40
// + border-border/60, pola era panel B-1614/B-1623) yang mencakup
// KESELURUHAN daftar hasil — tabel desktop + daftar ponsel + baris
// muat-lebih — BUKAN box per entri/per permintaan.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('./utils/clipboard', () => ({
  copyTextToClipboard: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./context/ToastContext', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

const ENTRI_1: AuditLogEntry = {
  id: 42,
  occurred_at: '2026-11-04T01:15:00Z',
  actor_user_id: '0d6f2f3a-1111-4222-8333-444455556666',
  actor_email: 'admin@routex.local',
  actor_role: 'Admin',
  action: 'provider.create',
  resource_type: 'provider',
  resource_id: 'prov-1',
  ip: '127.0.0.1',
  user_agent: 'Mozilla/5.0',
  request_id: 'req-abc',
  metadata: { name: 'openai-main' },
};

const ENTRI_2: AuditLogEntry = {
  ...ENTRI_1,
  id: 43,
  action: 'auth.login',
  resource_type: 'session',
  resource_id: 'sess-2',
  ip: '127.0.0.2',
  request_id: 'req-def',
};

const mockAuditLogs = vi.fn(async () => ({
  items: [ENTRI_1, ENTRI_2] as AuditLogEntry[],
  next_cursor: undefined as string | undefined,
}));

const MOCK_REQUEST_1: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
} as RequestLog;

const MOCK_REQUEST_2: RequestLog = {
  ...MOCK_REQUEST_1,
  id: 'req-2',
  request_id: 'req-uuid-2',
  model_id: 'claude-opus-4-5',
  requested_model: 'claude-opus-4-5',
  client_ip: '192.168.1.11',
} as RequestLog;

const mockRequestsList = vi.fn(async () => ({
  items: [MOCK_REQUEST_1, MOCK_REQUEST_2] as RequestLog[],
  next_cursor: 'kursor-berikutnya' as string | undefined,
}));

const buatProvider = (id: string, nama: string): Provider =>
  ({
    id,
    name: nama,
    display_name: nama,
    kind: 'openai',
    base_url: 'https://api.example.com/v1',
    enabled: true,
    priority: 100,
    weight: 100,
    timeout_ms: 30000,
    max_retries: 2,
    consecutive_failures: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }) as Provider;

const mockProvidersListAll = vi.fn(async () => ({
  items: [buatProvider('prov-a', 'Provider Alpha'), buatProvider('prov-b', 'Provider Beta')],
}));

vi.mock('./api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client.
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
    system: {
      auditLogs: () => mockAuditLogs(),
    },
    requests: {
      list: () => mockRequestsList(),
      get: vi.fn(),
      events: vi.fn(async () => ({ items: [] })),
      payload: vi.fn(async () => ({})),
    },
    providers: {
      list: vi.fn(async () => ({
        items: [{ id: 'openai-main', name: 'OpenAI Production' }],
      })),
      listAll: () => mockProvidersListAll(),
      listOAuthSessions: vi.fn(async () => ({ items: [] })),
      models: vi.fn(async () => ({ items: [] })),
    },
    egress: { list: vi.fn(async () => ({ items: [] })) },
    credentials: { list: vi.fn(async () => ({ items: [] })) },
  },
}));

const KELAS_PANEL = 'bg-bg-surface-1/40';

describe('B-1631 — satu box samar untuk keseluruhan hasil Log Audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuditLogs.mockResolvedValue({ items: [ENTRI_1, ENTRI_2], next_cursor: undefined });
  });

  it('tabel desktop berada di dalam panel samar ber-border + rounded', async () => {
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    const tabel = await screen.findByTestId('tabel-log-audit');
    const panel = tabel.closest(`.${CSS.escape(KELAS_PANEL)}`);
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('class')).toContain('border-border/60');
    expect(panel?.getAttribute('class')).toContain('rounded-xl');
    // B-1633: padding mobile panel = p-3 (desktop sm:p-5 tetap).
    expect(panel?.getAttribute('class')).toContain('p-3');
    expect(panel?.getAttribute('class')).toContain('sm:p-5');
  });

  it('panel yang sama mencakup daftar ponsel, dan TIDAK ada panel per entri', async () => {
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    const tabel = await screen.findByTestId('tabel-log-audit');
    const panel = tabel.closest(`.${CSS.escape(KELAS_PANEL)}`);
    expect(panel).not.toBeNull();
    // Entri ponsel ("IP <ip>" hanya dirender daftar mobile) ikut di
    // dalam panel yang sama.
    const entriPonsel = screen.getByText('IP 127.0.0.2');
    expect(panel?.contains(entriPonsel)).toBe(true);
    // Tidak ada keturunan panel yang ikut berpanel (bukan per entri):
    // nol elemen di dalam panel membawa kelas panel itu lagi.
    expect(panel?.querySelectorAll(`.${CSS.escape(KELAS_PANEL)}`)).toHaveLength(0);
    // Kedua entri tampil di dalam panel.
    expect(panel?.contains(screen.getAllByText('provider.create')[0])).toBe(true);
  });
});

// ================= Hasil Permintaan — satu box keseluruhan =================

describe('B-1631 — satu box samar untuk keseluruhan hasil Permintaan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequestsList.mockResolvedValue({
      items: [MOCK_REQUEST_1, MOCK_REQUEST_2],
      next_cursor: 'kursor-berikutnya',
    });
  });

  it('baris tabel + daftar ponsel + tombol Muat Lebih Banyak berada dalam SATU panel', async () => {
    render(<Requests />);
    const baris = await screen.findByTestId('request-row-req-uuid-1');
    const panel = baris.closest(`.${CSS.escape(KELAS_PANEL)}`);
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('class')).toContain('border-border/60');
    expect(panel?.getAttribute('class')).toContain('rounded-xl');
    // Daftar ponsel (wadah sm:hidden) berada di panel yang sama.
    const daftarPonsel = panel?.querySelector('.sm\\:hidden');
    expect(daftarPonsel).not.toBeNull();
    // Baris kedua ikut di dalam panel.
    expect(panel?.contains(screen.getByTestId('request-row-req-uuid-2'))).toBe(true);
    // Tombol Muat Lebih Banyak (kursor ada) ikut tercakup panel.
    const tombol = screen.getByRole('button', { name: /Muat Lebih Banyak/ });
    expect(panel?.contains(tombol)).toBe(true);
    // Tidak ada panel bersarang per item.
    expect(panel?.querySelectorAll(`.${CSS.escape(KELAS_PANEL)}`)).toHaveLength(0);
  });
});

// ================= Daftar Penyedia — box samar PER provider =================

describe('B-1631 — box samar per provider pada daftar Penyedia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProvidersListAll.mockResolvedValue({
      items: [buatProvider('prov-a', 'Provider Alpha'), buatProvider('prov-b', 'Provider Beta')],
    });
  });

  it('setiap kartu provider membawa panelnya sendiri, bukan satu panel bersama', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    const kartuA = await screen.findByTestId('provider-card-Provider Alpha');
    const kartuB = await screen.findByTestId('provider-card-Provider Beta');
    for (const kartu of [kartuA, kartuB]) {
      expect(kartu.getAttribute('class')).toContain(KELAS_PANEL);
      expect(kartu.getAttribute('class')).toContain('border-border/60');
      expect(kartu.getAttribute('class')).toContain('rounded-xl');
      // B-1633: padding mobile p-3, desktop sm:p-5.
      expect(kartu.getAttribute('class')).toContain('p-3');
      expect(kartu.getAttribute('class')).toContain('sm:p-5');
    }
    // Dua panel terpisah: tidak saling memuat, dan wadah daftarnya
    // sendiri BUKAN panel bersama.
    expect(kartuA.contains(kartuB)).toBe(false);
    expect(kartuB.contains(kartuA)).toBe(false);
    expect(kartuA.parentElement?.getAttribute('class') ?? '').not.toContain(KELAS_PANEL);
  });
});
