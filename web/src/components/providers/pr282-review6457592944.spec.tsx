import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { CredentialsTab } from './CredentialsTab';
import { identitasSesiKini } from '../../lib/identitasSesi';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, OAuthSession, Provider } from '../../types';

// Review CodeRabbit 6457592944 (PR #282):
// 1. Hasil kuota awet di halaman menghilangkan lookup
//    cache-eligible — kartu hanya menawarkan refresh upstream
//    eksplisit. Lookup cache-eligible (refresh=false) wajib tetap
//    ditawarkan terpisah dari refresh upstream (refresh=true),
//    hasil tampil dipertahankan selama lookup, label kedua aksi
//    jujur menyebut jalurnya.
// 2. Select pool egress tetap aktif selama await reload sesudah
//    PUT; pilihan operator selama reload dicatat lalu handler-nya
//    keluar karena rantai berjalan, dan finally membuang pilihan
//    itu tanpa PUT. Sesudah reload selesai pilihan terakhir wajib
//    diperiksa: beda dari target terkirim → rantai PUT+reload
//    dilanjutkan sebelum ref/pending dibersihkan.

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

describe('review 6457592944 — lookup kuota cache-eligible terpisah dari refresh upstream', () => {
  it('sesudah hasil tampil kedua aksi ditawarkan; lookup cache refresh=false mempertahankan hasil selama berjalan, segarkan refresh=true', async () => {
    const penyelesai: Array<(v: typeof KUOTA_OK) => void> = [];
    const oauthSessionQuota = vi.fn(
      () =>
        new Promise<typeof KUOTA_OK>((res) => {
          penyelesai.push(res);
        }),
    );
    renderTab(buatApi({ oauthSessionQuota }));

    const tombolCache = () =>
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      });
    expect(tombolCache()).toHaveAttribute(
      'title',
      'Muat kuota (boleh dari cache)',
    );
    // Belum ada hasil: belum ada aksi refresh upstream terpisah.
    expect(
      screen.queryByRole('button', {
        name: 'Segarkan kuota akun akun@example.com dari upstream',
      }),
    ).toBeNull();

    fireEvent.click(tombolCache());
    expect(oauthSessionQuota).toHaveBeenLastCalledWith(
      'prov-uji',
      'sesi-1',
      false,
      expect.anything(),
    );
    await act(async () => {
      penyelesai[0](KUOTA_OK);
    });
    await screen.findByText('Tidak ada grup kuota pada respons ini.');

    // Hasil awet tampil: lookup cache-eligible TETAP ditawarkan,
    // terpisah dari refresh upstream eksplisit.
    const tombolSegarkan = screen.getByRole('button', {
      name: 'Segarkan kuota akun akun@example.com dari upstream',
    });
    expect(tombolSegarkan).toHaveAttribute(
      'title',
      'Segarkan kuota dari upstream',
    );
    expect(tombolCache()).toBeInTheDocument();

    // Lookup cache berikutnya: refresh=false dan hasil tampil
    // dipertahankan selama lookup berjalan.
    fireEvent.click(tombolCache());
    expect(oauthSessionQuota).toHaveBeenLastCalledWith(
      'prov-uji',
      'sesi-1',
      false,
      expect.anything(),
    );
    expect(
      screen.getByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
    await act(async () => {
      penyelesai[1](KUOTA_OK);
    });

    // Refresh upstream eksplisit: refresh=true.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Segarkan kuota akun akun@example.com dari upstream',
      }),
    );
    expect(oauthSessionQuota).toHaveBeenLastCalledWith(
      'prov-uji',
      'sesi-1',
      true,
      expect.anything(),
    );
    await act(async () => {
      penyelesai[2](KUOTA_OK);
    });
  });

  it('galat lookup sesudah hasil tampil tidak menghilangkan panel lama', async () => {
    let panggilan = 0;
    const oauthSessionQuota = vi.fn(async () => {
      panggilan += 1;
      if (panggilan > 1) throw new Error('jaringan putus');
      return KUOTA_OK;
    });
    renderTab(buatApi({ oauthSessionQuota }));

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    );
    await screen.findByText('Tidak ada grup kuota pada respons ini.');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat kuota akun akun@example.com (boleh dari cache)',
      }),
    );
    const galat = await screen.findByText('Gagal memuat kuota; coba lagi');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(
      screen.getByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
  });
});

describe('review 6457592944 — pilihan egress selama reload tidak dibuang finally', () => {
  it('pilihan kedua selagi reload berjalan dilanjutkan sebagai PUT+reload berikutnya', async () => {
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
    renderTab(buatApi({ setEgressPool }), loadProviderDetails, toast);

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

    // Pilihan pertama: PUT terkirim, reload sesudahnya tertahan.
    await pilihPool(/Pool Alpha/);
    await waitFor(() =>
      expect(setEgressPool).toHaveBeenCalledWith('prov-uji', 'cred-1', 'pool-a'),
    );
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(1));

    // Select tetap aktif selama reload: operator memilih Pool Beta.
    // Handler pilihan ini keluar karena rantai berjalan — pilihannya
    // wajib dilanjutkan rantai sesudah reload selesai, bukan
    // dibuang finally tanpa PUT.
    await pilihPool(/Pool Beta/);
    expect(setEgressPool).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanReloadPertama();
    });

    await waitFor(() =>
      expect(setEgressPool).toHaveBeenLastCalledWith(
        'prov-uji',
        'cred-1',
        'pool-b',
      ),
    );
    await waitFor(() => expect(loadProviderDetails).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
  });
});
