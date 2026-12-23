import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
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
import type { KeadaanKuotaSesi, MuatKuotaBerjalan } from './types';

// Review CodeRabbit 6463615657 (PR #282):
// A. Rantai penerus yang menunggu rantai lama menutup
//    menerbitkan target pilihan pertamanya walau operator
//    sudah menggantinya selagi menunggu — target dibaca
//    dari pilihanTerakhir bersama generasinya sesudah
//    penahanan selesai.
// B. Cleanup rantai lama melepas pending ID yang sama
//    dengan rantai penerus — pending diikat identitas
//    rantai (selector OAuth + kredensial standar).
// 9555. Pendengar sesi menghapus entri registry sebelum PUT
//    lama selesai — pilihan sesi penerus tidak menunggu dan
//    kedua PUT bisa bersamaan. Entri bertahan sampai finally.
// 9574. Pilihan rantai penerus yang menunggu penutupan tidak
//    ditandai berisiko — cek konflik konsol lain dilewati.
// 9602. Muat kuota usang (sesi/generasi/epoch) meninggalkan
//    memuat:true — tombol Kuota terkunci sampai reload.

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

const KUOTA_OK = {
  session_id: 'sesi-1',
  account_email: 'akun@example.com',
  status: 'ok',
  diambil_pada: new Date().toISOString(),
  dari_cache: true,
  groups: [],
};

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
        overrides.oauthSessionQuota ?? vi.fn(async () => KUOTA_OK),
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
  toast: ToastUji = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  sesi: OAuthSession = SESI,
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
    />,
  );

const renderTabStandar = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void>,
  toast: ToastUji = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  kredensial: Credential = KREDENSIAL,
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[kredensial]}
      oauthSessions={[]}
      egressPools={[POOL_A, POOL_B, POOL_C]}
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

const ariaBusyStandar = () =>
  screen
    .getByRole('button', {
      name: /Jalur Keluar \(Proksi\) untuk kredensial Kunci Uji/,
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

// Keadaan rantai lama MENUTUP: PUT pool-a selesai,
// rekonsiliasi loop tertahan; instance penerima memilih
// pool-a lagi (koalesensi target sama); reload loop dilepas
// sehingga rantai masuk finally dan rekonsiliasi penerima
// (tertahan) berjalan — pilihan berikutnya membuka rantai
// penerus yang menunggu rantai lama benar-benar selesai.
const buatKeadaanMenutupOAuth = async (
  api: ReturnType<typeof buatApi>,
  toast: ToastUji,
) => {
  const reloadLama = buatReloadPertamaTertahan();
  const reloadPenerima = buatReloadPertamaTertahan();
  const instancePertama = renderTabOAuth(
    api,
    reloadLama.loadProviderDetails,
    toast,
  );
  await pilihPoolOAuth(/Pool Alpha/);
  await waitFor(() =>
    expect(reloadLama.loadProviderDetails).toHaveBeenCalledTimes(1),
  );
  instancePertama.unmount();
  // Instance penerima menampilkan pool-b dan memilih pool-a
  // lagi (target sama dengan PUT rantai lama, melebur
  // sesudah verifikasi assignment pool-a).
  renderTabOAuth(api, reloadPenerima.loadProviderDetails, toast, {
    ...SESI,
    egress_pool_id: 'pool-b',
  } as OAuthSession);
  await pilihPoolOAuth(/Pool Alpha/);
  await act(async () => {
    reloadLama.selesaikanReloadPertama();
  });
  await waitFor(() =>
    expect(reloadPenerima.loadProviderDetails).toHaveBeenCalledTimes(1),
  );
  return {
    selesaikanRekonsiliasiPenerima:
      reloadPenerima.selesaikanReloadPertama,
    loadPenerima: reloadPenerima.loadProviderDetails,
  };
};

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6463615657 — rantai penerus membaca target terakhir sesudah penahanan', () => {
  it('arsitektur A: pilihan kedua selagi penerus menunggu mengganti antrean — hanya pool terakhir yang di-PUT', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    let assignmentServer: string | null = 'pool-a';
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: assignmentServer }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const { selesaikanRekonsiliasiPenerima } =
      await buatKeadaanMenutupOAuth(api, toast);
    // Assignment server kini sama dengan yang instance
    // penerima tampilkan (pool-b) saat pilihan penerus dibuat.
    assignmentServer = 'pool-b';

    // Pilihan pertama membuka rantai penerus yang menunggu;
    // pilihan kedua mengganti nilai antreannya selagi
    // penahanan. Pool Beta tidak boleh pernah diterbitkan.
    await pilihPoolOAuth(/Pool Beta/);
    await pilihPoolOAuth(/Pool Gamma/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanRekonsiliasiPenerima();
    });
    // Toast rantai lama + toast rantai penerus.
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-c'],
    ]);
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });

  it('9574: assignment konsol lain berubah selagi penerus menunggu — cek konflik menghentikan PUT penerus', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    let assignmentServer: string | null = 'pool-a';
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: assignmentServer }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const { selesaikanRekonsiliasiPenerima } =
      await buatKeadaanMenutupOAuth(api, toast);
    assignmentServer = 'pool-b';

    await pilihPoolOAuth(/Pool Gamma/);
    // Konsol lain menyimpan pool-a selagi rantai penerus
    // menunggu rantai lama menutup.
    assignmentServer = 'pool-a';
    await act(async () => {
      selesaikanRekonsiliasiPenerima();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /berubah dari konsol lain.*belum diterapkan/,
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    // Hanya toast rantai lama; pilihan penerus belum diterapkan.
    expect(toast.success).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });
});

describe('review 6463615657 — pending rantai penerus tidak dilepas cleanup rantai lama', () => {
  it('arsitektur B (OAuth): aria-busy tetap true selagi PUT penerus berjalan sesudah cleanup lama', async () => {
    let selesaikanPutPenerus!: () => void;
    let jumlahPut = 0;
    const setEgressPool = vi.fn(() => {
      jumlahPut += 1;
      if (jumlahPut === 2) {
        return new Promise<Record<string, never>>((res) => {
          selesaikanPutPenerus = () => res({});
        });
      }
      return Promise.resolve({});
    });
    let assignmentServer: string | null = 'pool-a';
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: assignmentServer }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const { selesaikanRekonsiliasiPenerima } =
      await buatKeadaanMenutupOAuth(api, toast);
    assignmentServer = 'pool-b';

    await pilihPoolOAuth(/Pool Gamma/);
    expect(ariaBusyOAuth()).toBe('true');
    await act(async () => {
      selesaikanRekonsiliasiPenerima();
    });
    // Rantai lama sudah cleanup (pendengar + pending pemilik
    // lama lepas), tetapi PUT penerus masih terbang.
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    expect(ariaBusyOAuth()).toBe('true');
    // Toast rantai lama sudah tampil; toast penerus belum.
    expect(toast.success).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanPutPenerus();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });

  it('arsitektur B (kredensial standar): selector standar pola yang sama', async () => {
    let selesaikanPutPenerus!: () => void;
    let jumlahPut = 0;
    const setEgressPool = vi.fn(() => {
      jumlahPut += 1;
      if (jumlahPut === 2) {
        return new Promise<Record<string, never>>((res) => {
          selesaikanPutPenerus = () => res({});
        });
      }
      return Promise.resolve({});
    });
    let assignmentServer: string | null = 'pool-a';
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: assignmentServer }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const reloadLama = buatReloadPertamaTertahan();
    const reloadPenerima = buatReloadPertamaTertahan();

    const instancePertama = renderTabStandar(
      api,
      reloadLama.loadProviderDetails,
      toast,
    );
    await pilihPoolStandar(/Pool Alpha/);
    await waitFor(() =>
      expect(reloadLama.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();
    renderTabStandar(api, reloadPenerima.loadProviderDetails, toast, {
      ...KREDENSIAL,
      egress_pool_id: 'pool-b',
    } as Credential);
    await pilihPoolStandar(/Pool Alpha/);
    await act(async () => {
      reloadLama.selesaikanReloadPertama();
    });
    await waitFor(() =>
      expect(reloadPenerima.loadProviderDetails).toHaveBeenCalledTimes(1),
    );

    assignmentServer = 'pool-b';
    await pilihPoolStandar(/Pool Gamma/);
    expect(ariaBusyStandar()).toBe('true');
    await act(async () => {
      reloadPenerima.selesaikanReloadPertama();
    });
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    expect(ariaBusyStandar()).toBe('true');

    await act(async () => {
      selesaikanPutPenerus();
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(ariaBusyStandar()).toBe('false'));
  });
});

describe('review 6463615657 — registry bertahan sampai PUT lama selesai', () => {
  it('9555: logout→login selagi PUT lama terbang, pilihan sesi penerus menunggu PUT lama selesai', async () => {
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
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool });
    const loadProviderDetails = vi.fn(async () => {});

    const instancePertama = renderTabOAuth(
      api,
      loadProviderDetails,
      toast,
    );
    await pilihPoolOAuth(/Pool Alpha/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    // Sesi berganti selagi PUT lama terbang; instance sesi
    // penerus menampilkan assignment pool-a dan pilihannya
    // atas kredensial yang sama tidak boleh menerbitkan PUT
    // bersamaan dengan PUT lama.
    await act(async () => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-masuk-2');
    });
    instancePertama.unmount();
    renderTabOAuth(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession);
    await pilihPoolOAuth(/Pool Beta/);
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(ariaBusyOAuth()).toBe('true');

    await act(async () => {
      selesaikanPutLama();
    });
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ariaBusyOAuth()).toBe('false'));
  });
});

describe('review 6463615657 — muat kuota usang melepas memuat', () => {
  const renderTabKuota = (
    api: ReturnType<typeof buatApi>,
    toast: ToastUji = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  ) => {
    const Bungkus: React.FC = () => {
      const [kuotaPerSesi, setKuotaPerSesi] = useState<
        Record<string, KeadaanKuotaSesi>
      >({});
      const generasiKuotaRef = useRef<Map<string, number>>(new Map());
      const epochReloadKuotaRef = useRef<Map<string, number>>(new Map());
      const kuotaBerjalanRef = useRef<Map<string, MuatKuotaBerjalan>>(
        new Map(),
      );
      return (
        <CredentialsTab
          selectedProvider={PROVIDER}
          credentials={[]}
          oauthSessions={[SESI]}
          egressPools={[POOL_A, POOL_B, POOL_C]}
          handleToggleKey={vi.fn()}
          handleDeleteKey={vi.fn()}
          loadProviderDetails={vi.fn(async () => {})}
          toast={toast}
          confirmModal={vi.fn(async () => true)}
          api={api}
          copyWithFeedback={vi.fn()}
          kuotaPerSesi={kuotaPerSesi}
          setKuotaPerSesi={setKuotaPerSesi}
          generasiKuotaRef={generasiKuotaRef}
          epochReloadKuotaRef={epochReloadKuotaRef}
          kuotaBerjalanRef={kuotaBerjalanRef}
        />
      );
    };
    return render(<Bungkus />);
  };

  const tombolKuota = () =>
    screen.getByRole('button', {
      name: 'Muat kuota akun akun@example.com (boleh dari cache)',
    });

  it('9602 sukses usang: sesi berganti selagi fetch, memuat lepas dan klik berikutnya memuat lagi', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let selesaikanFetchPertama!: (v: typeof KUOTA_OK) => void;
    let jumlahFetch = 0;
    const oauthSessionQuota = vi.fn(() => {
      jumlahFetch += 1;
      if (jumlahFetch === 1) {
        return new Promise<typeof KUOTA_OK>((res) => {
          selesaikanFetchPertama = res;
        });
      }
      return Promise.resolve(KUOTA_OK);
    });
    renderTabKuota(buatApi({ oauthSessionQuota }));

    fireEvent.click(tombolKuota());
    await waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(1));
    await act(async () => {
      catatIdentitasSesi('sesi-masuk-2');
      selesaikanFetchPertama(KUOTA_OK);
      await new Promise((res) => setTimeout(res, 5));
    });

    // Hasil usang dibuang, tetapi bendera memuat tidak
    // menempel: tombol aktif dan klik berikutnya fetch lagi.
    expect(tombolKuota()).not.toBeDisabled();
    fireEvent.click(tombolKuota());
    await waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(2));
  });

  it('9602 galat usang: pola yang sama pada jalur galat transport', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let gagalkanFetchPertama!: (e: Error) => void;
    let jumlahFetch = 0;
    const oauthSessionQuota = vi.fn(() => {
      jumlahFetch += 1;
      if (jumlahFetch === 1) {
        return new Promise<typeof KUOTA_OK>((_res, rej) => {
          gagalkanFetchPertama = rej;
        });
      }
      return Promise.resolve(KUOTA_OK);
    });
    renderTabKuota(buatApi({ oauthSessionQuota }));

    fireEvent.click(tombolKuota());
    await waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(1));
    await act(async () => {
      catatIdentitasSesi('sesi-masuk-2');
      gagalkanFetchPertama(new Error('jaringan putus'));
      await new Promise((res) => setTimeout(res, 5));
    });

    expect(tombolKuota()).not.toBeDisabled();
    fireEvent.click(tombolKuota());
    await waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(2));
  });
});
