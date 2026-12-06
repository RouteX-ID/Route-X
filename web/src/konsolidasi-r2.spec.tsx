/**
 * konsolidasi-r2.spec.tsx — spesifikasi pengunci ronde 2 PR #61
 * (temuan Neon ronde 1 + Codex, 6 Des 2026).
 *
 * Yang dikunci:
 *  - Redirect rute lama #/access/api-keys & #/api-keys mendarat di
 *    #/client DENGAN mengganti entri riwayat (bukan menambah).
 *  - Drawer cakupan TIDAK bisa menyimpan selagi katalog model masih
 *    memuat (regresi kritis B-445/FE-08): Simpan Hak Akses nonaktif.
 *  - Muat awal gagal (loadError) tidak memunculkan kartu "Tidak ada
 *    kunci API yang cocok" dan tidak menampilkan daftar basi.
 *  - Banner gagal anggaran tidak ganda: hanya banner B-558/B-572,
 *    banner generik menyembunyikan label 'anggaran'.
 *  - Baris Pemakaian 24 Jam hanya sesudah breakdown BERHASIL —
 *    sebelum itu kartu tidak mengklaim "Belum ada pemakaian".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from './App';
import { Client } from './pages/Client';
import { api } from './api/client';
import type { APIKey, CLITool, Model } from './types';

const KUNCI_AKTIF: APIKey = {
  id: 'k-aktif',
  name: 'Laptop Aktif',
  masked_key: 'sk_test_••••0000',
  prefix: 'sk_test_',
  last4: '0000',
  status: 'active',
  enabled: true,
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  ip_allowlist: [],
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
} as APIKey;

const MODEL_UJI: Model = {
  id: 'm-1',
  model_id: 'model-uji',
  display_name: 'Model Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
} as Model;

const TOOL_UJI: CLITool = {
  id: 'claude',
  name: 'Claude Code',
  description: 'Tool uji.',
  category: 'Coding Agent',
  installed: false,
  supported_modes: ['model_only'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' },
  env_var_api_key: 'ANTHROPIC_API_KEY',
  export_snippet: '',
  gateway_supported: true,
} as CLITool;

const confirmModalMock = vi.fn(async () => true);
const toastMock = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    principal: {
      user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'Admin Uji' },
      roles: ['Administrator'],
    },
    user: {
      id: 'usr-1',
      email: 'admin@routex.local',
      display_name: 'Admin Uji',
      must_change_password: false,
    },
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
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
    budgets: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
    cli: {
      detected: vi.fn(async () => ({ tools: [TOOL_UJI] })),
      exportScript: vi.fn(async () => ({ content: '# skrip uji' })),
    },
    models: { listAll: vi.fn(async () => ({ items: [MODEL_UJI] })) },
    users: { listAll: vi.fn(async () => ({ items: [] })) },
    providers: { listAll: vi.fn(async () => ({ items: [] })) },
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
    apiKeys: {
      listAll: vi.fn(async () => ({ items: [KUNCI_AKTIF] })),
      create: vi.fn(async () => ({ key: KUNCI_AKTIF, masked: 'sk_test_••••9999', raw_key: 'sk_test_RAWBARU123' })),
      update: vi.fn(async () => KUNCI_AKTIF),
      remove: vi.fn(async () => ({ status: 'ok' })),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => KUNCI_AKTIF),
      toggle: vi.fn(async () => ({})),
      rotate: vi.fn(async () => ({ key: KUNCI_AKTIF, masked: 'sk_test_••••0000', raw_key: 'sk_test_RAWPUTAR456' })),
    },
  },
}));

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({ toast: toastMock, confirmModal: confirmModalMock }),
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('Ronde 2 PR #61: redirect rute lama mengganti entri riwayat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    window.history.replaceState(null, '', '#/access/api-keys');
  });

  it('#/access/api-keys mendarat di #/client tanpa menambah entri riwayat', async () => {
    const gantiSpy = vi.spyOn(window.history, 'replaceState');
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Client', level: 1 })).toBeInTheDocument(),
    );
    expect(window.location.hash).toBe('#/client');
    // EfekRedirect memakai navigate ganti-entri (replaceState),
    // bukan penulisan hash yang menambah entri.
    expect(gantiSpy).toHaveBeenCalledWith(null, '', '#/client');
    gantiSpy.mockRestore();
  });

  it('#/api-keys mendarat di #/client', async () => {
    window.history.replaceState(null, '', '#/api-keys');
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Client', level: 1 })).toBeInTheDocument(),
    );
    expect(window.location.hash).toBe('#/client');
  });
});


// mockRejectedValue/mockReturnValue satu tes bertahan ke tes berikut
// (clearAllMocks hanya membersihkan riwayat panggilan) — pulihkan
// keadaan sehat di awal tiap tes Client.
const pulihkanMockSehat = () => {
  vi.mocked(api.apiKeys.listAll).mockResolvedValue({ items: [KUNCI_AKTIF] });
  vi.mocked(api.budgets.listAll).mockResolvedValue({ items: [] });
  vi.mocked(api.models.listAll).mockResolvedValue({ items: [MODEL_UJI] });
  vi.mocked(api.observability.breakdown).mockResolvedValue({ items: [] });
  vi.mocked(api.cli.detected).mockResolvedValue({ tools: [TOOL_UJI], total_detected: 1, total_available: 1, gateway_url: 'http://localhost:3000', default_env_file: '' });
  vi.mocked(api.apiKeys.getAllowed).mockResolvedValue({ model_ids: [], provider_ids: [] });
};

describe('Ronde 2 PR #61: drawer cakupan tertahan selagi model memuat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    pulihkanMockSehat();
  });

  it('Simpan Hak Akses nonaktif sampai models.listAll selesai', async () => {
    let selesaikanModel!: (v: { items: Model[] }) => void;
    const janjiModel = new Promise<{ items: Model[] }>((selesai) => {
      selesaikanModel = selesai;
    });
    vi.mocked(api.models.listAll).mockReturnValue(janjiModel as never);
    render(<Client />);
    expect(await screen.findByText('Laptop Aktif')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Konfigurasi cakupan model untuk Laptop Aktif' }),
    );
    // getAllowed selesai (mock langsung) tetapi katalog model masih
    // pending: keadaanScope = memuat, scopeSiap = false.
    const simpan = await screen.findByRole('button', { name: 'Simpan Hak Akses' });
    expect(simpan).toBeDisabled();
    expect(vi.mocked(api.apiKeys.setAllowed)).not.toHaveBeenCalled();
    await act(async () => {
      selesaikanModel({ items: [MODEL_UJI] });
    });
    await waitFor(() => expect(simpan).not.toBeDisabled());
  });
});

describe('Ronde 2 PR #61: muat awal gagal tidak melahirkan kartu kosong', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    pulihkanMockSehat();
  });

  it('loadError + keys kosong: QueryError tampil, tanpa kartu "Tidak ada kunci API yang cocok"', async () => {
    vi.mocked(api.apiKeys.listAll).mockRejectedValue(new Error('daftar kunci meledak'));
    render(<Client />);
    expect(await screen.findByText(/daftar kunci meledak/)).toBeInTheDocument();
    expect(screen.queryByText(/Tidak ada kunci API yang cocok/)).toBeNull();
    expect(screen.queryByText('Belum Ada Kunci API Klien')).toBeNull();
    expect(document.querySelectorAll('article').length).toBe(0);
  });

  it('kegagalan anggaran saja: hanya banner B-558, banner generik tidak menyebut anggaran', async () => {
    vi.mocked(api.budgets.listAll).mockRejectedValue(new Error('anggaran meledak'));
    render(<Client />);
    expect(await screen.findByText('Laptop Aktif')).toBeInTheDocument();
    expect(screen.getByText(/Anggaran gagal dimuat/)).toBeInTheDocument();
    expect(screen.queryByText(/Sebagian data gagal dimuat/)).toBeNull();
  });
});

describe('Ronde 2 PR #61: baris pemakaian menunggu breakdown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    pulihkanMockSehat();
  });

  it('sebelum breakdown selesai kartu tidak menampilkan "Belum ada pemakaian"', async () => {
    let selesaikanPakai!: (v: { items: never[] }) => void;
    const janjiPakai = new Promise<{ items: never[] }>((selesai) => {
      selesaikanPakai = selesai;
    });
    vi.mocked(api.observability.breakdown).mockReturnValue(janjiPakai as never);
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Aktif')).closest('article') as HTMLElement;
    expect(kartu.textContent).not.toContain('Pemakaian 24 Jam');
    await act(async () => {
      selesaikanPakai({ items: [] });
    });
    await waitFor(() => expect(kartu.textContent).toContain('Belum ada pemakaian'));
  });
});
