import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';
import type { Provider } from '../../types';
import { catatIdentitasSesi, identitasSesiKini } from '../../lib/identitasSesi';
import { umumkanEntitasTerhapus } from '../../lib/entitasTerhapus';

// Blacksmith PR h-black01#1 ronde 9 temuan 1, 2, 5, 6, 9, 10, 11.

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

describe('CreateProviderModal — ronde 9', () => {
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

  it('temuan 1: sesi berganti selagi POST penyedia tertahan — nol tahap lanjutan/toast/loadData sesi lama', async () => {
    catatIdentitasSesi('sesi-r9-a');
    let selesaikan!: (v: Provider) => void;
    const api = {
      providers: {
        create: vi.fn(
          () =>
            new Promise<Provider>((res) => {
              selesaikan = res;
            }),
        ),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const loadData = vi.fn(async () => undefined);
    renderModal({ api: api as unknown as typeof ApiClient, loadData });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r9-sesi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(api.providers.create).toHaveBeenCalledTimes(1);
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r9-b');
    });
    await act(async () => {
      selesaikan(penyedia('prov-r9-sesi'));
    });
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.syncModels).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.warn).not.toHaveBeenCalled();
    expect(loadData).not.toHaveBeenCalled();
  });

  it('temuan 2: DELETE penyedia baru selesai sesudah unmount sebelum respons create — nol kredensial/sinkron', async () => {
    let selesaikan!: (v: Provider) => void;
    const api = {
      providers: {
        create: vi.fn(
          () =>
            new Promise<Provider>((res) => {
              selesaikan = res;
            }),
        ),
        syncModels: vi.fn(async () => ({ count: 1 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { unmount } = renderModal({
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r9-hapus' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(api.providers.create).toHaveBeenCalledTimes(1);
    unmount();
    // Halaman berikutnya melihat X, menghapusnya sampai
    // DELETE + pelepasan kunci selesai, baru respons
    // create lama tiba di instance yang sudah lepas.
    act(() => {
      umumkanEntitasTerhapus('penyedia', 'prov-r9-hapus', identitasSesiKini());
    });
    await act(async () => {
      selesaikan(penyedia('prov-r9-hapus'));
    });
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.syncModels).not.toHaveBeenCalled();
  });

  it('temuan 5: uji socket mode pool menguji URL target existing, sama dengan Ringkasan', async () => {
    const ollama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama')!;
    const existing = penyedia('ollama-local', {
      display_name: 'Ollama Local',
      kind: 'ollama' as Provider['kind'],
      base_url: 'http://127.0.0.1:9999/v1',
    });
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    renderModal({ selectedPreset: ollama, providers: [existing] });
    // Ringkasan + tombol uji sama-sama URL target existing.
    expect(screen.getAllByText(/127\.0\.0\.1:9999/).length).toBeGreaterThan(0);
    fireEvent.click(
      screen.getByRole('button', { name: /Uji respons socket/ }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'http://127.0.0.1:9999/v1/models',
    );
  });

  it('temuan 6: create sukses + kredensial gagal — draf utuh, target baru, sinkron tidak mendahului, ulang tanpa create kedua', async () => {
    const onClose = vi.fn();
    let percobaan = 0;
    const api = {
      providers: {
        create: vi.fn(async () => penyedia('prov-r9-sebagian')),
        syncModels: vi.fn(async () => ({ count: 2 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: {
        create: vi.fn(async (_provId: string) => {
          percobaan += 1;
          if (percobaan === 1) throw new Error('kredensial ditolak');
          return {};
        }),
      },
    };
    renderModal({ api: api as unknown as typeof ApiClient, onClose });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r9-sebagian' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(toastStub.warn).toHaveBeenCalled());
    expect(api.providers.syncModels).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // Draf tetap tampil; mode kini tambah akun ke target baru.
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue(
      'kunci-r9-sebagian',
    );
    const tombolUlang = await screen.findByRole('button', {
      name: /Tambahkan ke Pool/,
    });
    fireEvent.click(tombolUlang);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.providers.create).toHaveBeenCalledTimes(1);
    expect(api.credentials.create).toHaveBeenCalledTimes(2);
    expect(api.credentials.create.mock.calls[1][0]).toBe('prov-r9-sebagian');
  });

  it('temuan 9: manual tanpa kredensial Ringkasan tidak menjanjikan sinkron; dengan kunci menjanjikan', async () => {
    renderModal({ selectedPreset: null });
    expect(screen.getByText('Model tidak ditarik otomatis')).toBeInTheDocument();
    expect(
      screen.queryByText('Tarik model otomatis sesudah disimpan'),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r9-ringkas' },
    });
    expect(
      await screen.findByText('Tarik model otomatis sesudah disimpan'),
    ).toBeInTheDocument();
  });

  it('temuan 10+11: galat validasi lama bersih sesudah ganti preset diterima; label manual meminta konfirmasi', async () => {
    renderModal({ selectedPreset: null });
    // ID kosong → galat validasi tampil.
    fireEvent.change(screen.getByLabelText(/ID Unik/), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() =>
      expect(screen.getByLabelText(/ID Unik/)).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    );
    // Label akun manual saja = draf kotor untuk ganti preset.
    fireEvent.change(screen.getByLabelText(/Nama Akun/), {
      target: { value: 'Akun Kantor R9' },
    });
    mockConfirm.mockResolvedValueOnce(false);
    fireEvent.click(
      screen.getByRole('button', { name: /Pilih preset OpenAI/ }),
    );
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    // Penolakan mempertahankan draf + validasi semula.
    expect(screen.getByLabelText(/Nama Akun/)).toHaveValue('Akun Kantor R9');
    expect(screen.getByLabelText(/ID Unik/)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    // Persetujuan menerapkan preset + membersihkan galat lama.
    fireEvent.click(
      screen.getByRole('button', { name: /Pilih preset OpenAI/ }),
    );
    await waitFor(() =>
      expect(screen.queryByText(/ID unik wajib/)).toBeNull(),
    );
    expect(
      document.querySelectorAll('[aria-invalid="true"]').length,
    ).toBe(0);
  });
});
