import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import {
  catatIdentitasSesi,
  identitasSesiKini,
} from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6466024730 (PR #282):
// 1. Arsitektur major: pilihan antrean sesi lama bisa
//    terkirim di bawah sesi pengganti dari tab lain —
//    pergantian sesi yang diamati dokumen membatalkan
//    antrean, tetapi login tab lain mengganti cookie
//    sebelum dokumen asal mengetahuinya. PUT tertunda kini
//    preflight identitas sesi langsung dari server (/me)
//    dan mencocokkannya dengan sesi pemrakarsa rantai;
//    berbeda/gagal terverifikasi membatalkan pilihan tanpa
//    PUT dan tanpa toast palsu. PUT seketika jalur cepat
//    tidak preflight. Sisa jendela balapan preflight→PUT
//    adalah batas UI tanpa ikatan sesi di server.
// 2. Arsitektur minor: entri kuota kosong menetap sesudah
//    muat pertama dibatalkan usang — panel tetap
//    menampilkan "memuat kuota" tanpa spinner. Entri tanpa
//    data/galat kini dihapus; entri berisi dipertahankan.
// 3. Minor 5021959099: status menunggu rantai penerus
//    dipertahankan sampai pemrosesan pendahulu selesai —
//    pilihan pemilik selagi menunggu tetap tertunda
//    berisiko dan melewati cek konflik.
// 4. Minor 5021959109: GET snapshot assignment yang baru
//    dimulai bukan bukti nilai saat pilihan dibuat. Hasil
//    PUT pendahulu yang sudah selesai hanya dikenal
//    penerus dari nilai terlihat selector pemrakarsa; PUT
//    pendahulu yang masih terbang tetap diwariskan.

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

const peristiwaBeforeUnload = () => {
  const peristiwa = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(peristiwa);
  return peristiwa.defaultPrevented;
};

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

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6466024730 temuan 1 — preflight sesi PUT tertunda', () => {
  it('sesi berganti di tab lain selagi pilihan mengantre: PUT antrean dibatalkan tanpa toast palsu, pending/penjaga lepas, tampilan disegarkan', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    // Identitas sesi menurut server; registri dokumen tetap
    // sesi-masuk-1 karena pergantian terjadi di tab lain.
    let sesiServer = 'sesi-masuk-1';
    const me = vi.fn(async () => ({ session_id: sesiServer }));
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
    // PUT seketika jalur cepat terbit saat pilihan dibuat:
    // tanpa preflight /me.
    expect(me).not.toHaveBeenCalled();

    instancePertama.unmount();
    renderTab(api, reload.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-a' } as OAuthSession,
    });
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(ariaBusySelector()).toBe('true');
    expect(peristiwaBeforeUnload()).toBe(true);

    // Login di tab lain mengganti cookie; dokumen ini belum
    // mengetahuinya (registri identitas tidak berubah).
    sesiServer = 'sesi-tab-lain';
    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    // Preflight membatalkan PUT antrean pool-b: tidak terbit
    // di bawah sesi pengganti, tanpa toast sukses/gagal
    // palsu, pending + penjaga lepas, tampilan disegarkan
    // (rekonsiliasi loop + rekonsiliasi akhir pembatalan).
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(me).toHaveBeenCalled();
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
    expect(reload.loadProviderDetails).toHaveBeenCalledTimes(2);
    expect(peristiwaBeforeUnload()).toBe(false);
  });

  it('preflight gagal terverifikasi (/me galat): pilihan tertunda dibatalkan tanpa PUT dan diumumkan (review 6467147286)', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const me = vi.fn(async () => {
      throw new Error('jaringan putus');
    });
    const setEgressPool = vi.fn(async () => ({}));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, me });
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
    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    // Review 6467147286: kegagalan verifikasi transien bukan
    // sesi pengganti — operator pemrakarsa diberi tahu
    // pilihannya belum diterapkan dan bisa memilih lagi.
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi.*belum diterapkan/,
    );
  });

  it('sesi server sama: PUT tertunda lolos preflight dan terkirim seperti sebelumnya', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const me = vi.fn(async () => ({ session_id: 'sesi-masuk-1' }));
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
      sesi: { ...SESI, egress_pool_id: 'pool-a' } as OAuthSession,
    });
    await pilihPool(/Pool Beta/);
    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(me).toHaveBeenCalled();
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('sapuan: fetch kuota tertunda di belakang muat lama preflight /me — sesi tab lain membatalkan fetch dan entri kosongnya', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const me = vi.fn(async () => ({ session_id: 'sesi-tab-lain' }));
    const oauthSessionQuota = vi.fn(async () => KUOTA_OK);
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ oauthSessionQuota, me });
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
    expect(screen.getByText('Memuat kuota…')).toBeTruthy();
    await act(async () => {
      selesaikanMuatLama();
      await new Promise((res) => setTimeout(res, 5));
    });

    // Fetch tertunda tidak terbit di bawah sesi pengganti
    // dan panel memuat kosong tidak menetap.
    expect(me).toHaveBeenCalled();
    expect(oauthSessionQuota).not.toHaveBeenCalled();
    expect(screen.queryByText('Memuat kuota…')).toBeNull();
    expect(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    ).not.toBeDisabled();
  });
});

describe('review 6466024730 temuan 2 — entri kuota kosong tidak menetap', () => {
  const tombolKuota = () =>
    screen.getByRole('button', {
      name: 'Muat kuota akun akun@example.com (boleh dari cache)',
    });

  it('muat pertama dibatalkan pergantian sesi: panel memuat hilang, tombol aktif lagi', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let selesaikanFetch!: (v: typeof KUOTA_OK) => void;
    const oauthSessionQuota = vi.fn(
      () =>
        new Promise<typeof KUOTA_OK>((res) => {
          selesaikanFetch = res;
        }),
    );
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    renderTab(buatApi({ oauthSessionQuota }), vi.fn(async () => {}), toast);

    fireEvent.click(tombolKuota());
    await waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Memuat kuota…')).toBeTruthy();

    await act(async () => {
      catatIdentitasSesi('sesi-masuk-2');
      selesaikanFetch(KUOTA_OK);
      await new Promise((res) => setTimeout(res, 5));
    });

    // Entri tanpa data/galat dihapus: tidak ada panel
    // "memuat kuota" tanpa spinner yang menetap.
    expect(screen.queryByText('Memuat kuota…')).toBeNull();
    expect(tombolKuota()).not.toBeDisabled();
  });

  it('entri berisi data dipertahankan saat muat berikutnya dibatalkan usang', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let jumlahFetch = 0;
    let selesaikanFetchKedua!: (v: typeof KUOTA_OK) => void;
    const oauthSessionQuota = vi.fn(() => {
      jumlahFetch += 1;
      if (jumlahFetch === 1) return Promise.resolve(KUOTA_OK);
      return new Promise<typeof KUOTA_OK>((res) => {
        selesaikanFetchKedua = res;
      });
    });
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    renderTab(buatApi({ oauthSessionQuota }), vi.fn(async () => {}), toast);

    fireEvent.click(tombolKuota());
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: /Segarkan kuota akun akun@example\.com/,
        }),
      ).toBeTruthy(),
    );

    // Muat berikutnya (refresh) dibatalkan pergantian sesi
    // selagi berjalan: snapshot data lama tetap tampil,
    // hanya bendera memuat yang lepas.
    fireEvent.click(
      screen.getByRole('button', {
        name: /Segarkan kuota akun akun@example\.com/,
      }),
    );
    await waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(2));
    await act(async () => {
      catatIdentitasSesi('sesi-masuk-2');
      selesaikanFetchKedua(KUOTA_OK);
      await new Promise((res) => setTimeout(res, 5));
    });

    expect(
      screen.getByRole('button', {
        name: /Segarkan kuota akun akun@example\.com/,
      }),
    ).not.toBeDisabled();
    expect(screen.queryByText('Memuat kuota…')).toBeNull();
  });
});

describe('review 6466024730 temuan 3+4 — penerus menunggu + bukti nilai terlihat', () => {
  // Keadaan menutup: PUT pendahulu ke pool-b selesai,
  // rekonsiliasi akhir penerima tertahan, selector kini
  // menampilkan pool-c. Pilihan penerus dibuat selagi
  // rantai lama menutup.
  const buatKeadaanMenutup = async () => {
    const setEgressPool = vi.fn(async () => ({}));
    let assignmentServer: string | null = 'pool-b';
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: assignmentServer }],
    }));
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });
    const reloadLama = buatReloadPertamaTertahan();
    const reloadPenerima = buatReloadPertamaTertahan();
    const sesiTampilA = {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession;

    const instancePertama = renderTab(
      api,
      reloadLama.loadProviderDetails,
      toast,
      { sesi: sesiTampilA },
    );
    await pilihPool(/Pool Beta/);
    await waitFor(() =>
      expect(reloadLama.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();

    const instancePenerima = renderTab(
      api,
      reloadPenerima.loadProviderDetails,
      toast,
      { sesi: sesiTampilA },
    );
    await pilihPool(/Pool Beta/);
    await act(async () => {
      reloadLama.selesaikanReloadPertama();
    });
    await waitFor(() =>
      expect(reloadPenerima.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePenerima.unmount();

    // Selector kini menampilkan pool-c; operator memilih
    // pool-d membuka rantai penerus yang menunggu penutupan.
    renderTab(api, reloadPenerima.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-c' } as OAuthSession,
    });
    await pilihPool(/Pool Delta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    return {
      setEgressPool,
      toast,
      reloadPenerima,
      ubahAssignmentServer: (nilai: string | null) => {
        assignmentServer = nilai;
      },
    };
  };

  it('temuan 4: konsol lain menyimpan pool-b selagi penerus menunggu — bukan hasil pendahulu, PUT penerus dihentikan konflik', async () => {
    const { setEgressPool, toast, reloadPenerima, ubahAssignmentServer } =
      await buatKeadaanMenutup();
    // Konsol lain menyimpan pool-b (nilai yang sama dengan
    // target PUT pendahulu yang sudah selesai) selagi
    // penerus menunggu. GET snapshot yang baru dimulai
    // tidak lagi menjadi bukti nilai saat pilihan dibuat,
    // dan nilai terlihat selector adalah pool-c — hasil
    // pendahulu tidak diwariskan.
    ubahAssignmentServer('pool-b');
    await act(async () => {
      reloadPenerima.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /berubah dari konsol lain.*belum diterapkan/,
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    // Hanya toast rantai pendahulu; pilihan penerus belum
    // diterapkan.
    expect(toast.success).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('temuan 3: pilihan pemilik kedua selagi penerus menunggu tetap tertunda berisiko — cek konflik tidak dilewati', async () => {
    const { setEgressPool, toast, reloadPenerima, ubahAssignmentServer } =
      await buatKeadaanMenutup();
    // Pilihan kedua instance pemilik selagi status menunggu
    // rantai penerus masih berjalan mengganti antrean;
    // status menunggu dipertahankan sampai pemrosesan
    // pendahulu selesai, jadi pilihan ini tetap melewati
    // cek konflik.
    await pilihPool(/Pool Alpha/);
    ubahAssignmentServer('pool-b');
    await act(async () => {
      reloadPenerima.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    expect(toast.success).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});
