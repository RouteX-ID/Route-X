import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import type { api as ApiClient } from '../../api/client';
import type { Credential, EgressPool, OAuthSession, Provider } from '../../types';

// Putaran Bersih UI/UX #19 — MR-4 (Penjaga aksi):
// - B-1045 (Lane 3 K-04): Select jalur egress per kredensial/sesi
//   memicu PUT tanpa state pending sama sekali — dua penggantian
//   cepat = dua PUT balapan dan respons yang tiba belakangan menang
//   secara diam-diam. Spec ini mengunci: pending per target +
//   serialisasi pilihan-terakhir-menang (PUT kedua untuk target yang
//   sama TIDAK diterbitkan selama PUT pertama berjalan; pilihan
//   terakhir dikirim sesudahnya dan hanya penyelesaian terakhir yang
//   memicu toast + muat ulang).
// - B-1051 (Lane 3 K-10): handleStrategyChange &
//   handleRefreshOAuthSession hanya berpenjaga lapis 2 (tombol
//   nonaktif) — klik kedua yang menembus tombol tidak boleh
//   menerbitkan panggilan kedua (lapis 1 di handler).
// Spec ini MERAH di basis 21064052 dan HIJAU sesudah perbaikan.

const PROVIDER = {
  id: 'prov-uji',
  name: 'uji-provider',
  display_name: 'Provider Uji',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  credential_strategy: 'round_robin',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const KREDENSIAL = [
  {
    id: 'cred-1',
    provider_id: 'prov-uji',
    label: 'Kunci Uji',
    masked_hint: 'sk-****aaaa',
    enabled: true,
    weight: 1,
    egress_pool_id: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Credential[];

const POOLS = [
  { id: 'pool-a', name: 'Pool Alpha', kind: 'http', region: 'sg' },
  { id: 'pool-b', name: 'Pool Beta', kind: 'http', region: 'id' },
] as unknown as EgressPool[];

const SESI_OAUTH = {
  id: 'sesi-1',
  provider_id: 'prov-uji',
  credential_id: 'cred-oauth',
  account_email: 'akun@example.com',
  client_id: 'client-uji',
  redirect_uri: 'https://example.com/callback',
  scopes: [],
  enabled: true,
  egress_pool_id: '',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as OAuthSession;

const mockSetEgress = vi.fn();
const mockSetStrategy = vi.fn();
const mockRefreshOAuth = vi.fn();
const mockLoadDetails = vi.fn(async () => {});
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();

const apiStub = {
  // Review 6466024730: preflight sesi PUT tertunda membaca
  // /me; identitas registri uji ini null, server sama null.
  auth: { me: vi.fn(async () => ({})) },
  credentials: { setEgressPool: (...a: unknown[]) => mockSetEgress(...a) },
  providers: {
    setCredentialStrategy: (...a: unknown[]) => mockSetStrategy(...a),
    refreshOAuth: (...a: unknown[]) => mockRefreshOAuth(...a),
    oauthSessionQuota: vi.fn(async () => ({})),
    toggleOAuthSession: vi.fn(async () => ({})),
    deleteOAuthSession: vi.fn(async () => ({})),
  },
} as unknown as typeof ApiClient;

const renderTab = (sesi: OAuthSession[] = []) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={KREDENSIAL}
      oauthSessions={sesi}
      egressPools={POOLS}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={mockLoadDetails}
      toast={{ success: mockToastSuccess, error: mockToastError, info: vi.fn() }}
      confirmModal={vi.fn(async () => true)}
      api={apiStub}
      copyWithFeedback={vi.fn()}
    />,
  );

function tundaPada<T>(fn: typeof mockSetEgress) {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  fn.mockImplementation(() => promise);
  return { resolve, promise };
}

const pilihEgressKredensial = (labelPool: RegExp) => {
  const pemicu = screen.getByRole('button', {
    name: 'Jalur Keluar (Proksi) untuk kredensial Kunci Uji',
  });
  fireEvent.click(pemicu);
  fireEvent.click(screen.getByRole('option', { name: labelPool }));
};

describe('CredentialsTab — penjaga egress per kredensial (B-1045)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetEgress.mockResolvedValue({});
    mockLoadDetails.mockResolvedValue(undefined);
  });

  it('dua penggantian cepat pada target sama: PUT kedua ditahan sampai PUT pertama selesai, lalu pilihan TERAKHIR yang dikirim', async () => {
    const pertama = tundaPada<Record<string, never>>(mockSetEgress);
    renderTab();

    pilihEgressKredensial(/Pool Alpha/);
    expect(mockSetEgress).toHaveBeenCalledTimes(1);
    expect(mockSetEgress).toHaveBeenLastCalledWith('prov-uji', 'cred-1', 'pool-a');

    // Penggantian kedua selagi PUT pertama berjalan: TIDAK boleh
    // menerbitkan PUT balapan kedua.
    pilihEgressKredensial(/Pool Beta/);
    expect(mockSetEgress).toHaveBeenCalledTimes(1);

    // PUT pertama selesai → pilihan terakhir (Beta) diterbitkan.
    mockSetEgress.mockResolvedValue({});
    await act(async () => {
      pertama.resolve({});
    });
    await waitFor(() => {
      expect(mockSetEgress).toHaveBeenCalledTimes(2);
    });
    expect(mockSetEgress).toHaveBeenLastCalledWith('prov-uji', 'cred-1', 'pool-b');

    // Hanya penyelesaian rantai terakhir yang memicu toast + muat ulang.
    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledTimes(1);
    });
    expect(mockLoadDetails).toHaveBeenCalledTimes(1);
  });
});

describe('CredentialsTab — lapis 1 strategi & refresh OAuth (B-1051)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSetStrategy.mockResolvedValue({});
    mockRefreshOAuth.mockResolvedValue({});
    mockLoadDetails.mockResolvedValue(undefined);
  });

  it('strategi: klik kedua selama PUT berjalan tidak menerbitkan panggilan kedua', async () => {
    const tunda = tundaPada<Record<string, never>>(
      mockSetStrategy as unknown as typeof mockSetEgress,
    );
    renderTab();

    const tombol = screen.getByRole('button', { name: /Priority Failover/ });
    // Dua klik dalam SATU batch act: klik kedua tiba SEBELUM render
    // ulang menonaktifkan tombol — hanya penjaga handler (lapis 1,
    // ref sinkron) yang dapat menahannya; lapis 2 saja lolos 2x.
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(mockSetStrategy).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockSetStrategy).toHaveBeenCalledTimes(1);

    await act(async () => {
      tunda.resolve({});
    });
    await waitFor(() => {
      expect(tombol).not.toBeDisabled();
    });
  });

  it('refresh OAuth: klik kedua selama refresh sesi yang sama berjalan tidak menerbitkan panggilan kedua', async () => {
    const tunda = tundaPada<Record<string, never>>(
      mockRefreshOAuth as unknown as typeof mockSetEgress,
    );
    renderTab([SESI_OAUTH]);

    const tombol = screen.getByRole('button', {
      name: 'Segarkan token akses OAuth sekarang',
    });
    // Dua klik satu batch act (lihat uji strategi di atas).
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(mockRefreshOAuth).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockRefreshOAuth).toHaveBeenCalledTimes(1);

    await act(async () => {
      tunda.resolve({});
    });
    await waitFor(() => {
      expect(tombol).not.toBeDisabled();
    });
  });
});

// Review Blacksmith PR h-black01#1 ronde 5 temuan 6:
// penjaga DELETE sesi OAuth hidup di registry pending
// modul — pindah tab (unmount/remount tab) tidak
// menghidupkan refresh sesi yang DELETE-nya tertahan.
describe('CredentialsTab — DELETE sesi OAuth registry modul (ronde 5)', () => {
  const SESI_2 = {
    ...SESI_OAUTH,
    id: 'sesi-2',
    credential_id: 'cred-oauth-2',
    account_email: 'akun2@example.com',
  } as unknown as OAuthSession;
  const mockDeleteOAuth = vi.fn();
  const apiHapus = {
    ...apiStub,
    providers: {
      setCredentialStrategy: (...a: unknown[]) => mockSetStrategy(...a),
      refreshOAuth: (...a: unknown[]) => mockRefreshOAuth(...a),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: (...a: unknown[]) => mockDeleteOAuth(...a),
    },
  } as unknown as typeof ApiClient;
  const renderTabHapus = (confirmModal = vi.fn(async () => true)) =>
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={KREDENSIAL}
        oauthSessions={[SESI_OAUTH, SESI_2]}
        egressPools={POOLS}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={mockLoadDetails}
        toast={{
          success: mockToastSuccess,
          error: mockToastError,
          info: vi.fn(),
        }}
        confirmModal={confirmModal}
        api={apiHapus}
        copyWithFeedback={vi.fn()}
      />,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    mockRefreshOAuth.mockResolvedValue({});
    mockLoadDetails.mockResolvedValue(undefined);
  });

  it('DELETE sesi-1 tertahan, tab remount — refresh sesi-1 nol POST, sesi-2 bisa, DELETE gagal melepas kunci', async () => {
    let gagalkanDelete!: (e: Error) => void;
    mockDeleteOAuth.mockImplementation(
      () =>
        new Promise<Record<string, never>>((_res, rej) => {
          gagalkanDelete = rej;
        }),
    );
    const pertama = renderTabHapus();
    const hapus = screen.getAllByRole('button', {
      name: 'Hapus akun OAuth dari pool',
    });
    await act(async () => {
      fireEvent.click(hapus[0]);
    });
    expect(mockDeleteOAuth).toHaveBeenCalledWith('prov-uji', 'sesi-1');
    // Pindah tab Model lalu kembali Kredensial = remount.
    pertama.unmount();
    renderTabHapus();

    const segarkan = screen.getAllByRole('button', {
      name: 'Segarkan token akses OAuth sekarang',
    });
    expect(segarkan[0]).toBeDisabled();
    fireEvent.click(segarkan[0]);
    expect(mockRefreshOAuth).not.toHaveBeenCalledWith(
      'prov-uji',
      'sesi-1',
    );
    expect(segarkan[1]).not.toBeDisabled();
    await act(async () => {
      fireEvent.click(segarkan[1]);
    });
    expect(mockRefreshOAuth).toHaveBeenCalledWith('prov-uji', 'sesi-2');

    // DELETE gagal melepas kunci registry.
    await act(async () => {
      gagalkanDelete(new Error('hapus gagal'));
    });
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', {
          name: 'Segarkan token akses OAuth sekarang',
        })[0],
      ).not.toBeDisabled(),
    );
  });

  it('konfirmasi DELETE dibatalkan — kunci registry lepas, refresh bisa lagi', async () => {
    mockDeleteOAuth.mockResolvedValue({});
    renderTabHapus(vi.fn(async () => false));
    const hapus = screen.getAllByRole('button', {
      name: 'Hapus akun OAuth dari pool',
    });
    await act(async () => {
      fireEvent.click(hapus[0]);
    });
    expect(mockDeleteOAuth).not.toHaveBeenCalled();
    const segarkan = screen.getAllByRole('button', {
      name: 'Segarkan token akses OAuth sekarang',
    });
    expect(segarkan[0]).not.toBeDisabled();
    await act(async () => {
      fireEvent.click(segarkan[0]);
    });
    expect(mockRefreshOAuth).toHaveBeenCalledWith('prov-uji', 'sesi-1');
  });
});
