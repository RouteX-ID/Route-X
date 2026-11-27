import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, ProviderModel } from '../types';

// Putaran Bersih UI/UX #19 — B-1053 (Lane 3 K-12): form SettingsTab
// tinggal di dalam drawer Providers; menutup drawer sesudah
// mengedit konfigurasi membuang edit senyap. Spec ini mengunci
// penjaga di tingkat drawer: SettingsTab melaporkan keadaan
// kotornya ke induk, dan tutup drawer (Tombol Tutup / Esc / klik
// luar lewat onClose Drawer) memicu konfirmasi buang perubahan.
// Perpustakaan asli (ToastProvider & FocusTrap nyata).
// MERAH di basis 21064052, HIJAU sesudah perbaikan.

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
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
    },
    egress: {
      list: vi.fn(async () => ({ items: [] })),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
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

const bukaTabPengaturan = async () => {
  renderHalaman();
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    }),
  );
  fireEvent.click(await screen.findByRole('tab', { name: /Pengaturan/ }));
  return document.getElementById('provider-settings-display-name') as HTMLInputElement;
};

describe('Providers — penjaga perubahan SettingsTab di drawer (B-1053)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [MODEL] });
  });

  it('konfigurasi diubah lalu Tutup: konfirmasi buang tampil; menolaknya menjaga drawer terbuka', async () => {
    const kolomNama = await bukaTabPengaturan();
    fireEvent.change(kolomNama, { target: { value: 'Nama Berubah' } });

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    expect(
      await screen.findByRole('button', { name: 'Ya, Buang Perubahan' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Ya, Buang Perubahan' })).toBeNull();
    });
    expect(document.getElementById('provider-settings-display-name')).not.toBeNull();
  });

  it('konfigurasi diubah lalu Tutup & buang disetujui: drawer tertutup', async () => {
    const kolomNama = await bukaTabPengaturan();
    fireEvent.change(kolomNama, { target: { value: 'Nama Berubah' } });

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Buang Perubahan' }));

    await waitFor(() => {
      expect(document.getElementById('provider-settings-display-name')).toBeNull();
    });
  });

  it('tanpa perubahan: Tutup langsung menutup tanpa konfirmasi', async () => {
    await bukaTabPengaturan();
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    await waitFor(() => {
      expect(document.getElementById('provider-settings-display-name')).toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Ya, Buang Perubahan' })).toBeNull();
  });
});
