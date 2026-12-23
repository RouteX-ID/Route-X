import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import { identitasSesiKini } from '../../lib/identitasSesi';
import { adaPerubahanBelumTersimpan } from '../../lib/penjagaNavigasi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6460980223 (PR #282):
// 1. Pilihan egress antrean di registry modul bisa hilang
//    senyap oleh muat ulang/tutup tab: rincian kredensial
//    usable selagi refresh ringkasan pool sebelumnya pending,
//    selector instance hasil remount menerima pilihan lain,
//    handler menyimpannya di registry lalu return sebelum
//    menandai pending di instance itu atau mengirim PUT.
//    Perbaikan: pending terlihat di instance penerima (lepas
//    saat rantai terakhir selesai) + penjaga beforeunload
//    selama rantai registry hidup; navigasi internal SPA
//    tidak ditahan karena rantai modul tetap berjalan.
// 3. Verifikasi egress menolak snapshot saat generasi
//    berubah: pemeriksaan sesudah GET verifikasi hanya
//    membandingkan pilihanTerakhir dengan target. Operator
//    memilih X lagi selagi GET berjalan (nilai tetap X,
//    generasi naik) dan GET belakangan membawa X dari
//    sebelum konsol lain menulis Y — rantai selesai toast
//    sukses, server tetap Y. Generasi diambil sebelum GET
//    dan dibandingkan sesudahnya; berubah → PUT + reload.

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

const renderTab = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void> = vi.fn(async () => {}),
  toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  sesi: OAuthSession = SESI,
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[]}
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

// Reload pertama tertahan (rekonsiliasi ringkasan masih
// pending), reload berikutnya langsung selesai.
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

describe('review 6460980223 — pilihan antrean terlihat pending + tidak hilang senyap oleh keluar dokumen', () => {
  it('remount menerima pilihan berbeda selagi rekonsiliasi pending: aria-busy di instance penerima + beforeunload ditahan sampai rantai selesai', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool });

    // Instance pertama: pilih Pool Alpha, PUT terkirim, reload
    // rekonsiliasi tertahan. Rantai registry hidup: keluar
    // dokumen ditahan, navigasi internal tidak.
    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));
    expect(peristiwaBeforeUnload()).toBe(true);
    expect(adaPerubahanBelumTersimpan()).toBe(false);

    // Pindah tab lalu kembali: rincian usable menampilkan
    // pool-a, operator memilih pool-b sebelum rekonsiliasi
    // selesai. Pilihan itu antre di registry — pending wajib
    // terlihat di instance penerima ini.
    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast, {
      ...SESI,
      egress_pool_id: 'pool-a',
    } as OAuthSession);
    // Ronde 18: pending terlihat sesudah remount tanpa pilihan baru.
    expect(ariaBusySelector()).toBe('true');
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(ariaBusySelector()).toBe('true');
    expect(peristiwaBeforeUnload()).toBe(true);
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();

    await act(async () => {
      selesaikanReloadPertama();
    });

    // Pilihan antrean dilanjutkan PUT-nya; sesudah rantai
    // terakhir selesai pending penerima lepas dan penjaga
    // keluar-dokumen tidak lagi menahan.
    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-b'],
    ]);
    await waitFor(() => expect(ariaBusySelector()).toBe('false'));
    expect(peristiwaBeforeUnload()).toBe(false);
  });
});

describe('review 6460980223 — verifikasi egress menolak snapshot saat generasi berubah', () => {
  it('memilih X lagi selagi GET verifikasi berjalan: snapshot X lama tidak dilebur, PUT X diterbitkan lagi', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    // GET verifikasi tertahan; snapshot-nya membawa pool-a
    // (dari sebelum konsol lain menulis pool-b).
    let selesaikanVerifikasi!: (v: {
      items: { id: string; egress_pool_id: string }[];
    }) => void;
    let jumlahList = 0;
    const listCredentials = vi.fn(() => {
      jumlahList += 1;
      // Review 6462316853: bacaan berikutnya adalah cek
      // konflik pra-PUT pilihan tertunda — assignment kini
      // pool-b sama dengan yang operator lihat saat memilih,
      // jadi bukan konflik dan PUT pool-a diterbitkan.
      if (jumlahList > 1) {
        return Promise.resolve({
          items: [{ id: 'cred-1', egress_pool_id: 'pool-b' }],
        });
      }
      return new Promise<{ items: { id: string; egress_pool_id: string }[] }>(
        (res) => {
          selesaikanVerifikasi = res;
        },
      );
    });
    const { loadProviderDetails, selesaikanReloadPertama } =
      buatReloadTertahan();
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool, listCredentials });

    // Instance pertama memilih pool-a; reload rekonsiliasi
    // tertahan.
    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    // Remount menampilkan pool-b; operator memilih pool-a lagi
    // (target sama, generasi naik) — koalesensi wajib
    // verifikasi assignment server.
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
    await waitFor(() => expect(listCredentials).toHaveBeenCalledTimes(1));

    // Selagi GET verifikasi berjalan operator memilih pool-a
    // LAGI: nilai tetap pool-a, generasi naik.
    await pilihPool(/Pool Alpha/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    // Snapshot verifikasi tiba membawa pool-a lama. Tanpa cek
    // generasi rantai melebur di sini dan toast sukses padahal
    // pilihan terbaru belum terverifikasi snapshot itu.
    await act(async () => {
      selesaikanVerifikasi({
        items: [{ id: 'cred-1', egress_pool_id: 'pool-a' }],
      });
    });

    await waitFor(() => expect(setEgressPool).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-a'],
    ]);
    expect(peristiwaBeforeUnload()).toBe(false);
  });
});
