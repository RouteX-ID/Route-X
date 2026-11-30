import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, EgressPool, Credential } from '../types';

// FASE 35 — B-690 (W5-K1, Putaran Bersih #22): gerbang B-682
// Fase 34 mengunci PEMILIH egress di CredentialsTab, tetapi
// tombol submit + handler formulir kredensial inline tidak
// memeriksa keadaan pools: nilai egress yang dipilih dari
// daftar yang kemudian basi tetap terkirim pada
// credentials.create / providers.oauthExchange (probe W22
// membuktikan egress_pool_id 'pool-w22' terkirim dari daftar
// basi; jalur Antigravity simetris). Perbaikan sejajar pola
// B-682 di berkas yang sama (handleUpdateAccountEgress):
// selama poolsTerkunci, submit formulir inline NONAKTIF dan
// handler menolak di lapis kedua — bukan "kosongkan pilihan
// diam-diam", karena kredensial yang tersimpan tanpa pool yang
// operator kira terpilih adalah sukses yang tidak jujur.
//
// SENSUS per sumber data × dimensi untuk permukaan Providers
// (melengkapi peta B-667/B-555/B-682): egressPools → label
// daftar (B-667) · strip hitungan (B-555) · gerbang aksi modal
// (B-488) · gerbang aksi drawer pemilih + rumusan alert (B-682)
// · GERBANG SUBMIT formulir kredensial inline: spec ini
// (B-690).

const POOL_LAMA: EgressPool = {
  id: 'pool-w22',
  name: 'Relay-W22-Basi',
  description: '',
  kind: 'socks5',
  masked_hint: 'socks5://****@w22.proxy.com:1080',
  enabled: true,
  weight: 100,
  region: 'ap-southeast-1',
  last_health_status: 'healthy',
  last_latency_ms: 45,
  created_at: '2026-01-01T00:00:00Z',
} as EgressPool;

const PROVIDER: Provider = {
  id: 'prov-w22',
  name: 'w22-main',
  display_name: 'Provider W22',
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
  id: 'cred-w22',
  label: 'Kunci W22',
  masked_hint: 'sk-****w22',
  enabled: true,
  egress_pool_id: null,
  created_at: '2026-01-01T00:00:00Z',
} as unknown as Credential;

const mockListAll = vi.fn();
const mockEgressList = vi.fn();
const mockCredentialsList = vi.fn();
const mockCreate = vi.fn(async (_pid: string, _data: unknown) => ({}));
const mockOAuthExchange = vi.fn(async (_pid: string, _data: unknown) => ({ account_email: 'w22@example.com' }));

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
      update: async () => ({}),
      oauthExchange: (pid: string, data: unknown) => mockOAuthExchange(pid, data),
    },
    egress: {
      list: () => mockEgressList(),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
      setEgressPool: async () => ({}),
      create: (pid: string, data: unknown) => mockCreate(pid, data),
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

const bukaTabKredensial = async () => {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider W22',
    }),
  );
  fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
  const dialog = await screen.findByRole('dialog');
  return within(dialog);
};

// Buka formulir inline, isi secret, dan pilih pool lama dari
// pemilih egress — keadaan persis probe W22 sebelum refetch
// pools gagal.
const isiFormulirDenganPool = async (dalam: ReturnType<typeof within>) => {
  fireEvent.click(await dalam.findByRole('button', { name: /Tambah Kunci/ }));
  const form = dalam.getByText('Tambah Kredensial Baru').closest('div')!.parentElement!.querySelector('form')!;
  const dalamForm = within(form as HTMLElement);
  fireEvent.change(await dalamForm.findByPlaceholderText(/sk-\.\.\./), {
    target: { value: 'sk-w22-secret' },
  });
  // B-812: trigger Select egress kini bernama aksesibel dari label
  // pasangannya ("Jalur Keluar / Proksi Egress (Opsional)") lewat
  // htmlFor+id — bukan lagi dari teks nilai tampil "Ikuti Provider".
  fireEvent.click(dalamForm.getByRole('button', { name: /Jalur Keluar \/ Proksi Egress/ }));
  fireEvent.click(await dalamForm.findByText(/Relay-W22-Basi \(SOCKS5\)/));
  return { form: form as HTMLElement, dalamForm };
};

describe('Providers — gerbang submit formulir kredensial inline atas pools basi (B-690)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROVIDER] });
    mockEgressList.mockResolvedValue({ items: [POOL_LAMA] });
    mockCredentialsList.mockResolvedValue({ items: [KREDENSIAL] });
    mockCreate.mockResolvedValue({});
    mockOAuthExchange.mockResolvedValue({ account_email: 'w22@example.com' });
  });

  it('pools segar: submit mengirim egress_pool_id pilihan operator (gerbang hanya saat gagal)', async () => {
    const dalam = await (async () => {
      buatRender();
      return bukaTabKredensial();
    })();
    const { dalamForm } = await isiFormulirDenganPool(dalam);
    fireEvent.click(dalamForm.getByRole('button', { name: /Simpan Kredensial/ }));
    expect(mockCreate).toHaveBeenCalledWith(
      'prov-w22',
      expect.objectContaining({ egress_pool_id: 'pool-w22' }),
    );
  });

  it('cabang basi: refetch pools gagal sesudah pool dipilih → submit NONAKTIF dan handler menolak tulis', async () => {
    const { queryClient } = buatRender();
    const dalam = await bukaTabKredensial();
    const { form, dalamForm } = await isiFormulirDenganPool(dalam);

    mockEgressList.mockRejectedValue(new Error('daftar egress w22 503'));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    });
    // Penanda keadaan terkunci B-682 tampil — sumber memang gagal.
    expect(
      await dalam.findByText(/pilihan jalur egress di bawah memakai data terakhir/),
    ).toBeInTheDocument();

    const submit = dalamForm.getByRole('button', { name: /Simpan Kredensial/ });
    expect(submit).toBeDisabled();

    // Lapis kedua: submit paksa pada form (mengitari tombol)
    // tetap tidak boleh menulis kredensial dengan pool basi.
    fireEvent.submit(form);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockOAuthExchange).not.toHaveBeenCalled();
  });
});
