import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import {
  catatIdentitasSesi,
  identitasSesiKini,
} from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6462316853 (PR #282):
// 1. Antrean egress registry modul tanpa identitas sesi
//    pemrakarsa: sign-out lalu sign-in di dokumen yang sama
//    sebelum rekonsiliasi melepas antrean membuat PUT
//    antrean terbit memakai cookie/CSRF sesi penerus.
//    Pilihan tertunda terikat sesi pemrakarsa dan dibuang
//    jujur (tanpa toast, pending + penjaga keluar-dokumen
//    lepas) saat sesi itu berakhir.
// 2. Pilihan tertunda menimpa assignment lebih baru konsol
//    lain: sebelum PUT pilihan antrean diterbitkan, baca
//    assignment server kini; berbeda dari yang operator
//    lihat saat memilih dan dari targetnya → jangan timpa
//    senyap, segarkan tampilan, beri tahu operator
//    pilihannya belum diterapkan. Kini sama dengan target →
//    lebur. Tak terbaca → pilihan tertunda tidak diterbitkan
//    buta.
// 3. Rekonsiliasi instance penerima: callback instance
//    penerima pilihan antrean disimpan bersama pilihan dan
//    dijalankan saat rantai selesai sebelum pending penerima
//    dilepas, bukan closure instance halaman lama.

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

const POOL_A = {
  id: 'pool-a',
  name: 'Pool Alpha',
  kind: 'http',
  region: '',
} as unknown as EgressPool;

const POOL_B = {
  id: 'pool-b',
  name: 'Pool Beta',
  kind: 'http',
  region: '',
} as unknown as EgressPool;

const POOL_C = {
  id: 'pool-c',
  name: 'Pool Gamma',
  kind: 'http',
  region: '',
} as unknown as EgressPool;

const buatApi = (overrides: {
  setEgressPool?: unknown;
  listCredentials?: unknown;
  oauthSessionQuota?: unknown;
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
      oauthSessionQuota:
        overrides.oauthSessionQuota ?? vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
    },
  }) as unknown as typeof ApiClient;

const renderTab = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void> = vi.fn(async () => {}),
  toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  sesi: OAuthSession = SESI,
  ekstra: Record<string, unknown> = {},
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[]}
      oauthSessions={[sesi]}
      egressPools={[POOL_A, POOL_B, POOL_C]}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={loadProviderDetails}
      toast={toast}
      confirmModal={vi.fn(async () => true)}
      api={api}
      copyWithFeedback={vi.fn()}
      {...ekstra}
    />,
  );

const pilihPool = async (nama: RegExp) => {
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

const ariaBusySelector = () =>
  screen
    .getByRole('button', {
      name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
    })
    .closest('[aria-busy]')
    ?.getAttribute('aria-busy');

const peristiwaBeforeUnload = () => {
  const peristiwa = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(peristiwa);
  return peristiwa.defaultPrevented;
};

// Reload pertama tertahan (rekonsiliasi masih pending),
// reload berikutnya langsung selesai.
const buatReloadTertahan = () => {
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
  return { loadProviderDetails, selesaikanReloadPertama: () => selesaikan() };
};

afterEach(() => {
  // Identitas sesi registri modul tidak bocor antar uji.
  catatIdentitasSesi(null);
});

describe('review 6462316853 — antrean egress terikat sesi pemrakarsa', () => {
  it('logout lalu login sesi penerus sebelum antrean terkuras: pilihan antrean dibuang, pending + penjaga lepas, tanpa toast; pilihan sesi penerus tetap terbit', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const setEgressPool = vi.fn(async () => ({}));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool });

    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession);
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(ariaBusySelector()).toBe('true');
    expect(peristiwaBeforeUnload()).toBe(true);

    // Sesi pemrakarsa berakhir lalu sesi penerus masuk di
    // dokumen yang sama sebelum rekonsiliasi selesai.
    await act(async () => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-masuk-2');
    });
    expect(ariaBusySelector()).toBe('false');
    expect(peristiwaBeforeUnload()).toBe(false);

    await act(async () => {
      selesaikanReloadPertama();
    });
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });

    // PUT antrean pool-b tidak pernah terbit di bawah sesi
    // penerus dan tidak ada toast sukses/gagal palsu.
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();

    // Pilihan baru sesi penerus sendiri tetap diterbitkan.
    await pilihPool(/Pool Gamma/);
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    expect(setEgressPool).toHaveBeenLastCalledWith(
      'prov-uji',
      'cred-1',
      'pool-c',
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  });

  it('sapuan: fetch kuota yang menahan di belakang muat lama tidak terbit sesudah sesi berganti', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const oauthSessionQuota = vi.fn(async () => ({}));
    const api = buatApi({ oauthSessionQuota });
    let selesaikanMuatLama!: () => void;
    const selesaiMuatLama = new Promise<void>((res) => {
      selesaikanMuatLama = res;
    });
    const kuotaBerjalanRef = {
      current: new Map([
        ['sesi-1', { token: '0:0', selesai: selesaiMuatLama }],
      ]),
    };
    const epochReloadKuotaRef = {
      current: new Map([['prov-uji', 1]]),
    };
    renderTab(api, vi.fn(async () => {}), {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    }, SESI, {
      kuotaPerSesi: {},
      setKuotaPerSesi: vi.fn(),
      kuotaBerjalanRef,
      epochReloadKuotaRef,
    });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    );
    await act(async () => {
      catatIdentitasSesi('sesi-masuk-2');
      selesaikanMuatLama();
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(oauthSessionQuota).not.toHaveBeenCalled();
  });
});

describe('review 6462316853 — pilihan tertunda tidak menimpa assignment konsol lain', () => {
  it('assignment kini pool-c dari konsol lain: PUT antrean pool-b tidak diterbitkan, tampilan disegarkan, operator diberi tahu belum diterapkan', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-c' }],
    }));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    // Remount menampilkan pool-a; operator memilih pool-b
    // selagi rekonsiliasi pending. Konsol lain menyimpan
    // pool-c sebelum antrean terkuras.
    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession);
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /berubah dari konsol lain.*belum diterapkan/,
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    // Tampilan disegarkan ke keadaan server sesudah konflik
    // (reload rekonsiliasi + rekonsiliasi akhir penerima).
    expect(loadProviderDetails).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(peristiwaBeforeUnload()).toBe(false);
  });

  it('pilihan tertunda target-sama dengan assignment kini konsol lain: verifikasi tidak menerbitkan PUT penimpa', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-c' }],
    }));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-b',
    } as OAuthSession);
    await pilihPool(/Pool Alpha/);

    await act(async () => {
      selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(loadProviderDetails).toHaveBeenCalledTimes(2);
  });

  it('assignment kini sudah sama dengan target pilihan tertunda: lebur tanpa PUT kedua, toast sukses jujur', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession);
    await pilihPool(/Pool Beta/);

    await act(async () => {
      selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(toast.info).not.toHaveBeenCalled();
    expect(loadProviderDetails).toHaveBeenCalledTimes(2);
  });

  it('assignment kini tidak terbaca: pilihan tertunda tidak diterbitkan buta', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => {
      throw new Error('jaringan putus');
    });
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession);
    await pilihPool(/Pool Beta/);

    await act(async () => {
      selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(/belum diterapkan/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('review 6462316853 — rekonsiliasi instance penerima sebelum pending lepas', () => {
  it('koalesensi pilihan penerima: callback halaman penerima berjalan dan pending penerima baru lepas sesudahnya', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
    }));
    const { loadProviderDetails: loadLama, selesaikanReloadPertama } =
      buatReloadTertahan();
    // Reload halaman penerima tertahan sampai dilepas uji.
    let selesaikanLoadPenerima!: () => void;
    const loadPenerima = vi.fn(
      () =>
        new Promise<void>((res) => {
          selesaikanLoadPenerima = res;
        }),
    );
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    const instancePertama = renderTab(api, loadLama, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadLama).toHaveBeenCalledTimes(1));

    // Pindah halaman lalu kembali: instance penerima memilih
    // pool-a lagi (target sama, melebur sesudah verifikasi).
    instancePertama.unmount();
    renderTab(api, loadPenerima, toast, {
      ...SESI,
      egress_pool_id: 'pool-b',
    } as OAuthSession);
    await pilihPool(/Pool Alpha/);
    expect(ariaBusySelector()).toBe('true');

    await act(async () => {
      selesaikanReloadPertama();
    });

    // Rantai selesai melebur, tetapi pending penerima TIDAK
    // lepas sebelum rekonsiliasi halaman penerima selesai —
    // halaman baru disegarkan assignment-nya lebih dulu.
    await waitFor(() => expect(loadPenerima).toHaveBeenCalledTimes(1));
    expect(ariaBusySelector()).toBe('true');
    expect(toast.success).not.toHaveBeenCalled();

    await act(async () => {
      selesaikanLoadPenerima();
    });
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(loadLama).toHaveBeenCalledTimes(1);
  });
});
