import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import { identitasSesiKini } from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { Credential, EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6459848875 (PR #282):
// 1. Registry egress membuang pilihan terbaru valid: rekonsiliasi
//    rincian dan ringkasan pool berjalan paralel; rincian usable
//    selagi ringkasan pending, operator memilih pool X lagi dari
//    tab hasil remount selagi kredensial menampilkan pool Y (PUT
//    pertama ke X tidak commit, atau tulis sah bersamaan
//    memindahkan kredensial ke Y sebelum reload rincian
//    membacanya). Rantai berjalan membandingkan pilihan baru hanya
//    dengan target sebelumnya X, melewati PUT baru, dan melaporkan
//    hasil percobaan sebelumnya — Y bisa tetap aktif walau
//    notifikasi sukses. Koalesensi target-sama hanya sah bila
//    assignment server terbaca sesudah reload memenuhi pilihan
//    terbaru; bila tidak, pilihan itu dibawa lewat PUT + reload
//    berikutnya.
// 2. Kelompok aksi KartuSesiOAuth overflow layar kecil: lima tombol
//    44px + gap butuh ≥252px, isi kartu viewport 320px hanya
//    ±228px, kelompok shrink-0 tanpa pembungkusan melampaui kartu.
//    Susunan vertikal sebelum sm + flex-wrap, lantai 44px tetap.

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
      oauthSessionQuota: vi.fn(async () => KUOTA_OK),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
    },
  }) as unknown as typeof ApiClient;

const renderTab = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void> = vi.fn(async () => {}),
  toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  sesi: OAuthSession = SESI,
  credentials: Credential[] = [],
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={credentials}
      oauthSessions={[sesi]}
      egressPools={[POOL_A, POOL_B]}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={loadProviderDetails}
      toast={toast}
      confirmModal={vi.fn(async () => true)}
      api={api}
      copyWithFeedback={vi.fn()}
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

// Reload pertama tertahan (rekonsiliasi ringkasan masih pending),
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

describe('review 6459848875 — koalesensi target-sama wajib memenuhi assignment server', () => {
  it('remount menampilkan pool-b, operator memilih pool-a lagi selagi rekonsiliasi pending: PUT pool-a diterbitkan ulang, bukan dilebur', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    // Assignment server hasil rekonsiliasi: pool-b (tulis bersamaan
    // memindahkan kredensial sesudah PUT pertama ke pool-a).
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    // Instance pertama: pilih Pool Alpha, PUT terkirim, reload
    // rekonsiliasi tertahan.
    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() =>
      expect(setEgressPool).toHaveBeenCalledWith('prov-uji', 'cred-1', 'pool-a'),
    );
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    // Pindah tab lalu kembali: rincian usable menampilkan pool-b,
    // operator memilih pool-a lagi sebelum rekonsiliasi selesai.
    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-b',
    } as OAuthSession);
    await pilihPool(/Pool Alpha/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanReloadPertama();
    });

    // Pilihan terbaru tidak dilebur berdasar kesamaan target:
    // assignment server pool-b tidak memenuhinya, jadi PUT
    // pool-a diterbitkan lagi + reload berikutnya, dan toast
    // sukses hanya sesudah rantai terakhir itu selesai.
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    // Sapuan review 6467147286: bacaan assignment verifikasi
    // ber-signal segar agar tidak meminjam promise dedup lama.
    expect(listCredentials).toHaveBeenCalledWith(
      'prov-uji',
      expect.any(AbortSignal),
    );
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
  });

  it('assignment server sudah pool-a: pilihan sama dilebur tanpa PUT kedua, toast sukses sekali', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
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

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    // Review 6462316853: koalesensi pilihan penerima hasil
    // remount wajib merekonsiliasi instance penerima itu
    // sebelum pending-nya lepas (reload kedua), agar halaman
    // baru tidak tetap menampilkan assignment sebelumnya.
    expect(loadProviderDetails).toHaveBeenCalledTimes(2);
  });

  it('PUT pertama gagal tetapi terapan di server: pilihan sama selama reload dilebur berdasar assignment, toast jujur sukses', async () => {
    const setEgressPool = vi.fn(async () => {
      throw new Error('respons hilang');
    });
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
    }));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    // Selagi reload berjalan operator memilih pool-a lagi.
    await pilihPool(/Pool Alpha/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanReloadPertama();
    });

    // Hasil akhir memenuhi pilihan terbaru: galat percobaan
    // sebelumnya tidak dilaporkan sebagai hasil akhir.
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(setEgressPool).toHaveBeenCalledTimes(1);
  });

  it('pilihan sama selagi PUT berjalan dan PUT itu tidak commit: pilihan dibawa PUT berikutnya sesudah verifikasi server', async () => {
    let tolakPutPertama!: (err: Error) => void;
    let jumlahPut = 0;
    const setEgressPool = vi.fn(() => {
      jumlahPut += 1;
      if (jumlahPut === 1) {
        return new Promise((_, rej) => {
          tolakPutPertama = rej;
        });
      }
      return Promise.resolve({});
    });
    const listCredentials = vi.fn(async () => ({
      items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
    }));
    const loadProviderDetails = vi.fn(async () => {});
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(1));

    // Pilihan pool-a lagi selagi PUT pertama masih berjalan.
    await pilihPool(/Pool Alpha/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      tolakPutPertama(new Error('tidak commit'));
    });

    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
  });
});

describe('review 6459848875 — kelompok aksi kartu sesi tidak overflow 320px', () => {
  it('kepala kartu vertikal pra-sm, kelompok lima tombol flex-wrap tanpa shrink-0, lantai 44px utuh', async () => {
    renderTab(buatApi({}));

    // Muat kuota agar tombol kelima (Segarkan kuota) ikut tampil.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    );
    await screen.findByText('Bucket Uji');

    const tombolAksi = [
      screen.getByRole('button', { name: 'Nonaktifkan akun OAuth ke mode siaga' }),
      screen.getByRole('button', { name: 'Segarkan token akses OAuth sekarang' }),
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
      screen.getByRole('button', {
        name: 'Segarkan kuota akun akun@example.com dari upstream',
      }),
      screen.getByRole('button', { name: 'Hapus akun OAuth dari pool' }),
    ];
    const kelompok = tombolAksi[0].parentElement as HTMLElement;
    for (const tombol of tombolAksi) {
      expect(tombol.parentElement).toBe(kelompok);
      const kelas = tombol.className.split(/\s+/);
      expect(kelas).toContain('min-h-[44px]');
      expect(kelas).toContain('min-w-[44px]');
      expect(kelas).toContain('sm:pointer-fine:min-h-0');
      expect(kelas).toContain('sm:pointer-fine:min-w-0');
    }
    const kelasKelompok = kelompok.className.split(/\s+/);
    expect(kelasKelompok).toContain('flex-wrap');
    expect(kelasKelompok).not.toContain('shrink-0');

    const kepala = kelompok.parentElement as HTMLElement;
    const kelasKepala = kepala.className.split(/\s+/);
    expect(kelasKepala).toContain('flex-col');
    expect(kelasKepala).toContain('sm:flex-row');
  });

  it('sapuan: kepala PoolKredensialStandar vertikal pra-sm dan kelompok aksinya flex-wrap', () => {
    const kredensial = {
      id: 'cred-2',
      provider_id: 'prov-uji',
      label: 'Kunci Uji',
      masked_hint: 'sk-****',
      enabled: true,
      weight: 1,
      egress_pool_id: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Credential;
    renderTab(
      buatApi({}),
      vi.fn(async () => {}),
      { success: vi.fn(), error: vi.fn(), info: vi.fn() },
      SESI,
      [kredensial],
    );

    const tombolHapus = screen.getByRole('button', {
      name: 'Hapus kunci API',
    });
    const kelompok = tombolHapus.parentElement as HTMLElement;
    const kelasKelompok = kelompok.className.split(/\s+/);
    expect(kelasKelompok).toContain('flex-wrap');
    expect(kelasKelompok).not.toContain('flex-shrink-0');
    expect(kelasKelompok).not.toContain('shrink-0');

    const kepala = kelompok.parentElement as HTMLElement;
    const kelasKepala = kepala.className.split(/\s+/);
    expect(kelasKepala).toContain('flex-col');
    expect(kelasKepala).toContain('sm:flex-row');
  });
});
