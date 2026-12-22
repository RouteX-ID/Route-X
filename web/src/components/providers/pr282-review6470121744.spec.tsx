import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { CredentialsTab } from './CredentialsTab';
import { catatIdentitasSesi } from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';
import type { KeadaanKuotaSesi, MuatKuotaBerjalan } from './types';

// Review CodeRabbit 6470121744 (PR #282, head 2232534):
// 1. Arsitektur trivial: toast sukses tulis untuk lebur
//    tanpa PUT — kedua cabang lebur (cek konflik assignment
//    sudah target, verifikasi koalesensi target-sama) hanya
//    mengamati penulis lain sudah memilih pool yang sama;
//    akhir rantainya kini toast jujur "sudah sesuai pilihan
//    (teramati)", terpisah dari sukses tulis jalur PUT.
// 2. Arsitektur trivial: hasil kuota tertunda hilang oleh
//    cek identitas sesudah fetch yang gagal transien.
//    Disposisi fail-closed dipertahankan; spec ini mengunci
//    pemulihan terlihatnya (galat panel + snapshot lama +
//    tombol muat lagi aktif, muat ulang = fetch baru).
// 3. Arsitektur minor: catch kuota tertunda tanpa cek sesi
//    server — fetch tertunda gagal saat cookie berganti di
//    tab lain menulis galat untuk keadaan sesi baru. Catch
//    muat tertunda kini memeriksa sesi pemrakarsa di server
//    sebelum menulis galat (berbeda batal tanpa galat,
//    gagal/sama tulis galat); muat seketika tanpa penahanan
//    tidak menambah /me.
// 4. Minor 5025169603: cek ulang sesi sesudah bacaan
//    assignment, sebelum PUT — pasangan paralel bisa
//    selesai di sesi pemrakarsa lalu cookie berganti selagi
//    GET assignment menunggu; cabang lolos konflik kini
//    memeriksa sesi sekuensial (await terakhir sebelum
//    dispatch, sebelum status PUT terbang ditandai), dan
//    pilihan yang tiba di tengah mengulang putaran.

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

const buatKuota = (namaBucket: string) => ({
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
          display_name: namaBucket,
          window: '',
          remaining_fraction: 0.5,
          reset_time: '',
          disabled: false,
        },
      ],
    },
  ],
});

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
        overrides.oauthSessionQuota ??
        vi.fn(async () => buatKuota('Bucket Uji')),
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
// sesudah reload dilepas Beta melewati preflight kepala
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

const TOAST_TERAMATI = [
  'Jalur keluar akun sudah sesuai pilihan Anda (teramati di server); tidak ada perubahan baru yang dikirim.',
  'Jalur Keluar Sudah Sesuai Pilihan',
];
const TOAST_TULIS = [
  'Jalur keluar akun berhasil diperbarui',
  'Jalur Keluar Diperbarui',
];

afterEach(() => {
  catatIdentitasSesi(null);
});

describe('review 6470121744 temuan 1 — lebur tanpa PUT dilaporkan teramati, bukan sukses tulis', () => {
  it('lebur cek konflik (assignment sudah target): toast teramati, tanpa PUT kedua', async () => {
    const me = buatMeBerurutan(['sama', 'sama', 'sama']);
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const keadaan = await buatBetaAntre({ me, listCredentials });

    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.success.mock.calls[0]).toEqual(TOAST_TERAMATI);
    expect(keadaan.toast.success).not.toHaveBeenCalledWith(...TOAST_TULIS);
    expect(me).toHaveBeenCalledTimes(3);
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('lebur verifikasi koalesensi target-sama: toast teramati, tanpa PUT kedua', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    const me = buatMeBerurutan(['sama', 'sama']);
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

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.success.mock.calls[0]).toEqual(TOAST_TERAMATI);
    expect(toast.success).not.toHaveBeenCalledWith(...TOAST_TULIS);
    expect(me).toHaveBeenCalledTimes(2);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});

describe('review 6470121744 minor 5025169603 — cek sesi sekuensial sesudah bacaan assignment, sebelum PUT', () => {
  it('urutan persis review: GET assignment tertahan, /me paralel selesai sesi pemrakarsa, cookie berganti, GET dilepas aman bukan target — pilihan lama batal, bukan PUT', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let sesiServer = 'sesi-masuk-1';
    const me = vi.fn(async (_signal?: AbortSignal) => ({
      session_id: sesiServer,
    }));
    let selesaikanBacaan!: (nilai: {
      items: { id: string; egress_pool_id: string }[];
    }) => void;
    const listCredentials = vi.fn(
      () =>
        new Promise<{ items: { id: string; egress_pool_id: string }[] }>(
          (res) => {
            selesaikanBacaan = res;
          },
        ),
    );
    const keadaan = await buatBetaAntre({ me, listCredentials });

    // Pasangan paralel berjalan: preflight kepala + paralel
    // selesai di sesi pemrakarsa selagi GET assignment
    // masih menunggu.
    await waitFor(() => expect(listCredentials).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);

    // Cookie berganti di tab lain, lalu GET assignment
    // dilepas dengan nilai aman bukan target (pool-a =
    // terlihat): cek sekuensial sesudah bacaan melihat sesi
    // berbeda dan membatalkan pilihan lama senyap.
    sesiServer = 'sesi-tab-lain';
    await act(async () => {
      selesaikanBacaan({
        items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
      });
    });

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

  it('cek sekuensial gagal transien: fail-closed toast verifikasi sesi, tanpa PUT', async () => {
    const me = buatMeBerurutan(['sama', 'sama', 'gagal']);
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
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
  });

  it('cek sekuensial sama: PUT terbit dan toast sukses tulis biasa', async () => {
    const me = buatMeBerurutan(['sama', 'sama', 'sama']);
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
    }));
    const keadaan = await buatBetaAntre({ me, listCredentials });

    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(keadaan.toast.success.mock.calls[0]).toEqual(TOAST_TULIS);
    expect(me).toHaveBeenCalledTimes(3);
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });

  it('pilihan tiba selagi cek sekuensial berjalan: putaran mengulang untuk pilihan terbaru', async () => {
    catatIdentitasSesi('sesi-masuk-1');
    let selesaikanCekTerakhir!: (nilai: { session_id: string }) => void;
    let jumlahMe = 0;
    const me = vi.fn((_signal?: AbortSignal) => {
      jumlahMe += 1;
      if (jumlahMe === 3) {
        return new Promise<{ session_id: string }>((res) => {
          selesaikanCekTerakhir = res;
        });
      }
      return Promise.resolve({ session_id: 'sesi-masuk-1' });
    });
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
    }));
    const keadaan = await buatBetaAntre({ me, listCredentials });

    // Cek sekuensial Beta tertahan (await terakhir sebelum
    // dispatch); pilihan Gamma tiba di tengahnya.
    await waitFor(() => expect(me).toHaveBeenCalledTimes(3));
    expect(keadaan.setEgressPool).toHaveBeenCalledTimes(1);
    await pilihPool(/Pool Gamma/);
    await act(async () => {
      selesaikanCekTerakhir({ session_id: 'sesi-masuk-1' });
    });

    // Beta tidak diterbitkan; Gamma mengulang preflight
    // kepala + pasangan paralel + cek sekuensial sendiri.
    await waitFor(() => expect(keadaan.toast.success).toHaveBeenCalledTimes(1));
    expect(keadaan.setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-c'],
    ]);
    expect(listCredentials).toHaveBeenCalledTimes(2);
    expect(me).toHaveBeenCalledTimes(6);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
  });
});

// Harness kuota: state halaman + registri berjalan/epoch
// disemai agar muat pertama adalah muat TERTUNDA di
// belakang muat lama (token berbeda), pola spec 6469202673.
const renderKuota = (opsi: {
  me: unknown;
  oauthSessionQuota: unknown;
  awal?: Record<string, KeadaanKuotaSesi>;
  tertunda?: boolean;
}) => {
  catatIdentitasSesi('sesi-masuk-1');
  const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  const api = buatApi({
    me: opsi.me,
    oauthSessionQuota: opsi.oauthSessionQuota,
  });
  let selesaikanMuatLama!: () => void;
  const selesaiMuatLama = new Promise<void>((res) => {
    selesaikanMuatLama = res;
  });
  const kuotaBerjalanRef = {
    current: new Map<string, MuatKuotaBerjalan>(
      opsi.tertunda === false
        ? []
        : [['sesi-1', { token: '0:0', selesai: selesaiMuatLama }]],
    ),
  };
  const epochReloadKuotaRef = { current: new Map([['prov-uji', 1]]) };
  const Bungkus: React.FC = () => {
    const [kuotaPerSesi, setKuotaPerSesi] = useState<
      Record<string, KeadaanKuotaSesi>
    >(opsi.awal ?? {});
    return (
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[SESI]}
        egressPools={SEMUA_POOL}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={toast}
        confirmModal={vi.fn(async () => true)}
        api={api}
        copyWithFeedback={vi.fn()}
        kuotaPerSesi={kuotaPerSesi}
        setKuotaPerSesi={setKuotaPerSesi}
        kuotaBerjalanRef={kuotaBerjalanRef}
        epochReloadKuotaRef={epochReloadKuotaRef}
      />
    );
  };
  render(<Bungkus />);
  return { toast, selesaikanMuatLama };
};

const tombolKuota = () =>
  screen.getByRole('button', {
    name: 'Muat kuota akun akun@example.com (boleh dari cache)',
  });
const tombolSegarkanKuota = () =>
  screen.getByRole('button', {
    name: 'Segarkan kuota akun akun@example.com dari upstream',
  });

const klikKuotaDanLepasPenahanan = async (
  selesaikanMuatLama: () => void,
) => {
  fireEvent.click(tombolKuota());
  await act(async () => {
    selesaikanMuatLama();
    await new Promise((res) => setTimeout(res, 10));
  });
};

describe('review 6470121744 temuan 2 — hasil kuota tertunda hilang cek ulang gagal: pemulihan terlihat terkunci', () => {
  it('galat panel di atas snapshot lama, tombol muat lagi aktif, muat ulang fetch baru bukan respons asli', async () => {
    const me = buatMeBerurutan(['sama', 'gagal']);
    let jumlahFetch = 0;
    const oauthSessionQuota = vi.fn(
      async (_provId: string, _sessionId: string, _refresh: boolean) => {
        jumlahFetch += 1;
        return buatKuota(
          jumlahFetch === 1 ? 'Bucket Asli Hilang' : 'Bucket Muat Ulang',
        );
      },
    );
    const { selesaikanMuatLama } = renderKuota({
      me,
      oauthSessionQuota,
      awal: {
        'sesi-1': {
          memuat: false,
          data: buatKuota('Bucket Lama') as unknown as KeadaanKuotaSesi['data'],
          providerId: 'prov-uji',
        },
      },
    });
    expect(screen.getByText('Bucket Lama')).toBeTruthy();

    await klikKuotaDanLepasPenahanan(selesaikanMuatLama);

    // Fail-closed: hasil fetch pertama tidak diterbitkan,
    // galat tampil di atas snapshot lama yang utuh, memuat
    // lepas sehingga kedua tombol aktif lagi.
    await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(me).toHaveBeenCalledTimes(2);
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Bucket Asli Hilang')).toBeNull();
    expect(screen.getByText('Bucket Lama')).toBeTruthy();
    expect(tombolKuota()).not.toBeDisabled();
    expect(tombolSegarkanKuota()).not.toBeDisabled();

    // Muat ulang adalah fetch BARU cache-eligible (bukan
    // pemulihan respons asli, tanpa preflight seketika):
    // hasil barunya tampil dan galat hilang.
    await act(async () => {
      fireEvent.click(tombolKuota());
      await new Promise((res) => setTimeout(res, 10));
    });
    await screen.findByText('Bucket Muat Ulang');
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
    expect(oauthSessionQuota).toHaveBeenCalledTimes(2);
    expect(oauthSessionQuota.mock.calls[0][2]).toBe(false);
    expect(oauthSessionQuota.mock.calls[1][2]).toBe(false);
    expect(me).toHaveBeenCalledTimes(2);
  });
});

describe('review 6470121744 temuan 3 — catch kuota tertunda memeriksa sesi server sebelum menulis galat', () => {
  const quotaGagal = () =>
    vi.fn(async () => {
      throw new Error('jaringan putus');
    });

  it('fetch tertunda gagal dan sesi server berbeda: batal tanpa galat, entri kosong terhapus, tombol aktif', async () => {
    const me = buatMeBerurutan(['sama', 'berbeda']);
    const oauthSessionQuota = quotaGagal();
    const { selesaikanMuatLama } = renderKuota({ me, oauthSessionQuota });

    await klikKuotaDanLepasPenahanan(selesaikanMuatLama);

    await waitFor(() => expect(me).toHaveBeenCalledTimes(2));
    await act(async () => {
      await new Promise((res) => setTimeout(res, 10));
    });
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
    expect(tombolKuota()).not.toBeDisabled();
  });

  it('fetch tertunda gagal dan cek sesi catch gagal transien: galat panel tampil seperti sebelumnya', async () => {
    const me = buatMeBerurutan(['sama', 'gagal']);
    const oauthSessionQuota = quotaGagal();
    const { selesaikanMuatLama } = renderKuota({ me, oauthSessionQuota });

    await klikKuotaDanLepasPenahanan(selesaikanMuatLama);

    await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(me).toHaveBeenCalledTimes(2);
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(tombolKuota()).not.toBeDisabled();
  });

  it('fetch tertunda gagal dan sesi server sama: galat panel tampil', async () => {
    const me = buatMeBerurutan(['sama', 'sama']);
    const oauthSessionQuota = quotaGagal();
    const { selesaikanMuatLama } = renderKuota({ me, oauthSessionQuota });

    await klikKuotaDanLepasPenahanan(selesaikanMuatLama);

    await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(me).toHaveBeenCalledTimes(2);
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(tombolKuota()).not.toBeDisabled();
  });

  it('muat seketika tanpa penahanan gagal: galat tampil tanpa request /me tambahan', async () => {
    const me = buatMeBerurutan([]);
    const oauthSessionQuota = quotaGagal();
    renderKuota({ me, oauthSessionQuota, tertunda: false });

    await act(async () => {
      fireEvent.click(tombolKuota());
      await new Promise((res) => setTimeout(res, 10));
    });

    await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    expect(me).not.toHaveBeenCalled();
    expect(tombolKuota()).not.toBeDisabled();
  });
});
