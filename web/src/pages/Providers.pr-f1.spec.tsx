import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider, Credential, OAuthSession } from '../types';

// PR-F1 — FE-22 (issue #49): mutasi kredensial wajib menginvalidasi
// ['providersPoolSummary'] — mencakup handler di Providers.tsx
// (toggle/hapus kredensial) dan mutasi di CredentialsTab (toggle/hapus
// sesi OAuth) yang berjalan lewat callback onMutasiKredensial.
// loadProviderDetails hanya menyegarkan state lokal drawer; tanpa
// invalidasi eksplisit, hitungan akun pada kartu penyedia tampil basi.
// (Bagian ['models'] dari FE-22 gugur sejak konsolidasi Client 6 Des
// 2026: tidak ada lagi konsumen useQuery ['models'] — lihat catatan
// di Providers.tsx handleSyncModels.)

const PROVIDER: Provider = {
  id: 'prov-f1',
  name: 'penyedia-f1',
  display_name: 'Penyedia F1',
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
} as Provider;

const KREDENSIAL: Credential = {
  id: 'kred-f1',
  provider_id: 'prov-f1',
  label: 'Kunci F1',
  masked_hint: 'sk-****f1',
  enabled: true,
  weight: 100,
} as Credential;

const SESI_OAUTH: OAuthSession = {
  id: 'ses-f1',
  provider_id: 'prov-f1',
  credential_id: 'kred-oauth-f1',
  account_email: 'akun@f1.example',
  client_id: 'client-f1',
  redirect_uri: 'https://example.com/callback',
  scopes: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as OAuthSession;

const mockListAll = vi.fn();
const mockCredentialsList = vi.fn();
const mockOAuthList = vi.fn();
const mockToggle = vi.fn();
const mockHapusKredensial = vi.fn();
const mockToggleOAuth = vi.fn();
const mockHapusOAuth = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec).
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      providers: {
        listAll: () => mockListAll(),
        listOAuthSessions: (id: string) => mockOAuthList(id),
        models: async () => ({ items: [] }),
        toggleOAuthSession: (pid: string, sid: string, enabled: boolean) =>
          mockToggleOAuth(pid, sid, enabled),
        deleteOAuthSession: (pid: string, sid: string) => mockHapusOAuth(pid, sid),
      },
      egress: {
        list: async () => ({ items: [] }),
      },
      credentials: {
        list: (id: string) => mockCredentialsList(id),
        toggle: (pid: string, cid: string, enabled: boolean) => mockToggle(pid, cid, enabled),
        delete: (pid: string, cid: string) => mockHapusKredensial(pid, cid),
      },
    },
  };
});

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const mataInvalidasi = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Providers />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { queryClient, mataInvalidasi };
};

const bukaDrawer = async () => {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Penyedia F1',
    }),
  );
};

const dipanggilDenganKunci = (
  mataInvalidasi: { mock: { calls: unknown[][] } },
  kunci: string,
) =>
  mataInvalidasi.mock.calls.some(
    (panggilan: unknown[]) =>
      JSON.stringify((panggilan[0] as { queryKey?: unknown })?.queryKey) ===
      JSON.stringify([kunci]),
  );

describe('Providers — invalidasi cache pasca mutasi (FE-22, PR-F1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROVIDER] });
    mockCredentialsList.mockResolvedValue({ items: [KREDENSIAL] });
    mockOAuthList.mockResolvedValue({ items: [SESI_OAUTH] });
    mockToggle.mockResolvedValue({});
    mockHapusKredensial.mockResolvedValue({});
    mockToggleOAuth.mockResolvedValue({});
    mockHapusOAuth.mockResolvedValue({});
  });

  it('toggle kredensial → invalidateQueries [providersPoolSummary]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Nonaktifkan kunci API ke mode siaga' }),
    );
    await waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dipanggilDenganKunci(mataInvalidasi, 'providersPoolSummary')).toBe(true),
    );
  });

  it('hapus kredensial → invalidateQueries [providersPoolSummary]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus kunci API' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Hapus' }));
    await waitFor(() => expect(mockHapusKredensial).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dipanggilDenganKunci(mataInvalidasi, 'providersPoolSummary')).toBe(true),
    );
  });

  it('toggle sesi OAuth (CredentialsTab) → invalidateQueries [providersPoolSummary]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Nonaktifkan akun OAuth ke mode siaga' }),
    );
    await waitFor(() => expect(mockToggleOAuth).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dipanggilDenganKunci(mataInvalidasi, 'providersPoolSummary')).toBe(true),
    );
  });

  it('hapus sesi OAuth (CredentialsTab) → invalidateQueries [providersPoolSummary]', async () => {
    const { mataInvalidasi } = renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Hapus akun OAuth dari pool' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Hapus Akun' }));
    await waitFor(() => expect(mockHapusOAuth).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dipanggilDenganKunci(mataInvalidasi, 'providersPoolSummary')).toBe(true),
    );
  });

  // Review Blacksmith PR h-black01#1 ronde 2 temuan 5:
  // ringkasan pool agregat Promise.all — respons penyedia B
  // tertunda selagi operator menonaktifkan kredensial A.
  // Invalidasi biasa memakai ulang promise agregat lama
  // sehingga kartu A tetap "1 Kredensial Aktif"; helper
  // cancel+invalidate memaksa bacaan pascamutasi.
  it('ringkasan B tertunda + toggle kredensial A: kartu A menampilkan 0 kredensial aktif sesudah mutasi', async () => {
    const PROVIDER_B = {
      ...PROVIDER,
      id: 'prov-f1-b',
      name: 'penyedia-f1-b',
      display_name: 'Penyedia F1 B',
    } as Provider;
    let kredensialAktif = true;
    let selesaikanB!: (v: { items: Credential[] }) => void;
    let jumlahPanggilanB = 0;
    mockListAll.mockResolvedValue({ items: [PROVIDER, PROVIDER_B] });
    mockOAuthList.mockResolvedValue({ items: [] });
    mockCredentialsList.mockImplementation(async (id: string) => {
      if (id === PROVIDER_B.id) {
        jumlahPanggilanB += 1;
        if (jumlahPanggilanB === 1) {
          return new Promise<{ items: Credential[] }>((res) => {
            selesaikanB = res;
          });
        }
        return { items: [] };
      }
      return { items: [{ ...KREDENSIAL, enabled: kredensialAktif }] };
    });
    mockToggle.mockImplementation(async () => {
      kredensialAktif = false;
      return {};
    });

    renderHalaman();
    await bukaDrawer();
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Nonaktifkan kunci API ke mode siaga',
      }),
    );
    await waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));

    // Angka kartu A benar sesudah mutasi, bukan hanya
    // invalidateQueries terpanggil.
    expect(
      await screen.findByText(/0 Kredensial Aktif/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/1 Kredensial Aktif/)).toBeNull();

    // Respons agregat lama yang tiba belakangan tidak
    // menghidupkan angka lama.
    selesaikanB({ items: [] });
    await waitFor(() =>
      expect(screen.getByText(/0 Kredensial Aktif/)).toBeInTheDocument(),
    );
    expect(screen.queryByText(/1 Kredensial Aktif/)).toBeNull();
  });
});
