import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Providers } from './pages/Providers';
import { Login } from './pages/Login';
import type { Provider } from './types';

// Putaran Bersih UI/UX #20 — spec pengunci MR-2 (Struktur & overlay).
// Ditulis DULU di atas basis 31899c16 dan dibuktikan MERAH di sana:
// - B-1069: pindah tab drawer Providers membuang edit kotor
//   SettingsTab tanpa konfirmasi — ketiga tombol tab memanggil
//   setDrawerTab langsung; penjaga B-1053 hanya membungkus tutup
//   drawer, bukan pindah tab.
// - B-1071: <main role="main"> redundan di Login & ChangePassword.
// Perpustakaan asli — FocusTrap NYATA (tanpa mock focus-trap);
// confirmModal dimock seperti pola spec B-1053
// (uiux19-penjaga-drawer.spec.tsx): yang dikunci adalah pemanggilan
// penjaga + pilihan yang ditawarkannya + keadaan tab sesudahnya.

const mockConfirm = vi.fn(async (_opsi: { title: string }) => false);
const mockToast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast, confirmModal: mockConfirm })) };
});

const mockLogin = vi.fn();
vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    refresh: vi.fn(async () => {}),
    logout: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
  }),
}));

const mockProvidersListAll = vi.fn(async () => ({ items: [PROVIDER_UJI] }));
const mockEgressList = vi.fn(async () => ({ items: [] }));
const mockCredentialsList = vi.fn(async () => ({ items: [] }));
const mockProvidersModels = vi.fn(async () => ({ items: [] }));
const mockListOAuthSessions = vi.fn(async () => ({ items: [] }));

vi.mock('./api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  ApiError: class extends Error {},
  api: {
    auth: {
      setupHint: vi.fn(async () => ({ has_default_admin: false, default_email: null })),
      changePassword: vi.fn(async () => ({})),
    },
    providers: {
      listAll: (...a: unknown[]) => mockProvidersListAll(...(a as [])),
      models: (...a: unknown[]) => mockProvidersModels(...(a as [])),
      listOAuthSessions: (...a: unknown[]) => mockListOAuthSessions(...(a as [])),
      update: vi.fn(async () => ({})),
      probe: vi.fn(async () => ({ status: 'healthy', latency_ms: 1 })),
      toggle: vi.fn(async () => ({})),
      syncModels: vi.fn(async () => ({ count: 0 })),
    },
    egress: {
      list: (...a: unknown[]) => mockEgressList(...(a as [])),
    },
    credentials: {
      list: (...a: unknown[]) => mockCredentialsList(...(a as [])),
    },
  },
}));

const PROVIDER_UJI: Provider = {
  id: 'prov-uji-1',
  name: 'manual-uji',
  display_name: 'Penyedia Uji',
  kind: 'manual',
  base_url: 'https://api.contoh.test/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as Provider;

function renderProviders() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <Providers />
    </QueryClientProvider>,
  );
}

// Buka drawer langsung di tab Pengaturan lewat tombol kartu
// "Buka pengaturan penyedia …" (ProviderCard), lalu kembalikan
// input Nama Tampilan SettingsTab.
async function bukaDrawerPengaturan() {
  renderProviders();
  const tombolBuka = await screen.findByRole('button', {
    name: 'Buka pengaturan penyedia Penyedia Uji',
  });
  fireEvent.click(tombolBuka);
  const inputNama = (await screen.findByLabelText('Nama Tampilan')) as HTMLInputElement;
  expect(inputNama.value).toBe('Penyedia Uji');
  return inputNama;
}

function tabAktif(id: string) {
  return document.getElementById(id)?.getAttribute('aria-selected') === 'true';
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConfirm.mockResolvedValue(false);
});

// ---------------------------------------------------------------- B-1069
describe('B-1069 — pindah tab drawer Providers tidak boleh membuang edit kotor tanpa tanya', () => {
  it('edit kotor lalu pindah tab: konfirmasi buang dipicu, tab tetap di Pengaturan', async () => {
    const inputNama = await bukaDrawerPengaturan();
    fireEvent.change(inputNama, { target: { value: 'Nama Baru Belum Disimpan' } });
    expect(inputNama.value).toBe('Nama Baru Belum Disimpan');

    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    // Pilihan yang ditawarkan wajib sama dengan penjaga tutup (B-1053):
    // buang & pindah, atau tetap di sini.
    expect(mockConfirm.mock.calls[0][0]).toMatchObject({
      title: expect.stringContaining('Buang Perubahan'),
      confirmText: expect.stringContaining('Pindah'),
      cancelText: 'Tetap di Sini',
    });
    // Operator belum menjawab (mock menolak) — tab tidak berpindah
    // dan editnya masih utuh.
    expect(tabAktif('provider-tab-settings')).toBe(true);
    expect(tabAktif('provider-tab-models')).toBe(false);
    expect((screen.getByLabelText('Nama Tampilan') as HTMLInputElement).value).toBe(
      'Nama Baru Belum Disimpan',
    );
  });

  it('"Tetap di Sini" mempertahankan edit; "Buang & Pindah" membuangnya saat kembali', async () => {
    const inputNama = await bukaDrawerPengaturan();
    fireEvent.change(inputNama, { target: { value: 'Nama Baru Belum Disimpan' } });

    // Tolak pembuangan: tetap di Pengaturan, edit utuh.
    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledTimes(1);
    });
    expect(tabAktif('provider-tab-settings')).toBe(true);
    expect((screen.getByLabelText('Nama Tampilan') as HTMLInputElement).value).toBe(
      'Nama Baru Belum Disimpan',
    );

    // Setujui pembuangan: pindah ke Model; kembali ke Pengaturan
    // form terinisialisasi ulang dari nilai tersimpan.
    mockConfirm.mockResolvedValue(true);
    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    await waitFor(() => {
      expect(tabAktif('provider-tab-models')).toBe(true);
    });
    expect(screen.queryByLabelText('Nama Tampilan')).toBeNull();
    fireEvent.click(document.getElementById('provider-tab-settings') as HTMLElement);
    const inputUlang = (await screen.findByLabelText('Nama Tampilan')) as HTMLInputElement;
    expect(inputUlang.value).toBe('Penyedia Uji');
  });

  it('form bersih: pindah tab langsung tanpa konfirmasi', async () => {
    await bukaDrawerPengaturan();
    fireEvent.click(document.getElementById('provider-tab-models') as HTMLElement);
    await waitFor(() => {
      expect(tabAktif('provider-tab-models')).toBe(true);
    });
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('klik tab yang sudah aktif saat form kotor: no-op tanpa konfirmasi', async () => {
    const inputNama = await bukaDrawerPengaturan();
    fireEvent.change(inputNama, { target: { value: 'Nama Baru Belum Disimpan' } });
    fireEvent.click(document.getElementById('provider-tab-settings') as HTMLElement);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(tabAktif('provider-tab-settings')).toBe(true);
    expect((screen.getByLabelText('Nama Tampilan') as HTMLInputElement).value).toBe(
      'Nama Baru Belum Disimpan',
    );
  });
});

// ---------------------------------------------------------------- B-1071
describe('B-1071 — <main> pra-shell tanpa role="main" redundan', () => {
  it('sumber Login dan ChangePassword tidak mengandung role="main"', () => {
    for (const berkas of ['src/pages/Login.tsx', 'src/pages/ChangePassword.tsx']) {
      const isi = readFileSync(join(process.cwd(), berkas), 'utf-8');
      expect(isi).not.toContain('role="main"');
    }
  });

  it('DOM Login: tepat 1 <main> dan 1 <h1>', () => {
    render(<Login />);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});
