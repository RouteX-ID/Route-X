import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuditLogs } from './pages/AuditLogs';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import { CLIFilterToolbar } from './components/cli/CLIFilterToolbar';
import { ToastProvider } from './context/ToastContext';
import type { AuditLogEntry } from './types';

// Spec pengunci B-1632 + B-1633 (arahan Arpay 22 Nov 2026):
// skala mobile diperkecil — (1) input pencarian/filter membawa
// kelas opt-in `input-ringkas` yang mengecualikannya dari aturan
// anti-zoom 16px index.css (fon kembali ke rancangan text-xs di
// ponsel); (2) tombol Segarkan Log Audit min-h 36px di mobile
// (bukan 44px); (3) input filter Log Audit ber-padding mobile
// py-1.5. Input isian formulir TIDAK membawa kelas ini (anti-zoom
// tetap berlaku di sana — korpus placeholder W10/W11).

vi.mock('./context/ToastContext', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

const ENTRI: AuditLogEntry = {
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

const mockAuditLogs = vi.fn(async () => ({
  items: [ENTRI] as AuditLogEntry[],
  next_cursor: undefined as string | undefined,
}));

vi.mock('./api/client', () => ({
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
  },
}));

describe('B-1632 — skala ringkas filter Log Audit di mobile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuditLogs.mockResolvedValue({ items: [ENTRI], next_cursor: undefined });
  });

  it('ketiga input filter membawa input-ringkas + padding mobile py-1.5', async () => {
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    await screen.findByText('provider.create');
    for (const placeholder of ['Contoh: provider.create', 'Contoh: provider', 'UUID pengguna']) {
      const input = screen.getByPlaceholderText(placeholder);
      expect(input.getAttribute('class')).toContain('input-ringkas');
      expect(input.getAttribute('class')).toContain('py-1.5');
      expect(input.getAttribute('class')).toContain('sm:py-2');
    }
  });

  it('tombol Segarkan ber-min-h 36px di mobile', async () => {
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    const tombol = await screen.findByRole('button', { name: /Segarkan/ });
    expect(tombol.getAttribute('class')).toContain('min-h-[36px]');
  });
});

describe('B-1633 — input-ringkas pada bilah pencarian/filter daftar lain', () => {
  it('pencarian Permintaan membawa input-ringkas', () => {
    render(
      <RequestFilterBar
        activeTab="all"
        onTabChange={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
      />,
    );
    const input = screen.getByPlaceholderText('Cari permintaan…');
    expect(input.getAttribute('class')).toContain('input-ringkas');
  });

  it('pencarian Integrasi CLI membawa input-ringkas', () => {
    render(
      <CLIFilterToolbar
        mainTab="all"
        setMainTab={vi.fn()}
        installedCount={0}
        totalCount={11}
        searchQuery=""
        setSearchQuery={vi.fn()}
        selectedCategory="semua"
        setSelectedCategory={vi.fn()}
        categories={[]}
      />,
    );
    const input = screen.getByLabelText('Cari alat CLI');
    expect(input.getAttribute('class')).toContain('input-ringkas');
  });
});
