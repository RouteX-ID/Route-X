import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, EgressPool, Credential } from '../types';

// FASE 34 — B-682 (W5-K1, Putaran Bersih #21): gerbang aksi
// drawer Providers atas sumber egressPools yang basi/gagal.
// Probe W21 membuktikan cacatnya secara dinamis: muat sukses
// (pool lama tampil), buka drawer → tab Pengaturan, refetch
// egressPools GAGAL → kartu pool lama tetap dapat diklik dan
// providers.update terpanggil dengan egress_pool_id dari daftar
// basi. Cabang kosong (baca kode): pools gagal sejak awal →
// klik kartu "Direct" menulis egress_pool_id kosong di atas
// daftar yang belum pernah terukur. Cabang Kredensial (baca
// kode): tiga pemilih egress memanggil credentials.setEgressPool
// seketika tanpa gerbang pools apa pun. Perbaikan sejajar
// B-488 (modal buat provider di halaman yang sama): selama
// sumber pools gagal, seluruh aksi jalur egress di drawer
// NONAKTIF, dan alert drawer membedakan cabang basi ("memakai
// data terakhir") dari cabang kosong ("belum terukur") —
// rumusan per sumber yang sama dengan penanda B-667 di daftar.
//
// SENSUS per sumber data × dimensi untuk permukaan Providers
// #6b (melengkapi peta B-667/B-555):
//   egressPools → label daftar: penanda B-667 (Providers.
//                 fase31.spec); strip hitungan: "—" B-555
//                 (Providers.strip.spec); GERBANG AKSI modal:
//                 B-488 (CreateProviderModal.spec); GERBANG
//                 AKSI drawer + RUMUSAN alert drawer: spec
//                 ini (B-682) — SettingsTab kartu pool,
//                 CredentialsTab tiga pemilih egress.

const POOL_LAMA: EgressPool = {
  id: 'pool-w34',
  name: 'Relay-W34-Lama',
  description: '',
  kind: 'socks5',
  masked_hint: 'socks5://****@w34.proxy.com:1080',
  enabled: true,
  weight: 100,
  region: 'ap-southeast-1',
  last_health_status: 'healthy',
  last_latency_ms: 45,
  created_at: '2026-01-01T00:00:00Z',
} as EgressPool;

const PROVIDER: Provider = {
  id: 'prov-w34',
  name: 'w34-main',
  display_name: 'Provider W34',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  egress_pool_id: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as unknown as Provider;

const KREDENSIAL = {
  id: 'cred-w34',
  label: 'Kunci W34',
  masked_hint: 'sk-****w34',
  enabled: true,
  egress_pool_id: null,
  created_at: '2026-01-01T00:00:00Z',
} as unknown as Credential;

const mockListAll = vi.fn();
const mockEgressList = vi.fn();
const mockCredentialsList = vi.fn();
const mockUpdateProvider = vi.fn(async (_id: string, _data: unknown) => ({}));
const mockSetEgressPool = vi.fn(async (_pid: string, _cid: string, _pool: string | null) => ({}));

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
    providers: {
      listAll: () => mockListAll(),
      listOAuthSessions: async () => ({ items: [] }),
      models: async () => ({ items: [] }),
      toggle: async () => ({}),
      update: (id: string, data: unknown) => mockUpdateProvider(id, data),
    },
    egress: {
      list: () => mockEgressList(),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
      setEgressPool: (pid: string, cid: string, pool: string | null) =>
        mockSetEgressPool(pid, cid, pool),
    },
  },
}));

const buatRender = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const ui = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Providers />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { queryClient, ...ui };
};

const bukaDrawerTabPengaturan = async () => {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider W34',
    }),
  );
  fireEvent.click(await screen.findByRole('tab', { name: /Pengaturan/ }));
  return screen.findByRole('dialog');
};

describe('Providers — gerbang aksi drawer atas egressPools basi/gagal (B-682)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROVIDER] });
    mockEgressList.mockResolvedValue({ items: [POOL_LAMA] });
    mockCredentialsList.mockResolvedValue({ items: [KREDENSIAL] });
    mockUpdateProvider.mockResolvedValue({});
    mockSetEgressPool.mockResolvedValue({});
  });

  it('cabang basi: refetch pools gagal → alert drawer berumusan data terakhir + klik kartu pool basi TIDAK menulis', async () => {
    const { queryClient } = buatRender();
    const dialog = await bukaDrawerTabPengaturan();
    const dalam = within(dialog);
    expect(await dalam.findByText('Relay-W34-Lama')).toBeInTheDocument();

    // Refetch egressPools gagal — daftar lama bertahan di drawer.
    mockEgressList.mockRejectedValue(new Error('daftar egress w34 503'));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    });

    expect(
      await dalam.findByText(/pilihan jalur egress di bawah memakai data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();

    fireEvent.click(dalam.getByText('Relay-W34-Lama'));
    expect(mockUpdateProvider).not.toHaveBeenCalled();
  });

  it('cabang kosong: pools gagal sejak awal → alert berumusan belum terukur + klik Direct TIDAK melepas pool', async () => {
    mockEgressList.mockRejectedValue(new Error('daftar egress w34 503'));
    mockListAll.mockResolvedValue({
      items: [{ ...PROVIDER, egress_pool_id: 'pool-w34' }],
    });
    buatRender();
    const dialog = await bukaDrawerTabPengaturan();
    const dalam = within(dialog);

    expect(
      await dalam.findByText(/pilihan jalur egress di bawah belum terukur/),
    ).toBeInTheDocument();

    fireEvent.click(dalam.getByText('Direct (Tanpa Proxy)'));
    expect(mockUpdateProvider).not.toHaveBeenCalled();
  });

  it('tab Kredensial: pemilih egress kredensial nonaktif saat pools gagal — setEgressPool tidak terpanggil', async () => {
    const { queryClient } = buatRender();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider W34',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    const dialog = await screen.findByRole('dialog');
    const dalam = within(dialog);
    expect(await dalam.findByText('Kunci W34')).toBeInTheDocument();

    mockEgressList.mockRejectedValue(new Error('daftar egress w34 503'));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    });
    expect(
      await dalam.findByText(/pilihan jalur egress di bawah memakai data terakhir/),
    ).toBeInTheDocument();

    // Tombol pemilih egress kredensial (Select compact) nonaktif:
    // daftar pilihan tidak dapat dibuka sama sekali.
    const pemilih = dialog.querySelectorAll('button[aria-haspopup="listbox"]');
    expect(pemilih.length).toBeGreaterThan(0);
    pemilih.forEach((b) => expect(b).toBeDisabled());
    expect(mockSetEgressPool).not.toHaveBeenCalled();
  });

  it('pools segar → klik kartu pool tetap menulis seperti biasa (gerbang hanya saat gagal)', async () => {
    buatRender();
    const dialog = await bukaDrawerTabPengaturan();
    const dalam = within(dialog);
    fireEvent.click(await dalam.findByText('Relay-W34-Lama'));
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-w34',
      expect.objectContaining({ egress_pool_id: 'pool-w34' }),
    );
  });
});
