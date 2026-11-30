import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../App';
import { Providers } from '../pages/Providers';
import { daftarkanPemeriksaKotor } from './penjagaNavigasi';
import type { Provider, ProviderModel } from '../types';

// Spec pengunci B-1240 (Putaran Bersih UI/UX #28): dua teks dialog
// konfirmasi buang-draf yang redaksinya salah faktual karena
// menyebut permukaan tertentu, padahal pasca-generalisasi registri
// penjaga (Perbaikan #27) dialog yang sama terpicu oleh draf
// permukaan lain:
// - Providers (mintaPindahTab): teks lama menyebut "Pengaturan
//   provider ini", tetapi dialog kini juga terpicu oleh draf
//   kredensial (form kunci inline CredentialsTab, B-1236).
// - App (mintaNavigasi): teks lama menyebut "Pengaturan", tetapi
//   dialog ini global untuk draf halaman mana pun.
// Redaksi yang dikunci di sini netral permukaan untuk keduanya.
// Harness: useToast/confirmModal di-mock HANYA untuk menangkap opsi
// dialog yang benar-benar diteruskan pemanggil; registri
// penjagaNavigasi dan pustaka penjaga (usePenjagaPerubahan) ASLI,
// tanpa mock focus-trap/pustaka penjaga.

type OpsiDialog = {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  danger: boolean;
};

const mockConfirm = vi.fn(async (_opsi: OpsiDialog) => false);

vi.mock('../context/ToastContext', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: (o: unknown) => mockConfirm(o as OpsiDialog),
  }),
}));

vi.mock('../context/AuthContext', () => ({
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

vi.mock('../lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('../lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

vi.mock('../pages/Dashboard', () => ({
  Dashboard: () => <div>Dasbor Uji</div>,
}));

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
      delete: vi.fn(async () => ({})),
      deleteModel: vi.fn(async () => ({})),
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
      toggle: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
    },
    observability: {
      series: vi.fn(async () => ({ points: [] })),
      breakdown: vi.fn(async () => ({ items: [] })),
      summary: vi.fn(async () => ({})),
      health: vi.fn(async () => ({ providers: [] })),
    },
    system: {
      settings: vi.fn(async () => ({ items: [] })),
      cacheStats: vi.fn(async () => ({})),
      diagnostics: vi.fn(async () => ({})),
      jobs: vi.fn(async () => ({ items: [] })),
      domain: { get: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => ({})) },
      backup: { status: vi.fn(async () => ({})), download: vi.fn(async () => {}), restore: vi.fn(async () => ({})) },
    },
    budgets: { list: vi.fn(async () => ({ items: [] })) },
    rateLimits: { list: vi.fn(async () => ({ items: [] })) },
    apiKeys: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
    models: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
    routing: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
    cli: { detected: vi.fn(async () => ({ tools: [] })), configure: vi.fn(async () => ({})), exportScript: vi.fn(async () => ({ content: '' })) },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockConfirm.mockResolvedValue(false);
  mockListAll.mockResolvedValue({ items: [PROV_A] });
  mockOAuthSessions.mockResolvedValue({ items: [] });
  mockCredentialsList.mockResolvedValue({ items: [] });
  mockModelsList.mockResolvedValue({ items: [MODEL] });
  window.location.hash = '#/';
  sessionStorage.clear();
  localStorage.clear();
});

describe('B-1240 — dialog pindah tab Providers netral permukaan', () => {
  it('draf kredensial kotor + pindah tab: message confirmModal persis teks netral baru, tanpa redaksi lama', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    // B-1727: tombol header tersembunyi saat daftar kosong — buka lewat CTA keadaan kosong.
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Kunci API Pertama' }));
    const kolomSecret = (await screen.findByLabelText(/Kunci Rahasia API/)) as HTMLInputElement;
    fireEvent.change(kolomSecret, { target: { value: 'sk-rahasia-terketik' } });

    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);

    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    const opsi = mockConfirm.mock.calls[0][0];
    // (a) POSITIF: teks netral baru persis.
    expect(opsi.message).toBe(
      'Ada perubahan yang belum disimpan. Pindah tab sekarang akan membuang perubahan itu.',
    );
    // (b) NEGATIF: redaksi lama yang menyebut permukaan tertentu hilang.
    expect(opsi.message).not.toContain('Pengaturan provider ini');
    expect(opsi.message).not.toContain(
      'Pengaturan provider ini memiliki perubahan yang belum disimpan. Pindah tab sekarang akan membuang perubahan itu.',
    );
    // Judul/tombol dialog TIDAK berubah.
    expect(opsi.title).toBe('Buang Perubahan Belum Tersimpan?');
    expect(opsi.confirmText).toBe('Buang Perubahan & Pindah');
    expect(opsi.cancelText).toBe('Tetap di Sini');
  });
});

describe('B-1240 — dialog navigasi global App netral permukaan', () => {
  it('pemeriksa kotor terdaftar + hashchange luar: message confirmModal persis teks netral baru, tanpa kata Pengaturan', async () => {
    window.location.hash = '#/';
    render(<App />);
    await screen.findByText('Dasbor Uji');

    const lepas = daftarkanPemeriksaKotor(() => true);
    try {
      window.location.hash = '#/requests';
      fireEvent(window, new Event('hashchange'));

      await waitFor(() => {
        expect(mockConfirm).toHaveBeenCalledTimes(1);
      });
      const opsi = mockConfirm.mock.calls[0][0];
      // (a) POSITIF: teks netral baru persis.
      expect(opsi.message).toBe(
        'Ada perubahan yang belum disimpan. Pindah halaman sekarang akan membuang perubahan itu.',
      );
      // (b) NEGATIF: redaksi lama hilang, dan kata "Pengaturan"
      // tidak muncul sama sekali pada message dialog global.
      expect(opsi.message).not.toContain('Pengaturan memiliki');
      expect(opsi.message).not.toContain('Pengaturan');
      // Judul/tombol dialog TIDAK berubah.
      expect(opsi.title).toBe('Buang Perubahan Belum Tersimpan?');
      expect(opsi.confirmText).toBe('Buang Perubahan & Pindah');
      expect(opsi.cancelText).toBe('Tetap di Sini');
    } finally {
      lepas();
    }
  });
});
