/**
 * b1640-client-v2.spec.tsx — spesifikasi pengunci B-1640 (keputusan
 * Arpay 23 Nov 2026): Client v2 — panel penjelasan dibuang, halaman
 * menjadi pusat pengelolaan klien.
 *
 * Yang dikunci:
 *  PANEL LAMA HILANG — "Untuk Perangkat di Luar Server"/"Mode Klien
 *    Remote" tidak ada lagi di Client.tsx.
 *  DAFTAR KLIEN — (Konsolidasi Client 6 Des 2026: pengelompokan
 *    pemilik dihapus oleh Opsi A; daftar datar APIKeyCard) kartu
 *    memuat scope akses/model/penyedia, batas, terakhir dipakai,
 *    dan pemakaian 24 jam dari breakdown observabilitas.
 *  UBAH — PUT tri-state hanya field berubah; cakupan model/penyedia
 *    lewat APIKeyScopeDrawer kanonik (setAllowed), bukan modal ini.
 *  CABUT — konfirmasi jujur-permanen lebih dulu, lalu remove.
 *  WIZARD — lipatan "Hubungkan Perangkat Baru", bawaan tertutup.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { bukaDetailKunci } from './test/detail-kunci';
import { Client } from './pages/Client';
import { api } from './api/client';
import type { APIKey, CLITool, Model, Provider, User } from './types';
import { bacaSumber as baca } from './test/mock-bersama';

const PEMILIK: User = {
  id: 'u-1',
  email: 'pemilik@routex.local',
  display_name: 'Pemilik Uji',
  status: 'active',
  must_change_password: false,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
};

const PENYEDIA_UJI: Provider = {
  id: 'p-1',
  name: 'Penyedia Uji',
  kind: 'openai',
  base_url: 'https://penyedia.uji',
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
} as unknown as Provider;

const KUNCI_PEMILIK: APIKey = {
  id: 'k-1',
  name: 'Laptop Pemilik',
  masked_key: 'sk_test_••••1111',
  prefix: 'sk_test_',
  last4: '1111',
  owner_user_id: 'u-1',
  status: 'active',
  scopes: ['inference'],
  // Ronde 2 PR #55 temuan #8: allowed_models memakai UUID model
  // ('m-1'), bukan slug 'model-uji' — kolom
  // api_key_allowed_models.model_id bertipe UUID.
  allowed_models: ['m-1'],
  allowed_providers: [],
  rate_limit_rpm: 60,
  daily_token_limit: 100000,
  ip_allowlist: [],
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  last_used_at: '2026-11-22T00:00:00Z',
};

const KUNCI_LEPAS: APIKey = {
  id: 'k-2',
  name: 'Kunci Lepas',
  masked_key: 'sk_test_••••2222',
  prefix: 'sk_test_',
  last4: '2222',
  owner_user_id: '',
  status: 'active',
  scopes: ['inference', 'models:read'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: '2026-11-02T00:00:00Z',
  updated_at: '2026-11-02T00:00:00Z',
};

const TOOL_UJI: CLITool = {
  id: 'claude',
  name: 'Claude Code',
  description: 'Tool uji.',
  category: 'Coding Agent',
  installed: false,
  supported_modes: ['model_only'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' },
  env_var_api_key: 'ANTHROPIC_API_KEY',
  export_snippet: '',
  gateway_supported: true,
};

const MODEL_UJI: Model = {
  id: 'm-1',
  model_id: 'model-uji',
  display_name: 'Model Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
};

const confirmModalMock = vi.fn(async () => true);

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      cli: {
        detected: vi.fn(async () => ({ tools: [TOOL_UJI] })),
        exportScript: vi.fn(async () => ({ content: '# skrip uji' })),
      },
      models: {
        listAll: vi.fn(async () => ({ items: [MODEL_UJI] })),
      },
      users: {
        listAll: vi.fn(async () => ({ items: [PEMILIK] })),
      },
      providers: {
        listAll: vi.fn(async () => ({ items: [PENYEDIA_UJI] })),
      },
      budgets: {
        listAll: vi.fn(async () => ({ items: [] })),
        list: vi.fn(async () => ({ items: [] })),
      },
      observability: {
        breakdown: vi.fn(async () => ({
          items: [
            {
              id: 'k-1',
              name: 'Laptop Pemilik',
              requests: 7,
              tokens: 1234,
              cost_usd: '0.01',
              percentage: 100,
            },
          ],
        })),
      },
      apiKeys: {
        listAll: vi.fn(async () => ({ items: [KUNCI_PEMILIK, KUNCI_LEPAS] })),
        create: vi.fn(async (data: { name: string; scopes: string[] }) => ({
          key: { ...KUNCI_PEMILIK, id: 'k-baru', name: data.name, scopes: data.scopes },
          masked: 'sk_test_••••9999',
          raw_key: 'sk_test_RAWBARU123',
        })),
        update: vi.fn(async () => KUNCI_PEMILIK),
        remove: vi.fn(async () => ({ status: 'ok' })),
        // B-1744: getAllowed mengembalikan UUID model (kolom
        // api_key_allowed_models.model_id bertipe UUID) — fixture
        // memakai id model 'm-1', BUKAN slug 'model-uji'. Fixture lama
        // yang mengembalikan slug menyamakan dua identitas itu dan
        // menutupi bug perbandingan UUID-vs-slug di modal Ubah.
        getAllowed: vi.fn(async () => ({ model_ids: ['m-1'], provider_ids: [] })),
        setAllowed: vi.fn(async () => KUNCI_PEMILIK),
      },
    },
  };
});

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: confirmModalMock })) };
});

describe('B-1640: panel penjelasan lama hilang (sumber)', () => {
  it('Client.tsx: tidak ada panel "Untuk Perangkat di Luar Server"', () => {
    // B-1904 R7 Client tahap 4: muat data pindah ke hook kelola.
    const src = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    expect(src + baca('components/client/SeksiHubungkanPerangkat.tsx')).not.toContain('Untuk Perangkat di Luar Server');
    expect(src + baca('components/client/SeksiHubungkanPerangkat.tsx')).not.toContain('Mode Klien Remote');
    // Wizard adalah drawer (tahap 4) dengan tombol pembuka.
    expect(src).toContain('Hubungkan Perangkat Baru');
    expect(src).toContain('aria-haspopup="dialog"');
    // Konsolidasi Client (6 Des 2026): pengelompokan pemilik
    // DIHAPUS oleh keputusan Opsi A — daftar kini datar memakai
    // APIKeyCard; pemakaian 24 jam dirender kartu dari breakdown
    // yang sama.
    expect(src).not.toContain('kelompokKlien');
    expect(src).toContain('APIKeyCard');
    expect(src).toContain("breakdown('api_key', '24h')");
    const kartu = baca('components/apikeys/APIKeyCard.tsx');
    expect(kartu).toContain("t('kunciApi.pemakaian24Jam')");
  });
});

describe('B-1640 (render): daftar klien datar (Konsolidasi Client)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
  });

  it('daftar datar tanpa kelompok pemilik; kartu memuat scope, batas, pemakaian', async () => {
    render(<Client />);
    expect(await screen.findByText('Laptop Pemilik')).toBeInTheDocument();
    expect(screen.getByText('Kunci Lepas')).toBeInTheDocument();
    // Pengelompokan pemilik dihapus (Opsi A): tidak ada judul
    // kelompok pemilik maupun kelompok "Tanpa Pemilik".
    expect(screen.queryByText('Pemilik Uji')).not.toBeInTheDocument();
    expect(screen.queryByText('Tanpa Pemilik')).not.toBeInTheDocument();
    // Isi kartu dari DTO (APIKeyCard): cakupan terhitung, batas
    // terpasang, pemakaian 24 jam dari breakdown.
    expect(screen.getByText(/7 permintaan/)).toBeInTheDocument();
    expect(screen.getByText('Belum pernah')).toBeInTheDocument();
    const pemilik = await bukaDetailKunci('Laptop Pemilik');
    expect(pemilik.getByText(/1 Model Dibatasi/)).toBeInTheDocument();
    expect(pemilik.getByText(/60 RPM/)).toBeInTheDocument();
    // Kunci lepas: akses bebas.
    const lepas = await bukaDetailKunci('Kunci Lepas');
    expect(lepas.getByText(/Semua Model \(Bebas\)/)).toBeInTheDocument();
    // Wizard tertutup secara bawaan.
    expect(screen.queryByText('Kunci Khusus Perangkat')).not.toBeInTheDocument();
  });

  it('ubah: hanya mengubah RPM → PUT tepat {rate_limit_rpm}; setAllowed tidak terpanggil', async () => {
    render(<Client />);
    await screen.findByText('Laptop Pemilik');
    await bukaDetailKunci('Laptop Pemilik');
    fireEvent.click(screen.getByRole('button', { name: 'Ubah klien Laptop Pemilik' }));

    const isianRpm = await screen.findByLabelText(/Batas RPM/);
    // Petunjuk cakupan menyebut tombol yang memang ada di drawer Detail.
    expect(isianRpm.closest('[role="dialog"]')).toHaveTextContent('lewat tombol Atur Cakupan di Detail kunci ini.');
    fireEvent.change(isianRpm, { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledWith('k-1', {
        rate_limit_rpm: 120,
      });
    });
    expect(vi.mocked(api.apiKeys.setAllowed)).not.toHaveBeenCalled();
  });

  it('cakupan lewat drawer kanonik: melepas centang model → setAllowed; update tidak terpanggil', async () => {
    render(<Client />);
    await screen.findByText('Laptop Pemilik');
    await bukaDetailKunci('Laptop Pemilik');
    fireEvent.click(
      screen.getByRole('button', { name: 'Konfigurasi cakupan model untuk Laptop Pemilik' }),
    );

    // Cakupan kini diedit dari APIKeyScopeDrawer (Konsolidasi
    // Client: pemilih checkbox di modal Ubah dihapus — satu pemilih
    // cakupan kanonik). getAllowed mengembalikan UUID 'm-1'
    // (B-1744) → opsi model itu tercentang saat drawer terbuka.
    const kotakModel = await screen.findByRole('checkbox', {
      name: /Pilih model Model Uji/,
    });
    await waitFor(() => expect(kotakModel).toBeChecked());
    fireEvent.click(kotakModel);
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Hak Akses' }));

    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.setAllowed)).toHaveBeenCalledWith('k-1', {
        model_ids: [],
        provider_ids: [],
      });
    });
    expect(vi.mocked(api.apiKeys.update)).not.toHaveBeenCalled();
  });

  it('FE-18 (bentuk baru): update sukses → modal tertutup, update tepat 1x', async () => {
    render(<Client />);
    await screen.findByText('Laptop Pemilik');
    await bukaDetailKunci('Laptop Pemilik');
    fireEvent.click(screen.getByRole('button', { name: 'Ubah klien Laptop Pemilik' }));

    const isianRpm = await screen.findByLabelText(/Batas RPM/);
    fireEvent.change(isianRpm, { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    // Sesudah Konsolidasi Client, simpan Ubah adalah SATU panggilan
    // update (setAllowed pindah ke drawer) — tidak ada lagi
    // keadaan sukses-parsial dua panggilan; sukses menutup modal.
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Simpan Perubahan' })).not.toBeInTheDocument();
    });
  });

  it('FE-18 (bentuk baru): update gagal → modal tetap terbuka; simpan ulang mengirim muatan yang sama', async () => {
    vi.mocked(api.apiKeys.update).mockRejectedValueOnce(new Error('jaringan putus'));
    render(<Client />);
    await screen.findByText('Laptop Pemilik');
    const muatAwal = vi.mocked(api.apiKeys.listAll).mock.calls.length;
    await bukaDetailKunci('Laptop Pemilik');
    fireEvent.click(screen.getByRole('button', { name: 'Ubah klien Laptop Pemilik' }));

    const isianRpm = await screen.findByLabelText(/Batas RPM/);
    fireEvent.change(isianRpm, { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledTimes(1);
    });
    // Gagal = belum tersimpan: modal tetap terbuka dan daftar tidak
    // disegarkan untuk perubahan yang tidak terjadi.
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).toBeInTheDocument();
    expect(vi.mocked(api.apiKeys.listAll).mock.calls.length).toBe(muatAwal);

    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledTimes(2);
      expect(vi.mocked(api.apiKeys.update)).toHaveBeenLastCalledWith('k-1', {
        rate_limit_rpm: 120,
      });
    });
  });

  it('cabut: konfirmasi jujur-permanen mendahului remove', async () => {
    render(<Client />);
    await screen.findByText('Kunci Lepas');
    // Tombol hapus kartu kini APIKeyCard ("Hapus") — handler-nya
    // tetap handleCabut halaman Client dengan konfirmasi yang sama.
    await bukaDetailKunci('Kunci Lepas');
    fireEvent.click(
      screen.getByRole('button', { name: 'Hapus kunci API Kunci Lepas secara permanen' }),
    );

    await waitFor(() => {
      expect(confirmModalMock).toHaveBeenCalledWith(
        expect.objectContaining({
          confirmText: 'Ya, Cabut Permanen',
          message: expect.stringContaining('tidak bisa dibatalkan'),
        }),
      );
    });
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.remove)).toHaveBeenCalledWith('k-2');
    });
  });

  it('paket setup dari kartu: membuka lipatan wizard dengan kunci itu terpilih', async () => {
    render(<Client />);
    await screen.findByText('Kunci Lepas');
    await bukaDetailKunci('Kunci Lepas');
    fireEvent.click(screen.getByRole('button', { name: 'Paket penyiapan untuk Kunci Lepas' }));

    expect(await screen.findByText('Kunci Khusus Perangkat')).toBeInTheDocument();
    expect(await screen.findByText(/Paket Penyiapan untuk "Kunci Lepas"/)).toBeInTheDocument();
    expect(screen.getByText('Ekspor Cepat Terminal Laptop')).toBeInTheDocument();
  });
});
