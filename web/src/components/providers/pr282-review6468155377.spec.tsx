import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import {
  catatIdentitasSesi,
  identitasSesiKini,
} from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6468155377 (PR #282):
// 1. Arsitektur minor: muat kuota pengganti yang menunggu
//    muat sebelumnya tidak terikat pemrakarsa sesudah
//    preflight /me — sesi yang berganti di tab lain sesudah
//    preflight, sebelum fetch tiba, bisa membuat fetch itu
//    memakai kredensial OAuth tersimpan untuk kerja
//    upstream. Verifikasi urutan kode: preflight kuota
//    sudah await TERAKHIR sebelum dispatch fetch (hanya cek
//    sinkron di antaranya), jadi tidak ada await perantara
//    yang perlu dipindah/diulang — urutan itu dikunci spec
//    di bawah + komentar batasnya. Sisa balapan
//    preflight→fetch yang penutupan penuhnya butuh ikatan
//    sesi di server didisposisi koordinator ke backlog
//    B-1978 (termasuk perluasan cakupan muat kuota
//    tertunda); backend tidak disentuh di sini.
// 2. Minor inline 5023674514: cabang konflik PUT egress
//    tertunda masih menunggu bacaAssignmentServer() sesudah
//    preflight pertama sebelum PUT — cookie yang berganti
//    di tab lain selama bacaan itu membuat pilihan sesi
//    lama tersimpan di bawah sesi pengganti. Preflight
//    kedua (anti-dedup, tiga arah) kini tepat sebelum
//    setEgressPool pada jalur yang melewati bacaan konflik
//    itu, dengan disposisi yang sama seperti preflight
//    pertama. (Review 6469202673 memperkecil jeda sesudah
//    bacaan konflik itu: preflight kedua kini PARALEL
//    dengan bacaan konflik terakhir, bukan berurutan
//    sesudahnya — urutan terkunci di bawah diperbarui ke
//    bentuk paralel itu, disposisinya sama.) Sapuan:
//    putaran berikutnya/koalesensi
//    target-sama kembali ke preflight kepala putaran
//    sesudah await rekonsiliasi/verifikasinya dan tanpa
//    bacaan konflik baru preflight itu sudah await
//    terakhir sebelum PUT — tanpa preflight ganda.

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

const buatPool = (id: string, name: string) =>
  ({ id, name, kind: 'http', region: '' }) as unknown as EgressPool;
const SEMUA_POOL = [
  buatPool('pool-a', 'Pool Alpha'),
  buatPool('pool-b', 'Pool Beta'),
  buatPool('pool-c', 'Pool Gamma'),
  buatPool('pool-d', 'Pool Delta'),
];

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
  me?: unknown;
}) =>
  ({
    auth: {
      me:
        overrides.me ??
        vi.fn(async () => ({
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

const renderTab = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void>,
  toast: ToastUji,
  opsi: {
    sesi?: OAuthSession;
    ekstra?: Record<string, unknown>;
  } = {},
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[]}
      oauthSessions={[opsi.sesi ?? SESI]}
      egressPools={SEMUA_POOL}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={loadProviderDetails}
      toast={toast}
      confirmModal={vi.fn(async () => true)}
      api={api}
      copyWithFeedback={vi.fn()}
      {...opsi.ekstra}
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

// Reload pertama tertahan (rekonsiliasi masih pending),
// reload berikutnya langsung selesai.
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

// Pilihan Beta mengantre di belakang rekonsiliasi PUT Alpha
// yang tertahan; sesudah reload dilepas Beta melewati
// preflight pertama lalu bacaan konflik yang tertahan di
// sini, sehingga preflight kedua dinilai sesudah bacaan
// konflik itu dilepas.
const buatBetaAntreBacaanKonflikTertahan = async (opsi: {
  me: unknown;
  urutan?: string[];
}) => {
  catatIdentitasSesi('sesi-masuk-1');
  const setEgressPool = vi.fn(
    async (_provId: string, _credId: string, target: string | null) => {
      opsi.urutan?.push(`put:${target}`);
      return {};
    },
  );
  let selesaikanBacaan!: (nilai: {
    items: { id: string; egress_pool_id: string }[];
  }) => void;
  const listCredentials = vi.fn((_provId: string, _signal?: AbortSignal) => {
    opsi.urutan?.push('list');
    return new Promise<{ items: { id: string; egress_pool_id: string }[] }>(
      (res) => {
        selesaikanBacaan = res;
      },
    );
  });
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  const api = buatApi({ setEgressPool, listCredentials, me: opsi.me });
  const reload = buatReloadPertamaTertahan();
  const instancePertama = renderTab(api, reload.loadProviderDetails, toast);
  await pilihPool(/Pool Alpha/);
  await waitFor(() =>
    expect(reload.loadProviderDetails).toHaveBeenCalledTimes(1),
  );
  instancePertama.unmount();
  renderTab(api, reload.loadProviderDetails, toast, {
    sesi: { ...SESI, egress_pool_id: 'pool-a' } as OAuthSession,
  });
  await pilihPool(/Pool Beta/);
  expect(setEgressPool).toHaveBeenCalledTimes(1);
  await act(async () => {
    reload.selesaikanReloadPertama();
  });
  // Preflight pertama lolos, bacaan konflik berjalan dan
  // tertahan: PUT Beta belum terbit.
  await waitFor(() => expect(listCredentials).toHaveBeenCalledTimes(1));
  expect(setEgressPool).toHaveBeenCalledTimes(1);
  return {
    setEgressPool,
    listCredentials,
    toast,
    reload,
    selesaikanBacaanKonflik: () =>
      selesaikanBacaan({
        items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
      }),
  };
};

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6468155377 temuan 1 — preflight await terakhir muat kuota tertunda', () => {
  it('fetch kuota terbit tepat sesudah preflight lolos, tanpa bacaan/await perantara', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const urutan: string[] = [];
    let selesaikanMe!: (nilai: { session_id: string }) => void;
    const me = vi.fn((_signal?: AbortSignal) => {
      urutan.push('me');
      return new Promise<{ session_id: string }>((res) => {
        selesaikanMe = res;
      });
    });
    const oauthSessionQuota = vi.fn(async () => {
      urutan.push('kuota');
      return KUOTA_OK;
    });
    const listCredentials = vi.fn(async () => {
      urutan.push('list');
      return { items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }] };
    });
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ me, oauthSessionQuota, listCredentials });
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
    renderTab(api, vi.fn(async () => {}), toast, {
      ekstra: { kuotaBerjalanRef, epochReloadKuotaRef },
    });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    );
    await act(async () => {
      selesaikanMuatLama();
      await new Promise((res) => setTimeout(res, 5));
    });
    // Preflight berjalan tertahan: fetch belum terbit.
    expect(me).toHaveBeenCalledTimes(1);
    expect(me.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
    expect(oauthSessionQuota).not.toHaveBeenCalled();

    await act(async () => {
      selesaikanMe({ session_id: 'sesi-masuk-1' });
      await new Promise((res) => setTimeout(res, 5));
    });
    // Dispatch fetch adalah langkah berikutnya sesudah
    // preflight: tidak ada bacaan lain di antaranya.
    // Review 6469202673: sesudah fetch ada cek ulang sesi
    // sebelum hasil kuota tertunda diakui/ditampilkan.
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    expect(urutan).toEqual(['me', 'kuota', 'me']);
    expect(listCredentials).not.toHaveBeenCalled();
  });
});

describe('review 6468155377 temuan 2 — preflight kedua sebelum PUT (paralel bacaan konflik sejak review 6469202673)', () => {
  it('sesi sama pada preflight kedua: urutan me → (me ∥ bacaan konflik) → cek sekuensial → PUT', async () => {
    const urutan: string[] = [];
    const me = vi.fn(async (_signal?: AbortSignal) => {
      urutan.push('me');
      return { session_id: 'sesi-masuk-1' };
    });
    const keadaan = await buatBetaAntreBacaanKonflikTertahan({
      me,
      urutan,
    });
    // Preflight kedua sudah mulai PARALEL selagi bacaan
    // konflik masih tertahan (review 6469202673).
    expect(me).toHaveBeenCalledTimes(2);

    await act(async () => {
      keadaan.selesaikanBacaanKonflik();
    });

    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    // Review 6470121744 minor 5025169603: cek sesi
    // sekuensial sesudah bacaan assignment menambah satu
    // /me tepat sebelum dispatch PUT.
    expect(me).toHaveBeenCalledTimes(3);
    for (const panggilan of me.mock.calls) {
      expect(panggilan[0]).toBeInstanceOf(AbortSignal);
    }
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    // Sesudah PUT Alpha jalur cepat: preflight pertama,
    // preflight kedua paralel bacaan konflik, cek sesi
    // sekuensial sesudah bacaan (review 6470121744), baru
    // dispatch PUT tepat sesudah cek terakhir itu.
    expect(urutan).toEqual(['put:pool-a', 'me', 'me', 'list', 'me', 'put:pool-b']);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('sesi berbeda pada preflight kedua: PUT batal senyap, rekonsiliasi akhir jujur', async () => {
    let jumlahMe = 0;
    const me = vi.fn(async () => {
      jumlahMe += 1;
      return {
        session_id: jumlahMe === 1 ? 'sesi-masuk-1' : 'sesi-tab-lain',
      };
    });
    const keadaan = await buatBetaAntreBacaanKonflikTertahan({ me });

    await act(async () => {
      keadaan.selesaikanBacaanKonflik();
    });

    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(me).toHaveBeenCalledTimes(2);
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    expect(keadaan.toast.error).not.toHaveBeenCalled();
    expect(keadaan.toast.info).not.toHaveBeenCalled();
    // Tampilan disegarkan rekonsiliasi akhir, bukan
    // dibiarkan menampilkan pilihan yang tidak diterapkan.
    expect(
      keadaan.reload.loadProviderDetails.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('preflight kedua gagal sesudah PUT pendahulu dicoba: toast verifikasi sesi, PUT batal, invalidasi kuota PUT pendahulu tetap jalan', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let assignmentServer = 'pool-a';
    let selesaikanPutBeta!: () => void;
    const setEgressPool = vi.fn(
      (_provId: string, _credId: string, target: string | null) => {
        if (target === 'pool-b') {
          return new Promise<Record<string, never>>((res) => {
            selesaikanPutBeta = () => res({});
          });
        }
        return Promise.resolve({});
      },
    );
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: assignmentServer }],
    }));
    // Beta: preflight pertama + kedua + cek sekuensial
    // sesudah bacaan (review 6470121744) lolos. Gamma:
    // preflight pertama lolos, preflight kedua paralel
    // bacaan konfliknya gagal transien.
    let jumlahMe = 0;
    const me = vi.fn(async () => {
      jumlahMe += 1;
      if (jumlahMe === 5) throw new Error('jaringan putus');
      return { session_id: 'sesi-masuk-1' };
    });
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials, me });
    const reload = buatReloadPertamaTertahan();
    const generasiKuotaRef = { current: new Map<string, number>() };

    const instancePertama = renderTab(api, reload.loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() =>
      expect(reload.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();
    const instanceKedua = renderTab(api, reload.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-a' } as OAuthSession,
    });
    await pilihPool(/Pool Beta/);
    await act(async () => {
      reload.selesaikanReloadPertama();
    });
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    expect(me).toHaveBeenCalledTimes(3);

    // Pilihan Gamma dari instance hasil remount selagi PUT
    // Beta terbang: antre berisiko, jadi putarannya melewati
    // bacaan konflik sesudah preflight pertamanya.
    instanceKedua.unmount();
    renderTab(api, reload.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-b' } as OAuthSession,
      ekstra: { generasiKuotaRef },
    });
    await pilihPool(/Pool Gamma/);
    expect(setEgressPool).toHaveBeenCalledTimes(2);

    assignmentServer = 'pool-b';
    await act(async () => {
      selesaikanPutBeta();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi.*belum diterapkan.*pilih lagi/,
    );
    expect(me).toHaveBeenCalledTimes(5);
    // PUT Gamma yang belum terverifikasi tetap batal.
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    // Invalidasi kuota sesi pemilik untuk PUT Beta yang
    // sudah dicoba tidak terlewati pembatalan ini.
    expect(generasiKuotaRef.current.get('sesi-1')).toBe(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('sapuan: pilihan antrean tanpa bacaan konflik tidak preflight ganda', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let selesaikanPutAlpha!: () => void;
    const setEgressPool = vi.fn(
      (_provId: string, _credId: string, target: string | null) => {
        if (target === 'pool-a') {
          return new Promise<Record<string, never>>((res) => {
            selesaikanPutAlpha = () => res({});
          });
        }
        return Promise.resolve({});
      },
    );
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
    }));
    const me = vi.fn(async () => ({ session_id: 'sesi-masuk-1' }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials, me });

    renderTab(api, vi.fn(async () => {}), toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(1));
    // Beta mengantre di belakang PUT Alpha yang terbang di
    // instance pemilik yang sama (fase put): putarannya
    // tanpa bacaan konflik, jadi satu preflight saja —
    // preflight itu sudah await terakhir sebelum PUT-nya.
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    await act(async () => {
      selesaikanPutAlpha();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    expect(me).toHaveBeenCalledTimes(1);
    expect(listCredentials).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});
