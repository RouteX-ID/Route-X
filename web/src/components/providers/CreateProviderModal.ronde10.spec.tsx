import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';
import type { EgressPool, Provider } from '../../types';
import { catatIdentitasSesi } from '../../lib/identitasSesi';

// Blacksmith PR h-black01#1 ronde 10 temuan 1, 6, 8-14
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

function renderModal(
  tambahan: Partial<React.ComponentProps<typeof CreateProviderModal>> = {},
) {
  return render(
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
    />,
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

describe('CreateProviderModal — ronde 10', () => {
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

  it('temuan 1: retry sukses sebagian API key mewarisi pool penyedia + label bawaan pertama; pilihan Q eksplisit terkirim', async () => {
    let percobaan = 0;
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r10-sebagian')),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: {
        create: vi.fn(async (_id: string, _data: unknown) => {
          percobaan += 1;
          if (percobaan === 1) throw new Error('kredensial ditolak');
          return {};
        }),
      },
    };
    renderModal({
      api: api as unknown as typeof ApiClient,
      egressPools: [pool('pool-p', 'Pool P'), pool('pool-q', 'Pool Q')],
    });
    // Pilih pool P + kosongkan label + isi kunci.
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    fireEvent.change(screen.getByLabelText(/Nama Akun/), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r10' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(toastStub.warn).toHaveBeenCalled());
    // Payload pertama: pool di penyedia, kredensial tanpa
    // override, label bawaan kunci utama.
    expect(api.providers.create).toHaveBeenCalledWith(
      expect.objectContaining({ egress_pool_id: 'pool-p' }),
    );
    expect(api.credentials.create.mock.calls[0][1]).toEqual(
      expect.objectContaining({ label: 'Kunci API Utama' }),
    );
    expect(api.credentials.create.mock.calls[0][1]).not.toHaveProperty(
      'egress_pool_id',
    );
    // Retry tanpa edit: payload kredensial sama arti.
    fireEvent.click(
      await screen.findByRole('button', { name: /Tambahkan ke Pool/ }),
    );
    await waitFor(() =>
      expect(api.credentials.create).toHaveBeenCalledTimes(2),
    );
    expect(api.credentials.create.mock.calls[1][1]).toEqual(
      expect.objectContaining({ label: 'Kunci API Utama' }),
    );
    expect(
      (api.credentials.create.mock.calls[1][1] as { egress_pool_id?: string })
        .egress_pool_id,
    ).toBeUndefined();
  });

  it('temuan 1 kontrol OAuth: retry sukses sebagian tetap meneruskan pool eksplisit', async () => {
    const antigravity = KNOWN_PROVIDERS.find((p) => p.id === 'antigravity')!;
    let percobaan = 0;
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r10-oauth', { kind: 'google', base_url: 'https://daily-cloudcode-pa.googleapis.com' })),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async (_id: string, _data: unknown) => {
          percobaan += 1;
          if (percobaan === 1) throw new Error('tukar gagal');
          return { account_email: 'a@contoh.id' };
        }),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: antigravity,
      api: api as unknown as typeof ApiClient,
      egressPools: [pool('pool-p', 'Pool P')],
    });
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    fireEvent.change(screen.getByLabelText(/Salin URL Redirect/), {
      target: { value: 'kode-r10-oauth' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(toastStub.warn).toHaveBeenCalled());
    fireEvent.click(
      await screen.findByRole('button', { name: /Tambahkan ke Pool/ }),
    );
    await waitFor(() =>
      expect(api.providers.oauthExchange).toHaveBeenCalledTimes(2),
    );
    expect(api.providers.oauthExchange.mock.calls[0][1]).toEqual(
      expect.objectContaining({ egress_pool_id: 'pool-p' }),
    );
    expect(api.providers.oauthExchange.mock.calls[1][1]).toEqual(
      expect.objectContaining({ egress_pool_id: 'pool-p' }),
    );
  });

  it('temuan 6: target wisaya mengikuti GET terbaru ID sama; draf utuh, hasil socket lama hilang', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const targetB = penyedia('ollama-local', {
      display_name: 'Ollama Local',
      kind: 'ollama' as Provider['kind'],
      base_url: 'http://127.0.0.1:1111/v1',
    });
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { rerender } = renderModal({
      selectedPreset: ollama,
      providers: [targetB],
    });
    fireEvent.change(screen.getByLabelText(/Nama Akun/), {
      target: { value: 'Akun R10' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() =>
      expect(within(ringkasan()).getByText(/Socket lokal tersambung/)).toBeInTheDocument(),
    );
    rerender(
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        selectedPreset={ollama}
        providers={[{ ...targetB, base_url: 'http://127.0.0.1:2222/v1' }]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        api={{} as unknown as typeof ApiClient}
      />,
    );
    // Ringkasan C, draf label utuh, hasil B hilang.
    expect(within(ringkasan()).getByText(/127\.0\.0\.1:2222/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Nama Akun/)).toHaveValue('Akun R10');
    expect(within(ringkasan()).getByText('Belum teruji')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      'http://127.0.0.1:2222/v1/models',
    );
  });

  it('temuan 8: daftar belum termuat menahan preset+submit; daftar tiba mencocokkan existing tanpa buang draf', async () => {
    const existing = penyedia('prov-lama', {
      name: 'nama-lain',
      display_name: 'Nama Lain',
      base_url: 'https://api.openai.com/v1',
    });
    const { rerender } = renderModal({
      providers: [],
      daftarBelumTermuat: true,
      isProvidersError: true,
    });
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r10-daftar' },
    });
    rerender(
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        selectedPreset={KNOWN_PROVIDERS[0]}
        providers={[existing]}
        egressPools={[]}
        daftarBelumTermuat={false}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        api={{} as unknown as typeof ApiClient}
      />,
    );
    // Mode beralih Tambahkan ke Pool, draf kunci utuh.
    expect(
      await screen.findByRole('button', { name: /Tambahkan ke Pool/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue(
      'kunci-r10-daftar',
    );
  });

  it('temuan 9: uji socket URL kosong/relatif/skema nol fetch; spasi+slash ternormalisasi; fallback basi berhenti', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    renderModal({ selectedPreset: ollama, providers: [] });
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    const urlInput = screen.getByLabelText(/URL Dasar/);
    for (const buruk of ['', '/relatif', 'ftp://127.0.0.1:11434']) {
      fireEvent.change(urlInput, { target: { value: buruk } });
      fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
      await act(async () => {});
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toastStub.error).toHaveBeenCalled();
    fireEvent.change(urlInput, {
      target: { value: '  http://127.0.0.1:11434/  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'http://127.0.0.1:11434/models',
    );
  });

  it('temuan 10+12: pool yatim tampil apa adanya + submit tertahan; Ringkasan status socket gagal', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const fetchMock = vi.fn(async (_url: string) => ({ ok: false }));
    vi.stubGlobal('fetch', fetchMock);
    const { rerender } = renderModal({
      selectedPreset: ollama,
      providers: [],
      egressPools: [pool('pool-p', 'Pool P'), pool('pool-q', 'Pool Q')],
    });
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool P/ }));
    // Uji socket gagal: Ringkasan menyebut gagal, bukan belum.
    fireEvent.click(screen.getByRole('button', { name: /Uji respons socket/ }));
    await waitFor(() =>
      expect(
        within(ringkasan()).getByText(/Uji socket lokal gagal/),
      ).toBeInTheDocument(),
    );
    // Daftar termuat ulang tanpa P (tanpa event hapus lokal).
    rerender(
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        selectedPreset={ollama}
        providers={[]}
        egressPools={[pool('pool-q', 'Pool Q')]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        api={{} as unknown as typeof ApiClient}
      />,
    );
    expect(
      within(ringkasan()).getByText(/Pool pilihan \(pool-p\) tidak tersedia/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeDisabled();
    // Pilih Q: submit aktif lagi.
    fireEvent.click(screen.getByLabelText(/Jalur Keluar/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool Q/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).not.toBeDisabled(),
    );
  });

  it('temuan 11: Ollama existing tanpa kunci tidak menjanjikan sinkron; dengan kunci bisa; baru tanpa kunci tetap discovery', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const existing = penyedia('ollama-local', {
      display_name: 'Ollama Local',
      kind: 'ollama' as Provider['kind'],
      base_url: 'http://localhost:11434',
    });
    const { unmount } = renderModal({
      selectedPreset: ollama,
      providers: [existing],
    });
    expect(screen.getByText(/Kunci wajib diisi untuk menambah akun/)).toBeInTheDocument();
    expect(screen.queryByText('Tarik model otomatis sesudah disimpan')).toBeNull();
    expect(screen.queryByLabelText(/Tarik model upstream otomatis/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-ollama' },
    });
    expect(
      await screen.findByText('Tarik model otomatis sesudah disimpan'),
    ).toBeInTheDocument();
    unmount();
    renderModal({ selectedPreset: ollama, providers: [] });
    expect(
      screen.getByText('Tarik model otomatis sesudah disimpan'),
    ).toBeInTheDocument();
  });

  it('temuan 13: nama otomatis entitas terpisah bebas tabrakan daftar bernomor bolong', async () => {
    const daftar = [
      penyedia('p1', { name: 'openai-main', display_name: 'OpenAI' }),
      penyedia('p3', { name: 'openai-main-3', display_name: 'OpenAI 3' }),
    ];
    renderModal({ providers: daftar });
    // Mode pool (cocok openai-main) -> buat entitas terpisah.
    fireEvent.click(
      await screen.findByRole('button', { name: /Buat entitas penyedia baru terpisah/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Pengaturan Lanjutan/ }));
    expect(screen.getByLabelText(/ID Unik/)).toHaveValue('openai-main-2');
  });

  it('temuan 14: galat token bersih pindah tab + perbaiki input, draf kedua tab utuh', async () => {
    const existing = penyedia('prov-pool', {
      name: 'antigravity-deepmind',
      display_name: 'Google Antigravity',
      kind: 'google',
      base_url: 'https://daily-cloudcode-pa.googleapis.com',
    });
    renderModal({
      providers: [existing],
      selectedPreset: KNOWN_PROVIDERS.find((p) => p.id === 'antigravity')!,
    });
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API/ }));
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r10-token' },
    });
    fireEvent.click(screen.getByRole('tab', { name: /OAuth/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() =>
      expect(screen.getByLabelText(/Salin URL Redirect/)).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    );
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API/ }));
    const input = screen.getByLabelText(/Kunci Rahasia API/);
    expect(input).toHaveValue('kunci-r10-token');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(document.querySelectorAll('[aria-invalid="true"]').length).toBe(0);
  });
});
