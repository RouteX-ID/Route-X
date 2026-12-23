import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, Provider } from '../../types';
import { catatIdentitasSesi } from '../../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 12 temuan 1, 4, 5, 7, 10
// (permukaan modal wisaya).

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

const mockConfirm = vi.fn(async () => true);
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: mockConfirm })) };
});

const toastStub = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};

function elemenModal(
  tambahan: Partial<React.ComponentProps<typeof CreateProviderModal>> = {},
) {
  return (
    <CreateProviderModal
      isOpen={true}
      onClose={vi.fn()}
      selectedPreset={KNOWN_PROVIDERS[0]}
      providers={[]}
      egressPools={[]}
      loadData={vi.fn(async () => undefined)}
      handleOpenDrawer={vi.fn()}
      toast={toastStub}
      api={{} as unknown as typeof ApiClient}
      {...tambahan}
    />
  );
}

const penyedia = (id: string, tambahan: Partial<Provider> = {}): Provider =>
  ({
    id,
    name: id,
    display_name: id,
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...tambahan,
  }) as Provider;

const pool = (id: string, nama: string): EgressPool =>
  ({
    id,
    name: nama,
    kind: 'http',
    enabled: true,
    region: 'eu',
  }) as EgressPool;

const ringkasan = () =>
  screen.getByRole('heading', { name: /Langkah 5 dari 5/ }).closest('section')!;

describe('CreateProviderModal — ronde 12', () => {
  beforeEach(() => {
    toastStub.success.mockClear();
    toastStub.error.mockClear();
    toastStub.warn.mockClear();
    mockConfirm.mockReset();
    mockConfirm.mockResolvedValue(true);
  });
  afterEach(() => {
    catatIdentitasSesi(null);
    vi.unstubAllGlobals();
  });

  it('temuan 1: daftar terpotong selama POST+rekonsiliasi — satu POST, tutup, tanpa peringatan hapus palsu', async () => {
    const existing = penyedia('prov-r12-target');
    let selesaikanPost!: (v: Record<string, never>) => void;
    const onClose = vi.fn();
    const handleOpenDrawer = vi.fn();
    const api = {
      providers: {
        create: vi.fn(async () => existing),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: {
        create: vi.fn(
          () =>
            new Promise<Record<string, never>>((res) => {
              selesaikanPost = res;
            }),
        ),
      },
    };
    const props = {
      api: api as unknown as typeof ApiClient,
      onClose,
      handleOpenDrawer,
    };
    const { rerender } = render(
      elemenModal({
        ...props,
        providers: [existing],
        providersTerpotong: false,
        providersVersiPermintaan: 1,
      }),
    );
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r12' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    // Daftar terbaru terpotong tanpa target: bukan bukti hapus.
    rerender(
      elemenModal({
        ...props,
        providers: [],
        providersTerpotong: true,
        providersVersiPermintaan: 2,
      }),
    );
    await act(async () => {
      selesaikanPost({});
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledTimes(1);
    expect(api.providers.syncModels).toHaveBeenCalledTimes(1);
    expect(handleOpenDrawer).toHaveBeenCalledTimes(1);
    expect(toastStub.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('dibatalkan'),
    );
  });

  it('temuan 1: target hilang dari daftar lengkap sebelum submit — nol POST, tombol tertahan', async () => {
    const existing = penyedia('prov-r12-hilang');
    const api = {
      providers: {
        create: vi.fn(async () => existing),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { rerender } = render(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        providers: [existing],
        providersVersiPermintaan: 1,
      }),
    );
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r12-hilang' },
    });
    rerender(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        providers: [],
        providersTerpotong: false,
        providersVersiPermintaan: 2,
      }),
    );
    const simpan = screen.getByRole('button', { name: /Tambahkan ke Pool/ });
    await waitFor(() => expect(simpan).toBeDisabled());
    expect(
      screen.getByText(/Penyedia tujuan \(prov-r12-hilang\) tidak tersedia/),
    ).toBeInTheDocument();
    fireEvent.submit(document.getElementById('create-provider-form')!);
    await act(async () => {});
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
  });

  it('temuan 1: cache daftar lebih baru dari prop membuktikan target hilang', async () => {
    const existing = penyedia('prov-r12-cache');
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const api = {
      providers: {
        create: vi.fn(async () => existing),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        {elemenModal({
          api: api as unknown as typeof ApiClient,
          providers: [existing],
          providersVersiPermintaan: 1,
        })}
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r12-cache' },
    });
    act(() => {
      queryClient.setQueryData(['providers'], {
        items: [],
        terpotong: false,
        versiPermintaan: 5,
      });
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        {elemenModal({
          api: api as unknown as typeof ApiClient,
          providers: [existing],
          providersVersiPermintaan: 1,
        })}
      </QueryClientProvider>,
    );
    const simpan = screen.getByRole('button', { name: /Tambahkan ke Pool/ });
    await waitFor(() => expect(simpan).toBeDisabled());
    fireEvent.submit(document.getElementById('create-provider-form')!);
    await act(async () => {});
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it('temuan 4: pool yatim menahan POST pertama, retry terlihat+tertahan, pilih Q payload Q satu create', async () => {
    let selesaikanBuat!: (v: Provider) => void;
    const api = {
      providers: {
        create: vi.fn(
          () =>
            new Promise<Provider>((res) => {
              selesaikanBuat = res;
            }),
        ),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { rerender } = render(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        egressPools: [pool('pool-p', 'Pool P'), pool('pool-q', 'Pool Q')],
      }),
    );
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r12-pool' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.providers.create).toHaveBeenCalledTimes(1));
    rerender(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        egressPools: [pool('pool-q', 'Pool Q')],
      }),
    );
    await act(async () => {
      selesaikanBuat(penyedia('prov-r12-baru'));
    });
    await waitFor(() => expect(toastStub.warn).toHaveBeenCalled());
    expect(api.credentials.create).not.toHaveBeenCalled();
    // Pilihan P yatim tetap terlihat, submit langsung tertahan.
    expect(
      within(ringkasan()).getByText(/Pool pilihan \(pool-p\) tidak tersedia/),
    ).toBeInTheDocument();
    const simpan = screen.getByRole('button', { name: /Tambahkan ke Pool/ });
    expect(simpan).toBeDisabled();
    fireEvent.submit(document.getElementById('create-provider-form')!);
    await act(async () => {});
    expect(api.credentials.create).not.toHaveBeenCalled();
    // Pilih Q eksplisit: retry payload Q, create tetap satu.
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool Q/ }));
    await waitFor(() => expect(simpan).not.toBeDisabled());
    fireEvent.click(simpan);
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-r12-baru',
      expect.objectContaining({ egress_pool_id: 'pool-q' }),
    );
    expect(api.providers.create).toHaveBeenCalledTimes(1);
  });

  it('temuan 5 + ronde 13 temuan 1: OAuth non-Google nonaktif, Antigravity utuh, HF/CF API key', async () => {
    for (const id of ['openai', 'anthropic', 'huggingface', 'cloudflare']) {
      const preset = KNOWN_PROVIDERS.find((p) => p.id === id)!;
      const { unmount } = render(elemenModal({ selectedPreset: preset }));
      // Tab bawaan API key (HF/CF tidak lagi oauth_fallback).
      expect(screen.getByRole('tab', { name: /Kunci API/ })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      const tabOauth = screen.getByRole('tab', { name: /Google OAuth/ });
      expect(tabOauth).toBeDisabled();
      expect(
        screen.getByText(/Google OAuth hanya untuk penyedia Google/),
      ).toBeInTheDocument();
      fireEvent.click(tabOauth);
      expect(screen.queryByRole('link', { name: /Masuk dengan Akun Google/ })).toBeNull();
      unmount();
    }
    const antigravity = KNOWN_PROVIDERS.find((p) => p.id === 'antigravity')!;
    render(elemenModal({ selectedPreset: antigravity }));
    expect(screen.getByRole('tab', { name: /Google OAuth/ })).not.toBeDisabled();
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText(/halaman otorisasi Google/)).toBeInTheDocument();
    // Kembali ke API key manual tetap tersedia.
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API/ }));
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toBeInTheDocument();
  });

  it('ronde 13 temuan 1: tambah akun OpenAI existing tidak mengirim oauthExchange', async () => {
    const oauthExchange = vi.fn(async () => ({}));
    const credentialsCreate = vi.fn(async () => ({}));
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-baru')),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange,
      },
      credentials: { create: credentialsCreate },
    };
    const preset = KNOWN_PROVIDERS.find((p) => p.id === 'openai')!;
    render(
      elemenModal({
        selectedPreset: preset,
        providers: [penyedia('openai-main', { display_name: 'OpenAI' })],
        api: api as unknown as typeof ApiClient,
      }),
    );
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-r13' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(credentialsCreate).toHaveBeenCalledTimes(1));
    expect(oauthExchange).not.toHaveBeenCalled();
  });
  it('temuan 7: penyegaran pesan galat tidak merebut langkah; submit gagal berikutnya kembali', async () => {
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r12-langkah')),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { rerender } = render(
      elemenModal({
        selectedPreset: null,
        providers: [penyedia('slug-alpha', { display_name: 'Alpha Lama' })],
        api: api as unknown as typeof ApiClient,
      }),
    );
    const namaInput = screen.getByLabelText(/ID Unik/);
    fireEvent.change(namaInput, { target: { value: 'slug-alpha' } });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(await screen.findByText(/Alpha Lama/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Langkah 2 dari 5: Sambungkan/ }),
    ).toHaveAttribute('aria-current', 'step');
    fireEvent.click(
      screen.getByRole('button', { name: /Langkah 5 dari 5: Ringkasan/ }),
    );
    expect(
      screen.getByRole('button', { name: /Langkah 5 dari 5: Ringkasan/ }),
    ).toHaveAttribute('aria-current', 'step');
    // Daftar berubah: penyebab galat segar, langkah tetap 5.
    rerender(
      elemenModal({
        selectedPreset: null,
        providers: [penyedia('slug-alpha', { display_name: 'Alpha Baru' })],
        api: api as unknown as typeof ApiClient,
      }),
    );
    expect(await screen.findByText(/Alpha Baru/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Langkah 5 dari 5: Ringkasan/ }),
    ).toHaveAttribute('aria-current', 'step');
    // Submit gagal berikutnya kembali ke Sambungkan.
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await act(async () => {});
    expect(
      screen.getByRole('button', { name: /Langkah 2 dari 5: Sambungkan/ }),
    ).toHaveAttribute('aria-current', 'step');
    expect(api.providers.create).not.toHaveBeenCalled();
  });

  it('temuan 7: tanpa prop providers tidak render berulang galat', async () => {
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r12-tanpa-prop')),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    render(
      <CreateProviderModal
        isOpen
        onClose={vi.fn()}
        selectedPreset={null}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        api={api as unknown as typeof ApiClient}
      />,
    );
    fireEvent.change(screen.getByLabelText(/URL Dasar/), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(await screen.findByText(/URL Dasar endpoint wajib/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Langkah 5 dari 5: Ringkasan/ }),
    );
    await act(async () => {});
    expect(
      screen.getByRole('button', { name: /Langkah 5 dari 5: Ringkasan/ }),
    ).toHaveAttribute('aria-current', 'step');
  });

  it('temuan 10: kustom loopback tambah akun wajib kunci; host remote bertuliskan localhost bukan lokal', async () => {
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r12-lokal')),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const lokal = penyedia('relay-lokal', {
      display_name: 'Relay Lokal',
      kind: 'openai_compatible',
      base_url: 'http://127.0.0.1:9911/v1',
    });
    const pertama = render(
      elemenModal({
        selectedPreset: null,
        providers: [lokal],
        targetProviderOverride: lokal,
        api: api as unknown as typeof ApiClient,
      }),
    );
    const kunci = screen.getByLabelText(/Kunci Rahasia API \*/);
    expect(kunci).toBeRequired();
    expect(
      screen.getByText(/tetap wajib mengisi kunci di atas/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Tidak memerlukan API key eksternal/),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await act(async () => {});
    expect(api.credentials.create).not.toHaveBeenCalled();
    pertama.unmount();

    const ipv6 = penyedia('relay-ipv6', {
      display_name: 'Relay IPv6',
      kind: 'openai_compatible',
      base_url: 'http://[::1]:9911/v1',
    });
    const kedua = render(
      elemenModal({
        selectedPreset: null,
        providers: [ipv6],
        targetProviderOverride: ipv6,
        api: api as unknown as typeof ApiClient,
      }),
    );
    expect(
      screen.getByText(/tetap wajib mengisi kunci di atas/),
    ).toBeInTheDocument();
    kedua.unmount();

    const remote = penyedia('relay-remote', {
      display_name: 'Relay Remote',
      kind: 'openai_compatible',
      base_url: 'https://example.com/v1?host=localhost',
    });
    render(
      elemenModal({
        selectedPreset: null,
        providers: [remote],
        targetProviderOverride: remote,
        api: api as unknown as typeof ApiClient,
      }),
    );
    expect(screen.queryByText(/Socket Lokal/)).toBeNull();
    expect(
      screen.queryByText(/tetap wajib mengisi kunci di atas/),
    ).toBeNull();
  });
});
