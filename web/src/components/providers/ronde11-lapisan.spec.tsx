import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CredentialsTab } from './CredentialsTab';
import { PricingDrawer } from './PricingDrawer';
import { AddModelModal } from './AddModelModal';
import { SettingsTab } from './SettingsTab';
import { CloudProvisionDrawer } from '../egress/CloudProvisionDrawer';
import type { api as ApiClient } from '../../api/client';
import type {
  Credential,
  EgressPool,
  OAuthSession,
  Provider,
  ProviderModel,
} from '../../types';
import { catatIdentitasSesi } from '../../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 11 temuan 1 (Settings),
// 3, 5-9, 12 (inline) — permukaan lapisan/drawer.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return {
    useToast: buatUseToastMock(() => ({
      toast: mockToast,
      confirmModal: vi.fn(async () => true),
    })),
  };
});

const mockHistory = vi.fn();
const mockReference = vi.fn();
const mockSetPrice = vi.fn();
const mockProvisionCf = vi.fn();
const mockProvisionDeno = vi.fn();
vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      models: {
        pricingHistory: (...a: unknown[]) => mockHistory(...a),
        pricingReference: (...a: unknown[]) => mockReference(...a),
        setPrice: (...a: unknown[]) => mockSetPrice(...a),
      },
      egress: {
        provisionCloudflare: (...a: unknown[]) => mockProvisionCf(...a),
        provisionDeno: (...a: unknown[]) => mockProvisionDeno(...a),
      },
    },
  };
});

const PROVIDER = {
  id: 'prov-r11',
  name: 'provider-r11',
  display_name: 'Provider R11',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  credential_strategy: 'round_robin',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const KREDENSIAL = [
  {
    id: 'cred-r11',
    provider_id: 'prov-r11',
    label: 'Kunci R11',
    masked_hint: 'sk-****1111',
    enabled: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Credential[];

const SESI_OAUTH = {
  id: 'sesi-r11',
  provider_id: 'prov-r11',
  credential_id: 'cred-r11',
  account_email: 'akun@contoh.id',
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as OAuthSession;

const pool = (id: string, nama: string): EgressPool =>
  ({
    id,
    name: nama,
    kind: 'http',
    enabled: true,
    region: 'eu',
    created_at: '2026-01-01T00:00:00Z',
  }) as EgressPool;

function elemenKredensial(
  api: unknown,
  tambahan: Partial<React.ComponentProps<typeof CredentialsTab>> = {},
) {
  return (
    <CredentialsTab
      selectedProvider={PROVIDER}
      credentials={KREDENSIAL}
      oauthSessions={[]}
      egressPools={[pool('pool-p', 'Pool P'), pool('pool-q', 'Pool Q')]}
      handleToggleKey={vi.fn()}
      handleDeleteKey={vi.fn()}
      loadProviderDetails={vi.fn(async () => {})}
      toast={mockToast}
      confirmModal={vi.fn(async () => true)}
      api={api as typeof ApiClient}
      copyWithFeedback={vi.fn()}
      {...tambahan}
    />
  );
}

const apiKredensialBaru = () => ({
  credentials: {
    create: vi.fn(async () => ({})),
    setEgressPool: vi.fn(async () => ({})),
  },
  providers: {
    oauthExchange: vi.fn(async () => ({ account_email: 'akun@contoh.id' })),
    setCredentialStrategy: vi.fn(async () => ({})),
    refreshOAuth: vi.fn(async () => ({})),
    oauthSessionQuota: vi.fn(async () => ({})),
    toggleOAuthSession: vi.fn(async () => ({})),
    deleteOAuthSession: vi.fn(async () => ({})),
  },
});

describe('ronde 11 — lapisan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHistory.mockResolvedValue({ items: [] });
    mockReference.mockResolvedValue({
      available: false,
      provider_kind: 'openai',
      upstream_model: 'model-r11',
    });
  });
  afterEach(() => {
    catatIdentitasSesi(null);
  });

  it('temuan 3: sesi OAuth tiba sesudah mengetik — kontrol tetap, submit tertahan, buka ulang OAuth', async () => {
    const api = apiKredensialBaru();
    const { rerender } = render(elemenKredensial(api, { gagalMuat: true }));
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci/ }));
    const secret = await screen.findByLabelText(/Kunci Rahasia API/);
    fireEvent.change(secret, { target: { value: 'kunci-sintetis-r11' } });
    rerender(
      elemenKredensial(api, {
        gagalMuat: false,
        oauthSessions: [SESI_OAUTH],
        selectedProvider: {
          ...PROVIDER,
          kind: 'google',
          base_url: 'https://daily-cloudcode-pa.googleapis.com',
        } as Provider,
      }),
    );
    expect(
      await screen.findByText(/Metode autentikasi penyedia ini berubah/),
    ).toBeInTheDocument();
    // Kontrol yang terlihat tetap input API key berisi draf.
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue(
      'kunci-sintetis-r11',
    );
    const simpan = screen.getByRole('button', { name: /Simpan Kredensial/ });
    expect(simpan).toBeDisabled();
    fireEvent.submit(simpan.closest('form')!);
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
    // Batal + buka lagi: metode OAuth yang kini berlaku.
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    fireEvent.click(
      screen.getByRole('button', { name: /Hubungkan Akun Google/ }),
    );
    const area = await screen.findByLabelText(
      'Salin URL redirect atau kode otorisasi',
    );
    fireEvent.change(area, { target: { value: 'kode-oauth-r11' } });
    fireEvent.click(
      screen.getByRole('button', { name: /Verifikasi & Hubungkan/ }),
    );
    await waitFor(() =>
      expect(api.providers.oauthExchange).toHaveBeenCalledTimes(1),
    );
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it('temuan 3 arah sebaliknya: OAuth dibuka lalu sesi hilang — submit tertahan', async () => {
    const api = apiKredensialBaru();
    const provGoogle = {
      ...PROVIDER,
      kind: 'google',
      base_url: 'https://daily-cloudcode-pa.googleapis.com',
    } as Provider;
    const { rerender } = render(
      elemenKredensial(api, {
        oauthSessions: [SESI_OAUTH],
        selectedProvider: provGoogle,
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Hubungkan Akun Google/ }),
    );
    const area = await screen.findByLabelText(
      'Salin URL redirect atau kode otorisasi',
    );
    fireEvent.change(area, { target: { value: 'kode-oauth-r11' } });
    rerender(elemenKredensial(api, { oauthSessions: [] }));
    expect(
      await screen.findByText(/Metode autentikasi penyedia ini berubah/),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Salin URL redirect atau kode otorisasi'),
    ).toHaveValue('kode-oauth-r11');
    const simpan = screen.getByRole('button', {
      name: /Verifikasi & Hubungkan/,
    });
    expect(simpan).toBeDisabled();
    fireEvent.submit(simpan.closest('form')!);
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it('temuan 5: pool inline yatim sesudah refetch sukses tertahan; pilih Q payload benar (API key + OAuth)', async () => {
    const api = apiKredensialBaru();
    const pertama = render(elemenKredensial(api));
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci/ }));
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-pool-r11' },
    });
    fireEvent.click(document.getElementById('cred-egress')!);
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    pertama.rerender(
      elemenKredensial(api, { egressPools: [pool('pool-q', 'Pool Q')] }),
    );
    expect(
      await screen.findByText(/Pool pilihan \(pool-p\) tidak tersedia/),
    ).toBeInTheDocument();
    const simpan = screen.getByRole('button', { name: /Simpan Kredensial/ });
    expect(simpan).toBeDisabled();
    fireEvent.submit(simpan.closest('form')!);
    expect(api.credentials.create).not.toHaveBeenCalled();
    fireEvent.click(document.getElementById('cred-egress')!);
    fireEvent.click(await screen.findByRole('option', { name: /Pool Q/ }));
    await waitFor(() => expect(simpan).not.toBeDisabled());
    fireEvent.click(simpan);
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-r11',
      expect.objectContaining({ egress_pool_id: 'pool-q' }),
    );
    pertama.unmount();

    // Cabang OAuth dengan pool yatim yang sama.
    const provOAuth = {
      ...PROVIDER,
      name: 'antigravity-r11',
      display_name: 'Antigravity R11',
      kind: 'google',
      base_url: 'https://daily-cloudcode-pa.googleapis.com',
    } as Provider;
    const kedua = render(
      elemenKredensial(api, {
        selectedProvider: provOAuth,
        oauthSessions: [SESI_OAUTH],
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Hubungkan Akun Google/ }),
    );
    fireEvent.change(
      await screen.findByLabelText('Salin URL redirect atau kode otorisasi'),
      { target: { value: 'kode-pool-r11' } },
    );
    fireEvent.click(document.getElementById('cred-egress')!);
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    kedua.rerender(
      elemenKredensial(api, {
        selectedProvider: provOAuth,
        oauthSessions: [SESI_OAUTH],
        egressPools: [pool('pool-q', 'Pool Q')],
      }),
    );
    const simpanOAuth = screen.getByRole('button', {
      name: /Verifikasi & Hubungkan/,
    });
    await waitFor(() => expect(simpanOAuth).toBeDisabled());
    fireEvent.submit(simpanOAuth.closest('form')!);
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
    fireEvent.click(document.getElementById('cred-egress')!);
    fireEvent.click(await screen.findByRole('option', { name: /Pool Q/ }));
    await waitFor(() => expect(simpanOAuth).not.toBeDisabled());
    fireEvent.click(simpanOAuth);
    await waitFor(() =>
      expect(api.providers.oauthExchange).toHaveBeenCalledTimes(1),
    );
    expect(api.providers.oauthExchange).toHaveBeenCalledWith(
      'prov-r11',
      expect.objectContaining({ egress_pool_id: 'pool-q' }),
    );
  });

  it('temuan 12 inline lokal: placeholder tidak menjanjikan kosong, kunci wajib', async () => {
    const api = apiKredensialBaru();
    const provOllama = {
      ...PROVIDER,
      name: 'ollama-local',
      display_name: 'Ollama Local',
      base_url: 'http://localhost:11434',
    } as Provider;
    render(elemenKredensial(api, { selectedProvider: provOllama }));
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci/ }));
    const secret = await screen.findByLabelText(/Kunci Rahasia API/);
    expect(secret).toBeRequired();
    expect(secret.getAttribute('placeholder')).not.toContain(
      'bisa dikosongkan',
    );
  });

  it('temuan 6: penyelesaian simpan harga sesi A tidak menyegarkan/menotifikasi B (sukses + galat)', async () => {
    const mapping = {
      id: 'pm-r11',
      model_id: 'model-r11',
      provider_id: 'prov-r11',
      upstream_model_name: 'model-r11',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    } as ProviderModel;
    for (const gagal of [false, true]) {
      vi.clearAllMocks();
      mockHistory.mockResolvedValue({ items: [] });
      mockReference.mockResolvedValue({
        available: false,
        provider_kind: 'openai',
        upstream_model: 'model-r11',
      });
      catatIdentitasSesi('sesi-r11-a');
      let selesaikan!: (v: unknown) => void;
      let tolak!: (e: Error) => void;
      mockSetPrice.mockImplementation(
        () =>
          new Promise((res, rej) => {
            selesaikan = res;
            tolak = rej;
          }),
      );
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const invalidasi = vi.spyOn(queryClient, 'invalidateQueries');
      const { unmount } = render(
        <QueryClientProvider client={queryClient}>
          <PricingDrawer mapping={mapping} provider={PROVIDER} onClose={vi.fn()} />
        </QueryClientProvider>,
      );
      fireEvent.change(await screen.findByLabelText(/Input \(USD/), {
        target: { value: '2' },
      });
      fireEvent.change(screen.getByLabelText(/Output \(USD/), {
        target: { value: '10' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
      await waitFor(() => expect(mockSetPrice).toHaveBeenCalledTimes(1));
      act(() => {
        catatIdentitasSesi(null);
        catatIdentitasSesi('sesi-r11-b');
      });
      // Draf A dibersihkan; muat riwayat B adalah bacaan B sendiri.
      await waitFor(() =>
        expect(screen.getByLabelText(/Input \(USD/)).toHaveValue(''),
      );
      await act(async () => {});
      const riwayatSesudahB = mockHistory.mock.calls.length;
      invalidasi.mockClear();
      await act(async () => {
        if (gagal) tolak(new Error('harga gagal'));
        else selesaikan({});
      });
      await act(async () => {});
      expect(mockToast.success).not.toHaveBeenCalled();
      expect(mockToast.error).not.toHaveBeenCalled();
      expect(invalidasi).not.toHaveBeenCalled();
      expect(mockHistory.mock.calls.length).toBe(riwayatSesudahB);
      unmount();
      catatIdentitasSesi(null);
    }
  });

  it('temuan 7: hasil sebar Cloudflare/Deno sesi A tidak muncul di drawer B; form B bersih', async () => {
    for (const deno of [false, true]) {
      vi.clearAllMocks();
      catatIdentitasSesi('sesi-r11-a');
      let selesaikan!: (v: unknown) => void;
      const janji = () =>
        new Promise((res) => {
          selesaikan = res;
        });
      mockProvisionCf.mockImplementation(janji);
      mockProvisionDeno.mockImplementation(janji);
      const { unmount } = render(
        <CloudProvisionDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />,
      );
      if (deno) {
        fireEvent.click(screen.getByRole('tab', { name: /Deno Deploy Relay/ }));
        fireEvent.change(document.getElementById('deno-token')!, {
          target: { value: 'token-deno-r11' },
        });
        fireEvent.click(
          screen.getByRole('button', { name: /Sebarkan & Hubungkan Deno/ }),
        );
        await waitFor(() => expect(mockProvisionDeno).toHaveBeenCalledTimes(1));
      } else {
        fireEvent.change(document.getElementById('cf-account-id')!, {
          target: { value: 'akun-r11' },
        });
        fireEvent.change(document.getElementById('cf-api-token')!, {
          target: { value: 'token-cf-r11' },
        });
        fireEvent.click(
          screen.getByRole('button', {
            name: /Sebarkan & Hubungkan Cloudflare/,
          }),
        );
        await waitFor(() => expect(mockProvisionCf).toHaveBeenCalledTimes(1));
      }
      act(() => {
        catatIdentitasSesi(null);
        catatIdentitasSesi('sesi-r11-b');
      });
      await act(async () => {
        selesaikan({
          target_url: 'https://relay-r11.example.com',
          pool: { name: 'Pool Hasil A' },
          already_exist: false,
        });
      });
      await act(async () => {});
      expect(screen.queryByText(/Pool Hasil A/)).toBeNull();
      expect(screen.queryByText(/relay-r11\.example\.com/)).toBeNull();
      // Form sesi B bersih dan dapat dipakai.
      if (deno) {
        fireEvent.click(screen.getByRole('tab', { name: /Deno Deploy Relay/ }));
        expect(document.getElementById('deno-token')).toHaveValue('');
      } else {
        expect(document.getElementById('cf-account-id')).toHaveValue('');
        expect(document.getElementById('cf-api-token')).toHaveValue('');
      }
      unmount();
      catatIdentitasSesi(null);
    }
  });

  it('temuan 8+1 Settings: kontrol beku selama PUT; URL skema tanpa // ditolak validator bersama', async () => {
    let selesaikanPut!: (v: Record<string, never>) => void;
    const update = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPut = res;
        }),
    );
    const props = {
      selectedProvider: PROVIDER,
      isManualProvider: true,
      egressPools: [],
      handleSelectProxyPreset: vi.fn(async () => {}),
      handleDeleteProvider: vi.fn(async () => {}),
      loadData: vi.fn(async () => {}),
      toast: mockToast,
      api: { providers: { update } } as unknown as typeof ApiClient,
    };
    render(<SettingsTab {...props} />);
    const url = screen.getByLabelText('URL Dasar Endpoint');
    fireEvent.change(url, { target: { value: 'https:provider.example/v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await act(async () => {});
    expect(update).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/bukan URL yang valid/),
    ).toBeInTheDocument();

    fireEvent.change(url, { target: { value: 'https://b.example.com/v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    // Seluruh kontrol pembentuk payload beku selama PUT.
    expect(url).toBeDisabled();
    expect(screen.getByLabelText('Nama Tampilan')).toBeDisabled();
    expect(screen.getByLabelText('Prioritas Perutean')).toBeDisabled();
    expect(screen.getByLabelText('Bobot Penyeimbang Beban')).toBeDisabled();
    await act(async () => {
      selesaikanPut({});
    });
    await waitFor(() => expect(url).not.toBeDisabled());
  });

  it('temuan 9: draf Tambah Model A tidak terbawa ke B; buka ulang B mempertahankan draf B', async () => {
    const addModel = vi.fn(async () => ({}));
    const props = {
      onClose: vi.fn(),
      loadProviderDetails: vi.fn(async () => {}),
      toast: mockToast,
      api: { providers: { addModel } } as unknown as typeof ApiClient,
    };
    const provB = {
      ...PROVIDER,
      id: 'prov-r11-b',
      display_name: 'Provider B R11',
    } as Provider;
    const { rerender } = render(
      <AddModelModal isOpen selectedProvider={PROVIDER} {...props} />,
    );
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-draf-a' },
    });
    rerender(<AddModelModal isOpen={false} selectedProvider={PROVIDER} {...props} />);
    rerender(<AddModelModal isOpen selectedProvider={provB} {...props} />);
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    await act(async () => {});
    expect(addModel).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-draf-b' },
    });
    rerender(<AddModelModal isOpen={false} selectedProvider={provB} {...props} />);
    rerender(<AddModelModal isOpen selectedProvider={provB} {...props} />);
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('model-draf-b');
  });

  it('sapuan temuan 2: draf lapisan mandiri dibuang saat identitas sesi berganti', async () => {
    catatIdentitasSesi('sesi-r11-a');
    // Tambah Model: ID penyedia sama, draf sesi A hilang.
    const propsModel = {
      onClose: vi.fn(),
      loadProviderDetails: vi.fn(async () => {}),
      toast: mockToast,
      api: {
        providers: { addModel: vi.fn(async () => ({})) },
      } as unknown as typeof ApiClient,
    };
    const modal = render(
      <AddModelModal isOpen selectedProvider={PROVIDER} {...propsModel} />,
    );
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-sesi-a' },
    });
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r11-b');
    });
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('');
    modal.unmount();

    // Pengaturan: suntingan sesi B kembali ke nilai prop.
    const propsPengaturan = {
      selectedProvider: PROVIDER,
      isManualProvider: true,
      egressPools: [],
      handleSelectProxyPreset: vi.fn(async () => {}),
      handleDeleteProvider: vi.fn(async () => {}),
      loadData: vi.fn(async () => {}),
      toast: mockToast,
      api: {
        providers: { update: vi.fn(async () => ({})) },
      } as unknown as typeof ApiClient,
    };
    const pengaturan = render(<SettingsTab {...propsPengaturan} />);
    fireEvent.change(screen.getByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://draf-sesi-b.example.com/v1' },
    });
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r11-c');
    });
    expect(screen.getByLabelText('URL Dasar Endpoint')).toHaveValue(
      'https://api.example.com/v1',
    );
    pengaturan.unmount();

    // Form inline: kunci sesi C tidak tampil di sesi D.
    const api = apiKredensialBaru();
    render(elemenKredensial(api, { gagalMuat: true }));
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci/ }));
    const secret = await screen.findByLabelText(/Kunci Rahasia API/);
    fireEvent.change(secret, { target: { value: 'kunci-sesi-c' } });
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r11-d');
    });
    expect(screen.queryByLabelText(/Kunci Rahasia API/)).toBeNull();
    expect(api.credentials.create).not.toHaveBeenCalled();
  });
});
