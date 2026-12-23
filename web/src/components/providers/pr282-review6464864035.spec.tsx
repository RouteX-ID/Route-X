import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import {
  catatIdentitasSesi,
  identitasSesiKini,
} from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type {
  Credential,
  EgressPool,
  OAuthSession,
  Provider,
} from '../../types';

// Review CodeRabbit 6464864035 (PR #282):
// 1. Nilai terlihat pilihan OAuth diambil dari baris
//    kredensial yang dimuat terpisah dan bisa lebih lama
//    assignment-nya dari yang selector OAuth tampilkan —
//    antrean menolak perubahan sah sebagai konflik konsol
//    lain. Nilai terlihat kini diteruskan selector
//    pemrakarsa dari barisnya sendiri (OAuth maupun standar).
// 2. Hasil PUT rantai pendahulu tidak dikenal rantai
//    penerus (pergantian sesi maupun penutupan biasa) —
//    assignment hasil PUT pendahulu terbaca penerus sebagai
//    perubahan konsol lain dan pilihan penerus dibuang.
//    Pembanding itu kini diwarisi penerus sesudah penahanan
//    lepas; perubahan eksternal sungguhan tetap konflik.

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

const SESI = {
  id: 'sesi-1',
  provider_id: 'prov-uji',
  credential_id: 'cred-1',
  account_email: 'akun@example.com',
  client_id: 'client-uji',
  redirect_uri: 'https://example.com/callback',
  scopes: [],
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as OAuthSession;

const KREDENSIAL = {
  id: 'cred-1',
  provider_id: 'prov-uji',
  label: 'Kunci Uji',
  is_primary: true,
  enabled: true,
  priority: 0,
  auth_failures: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Credential;

const buatPool = (id: string, name: string) =>
  ({ id, name, kind: 'http', region: '' }) as unknown as EgressPool;
const POOL_A = buatPool('pool-a', 'Pool Alpha');
const POOL_B = buatPool('pool-b', 'Pool Beta');
const POOL_C = buatPool('pool-c', 'Pool Gamma');
const POOL_D = buatPool('pool-d', 'Pool Delta');
const SEMUA_POOL = [POOL_A, POOL_B, POOL_C, POOL_D];

const buatApi = (overrides: {
  setEgressPool?: unknown;
  listCredentials?: unknown;
}) =>
  ({
    // Review 6466024730: preflight sesi PUT/fetch tertunda
    // membaca /me — mock server mengembalikan identitas
    // sesi registri kini (sesi yang sama), kecuali uji
    // yang menimpa auth.me sendiri.
    auth: {
      me: vi.fn(async () => ({
        session_id: identitasSesiKini() ?? undefined,
      })),
    },
    credentials: {
      setEgressPool: overrides.setEgressPool ?? vi.fn(async () => ({})),
      list:
        overrides.listCredentials ??
        vi.fn(async () => ({
          items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
        })),
    },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
    },
  }) as unknown as typeof ApiClient;

type ToastUji = {
  success: (msg: string, title?: string) => void;
  error: (msg: string, title?: string) => void;
  info: (msg: string, title?: string) => void;
};

const renderTabOAuth = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void>,
  toast: ToastUji,
  opsi: {
    sesi?: OAuthSession;
    kredensial?: Credential[];
  } = {},
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={opsi.kredensial ?? []}
      oauthSessions={[opsi.sesi ?? SESI]}
      egressPools={SEMUA_POOL}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={loadProviderDetails}
      toast={toast}
      confirmModal={vi.fn(async () => true)}
      api={api}
      copyWithFeedback={vi.fn()}
    />,
  );

const renderTabStandar = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void>,
  toast: ToastUji,
  kredensial: Credential = KREDENSIAL,
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[kredensial]}
      oauthSessions={[]}
      egressPools={SEMUA_POOL}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={loadProviderDetails}
      toast={toast}
      confirmModal={vi.fn(async () => true)}
      api={api}
      copyWithFeedback={vi.fn()}
    />,
  );

const pilihPoolOAuth = async (nama: RegExp) => {
  fireEvent.click(
    screen.getByRole('button', {
      name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
    }),
  );
  const opsi = await screen.findByRole('option', { name: nama });
  await act(async () => {
    fireEvent.click(opsi);
  });
};

const pilihPoolStandar = async (nama: RegExp) => {
  fireEvent.click(
    screen.getByRole('button', {
      name: /Jalur Keluar \(Proksi\) untuk kredensial Kunci Uji/,
    }),
  );
  const opsi = await screen.findByRole('option', { name: nama });
  await act(async () => {
    fireEvent.click(opsi);
  });
};

const ariaBusyOAuth = () =>
  screen
    .getByRole('button', {
      name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
    })
    .closest('[aria-busy]')
    ?.getAttribute('aria-busy');

// Reload yang panggilan pertamanya tertahan sampai dilepas
// uji; panggilan berikutnya langsung selesai.
const buatReloadPertamaTertahan = () => {
  let selesaikan!: () => void;
  let jumlah = 0;
  const loadProviderDetails = vi.fn(() => {
    jumlah += 1;
    if (jumlah === 1) {
      return new Promise<void>((res) => {
        selesaikan = res;
      });
    }
    return Promise.resolve();
  });
  return {
    loadProviderDetails,
    selesaikanReloadPertama: () => selesaikan(),
  };
};

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6464864035 temuan 1 — nilai terlihat dari selector pemrakarsa', () => {
  it('OAuth: baris kredensial lebih lama (pool-a) dari selector sesi (pool-b) tidak menolak pilihan antrean sah', async () => {
    // PUT pertama gagal (server tetap pool-b, sama dengan
    // yang selector OAuth tampilkan); rekonsiliasinya
    // tertahan sehingga pilihan kedua mengantre berisiko.
    let jumlahPut = 0;
    const setEgressPool = vi.fn(() => {
      jumlahPut += 1;
      if (jumlahPut === 1) {
        return Promise.reject(new Error('jaringan putus'));
      }
      return Promise.resolve({});
    });
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const reload = buatReloadPertamaTertahan();
    // Daftar kredensial terbaca sebelum konsol lain
    // memperbarui assignment ke pool-b; daftar sesi sesudahnya.
    const opsiTampil = {
      sesi: { ...SESI, egress_pool_id: 'pool-b' } as OAuthSession,
      kredensial: [
        { ...KREDENSIAL, egress_pool_id: 'pool-a' } as Credential,
      ],
    };

    const instancePertama = renderTabOAuth(
      api,
      reload.loadProviderDetails,
      toast,
      opsiTampil,
    );
    await pilihPoolOAuth(/Pool Gamma/);
    await waitFor(() =>
      expect(reload.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();

    // Pilihan antrean dari selector OAuth yang menampilkan
    // pool-b; server masih pool-b — bukan konflik.
    renderTabOAuth(api, reload.loadProviderDetails, toast, opsiTampil);
    await pilihPoolOAuth(/Pool Delta/);
    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-c'],
      ['prov-uji', 'cred-1', 'pool-d'],
    ]);
    expect(toast.info).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });

  it('standar (sapuan): pilihan antrean mencatat assignment baris kredensial yang ditampilkan', async () => {
    let jumlahPut = 0;
    const setEgressPool = vi.fn(() => {
      jumlahPut += 1;
      if (jumlahPut === 1) {
        return Promise.reject(new Error('jaringan putus'));
      }
      return Promise.resolve({});
    });
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const reload = buatReloadPertamaTertahan();
    const kredensialTampil = {
      ...KREDENSIAL,
      egress_pool_id: 'pool-b',
    } as Credential;

    const instancePertama = renderTabStandar(
      api,
      reload.loadProviderDetails,
      toast,
      kredensialTampil,
    );
    await pilihPoolStandar(/Pool Gamma/);
    await waitFor(() =>
      expect(reload.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();

    renderTabStandar(
      api,
      reload.loadProviderDetails,
      toast,
      kredensialTampil,
    );
    await pilihPoolStandar(/Pool Delta/);
    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-c'],
      ['prov-uji', 'cred-1', 'pool-d'],
    ]);
    expect(toast.info).not.toHaveBeenCalled();
  });
});

describe('review 6464864035 temuan 2 — hasil PUT pendahulu dikenal rantai penerus', () => {
  // Skenario persis temuan: tampilan pool-a, PUT ke pool-b
  // terbang saat sesi berganti; sesi baru masih membaca
  // pool-a, operator memilih pool-c, penerus menunggu;
  // PUT lama menyimpan pool-b.
  const buatSkenarioPergantianSesi = async (
    assignmentSesudahPutLama: string,
  ) => {
    catatIdentitasSesi('sesi-masuk-1');
    let selesaikanPutLama!: () => void;
    let jumlahPut = 0;
    const setEgressPool = vi.fn(() => {
      jumlahPut += 1;
      if (jumlahPut === 1) {
        return new Promise<Record<string, never>>((res) => {
          selesaikanPutLama = () => res({});
        });
      }
      return Promise.resolve({});
    });
    const listCredentials = vi.fn(async () => ({
      items: [
        { id: 'cred-1', egress_pool_id: assignmentSesudahPutLama },
      ],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const loadProviderDetails = vi.fn(async () => {});
    const sesiTampil = {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession;

    const instancePertama = renderTabOAuth(
      api,
      loadProviderDetails,
      toast,
      { sesi: sesiTampil },
    );
    await pilihPoolOAuth(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-masuk-2');
    });
    instancePertama.unmount();
    renderTabOAuth(api, loadProviderDetails, toast, {
      sesi: sesiTampil,
    });
    await pilihPoolOAuth(/Pool Gamma/);
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    // Penerus menunggu PUT lama selesai (satu penulis).
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(ariaBusyOAuth()).toBe('true');

    await act(async () => {
      selesaikanPutLama();
    });
    return { setEgressPool, toast };
  };

  it('pergantian sesi: PUT pendahulu menyimpan pool-b bukan konflik — PUT penerus ke pool-c terkirim', async () => {
    const { setEgressPool, toast } =
      await buatSkenarioPergantianSesi('pool-b');

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-b'],
      ['prov-uji', 'cred-1', 'pool-c'],
    ]);
    expect(toast.info).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });

  it('pergantian sesi: assignment lain (pool-d) sesudah PUT pendahulu tetap konflik konsol lain', async () => {
    const { setEgressPool, toast } =
      await buatSkenarioPergantianSesi('pool-d');

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /berubah dari konsol lain.*belum diterapkan/,
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });

  it('penutupan biasa (sapuan): penerus sesudah rantai menutup mewarisi hasil PUT pendahulu', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const reloadLama = buatReloadPertamaTertahan();
    const reloadPenerima = buatReloadPertamaTertahan();
    const sesiTampil = {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession;

    // PUT pool-b selesai; rekonsiliasi loop tertahan.
    const instancePertama = renderTabOAuth(
      api,
      reloadLama.loadProviderDetails,
      toast,
      { sesi: sesiTampil },
    );
    await pilihPoolOAuth(/Pool Beta/);
    await waitFor(() =>
      expect(reloadLama.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();

    // Instance penerima masih menampilkan pool-a dan memilih
    // pool-b lagi (target sama, melebur sesudah verifikasi);
    // rantai masuk finally dan rekonsiliasi penerima
    // tertahan — rantai sedang menutup.
    const instancePenerima = renderTabOAuth(
      api,
      reloadPenerima.loadProviderDetails,
      toast,
      { sesi: sesiTampil },
    );
    await pilihPoolOAuth(/Pool Beta/);
    await act(async () => {
      reloadLama.selesaikanReloadPertama();
    });
    await waitFor(() =>
      expect(reloadPenerima.loadProviderDetails).toHaveBeenCalledTimes(1),
    );

    // Review 6466024730: hasil PUT pendahulu yang sudah
    // selesai hanya dikenal penerus dari nilai terlihat
    // selector pemrakarsa saat pilihan diterima, bukan GET
    // snapshot yang baru dimulai. Tampilan yang sudah
    // menyusul hasil pendahulu (pool-b) adalah bukti itu;
    // pilihan penerus dari tampilan pool-b, server pool-b
    // adalah hasil PUT pendahulu, bukan konsol lain.
    instancePenerima.unmount();
    renderTabOAuth(api, reloadPenerima.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-b' } as OAuthSession,
    });
    await pilihPoolOAuth(/Pool Gamma/);
    await act(async () => {
      reloadPenerima.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-b'],
      ['prov-uji', 'cred-1', 'pool-c'],
    ]);
    expect(toast.info).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });
});
