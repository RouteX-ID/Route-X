import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import {
  catatIdentitasSesi,
  identitasSesiKini,
} from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6467147286 (PR #282):
// 1. Arsitektur minor + inline 5022844222: kegagalan baca
//    identitas transien membuang pilihan senyap — preflight
//    /me yang gagal/tak terbaca diperlakukan seperti sesi
//    pengganti. Hasil preflight kini tiga arah: sama
//    (lanjut), berbeda terkonfirmasi termasuk 401 (batal
//    senyap), gagal terverifikasi (fail-closed TETAPI
//    operator pemrakarsa diberi pemberitahuan galat yang
//    bisa dicoba ulang; panel kuota diisi galat, bukan
//    terhapus senyap).
// 2. Minor 5022844203: preflight tidak memakai respons /me
//    lama dedup — bacaan /me preflight ber-signal sehingga
//    melewati dedup request.ts. Sapuan: bacaan assignment
//    cek konflik juga ber-signal segar.
// 3. Minor 5022844244: invalidasi kuota untuk PUT yang
//    sudah dicoba sebelum cabang pembatalan pilihan
//    berikutnya menghentikan rantai — snapshot kuota jalur
//    lama tidak menetap sesudah assignment berubah.
// Major arsitektur review ini (versi assignment dicek
// server untuk tulis tertunda) didisposisi koordinator ke
// backlog B-1979 (backend di luar lingkup web-only);
// mitigasi web cek konflik dipertahankan apa adanya.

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

// Keadaan pilihan Beta mengantre di belakang rekonsiliasi
// PUT Alpha yang tertahan; preflight Beta dinilai sesudah
// reload pertama dilepas.
const buatPilihanBetaAntre = async (me: unknown) => {
  catatIdentitasSesi('sesi-masuk-1');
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
  expect(setEgressPool).toHaveBeenCalledTimes(1);
  return { setEgressPool, toast, reload };
};

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6467147286 temuan 1+2 — preflight tiga arah egress', () => {
  it('gagal jaringan: PUT antrean ditahan, operator diberi tahu, /me ber-signal anti-dedup, pilih lagi sesudah pulih berhasil', async () => {
    let meGagal = true;
    const me = vi.fn(async (_signal?: AbortSignal) => {
      if (meGagal) throw new Error('jaringan putus');
      return { session_id: 'sesi-masuk-1' };
    });
    const { setEgressPool, toast, reload } = await buatPilihanBetaAntre(me);

    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    // Fail-closed tanpa PUT, tetapi tidak senyap: toast
    // verifikasi sesi gagal ke operator pemrakarsa, pending
    // lepas, tampilan disegarkan rekonsiliasi akhir.
    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi.*belum diterapkan.*pilih lagi/,
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    // Bacaan /me preflight ber-signal segar: melewati dedup
    // request.ts, tidak meminjam promise /me lama.
    expect(me).toHaveBeenCalled();
    for (const panggilan of me.mock.calls) {
      expect(panggilan[0]).toBeInstanceOf(AbortSignal);
    }

    // Sesudah koneksi/sesi pulih operator memilih lagi dan
    // pilihan itu benar-benar diterapkan.
    meGagal = false;
    await pilihPool(/Pool Beta/);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
  });

  it('401 terkonfirmasi sesi berakhir: batal senyap tanpa toast seperti sesi berbeda', async () => {
    const me = vi.fn(async () => {
      throw Object.assign(new Error('sesi berakhir'), { status: 401 });
    });
    const { setEgressPool, toast, reload } = await buatPilihanBetaAntre(me);

    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('respons /me tak terbaca (tanpa identitas): gagal terverifikasi, diumumkan bukan senyap', async () => {
    const me = vi.fn(async () => ({}));
    const { setEgressPool, toast, reload } = await buatPilihanBetaAntre(me);

    await act(async () => {
      reload.selesaikanReloadPertama();
    });

    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi/,
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});

describe('review 6467147286 temuan 1 — preflight tiga arah kuota tertunda', () => {
  const buatMuatKuotaTertunda = (me: unknown, oauthSessionQuota: unknown) => {
    catatIdentitasSesi('sesi-masuk-1');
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
    return { toast, selesaikanMuatLama };
  };

  const tombolKuota = () =>
    screen.getByRole('button', {
      name: 'Muat kuota akun akun@example.com (boleh dari cache)',
    });

  it('gagal jaringan: fetch ditahan, panel galat tampil (bukan terhapus senyap), muat lagi sesudah pulih berhasil', async () => {
    const me = vi.fn(async (_signal?: AbortSignal) => {
      throw new Error('jaringan putus');
    });
    const oauthSessionQuota = vi.fn(async () => KUOTA_OK);
    const { selesaikanMuatLama } = buatMuatKuotaTertunda(
      me,
      oauthSessionQuota,
    );

    fireEvent.click(tombolKuota());
    expect(screen.getByText('Memuat kuota…')).toBeTruthy();
    await act(async () => {
      selesaikanMuatLama();
      await new Promise((res) => setTimeout(res, 5));
    });

    // Fetch tertunda tidak terbit, galat panel jujur tampil,
    // tombol aktif lagi untuk percobaan ulang.
    expect(me).toHaveBeenCalled();
    expect(me.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
    expect(oauthSessionQuota).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Gagal memuat kuota; coba lagi',
    );
    expect(screen.queryByText('Memuat kuota…')).toBeNull();
    expect(tombolKuota()).not.toBeDisabled();

    // Muat lagi (seketika, tanpa penahanan) benar-benar
    // mengambil kuota dan panel data tampil.
    fireEvent.click(tombolKuota());
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: /Segarkan kuota akun akun@example\.com/,
        }),
      ).toBeTruthy(),
    );
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
  });

  it('sesi berbeda terkonfirmasi: batal senyap, entri kosong dihapus tanpa galat panel', async () => {
    const me = vi.fn(async () => ({ session_id: 'sesi-tab-lain' }));
    const oauthSessionQuota = vi.fn(async () => KUOTA_OK);
    const { toast, selesaikanMuatLama } = buatMuatKuotaTertunda(
      me,
      oauthSessionQuota,
    );

    fireEvent.click(tombolKuota());
    await act(async () => {
      selesaikanMuatLama();
      await new Promise((res) => setTimeout(res, 5));
    });

    expect(oauthSessionQuota).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Memuat kuota…')).toBeNull();
    expect(tombolKuota()).not.toBeDisabled();
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('review 6467147286 temuan 3 — invalidasi kuota PUT yang sudah dicoba', () => {
  // PUT Beta terbang tertahan, pilihan Gamma mengantre di
  // belakangnya di loop yang sama; cabang pembatalan Gamma
  // tidak boleh melewati invalidasi kuota untuk PUT Beta.
  const buatPutBetaTerbangGammaAntre = async (opsi: {
    me: unknown;
    assignmentAwal: string;
  }) => {
    catatIdentitasSesi('sesi-masuk-1');
    let assignmentServer = opsi.assignmentAwal;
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
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({
      setEgressPool,
      listCredentials,
      me: opsi.me,
    });
    const reload = buatReloadPertamaTertahan();
    const generasiKuotaRef = { current: new Map<string, number>() };

    const instancePertama = renderTab(api, reload.loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() =>
      expect(reload.loadProviderDetails).toHaveBeenCalledTimes(1),
    );
    instancePertama.unmount();
    renderTab(api, reload.loadProviderDetails, toast, {
      sesi: { ...SESI, egress_pool_id: 'pool-a' } as OAuthSession,
      ekstra: { generasiKuotaRef },
    });
    await pilihPool(/Pool Beta/);
    await act(async () => {
      reload.selesaikanReloadPertama();
    });
    // PUT Beta terbang (tertahan); pilihan Gamma mengantre
    // di belakangnya.
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    await pilihPool(/Pool Gamma/);
    expect(setEgressPool).toHaveBeenCalledTimes(2);
    return {
      setEgressPool,
      toast,
      generasiKuotaRef,
      selesaikanPutBeta: () => selesaikanPutBeta(),
      ubahAssignmentServer: (nilai: string) => {
        assignmentServer = nilai;
      },
    };
  };

  it('preflight pilihan Gamma gagal sesudah PUT Beta berhasil: kuota sesi tetap diinvalidasi, PUT Gamma batal', async () => {
    let meGagal = false;
    const me = vi.fn(async () => {
      if (meGagal) throw new Error('jaringan putus');
      return { session_id: 'sesi-masuk-1' };
    });
    const keadaan = await buatPutBetaTerbangGammaAntre({
      me,
      assignmentAwal: 'pool-a',
    });

    meGagal = true;
    await act(async () => {
      keadaan.selesaikanPutBeta();
    });

    await waitFor(() => expect(keadaan.toast.info).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.info.mock.calls[0][0]).toMatch(
      /Identitas sesi Anda tidak dapat diverifikasi/,
    );
    // PUT Gamma yang belum terverifikasi tetap batal.
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    // Invalidasi kuota sesi pemilik untuk PUT Beta yang
    // sudah berhasil tidak terlewati cabang pembatalan.
    expect(keadaan.generasiKuotaRef.current.get('sesi-1')).toBe(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('sapuan: konflik konsol lain pada pilihan Gamma sesudah PUT Beta berhasil juga menginvalidasi kuota', async () => {
    const me = vi.fn(async () => ({ session_id: 'sesi-masuk-1' }));
    const keadaan = await buatPutBetaTerbangGammaAntre({
      me,
      assignmentAwal: 'pool-a',
    });

    // Konsol lain menyimpan pool-d selagi PUT Beta terbang;
    // cek konflik Gamma menghentikan rantai.
    keadaan.ubahAssignmentServer('pool-d');
    await act(async () => {
      keadaan.selesaikanPutBeta();
    });

    await waitFor(() => expect(keadaan.toast.info).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.info.mock.calls[0][0]).toMatch(
      /berubah dari konsol lain.*belum diterapkan/,
    );
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    expect(keadaan.generasiKuotaRef.current.get('sesi-1')).toBe(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});
