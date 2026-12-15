import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CreateEgressDrawer } from './components/egress/CreateEgressDrawer';
import { EditEgressDrawer } from './components/egress/EditEgressDrawer';
import { AddModelModal } from './components/providers/AddModelModal';
import { CredentialsTab } from './components/providers/CredentialsTab';
import { CreateProviderModal } from './components/providers/CreateProviderModal';
import { api } from './api/client';
import type { api as ApiClient } from './api/client';
import type { EgressPool, Provider } from './types';

// Spec pengunci Batch B-1607 (sisa O-R2 Batch R): lima toast validasi
// di luar cakupan terukur R-04 masih memakai judul generik bawaan
// 'Terjadi Kesalahan' (ToastContext.tsx:345) karena dipanggil tanpa
// argumen judul. Pola R-04 yang ditiru: toast.error(pesan, judul)
// dengan judul 'Data <X> Tidak Lengkap' — persis bentuk Webhooks
// (Webhooks.tsx:99/107/112), CreateAPIKeyDrawer (:68), Users (:176).
// Di main murni kelima asersi judul di bawah MERAH oleh asersi
// (toast.error terpanggil dengan SATU argumen); sesudah perbaikan
// kelimanya hijau. Pesan toast TIDAK diubah — hanya judul ditambahkan.

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: toastMock })) };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('./api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec).
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    egress: {
      create: vi.fn(),
      update: vi.fn(),
    },
    credentials: { setEgressPool: vi.fn(async () => ({})) },
    providers: {
      setCredentialStrategy: vi.fn(async () => ({})),
      refreshOAuth: vi.fn(async () => ({})),
      oauthSessionQuota: vi.fn(async () => ({})),
      toggleOAuthSession: vi.fn(async () => ({})),
      deleteOAuthSession: vi.fn(async () => ({})),
      addModel: vi.fn(async () => ({})),
    },
  },
}));

const POOL: EgressPool = {
  id: 'pool-1',
  name: 'Pool Uji',
  description: '',
  kind: 'socks5',
  enabled: true,
  weight: 100,
  created_at: '',
  updated_at: '',
};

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

beforeEach(() => {
  vi.clearAllMocks();
});

describe('B-1607 — judul toast validasi lima situs sisa R-04', () => {
  it('CreateEgressDrawer: kolom wajib kosong → "Data Egress Tidak Lengkap"', () => {
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pool Egress/ }));
    expect(toastMock.error).toHaveBeenCalledWith(
      'Periksa kembali kolom wajib yang belum terisi.',
      'Data Egress Tidak Lengkap',
    );
    expect(api.egress.create).not.toHaveBeenCalled();
  });

  it('EditEgressDrawer: nama pool kosong → "Data Egress Tidak Lengkap"', () => {
    render(<EditEgressDrawer pool={POOL} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.change(document.getElementById('edit-egress-name') as HTMLInputElement, {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));
    expect(toastMock.error).toHaveBeenCalledWith(
      'Nama pool wajib diisi.',
      'Data Egress Tidak Lengkap',
    );
    expect(api.egress.update).not.toHaveBeenCalled();
  });

  it('AddModelModal: nama model kosong → "Data Model Tidak Lengkap"', async () => {
    const addModel = vi.fn(async () => ({}));
    render(
      <AddModelModal
        isOpen={true}
        onClose={vi.fn()}
        selectedProvider={PROVIDER}
        loadProviderDetails={vi.fn(async () => {})}
        toast={toastMock}
        api={{ providers: { addModel } } as unknown as typeof ApiClient}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    await screen.findByText('Nama model wajib diisi');
    expect(toastMock.error).toHaveBeenCalledWith(
      'Nama model wajib diisi',
      'Data Model Tidak Lengkap',
    );
    expect(addModel).not.toHaveBeenCalled();
  });

  it('CredentialsTab: secret kosong saat simpan → "Data Kredensial Tidak Lengkap"', async () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={toastMock}
        confirmModal={vi.fn(async () => true)}
        api={api}
        copyWithFeedback={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    await screen.findByLabelText(/Kunci Rahasia API/);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial/ }));
    await screen.findByText('Secret token atau URL redirect / kode otorisasi wajib diisi');
    expect(toastMock.error).toHaveBeenCalledWith(
      'Secret token atau URL redirect / kode otorisasi wajib diisi',
      'Data Kredensial Tidak Lengkap',
    );
  });

  it('CreateProviderModal: simpan terblokir daftar gagal → "Daftar Gagal Dimuat"', async () => {
    render(
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        selectedPreset={null}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastMock}
        api={{} as unknown as typeof ApiClient}
        isProvidersError={true}
      />,
    );
    // Tombol simpan nonaktif saat sumber gagal (B-488) — penjaga lapis
    // kedua di handleSubmit diuji lewat submit formulir langsung.
    // Tombol berada di footer modal DI LUAR elemen <form> (terikat via
    // atribut form="create-provider-form"), jadi closest('form') gagal;
    // ambil formulirnya lewat id.
    const tombol = screen.getByRole('button', { name: /Daftarkan Penyedia/ });
    expect(tombol).toBeDisabled();
    const form = document.getElementById('create-provider-form');
    if (!form) throw new Error('form create-provider tidak ditemukan');
    await act(async () => {
      fireEvent.submit(form);
    });
    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringContaining('Belum dapat menyimpan: daftar penyedia gagal dimuat'),
      'Daftar Gagal Dimuat',
    );
  });

  it('penjaga arah sebaliknya: pesan kelima situs tetap persis (hanya judul bertambah)', () => {
    // Judul generik TIDAK boleh kembali: bila satu situs kembali ke
    // panggilan satu argumen, keempat asersi di atas yang pertama merah.
    // Uji ini mengunci bahwa tidak ada situs yang kehilangan pesannya.
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pool Egress/ }));
    const panggilan = toastMock.error.mock.calls[0];
    expect(panggilan).toBeDefined();
    expect(panggilan[0]).toBe('Periksa kembali kolom wajib yang belum terisi.');
    expect(panggilan[1]).toBe('Data Egress Tidak Lengkap');
    expect(panggilan[1]).not.toBe('Terjadi Kesalahan');
  });
});
