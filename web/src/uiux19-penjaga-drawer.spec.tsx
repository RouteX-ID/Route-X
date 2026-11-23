import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateEgressDrawer } from './components/egress/CreateEgressDrawer';
import { EditEgressDrawer } from './components/egress/EditEgressDrawer';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import { EditRuleDrawer } from './components/routing/EditRuleDrawer';
import { CreateBudgetDrawer } from './components/budgets/CreateBudgetDrawer';
import type { EgressPool, RoutingRule } from './types';

// Putaran Bersih UI/UX #19 — B-1053 (Lane 3 K-12): tidak ada
// penjaga perubahan belum tersimpan di drawer form mana pun —
// Esc/klik luar/Batal membuang edit panjang senyap. Spec ini
// mengunci penjaga bersama (usePenjagaPerubahan, pola konfirmasi
// confirmModal yang sudah ada di repo): menutup drawer yang KOTOR
// wajib memicu konfirmasi buang; menolaknya menjaga drawer tetap
// terbuka; drawer BERSIH menutup langsung tanpa konfirmasi.
// Drawer yang dicakup di berkas ini: CreateEgressDrawer,
// EditEgressDrawer, CreateRuleDrawer, EditRuleDrawer,
// CreateBudgetDrawer. (SettingsTab-di-drawer-Providers dan drawer
// Kelola Users dikunci di spec halamannya masing-masing.)
// Perpustakaan asli — FocusTrap NYATA (tanpa mock).
// MERAH di basis 21064052, HIJAU sesudah perbaikan.

const mockConfirm = vi.fn(async (_opsi: { title: string }) => false);

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: (o: unknown) => mockConfirm(o as { title: string }),
  }),
}));

vi.mock('./api/client', () => ({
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
    egress: {
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    },
    routing: {
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
    },
  },
}));

const POOL = {
  id: 'pool-1',
  name: 'Pool Lama',
  description: 'catatan',
  kind: 'socks5',
  enabled: true,
  weight: 100,
  region: 'auto',
  created_at: '2026-01-01T00:00:00Z',
} as unknown as EgressPool;

const RULE = {
  id: 'rule-1',
  name: 'Aturan Lama',
  description: '',
  priority: 100,
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  match_model_id: '',
  providers: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as RoutingRule;

beforeEach(() => {
  vi.clearAllMocks();
  mockConfirm.mockResolvedValue(false);
});

describe('B-1053 — CreateEgressDrawer', () => {
  it('form terisi lalu Batal: konfirmasi buang dipicu, drawer tidak ditutup saat ditolak', async () => {
    const onClose = vi.fn();
    render(<CreateEgressDrawer isOpen onClose={onClose} onSuccess={vi.fn()} />);
    fireEvent.change(document.getElementById('create-egress-name') as HTMLInputElement, {
      target: { value: 'pool-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(mockConfirm.mock.calls[0][0]).toMatchObject({
      title: expect.stringContaining('Buang Perubahan'),
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('form terisi lalu Batal & buang disetujui: drawer ditutup', async () => {
    mockConfirm.mockResolvedValue(true);
    const onClose = vi.fn();
    render(<CreateEgressDrawer isOpen onClose={onClose} onSuccess={vi.fn()} />);
    fireEvent.change(document.getElementById('create-egress-name') as HTMLInputElement, {
      target: { value: 'pool-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('form bersih: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(<CreateEgressDrawer isOpen onClose={onClose} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1053 — EditEgressDrawer', () => {
  it('nama diubah lalu Batal: konfirmasi buang dipicu, tidak ditutup saat ditolak', async () => {
    const onClose = vi.fn();
    render(<EditEgressDrawer pool={POOL} onClose={onClose} onSuccess={vi.fn()} />);
    fireEvent.change(document.getElementById('edit-egress-name') as HTMLInputElement, {
      target: { value: 'Pool Berubah' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('tanpa perubahan: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(<EditEgressDrawer pool={POOL} onClose={onClose} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1053 — CreateRuleDrawer', () => {
  it('nama diisi lalu Batal: konfirmasi buang dipicu, tidak ditutup saat ditolak', async () => {
    const onClose = vi.fn();
    render(
      <CreateRuleDrawer isOpen onClose={onClose} models={[]} providers={[]} onSuccess={vi.fn()} />,
    );
    fireEvent.change(document.getElementById('create-rule-nama') as HTMLInputElement, {
      target: { value: 'aturan-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('form bersih: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(
      <CreateRuleDrawer isOpen onClose={onClose} models={[]} providers={[]} onSuccess={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe('B-1053 — EditRuleDrawer', () => {
  it('nama diubah lalu Batal: konfirmasi buang dipicu, tidak ditutup saat ditolak', async () => {
    const onClose = vi.fn();
    render(
      <EditRuleDrawer
        isOpen
        onClose={onClose}
        rule={RULE}
        models={[]}
        providers={[]}
        onSuccess={vi.fn()}
      />,
    );
    fireEvent.change(document.getElementById('edit-rule-nama') as HTMLInputElement, {
      target: { value: 'Aturan Berubah' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('B-1053 — CreateBudgetDrawer', () => {
  it('nama diisi lalu Batal: konfirmasi buang dipicu, tidak ditutup saat ditolak', async () => {
    const onClose = vi.fn();
    render(
      <CreateBudgetDrawer
        isOpen
        onClose={onClose}
        onSubmit={vi.fn(async () => null)}
        apiKeys={[]}
        models={[]}
      />,
    );
    fireEvent.change(document.getElementById('budget-nama') as HTMLInputElement, {
      target: { value: 'Anggaran Baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('form bersih: Batal menutup langsung tanpa konfirmasi', () => {
    const onClose = vi.fn();
    render(
      <CreateBudgetDrawer
        isOpen
        onClose={onClose}
        onSubmit={vi.fn(async () => null)}
        apiKeys={[]}
        models={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});
