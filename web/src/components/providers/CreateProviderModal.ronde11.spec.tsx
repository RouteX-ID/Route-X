import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, Provider } from '../../types';
import { catatIdentitasSesi } from '../../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 11 temuan 1, 4, 10-13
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

describe('CreateProviderModal — ronde 11', () => {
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

  it('temuan 1: skema tanpa // nol fetch; query/fragment kandidat masuk pathname', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    render(elemenModal({ selectedPreset: ollama, providers: [] }));
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    const urlInput = screen.getByLabelText(/URL Dasar/);
    for (const buruk of [
      'https:provider.example/v1',
      'https:/provider.example/v1',
    ]) {
      fireEvent.change(urlInput, { target: { value: buruk } });
      fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
      await act(async () => {});
    }
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(urlInput, {
      target: { value: 'http://127.0.0.1:11434/v1?mode=local#fragmen' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const kandidat = new URL(String(fetchMock.mock.calls[0][0]));
    expect(kandidat.origin).toBe('http://127.0.0.1:11434');
    expect(kandidat.pathname).toBe('/v1/models');
    expect(kandidat.search).toBe('?mode=local');
    expect(kandidat.hash).toBe('');
  });

  it('temuan 4: pool yatim tengah POST create_new menahan kredensial+sinkron, sukses sebagian', async () => {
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
      target: { value: 'kunci-r11' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.providers.create).toHaveBeenCalledTimes(1));
    // Konsol lain menghapus P: daftar sukses tanpa P,
    // tanpa pengumuman DELETE lokal.
    rerender(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        egressPools: [pool('pool-q', 'Pool Q')],
      }),
    );
    await act(async () => {
      selesaikanBuat(penyedia('prov-r11-baru'));
    });
    await waitFor(() => expect(toastStub.warn).toHaveBeenCalled());
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
    expect(api.providers.syncModels).not.toHaveBeenCalled();
  });

  it('temuan 4 add_to_pool: pool yatim tengah POST akun menahan sinkronisasi', async () => {
    const existing = penyedia('prov-r11-lama');
    let selesaikanPost!: (v: Record<string, never>) => void;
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
    const { rerender } = render(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        providers: [existing],
        egressPools: [pool('pool-p', 'Pool P'), pool('pool-q', 'Pool Q')],
      }),
    );
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r11-pool' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    rerender(
      elemenModal({
        api: api as unknown as typeof ApiClient,
        providers: [existing],
        egressPools: [pool('pool-q', 'Pool Q')],
      }),
    );
    await act(async () => {
      selesaikanPost({});
    });
    await act(async () => {});
    expect(api.providers.syncModels).not.toHaveBeenCalled();
    expect(toastStub.warn).toHaveBeenCalled();
  });

  it('temuan 10: GET A tertahan lalu URL B — Ringkasan B belum teruji, tombol tetap terkunci', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    let tolakFetch!: (e: Error) => void;
    const fetchMock = vi.fn(
      (_url: string) =>
        new Promise<{ ok: boolean }>((_res, rej) => {
          tolakFetch = rej;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(elemenModal({ selectedPreset: ollama, providers: [] }));
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    const urlInput = screen.getByLabelText(/URL Dasar/);
    fireEvent.change(urlInput, {
      target: { value: 'http://127.0.0.1:1111/v1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(
      within(ringkasan()).getByText(/Sedang menguji sambungan socket/),
    ).toBeInTheDocument();
    fireEvent.change(urlInput, {
      target: { value: 'http://127.0.0.1:2222/v1' },
    });
    // Target B belum diuji; kunci pending A tetap ada.
    expect(within(ringkasan()).getByText('Belum teruji')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Uji respons socket/ }),
    ).toBeDisabled();
    await act(async () => {
      tolakFetch(new Error('gagal A'));
    });
    // Fallback A tidak diteruskan sesudah target berubah.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('temuan 10: unmount sebelum GET pertama gagal — fallback tidak dimulai', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    let tolakFetch!: (e: Error) => void;
    const fetchMock = vi.fn(
      (_url: string) =>
        new Promise<{ ok: boolean }>((_res, rej) => {
          tolakFetch = rej;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { unmount } = render(
      elemenModal({ selectedPreset: ollama, providers: [] }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => {
      tolakFetch(new Error('gagal sesudah tutup'));
    });
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('temuan 11: pesan validasi mengikuti penyebab baru pada field sama', async () => {
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r11-validasi')),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    render(
      elemenModal({
        selectedPreset: null,
        providers: [
          penyedia('slug-alpha', { display_name: 'Alpha Lama' }),
          penyedia('slug-beta', { display_name: 'Beta Lama' }),
        ],
        api: api as unknown as typeof ApiClient,
      }),
    );
    const urlInput = screen.getByLabelText(/URL Dasar/);
    fireEvent.change(urlInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(await screen.findByText(/URL Dasar endpoint wajib/)).toBeInTheDocument();
    expect(urlInput).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(urlInput, { target: { value: 'ftp://example.test' } });
    expect(
      await screen.findByText(/harus diawali http/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/URL Dasar endpoint wajib/)).toBeNull();
    fireEvent.change(urlInput, {
      target: { value: 'https://example.test/v1' },
    });
    await waitFor(() =>
      expect(screen.queryByText(/harus diawali http/)).toBeNull(),
    );
    expect(urlInput).not.toHaveAttribute('aria-invalid');

    const namaInput = screen.getByLabelText(/ID Unik/);
    fireEvent.change(namaInput, { target: { value: 'slug-alpha' } });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(await screen.findByText(/Alpha Lama/)).toBeInTheDocument();
    fireEvent.change(namaInput, { target: { value: 'slug-beta' } });
    expect(await screen.findByText(/Beta Lama/)).toBeInTheDocument();
    fireEvent.change(namaInput, { target: { value: 'slug-bebas-r11' } });
    await waitFor(() =>
      expect(screen.queryByText(/Beta Lama/)).toBeNull(),
    );
    expect(api.providers.create).not.toHaveBeenCalled();
  });

  it('temuan 12: create_new kunci opsional; tambah akun lokal wajib + petunjuk konsisten', async () => {
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r11-opsional')),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const pertama = render(
      elemenModal({ api: api as unknown as typeof ApiClient }),
    );
    const kunciBaru = screen.getByLabelText(/Kunci Rahasia API \(opsional\)/);
    expect(kunciBaru).not.toBeRequired();
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.providers.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).not.toHaveBeenCalled();
    pertama.unmount();

    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const existing = penyedia('ollama-local', {
      display_name: 'Ollama Local',
      kind: 'ollama' as Provider['kind'],
      base_url: 'http://localhost:11434',
    });
    render(
      elemenModal({
        selectedPreset: ollama,
        providers: [existing],
        api: api as unknown as typeof ApiClient,
      }),
    );
    const kunciPool = screen.getByLabelText(/Kunci Rahasia API \*/);
    expect(kunciPool).toBeRequired();
    expect(kunciPool).not.toHaveAttribute(
      'placeholder',
      expect.stringContaining('bisa dikosongkan'),
    );
    expect(
      screen.getByText(/Kunci wajib diisi untuk menambah akun/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/tetap wajib mengisi kunci di atas/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Tidak memerlukan API key eksternal/),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await act(async () => {});
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it('temuan 13: nama kustom otomatis dihitung ulang saat daftar pulih; nama manual utuh', async () => {
    const daftarPulih = [
      penyedia('custom-provider', { display_name: 'Kustom Satu' }),
      penyedia('custom-provider-2', { display_name: 'Kustom Dua' }),
    ];
    const pertama = render(
      elemenModal({
        selectedPreset: null,
        providers: [],
        daftarBelumTermuat: true,
        isProvidersError: true,
      }),
    );
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Tampilan Saya R11' },
    });
    pertama.rerender(
      elemenModal({
        selectedPreset: null,
        providers: daftarPulih,
        daftarBelumTermuat: false,
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText(/ID Unik/)).toHaveValue(
        'custom-provider-3',
      ),
    );
    expect(screen.getByLabelText(/Nama Tampilan/)).toHaveValue(
      'Tampilan Saya R11',
    );
    pertama.unmount();

    const kedua = render(
      elemenModal({
        selectedPreset: null,
        providers: [],
        daftarBelumTermuat: true,
        isProvidersError: true,
      }),
    );
    fireEvent.change(screen.getByLabelText(/ID Unik/), {
      target: { value: 'nama-manual-r11' },
    });
    kedua.rerender(
      elemenModal({
        selectedPreset: null,
        providers: daftarPulih,
        daftarBelumTermuat: false,
      }),
    );
    await act(async () => {});
    expect(screen.getByLabelText(/ID Unik/)).toHaveValue('nama-manual-r11');
  });
});
