import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from '../pages/Providers';
import { ToastProvider } from '../context/ToastContext';
import { adaPerubahanBelumTersimpan } from './penjagaNavigasi';
import type { Provider, ProviderModel, Credential } from '../types';

// Spec pengunci B-1236 + B-1234 (Putaran Bersih UI/UX #27):
// form kunci inline di tab Kredensial drawer Providers dulu tidak
// dilacak sama sekali — pindah tab meng-unmount CredentialsTab dan
// secret terketik hilang diam-diam, dan drawer Providers belum
// terdaftar ke registri navigasi global. Harness mengikuti spec
// penjaga Providers yang sudah ada (B-1053 di
// pages/Providers.uiux19.spec.tsx — ToastProvider & confirmModal
// asli; B-1069 untuk semantik pindah tab): buka drawer lewat kartu
// provider, dialog penjaga adalah dialog repo yang sungguhan.
// MERAH-DULU di basis de5ad406 (main sebelum perbaikan).

const buatProvider = (id: string, nama: string): Provider => ({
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
});

const PROV_A = buatProvider('prov-a', 'Provider Alpha');

const MODEL: ProviderModel = {
  id: 'mod-1',
  model_id: 'm1',
  provider_id: 'prov-a',
  upstream_model_name: 'gpt-uji',
  enabled: true,
  created_at: new Date().toISOString(),
};

// Satu kredensial yang sudah ada: provider berkredensial membuat
// label awal form inline menjadi "Akun Cadangan #2", BUKAN
// "Kunci API Utama" — persis keadaan positif-palsu B-1236.
const KREDENSIAL_ADA: Credential[] = [
  {
    id: 'cred-1',
    provider_id: 'prov-a',
    label: 'Kunci API Utama',
    masked_hint: 'sk-****1234',
    enabled: true,
    weight: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockListAll = vi.fn(async () => ({ items: [PROV_A] as Provider[] }));
const mockCredentialsList = vi.fn(async (_id: string) => ({ items: [] as unknown[] }));
const mockModelsList = vi.fn(async (_id: string) => ({ items: [MODEL] as ProviderModel[] }));
const mockOAuthSessions = vi.fn(async (_id: string) => ({ items: [] as unknown[] }));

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
      listOAuthSessions: (id: string) => mockOAuthSessions(id),
      models: (id: string) => mockModelsList(id),
      toggle: vi.fn(async () => ({})),
      probe: vi.fn(async () => ({ status: 'healthy', latency_ms: 5 })),
      testModel: vi.fn(async () => ({ status: 'healthy', latency_ms: 5 })),
      syncModels: vi.fn(async () => ({ count: 0, message: '' })),
      update: vi.fn(async () => ({})),
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
    },
    egress: {
      list: vi.fn(async () => ({ items: [] })),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
      create: vi.fn(async () => ({})),
      setEgressPool: vi.fn(async () => ({})),
    },
  },
}));

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Providers />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

// Buka drawer → tab Kredensial → form tambah kunci inline terbuka;
// kembalikan input secret-nya (belum diisi).
const bukaFormKunciInline = async (): Promise<HTMLInputElement> => {
  renderHalaman();
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    }),
  );
  fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
  // B-1727: tombol header hanya tampil bila daftar tak kosong;
  // di keadaan kosong buka lewat CTA 'Tambah Kunci API Pertama'.
  const header = screen.queryByRole('button', { name: 'Tambah Kunci' });
  fireEvent.click(
    header ??
      (await screen.findByRole('button', { name: 'Tambah Kunci API Pertama' })),
  );
  return (await screen.findByLabelText(/Kunci Rahasia API/)) as HTMLInputElement;
};

const tabAktif = (id: string) =>
  document.getElementById(id)?.getAttribute('aria-selected') === 'true';

describe('Providers — penjaga form kunci inline CredentialsTab (B-1236/B-1234)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [MODEL] });
  });

  it('secret terketik lalu pindah tab: dialog muncul; batal menjaga tab + form utuh; konfirmasi memindahkan tab', async () => {
    const kolomSecret = await bukaFormKunciInline();
    fireEvent.change(kolomSecret, { target: { value: 'sk-rahasia-terketik' } });

    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    expect(
      await screen.findByRole('button', { name: 'Buang Perubahan & Pindah' }),
    ).toBeInTheDocument();

    // Batal: tetap di tab Kredensial, form dan secret utuh.
    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Buang Perubahan & Pindah' })).toBeNull();
    });
    expect(tabAktif('provider-tab-credentials')).toBe(true);
    expect(
      (document.getElementById('cred-secret') as HTMLInputElement).value,
    ).toBe('sk-rahasia-terketik');

    // Konfirmasi: pindah tab sungguhan, form inline ter-unmount.
    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Buang Perubahan & Pindah' }),
    );
    await waitFor(() => {
      expect(tabAktif('provider-tab-models')).toBe(true);
    });
    expect(document.getElementById('cred-secret')).toBeNull();
  });

  it('secret terketik lalu tutup drawer: dialog muncul; batal menjaga drawer tetap terbuka', async () => {
    const kolomSecret = await bukaFormKunciInline();
    fireEvent.change(kolomSecret, { target: { value: 'sk-rahasia-terketik' } });

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    expect(
      await screen.findByRole('button', { name: 'Ya, Buang Perubahan' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Ya, Buang Perubahan' })).toBeNull();
    });
    const secretSesudah = document.getElementById('cred-secret') as HTMLInputElement;
    expect(secretSesudah).not.toBeNull();
    expect(secretSesudah.value).toBe('sk-rahasia-terketik');
  });

  it('registrasi global (B-1234): secret terketik + drawer terbuka → adaPerubahanBelumTersimpan() true', async () => {
    const kolomSecret = await bukaFormKunciInline();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(kolomSecret, { target: { value: 'sk-rahasia-terketik' } });
    await waitFor(() => {
      expect(adaPerubahanBelumTersimpan()).toBe(true);
    });
  });

  // Perbaikan presisi B-1236: definisi kotor lama membandingkan
  // label ke literal 'Kunci API Utama', padahal label awal untuk
  // provider berkredensial adalah 'Akun Cadangan #N' — form yang
  // baru dibuka tanpa satu ketikan pun terbaca kotor dan dialog
  // buang muncul tanpa edit nyata. Kekotoran kini dinilai melawan
  // potret saat form dibuka.
  it('provider berkredensial (label awal Akun Cadangan #2): buka form tanpa mengetik → registri false, pindah tab langsung tanpa dialog', async () => {
    mockCredentialsList.mockResolvedValue({ items: KREDENSIAL_ADA as unknown[] });
    const kolomSecret = await bukaFormKunciInline();

    // Bukti label awal memang label cadangan, bukan bawaan utama.
    expect(
      (document.getElementById('cred-label') as HTMLInputElement).value,
    ).toBe('Akun Cadangan #2');
    expect(kolomSecret.value).toBe('');
    expect(adaPerubahanBelumTersimpan()).toBe(false);

    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    await waitFor(() => {
      expect(tabAktif('provider-tab-models')).toBe(true);
    });
    // Asersi negatif eksplisit: tidak ada dialog penjaga sama sekali.
    expect(
      screen.queryByRole('button', { name: 'Buang Perubahan & Pindah' }),
    ).toBeNull();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });

  it('provider berkredensial: sesudah membuka form lalu mengetik secret → dialog MUNCUL saat pindah tab (kontrol positif)', async () => {
    mockCredentialsList.mockResolvedValue({ items: KREDENSIAL_ADA as unknown[] });
    const kolomSecret = await bukaFormKunciInline();
    expect(
      (document.getElementById('cred-label') as HTMLInputElement).value,
    ).toBe('Akun Cadangan #2');

    fireEvent.change(kolomSecret, { target: { value: 'sk-rahasia-cadangan' } });
    await waitFor(() => {
      expect(adaPerubahanBelumTersimpan()).toBe(true);
    });

    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    expect(
      await screen.findByRole('button', { name: 'Buang Perubahan & Pindah' }),
    ).toBeInTheDocument();
  });

  it('form bersih: registri false, pindah tab dan tutup drawer langsung tanpa dialog', async () => {
    await bukaFormKunciInline();
    expect(adaPerubahanBelumTersimpan()).toBe(false);

    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    await waitFor(() => {
      expect(tabAktif('provider-tab-models')).toBe(true);
    });
    expect(screen.queryByRole('button', { name: 'Buang Perubahan & Pindah' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    await waitFor(() => {
      expect(document.getElementById('provider-tab-models')).toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Ya, Buang Perubahan' })).toBeNull();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});
