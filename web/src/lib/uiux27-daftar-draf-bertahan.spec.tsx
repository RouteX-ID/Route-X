import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PricingDrawer } from '../components/providers/PricingDrawer';
import { AddModelModal } from '../components/providers/AddModelModal';
import { CloudProvisionDrawer } from '../components/egress/CloudProvisionDrawer';
import { UsersPage } from '../pages/Users';
import { Webhooks } from '../pages/Webhooks';
import { ToastProvider } from '../context/ToastContext';
import { adaPerubahanBelumTersimpan } from './penjagaNavigasi';
import type { Price, Provider, ProviderModel, ReferencePrice, User } from '../types';
import type { api as ApiClient } from '../api/client';

// Spec pengunci MR-3 Perbaikan UI/UX #27:
// - B-1238: field harga PricingDrawer TIDAK bertahan lintas pemetaan —
//   ganti pemetaan wajib mengosongkan input/output/cached + galat form.
// - B-1234: permukaan draf-bertahan (PricingDrawer, AddModelModal,
//   CloudProvisionDrawer, form buat + drawer detail Users, form buat
//   Webhooks) mendaftarkan kekotorannya ke registri penjaga navigasi
//   global: buka + kotor → adaPerubahanBelumTersimpan() true;
//   tutup / bersih → false (asersi negatif eksplisit).

vi.mock('focus-trap-react', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return { FocusTrap: Passthrough, default: Passthrough };
});

const mockHistory = vi.fn();
const mockReference = vi.fn();
const mockSetPrice = vi.fn();
const mockUsersList = vi.fn();
const mockUsersGet = vi.fn();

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
    models: {
      pricingHistory: (...args: unknown[]) => mockHistory(...args),
      pricingReference: (...args: unknown[]) => mockReference(...args),
      setPrice: (...args: unknown[]) => mockSetPrice(...args),
    },
    egress: {
      provisionCloudflare: vi.fn(async () => ({})),
      provisionDeno: vi.fn(async () => ({})),
    },
    users: {
      list: () => mockUsersList(),
      listAll: () => mockUsersList(),
      get: (id: string) => mockUsersGet(id),
      create: async () => ({}),
      update: async () => ({}),
      delete: async () => ({}),
      forceResetPassword: async () => ({}),
      revokeSessions: async () => ({ status: 'revoked', count: 0 }),
      unlock: async () => ({}),
    },
    webhooks: {
      list: async () => ({ items: [] }),
      getDeliveries: async () => ({ items: [] }),
      test: async () => ({ status: 'success', duration_ms: 1 }),
      create: async () => ({}),
      toggle: async () => ({}),
      delete: async () => ({}),
      getDelivery: async () => ({}),
    },
  },
}));

const MAPPING_A: ProviderModel = {
  id: 'pm-1',
  model_id: 'model-uuid-1',
  provider_id: 'prov-1',
  upstream_model_name: 'claude-sonnet-5',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
};
const MAPPING_B: ProviderModel = { ...MAPPING_A, id: 'pm-2', upstream_model_name: 'claude-opus-4' };

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'anthropic-utama',
  display_name: 'Anthropic Utama',
  kind: 'anthropic',
  base_url: 'https://api.anthropic.com',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
} as Provider;

const ACUAN: ReferencePrice = {
  available: true,
  provider_kind: 'anthropic',
  upstream_model: 'claude-sonnet-5',
  input_per_1m_usd: '2',
  output_per_1m_usd: '10',
  cached_input_per_1m_usd: '0.2',
  source: 'sumber-uji.example',
  fetched_on: '2026-09-02',
};

const PENGGUNA: User = {
  id: 'user-1',
  email: 'satu@routex.internal',
  display_name: 'Pengguna Satu',
  status: 'active',
  must_change_password: false,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as User;

const bungkus = (ui: React.ReactElement) => render(<ToastProvider>{ui}</ToastProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  mockHistory.mockResolvedValue({ items: [] as Price[] });
  mockReference.mockResolvedValue(ACUAN);
  mockSetPrice.mockResolvedValue({});
  mockUsersList.mockResolvedValue({ items: [PENGGUNA] });
  mockUsersGet.mockResolvedValue({ roles: ['User'], permissions: [] });
});

describe('B-1238 — field harga PricingDrawer tidak bertahan lintas pemetaan', () => {
  it('ketik harga di pemetaan A → ganti ke pemetaan B → field harga KOSONG', async () => {
    const { rerender } = bungkus(
      <PricingDrawer mapping={MAPPING_A} provider={PROVIDER} onClose={vi.fn()} />,
    );
    await screen.findByText(/sumber-uji\.example/);
    const input = screen.getByLabelText(/Input \(USD/) as HTMLInputElement;
    const output = screen.getByLabelText(/Output \(USD/) as HTMLInputElement;
    const cached = screen.getByLabelText(/Input cache/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.change(output, { target: { value: '15' } });
    fireEvent.change(cached, { target: { value: '0.3' } });
    expect(input.value).toBe('3');

    rerender(
      <ToastProvider>
        <PricingDrawer mapping={MAPPING_B} provider={PROVIDER} onClose={vi.fn()} />
      </ToastProvider>,
    );
    await screen.findByText(/Harga — claude-opus-4/);
    expect((screen.getByLabelText(/Input \(USD/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Output \(USD/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Input cache/) as HTMLInputElement).value).toBe('');
  });
});

describe('B-1234 — PricingDrawer mendaftar ke penjaga navigasi global', () => {
  it('terbuka + field terisi → menahan; kosong lagi → lepas; mapping null → tidak terdaftar', async () => {
    const { rerender, unmount } = bungkus(
      <PricingDrawer mapping={MAPPING_A} provider={PROVIDER} onClose={vi.fn()} />,
    );
    await screen.findByText(/sumber-uji\.example/);
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(screen.getByLabelText(/Input \(USD/), { target: { value: '3' } });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.change(screen.getByLabelText(/Input \(USD/), { target: { value: '' } });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(screen.getByLabelText(/Output \(USD/), { target: { value: '9' } });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <PricingDrawer mapping={null} provider={PROVIDER} onClose={vi.fn()} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

describe('B-1234 — AddModelModal mendaftar ke penjaga navigasi global', () => {
  it('terbuka + nama model terisi → menahan; bersih / tertutup → tidak menahan', () => {
    const apiPalsu = { providers: { addModel: vi.fn(async () => ({})) } } as unknown as typeof ApiClient;
    const props = {
      onClose: vi.fn(),
      selectedProvider: PROVIDER,
      loadProviderDetails: vi.fn(async () => {}),
      toast: { success: vi.fn(), error: vi.fn() },
      api: apiPalsu,
    };
    const { rerender, unmount } = render(<AddModelModal isOpen={true} {...props} />);
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'gpt-uji' } });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(<AddModelModal isOpen={false} {...props} />);
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
  });
});

describe('B-1234 — CloudProvisionDrawer mendaftar ke penjaga navigasi global', () => {
  it('terbuka + field form terisi → menahan; bersih / tertutup → tidak menahan', () => {
    const { rerender, unmount } = bungkus(
      <CloudProvisionDrawer isOpen={true} onClose={vi.fn()} onSuccess={vi.fn()} />,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    const akun = document.getElementById('cf-account-id') as HTMLInputElement;
    fireEvent.change(akun, { target: { value: 'akun-123' } });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.change(akun, { target: { value: '' } });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    const token = document.getElementById('deno-token');
    // Token Deno berada di tab lain; pakai field token Cloudflare.
    void token;
    fireEvent.change(document.getElementById('cf-api-token') as HTMLInputElement, {
      target: { value: 'token-uji' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <CloudProvisionDrawer isOpen={false} onClose={vi.fn()} onSuccess={vi.fn()} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
  });
});

describe('B-1234 — Users mendaftar ke penjaga navigasi global', () => {
  it('form buat: terbuka + terisi → menahan; bersih → tidak menahan', async () => {
    const { unmount } = bungkus(<UsersPage />);
    await screen.findAllByRole('button', { name: 'Kelola' });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Tambah Pengguna/ }));
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(document.getElementById('new-user-email') as HTMLInputElement, {
      target: { value: 'baru@routex.internal' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.change(document.getElementById('new-user-email') as HTMLInputElement, {
      target: { value: '' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });

  it('drawer detail/kelola: nama diubah → menahan; kembali ke nama awal → tidak menahan', async () => {
    const { unmount } = bungkus(<UsersPage />);
    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    const namaBaru = await screen.findByLabelText('Nama tampilan baru');
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(namaBaru, { target: { value: 'Nama Berubah' } });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.change(namaBaru, { target: { value: 'Pengguna Satu' } });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

describe('B-1234 — Webhooks mendaftar ke penjaga navigasi global', () => {
  it('form buat: terbuka + terisi → menahan; bersih → tidak menahan', async () => {
    const { unmount } = bungkus(<Webhooks />);
    fireEvent.click(await screen.findByRole('button', { name: /Buat Webhook/ }));
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(document.getElementById('wh-name') as HTMLInputElement, {
      target: { value: 'Webhook Baru' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    fireEvent.change(document.getElementById('wh-name') as HTMLInputElement, {
      target: { value: '' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});
