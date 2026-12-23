import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import { identitasSesiKini } from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6458630649 (PR #282):
// 1. Snapshot kuota usable terhapus lookup berikutnya: endpoint
//    kuota mengembalikan kegagalan upstream sebagai HTTP 200
//    (DTO berstatus selain ok/tidak_ada_data) dan snapshot tampil
//    diganti respons kegagalan itu. Snapshot usable terakhir
//    wajib dipertahankan; status percobaan gagal tampil berlabel
//    jujur di atasnya, pola galat transport yang sudah ada.
// 2. Tombol Segarkan kuota (dan tombol aksi sebarisnya) perlu
//    lantai sentuh 44px di layar kecil/pointer kasar; penyusutan
//    desktop hanya pointer halus.
// 3. Antrean egress lintas instance tab: pilihan selama reload
//    pasca-PUT dicatat ref instance terpasang. Operator antre,
//    pindah tab lalu kembali (remount), menyimpan pilihan berbeda
//    sebelum rekonsiliasi lama selesai — PUT antrean instance
//    lama tidak boleh menimpa pilihan yang lebih baru. Satu
//    pemilik tulis lintas remount (registry modul per kredensial
//    ber-generasi): pilihan terbaru yang dilanjutkan.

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

const KUOTA_GAGAL = {
  session_id: 'sesi-1',
  account_email: 'akun@example.com',
  status: 'gagal',
  pesan: 'Upstream menolak permintaan kuota.',
  diambil_pada: new Date().toISOString(),
  dari_cache: false,
  groups: [],
};

const buatApi = (overrides: {
  setEgressPool?: unknown;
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
      // Review 6462316853: pilihan tertunda dicek terhadap
      // assignment server kini sebelum PUT diterbitkan —
      // assignment kini pool-a adalah hasil PUT rantai ini
      // sendiri, bukan konflik konsol lain.
      list: vi.fn(async () => ({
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

const renderTab = (
  api: ReturnType<typeof buatApi>,
  loadProviderDetails: () => Promise<void> = vi.fn(async () => {}),
  toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() },
) =>
  render(
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={[]}
      oauthSessions={[SESI]}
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

const tombolKuotaCache = () =>
  screen.getByRole('button', {
    name: 'Muat kuota akun akun@example.com (boleh dari cache)',
  });

describe('review 6458630649 — kegagalan DTO 200 tidak menghapus snapshot kuota usable', () => {
  it('DTO gagal sesudah snapshot ok: snapshot dipertahankan, percobaan gagal berlabel di atasnya; sukses berikutnya mengganti dan membersihkan pemberitahuan', async () => {
    const jawaban = [KUOTA_OK, KUOTA_GAGAL, KUOTA_OK];
    let panggilan = 0;
    const oauthSessionQuota = vi.fn(async () => jawaban[panggilan++]);
    renderTab(buatApi({ oauthSessionQuota }));

    fireEvent.click(tombolKuotaCache());
    await screen.findByText('Bucket Uji');
    expect(screen.getByText(/Sisa 50%/)).toBeInTheDocument();

    // Lookup berikutnya: HTTP 200 berisi kegagalan upstream.
    // Snapshot usable tidak boleh hilang diganti DTO gagal itu.
    fireEvent.click(tombolKuotaCache());
    const pemberitahuan = await screen.findByText(
      /Percobaan terakhir gagal mengambil kuota/,
    );
    expect(pemberitahuan).toHaveAttribute('role', 'alert');
    expect(pemberitahuan.textContent).toContain(
      'Upstream menolak permintaan kuota.',
    );
    expect(screen.getByText('Bucket Uji')).toBeInTheDocument();
    expect(screen.getByText(/Sisa 50%/)).toBeInTheDocument();

    // Percobaan berikutnya sukses: snapshot diganti hasil baru
    // dan pemberitahuan percobaan gagal dibersihkan.
    fireEvent.click(tombolKuotaCache());
    await waitFor(() =>
      expect(
        screen.queryByText(/Percobaan terakhir gagal mengambil kuota/),
      ).toBeNull(),
    );
    expect(screen.getByText('Bucket Uji')).toBeInTheDocument();
  });

  it('DTO gagal tanpa snapshot usable sebelumnya tampil sebagai panel galat DTO seperti semula', async () => {
    const oauthSessionQuota = vi.fn(async () => KUOTA_GAGAL);
    renderTab(buatApi({ oauthSessionQuota }));

    fireEvent.click(tombolKuotaCache());
    const pesan = await screen.findByText(
      'Upstream menolak permintaan kuota.',
    );
    expect(pesan).toHaveAttribute('role', 'alert');
    expect(
      screen.queryByText(/Percobaan terakhir gagal mengambil kuota/),
    ).toBeNull();
  });

  it('DTO egress_tidak_tersedia sesudah snapshot ok: pemberitahuan amber, snapshot tetap tampil', async () => {
    const jawaban = [
      KUOTA_OK,
      { ...KUOTA_GAGAL, status: 'egress_tidak_tersedia', pesan: 'Jalur egress tidak tersedia.' },
    ];
    let panggilan = 0;
    const oauthSessionQuota = vi.fn(async () => jawaban[panggilan++]);
    renderTab(buatApi({ oauthSessionQuota }));

    fireEvent.click(tombolKuotaCache());
    await screen.findByText('Bucket Uji');

    fireEvent.click(tombolKuotaCache());
    const pemberitahuan = await screen.findByText(
      /Percobaan terakhir gagal mengambil kuota/,
    );
    expect(pemberitahuan.className).toContain('text-amber-400');
    expect(screen.getByText('Bucket Uji')).toBeInTheDocument();
  });
});

describe('review 6458630649 — lantai sentuh 44px tombol aksi kartu sesi', () => {
  it('tombol Kuota, Segarkan kuota, siaga, segarkan token, dan hapus berlantai 44px; penyusutan desktop hanya pointer halus', async () => {
    renderTab(buatApi({}));

    // Muat kuota dulu agar tombol Segarkan kuota ikut tampil.
    fireEvent.click(tombolKuotaCache());
    await screen.findByText('Bucket Uji');

    const tombolAksi = [
      tombolKuotaCache(),
      screen.getByRole('button', {
        name: 'Segarkan kuota akun akun@example.com dari upstream',
      }),
      screen.getByRole('button', {
        name: 'Nonaktifkan akun OAuth ke mode siaga',
      }),
      screen.getByRole('button', {
        name: 'Segarkan token akses OAuth sekarang',
      }),
      screen.getByRole('button', { name: 'Hapus akun OAuth dari pool' }),
    ];
    for (const tombol of tombolAksi) {
      const kelas = tombol.className.split(/\s+/);
      expect(kelas).toContain('min-h-[44px]');
      expect(kelas).toContain('min-w-[44px]');
      expect(kelas).toContain('sm:pointer-fine:min-h-0');
      expect(kelas).toContain('sm:pointer-fine:min-w-0');
      // Tidak ada penyusutan desktop tanpa syarat pointer halus.
      expect(kelas).not.toContain('sm:min-h-0');
      expect(kelas).not.toContain('sm:min-w-0');
    }
  });
});

describe('review 6458630649 — antrean egress lintas remount tidak menimpa pilihan terbaru', () => {
  it('antre pool-b selama reload, remount, pilih pool-c: PUT yang terbit pool-a lalu pool-c, pool-b tidak pernah menimpa', async () => {
    const setEgressPool = vi.fn(async () => ({}));
    let selesaikanReloadPertama!: () => void;
    let jumlahReload = 0;
    const loadProviderDetails = vi.fn(() => {
      jumlahReload += 1;
      if (jumlahReload === 1) {
        return new Promise<void>((res) => {
          selesaikanReloadPertama = res;
        });
      }
      return Promise.resolve();
    });
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const api = buatApi({ setEgressPool });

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

    // Instance pertama: pilih Pool Alpha, PUT terkirim, reload
    // sesudahnya tertahan; operator mengantre Pool Beta.
    const instancePertama = renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Alpha/);
    await waitFor(() =>
      expect(setEgressPool).toHaveBeenCalledWith('prov-uji', 'cred-1', 'pool-a'),
    );
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    // Pindah tab lalu kembali: instance pertama unmount, instance
    // baru memilih Pool Gamma sebelum rekonsiliasi lama selesai.
    instancePertama.unmount();
    renderTab(api, loadProviderDetails, toast);
    await pilihPool(/Pool Gamma/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    // Reload lama selesai: rantai pemilik tulis melanjutkan
    // pilihan TERBARU (pool-c) — antrean pool-b instance lama
    // gugur dan tidak pernah diterbitkan menimpa pool-c.
    await act(async () => {
      selesaikanReloadPertama();
    });

    await waitFor(() =>
      expect(setEgressPool).toHaveBeenLastCalledWith(
        'prov-uji',
        'cred-1',
        'pool-c',
      ),
    );
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
    expect(setEgressPool.mock.calls).toEqual([
      ['prov-uji', 'cred-1', 'pool-a'],
      ['prov-uji', 'cred-1', 'pool-c'],
    ]);
  });
});
