import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import { catatIdentitasSesi } from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6469202673 (PR #282, head 6da870e):
// 1. Arsitektur: pilihan tertunda diakui sukses memakai
//    bacaan sesi pengganti — jalur koalesensi memeriksa
//    /me sebelum membaca assignment; cookie berganti di
//    antara kedua permintaan itu, sesi pengganti memasok
//    nilai cocok, handler membersihkan galat + toast rute
//    diperbarui tanpa memeriksa sesi lagi padahal server
//    tidak pernah menerima tulis pilihan itu. Perbaikan:
//    cek ulang sesi pemrakarsa SESUDAH bacaan yang akan
//    melebur pilihan menjadi sukses (lebur cek konflik
//    pra-PUT maupun verifikasi koalesensi target-sama),
//    sebelum membersihkan galat/toast sukses. Berbeda
//    batal senyap + rekonsiliasi jujur, gagal toast
//    verifikasi sesi bisa coba ulang, keduanya tanpa
//    pengakuan sukses. Sapuan: hasil muat kuota tertunda
//    yang bertumpu preflight juga dicek ulang sebelum
//    diakui/ditampilkan; probe dispatch seketika tanpa
//    preflight dan hasilnya respons probe itu sendiri.
// 2. Arsitektur: ketergantungan bacaan segar selector
//    remount — pilihan sah bisa gagal terkirim bila
//    bacaan identitas/assignment transien gagal.
//    Disposisi: fail-closed dipertahankan, pilihan TIDAK
//    dipertahankan untuk diterbitkan belakangan;
//    notifikasi + pending lepas + tampilan segar
//    dikunci spec di kedua jalur kegagalan, memilih
//    ulang terhadap tampilan segar adalah pemulihannya.
// 3. Minor 5024450328: preflight kedua berurutan sesudah
//    bacaan konflik membuka jeda sebelum dispatch PUT.
//    Mitigasi web: preflight kedua paralel bacaan
//    konflik terakhir (hasil bacaan hanya dipakai bila
//    preflight paralelnya sama), jeda sesudah bacaan =
//    sisa preflight saja. Sisa jeda butuh prasyarat
//    atomik backend B-1979. Pilihan yang tiba di tengah
//    pasangan paralel mengulang putaran.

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
];

const KUOTA_OK = {
  session_id: 'sesi-1',
  account_email: 'akun@example.com',
  status: 'ok',
  diambil_pada: new Date().toISOString(),
  dari_cache: true,
  groups: [
    {
      display_name: 'Grup Uji',
      buckets: [
        {
          bucket_id: 'bucket-1',
          display_name: 'Bucket Uji',
          window: '',
          remaining_fraction: 0.5,
          reset_time: '',
          disabled: false,
        },
      ],
    },
  ],
};

const buatApi = (overrides: {
  setEgressPool?: unknown;
  listCredentials?: unknown;
  oauthSessionQuota?: unknown;
  me?: unknown;
}) =>
  ({
    auth: {
      me: overrides.me ?? vi.fn(async () => ({ session_id: 'sesi-masuk-1' })),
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
  opsi: { sesi?: OAuthSession; ekstra?: Record<string, unknown> } = {},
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
// yang tertahan (instance hasil remount, terlihat pool-a);
// sesudah reload dilepas Beta melewati preflight pertama
// lalu pasangan paralel preflight kedua + bacaan konflik.
const buatBetaAntre = async (opsi: {
  me: unknown;
  listCredentials?: unknown;
}) => {
  catatIdentitasSesi('sesi-masuk-1');
  const setEgressPool = vi.fn(async () => ({}));
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  const api = buatApi({
    setEgressPool,
    listCredentials: opsi.listCredentials,
    me: opsi.me,
  });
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
  return { setEgressPool, toast, reload };
};

// /me berurutan dari daftar hasil: 'sama' | 'berbeda' |
// 'gagal'; sesudah daftar habis selalu 'sama'.
const buatMeBerurutan = (hasil: Array<'sama' | 'berbeda' | 'gagal'>) => {
  let jumlah = 0;
  return vi.fn(async (_signal?: AbortSignal) => {
    const kini = hasil[jumlah] ?? 'sama';
    jumlah += 1;
    if (kini === 'gagal') throw new Error('jaringan putus');
    return {
      session_id: kini === 'berbeda' ? 'sesi-tab-lain' : 'sesi-masuk-1',
    };
  });
};

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6469202673 temuan 1 — lebur cek konflik wajib cek ulang sesi sesudah bacaan', () => {
  it('assignment sudah target tetapi cek ulang berbeda: tanpa toast sukses, tanpa PUT, rekonsiliasi jujur', async () => {
    // Bacaan konflik memasok pool-b (target Beta) seolah
    // dari sesi pengganti: preflight pertama + paralel
    // sama, cek ulang sesudah bacaan berbeda.
    const me = buatMeBerurutan(['sama', 'sama', 'berbeda']);
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const keadaan = await buatBetaAntre({ me, listCredentials });

    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(me).toHaveBeenCalledTimes(3);
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    expect(keadaan.toast.error).not.toHaveBeenCalled();
    expect(keadaan.toast.info).not.toHaveBeenCalled();
    expect(
      keadaan.reload.loadProviderDetails.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('assignment sudah target tetapi cek ulang gagal: toast verifikasi sesi, tanpa pengakuan sukses', async () => {
    const me = buatMeBerurutan(['sama', 'sama', 'gagal']);
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const keadaan = await buatBetaAntre({ me, listCredentials });

    await waitFor(() => expect(keadaan.toast.info).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi.*belum diterapkan.*pilih lagi/,
    );
    expect(me).toHaveBeenCalledTimes(3);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(
      keadaan.reload.loadProviderDetails.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('assignment sudah target dan cek ulang sama: lebur sukses tanpa PUT kedua tetap jalan', async () => {
    const me = buatMeBerurutan(['sama', 'sama', 'sama']);
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const keadaan = await buatBetaAntre({ me, listCredentials });

    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(me).toHaveBeenCalledTimes(3);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});

describe('review 6469202673 temuan 1 sapuan — lebur verifikasi koalesensi target-sama', () => {
  // Alpha terkirim, reload tertahan, remount menampilkan
  // pool-b, operator memilih Alpha lagi: verifikasi
  // koalesensi membaca assignment pool-a (cocok).
  const buatKoalesensiVerifikasi = async (me: unknown) => {
    catatIdentitasSesi('sesi-masuk-1');
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials, me });
    const reload = buatReloadPertamaTertahan();
    const instancePertama = renderTab(api, reload.loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() =>
      expect(reload.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();
    renderTab(api, reload.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-b' } as OAuthSession,
    });
    await pilihPool(/Pool Alpha/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    await act(async () => {
      reload.selesaikanReloadPertama();
    });
    return { setEgressPool, toast, reload };
  };

  it('cek ulang sesudah bacaan verifikasi berbeda: tanpa toast sukses, rekonsiliasi jujur', async () => {
    const me = buatMeBerurutan(['sama', 'berbeda']);
    const keadaan = await buatKoalesensiVerifikasi(me);

    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(me).toHaveBeenCalledTimes(2);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    expect(keadaan.toast.error).not.toHaveBeenCalled();
    expect(keadaan.toast.info).not.toHaveBeenCalled();
    expect(
      keadaan.reload.loadProviderDetails.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('cek ulang sesudah bacaan verifikasi gagal: toast verifikasi sesi, tanpa pengakuan sukses', async () => {
    const me = buatMeBerurutan(['sama', 'gagal']);
    const keadaan = await buatKoalesensiVerifikasi(me);

    await waitFor(() => expect(keadaan.toast.info).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi.*belum diterapkan/,
    );
    expect(me).toHaveBeenCalledTimes(2);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});

describe('review 6469202673 temuan 1 sapuan — hasil kuota tertunda dicek ulang sebelum mendarat', () => {
  const buatKuotaTertunda = async (me: unknown) => {
    catatIdentitasSesi('sesi-masuk-1');
    const oauthSessionQuota = vi.fn(async () => KUOTA_OK);
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ me, oauthSessionQuota });
    let selesaikanMuatLama!: () => void;
    const selesaiMuatLama = new Promise<void>((res) => {
      selesaikanMuatLama = res;
    });
    const kuotaBerjalanRef = {
      current: new Map([
        ['sesi-1', { token: '0:0', selesai: selesaiMuatLama }],
      ]),
    };
    const epochReloadKuotaRef = { current: new Map([['prov-uji', 1]]) };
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
      await new Promise((res) => setTimeout(res, 10));
    });
    return { oauthSessionQuota, toast };
  };

  it('cek ulang sesudah fetch berbeda: hasil kuota tidak ditampilkan, tombol aktif lagi', async () => {
    const me = buatMeBerurutan(['sama', 'berbeda']);
    const keadaan = await buatKuotaTertunda(me);

    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    await act(async () => {
      await new Promise((res) => setTimeout(res, 10));
    });
    expect(keadaan.oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Bucket Uji')).toBeNull();
    expect(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    ).not.toBeDisabled();
  });

  it('cek ulang sesudah fetch gagal: galat panel bisa dimuat ulang, hasil tidak diakui', async () => {
    const me = buatMeBerurutan(['sama', 'gagal']);
    const keadaan = await buatKuotaTertunda(me);

    await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(me).toHaveBeenCalledTimes(2);
    expect(keadaan.oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Bucket Uji')).toBeNull();
  });
});

describe('review 6469202673 temuan 2 — fail-closed: notifikasi + pending lepas + tampilan segar, pilihan tidak dipertahankan', () => {
  it('preflight pertama gagal transien: toast, pending lepas, reload segar, tanpa PUT belakangan; memilih ulang berhasil', async () => {
    const me = buatMeBerurutan(['gagal']);
    const keadaan = await buatBetaAntre({ me });

    await waitFor(() => expect(keadaan.toast.info).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi.*belum diterapkan.*pilih lagi/,
    );
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(
      keadaan.reload.loadProviderDetails.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    // Pilihan tidak dipertahankan untuk diterbitkan
    // belakangan sesudah sesi/koneksi pulih sendiri.
    await act(async () => {
      await new Promise((res) => setTimeout(res, 20));
    });
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    // Pemulihan yang aman: memilih ulang terhadap
    // tampilan segar.
    await pilihPool(/Pool Beta/);
    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
  });

  it('bacaan assignment gagal transien: toast verifikasi, pending lepas, reload segar, tanpa PUT belakangan; memilih ulang berhasil', async () => {
    const me = buatMeBerurutan(['sama', 'sama']);
    let jumlahList = 0;
    const listCredentials = vi.fn(async () => {
      jumlahList += 1;
      if (jumlahList === 1) throw new Error('jaringan putus');
      return { items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }] };
    });
    const keadaan = await buatBetaAntre({ me, listCredentials });

    await waitFor(() => expect(keadaan.toast.info).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.info.mock.calls[0][0]).toMatch(
      /Assignment jalur keluar kini tidak dapat diverifikasi.*belum diterapkan.*pilih lagi/,
    );
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(
      keadaan.reload.loadProviderDetails.mock.calls.length,
    ).toBeGreaterThanOrEqual(2);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    expect(keadaan.toast.success).not.toHaveBeenCalled();
    await act(async () => {
      await new Promise((res) => setTimeout(res, 20));
    });
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    await pilihPool(/Pool Beta/);
    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
  });
});

describe('review 6469202673 temuan 3 — preflight kedua paralel bacaan konflik terakhir', () => {
  it('preflight kedua mulai selagi bacaan konflik tertahan; pilihan tiba di tengah mengulang putaran', async () => {
    const me = buatMeBerurutan(['sama', 'sama', 'sama', 'sama']);
    let selesaikanBacaanPertama!: (nilai: {
      items: { id: string; egress_pool_id: string }[];
    }) => void;
    let jumlahList = 0;
    const listCredentials = vi.fn(() => {
      jumlahList += 1;
      if (jumlahList === 1) {
        return new Promise<{ items: { id: string; egress_pool_id: string }[] }>(
          (res) => {
            selesaikanBacaanPertama = res;
          },
        );
      }
      return Promise.resolve({
        items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
      });
    });
    const keadaan = await buatBetaAntre({ me, listCredentials });

    // Bacaan konflik Beta tertahan, tetapi preflight
    // kedua SUDAH berjalan paralel (bukan menunggu bacaan
    // itu selesai): dua /me tercatat, PUT belum terbit.
    await waitFor(() => expect(listCredentials).toHaveBeenCalledTimes(1));
    expect(me).toHaveBeenCalledTimes(2);
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);

    // Pilihan Gamma tiba di tengah pasangan paralel:
    // putaran Beta tidak menerbitkan PUT-nya, putaran
    // Gamma mengulang preflight + cek konflik sendiri.
    await pilihPool(/Pool Gamma/);
    await act(async () => {
      selesaikanBacaanPertama({
        items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
      });
    });

    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-c'],
    ]);
    expect(listCredentials).toHaveBeenCalledTimes(2);
    // Review 6470121744 minor 5025169603: putaran Gamma
    // yang lolos konflik menambah cek sesi sekuensial
    // sesudah bacaan assignment, tepat sebelum dispatch
    // PUT — total /me naik satu dari 4 menjadi 5.
    expect(me).toHaveBeenCalledTimes(5);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});
