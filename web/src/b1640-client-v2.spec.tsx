/**
 * b1640-client-v2.spec.tsx — spesifikasi pengunci B-1640 (keputusan
 * Arpay 23 Nov 2026): Client v2 — panel penjelasan dibuang, halaman
 * menjadi pusat pengelolaan klien.
 *
 * Yang dikunci:
 *  PANEL LAMA HILANG — "Untuk Perangkat di Luar Server"/"Mode Klien
 *    Remote" tidak ada lagi di Client.tsx.
 *  DAFTAR KLIEN — kunci terkelompok per pemilik (owner_user_id →
 *    pengguna; tanpa pemilik jujur di kelompoknya), kartu memuat
 *    scope akses/model/penyedia, batas, terakhir dipakai, dan
 *    pemakaian 24 jam dari breakdown observabilitas.
 *  UBAH — PUT tri-state hanya field berubah; scope lewat setAllowed
 *    hanya bila berubah; scope akses info tetap.
 *  CABUT — konfirmasi jujur-permanen lebih dulu, lalu remove.
 *  WIZARD — lipatan "Hubungkan Perangkat Baru", bawaan tertutup.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Client } from './pages/Client';
import { api } from './api/client';
import type { APIKey, CLITool, Model, Provider, User } from './types';

const baca = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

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

vi.mock('./api/client', () => ({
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
}));

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: confirmModalMock,
  }),
}));

describe('B-1640: panel penjelasan lama hilang (sumber)', () => {
  it('Client.tsx: tidak ada panel "Untuk Perangkat di Luar Server"', () => {
    const src = baca('pages/Client.tsx');
    expect(src).not.toContain('Untuk Perangkat di Luar Server');
    expect(src).not.toContain('Mode Klien Remote');
    // Wizard menjadi lipatan dengan tombol pengendali.
    expect(src).toContain('Hubungkan Perangkat Baru');
    expect(src).toContain('aria-expanded');
    // Pengelompokan + pemakaian dari sumber yang sudah ada.
    expect(src).toContain('Tanpa Pemilik');
    expect(src).toContain("breakdown('api_key', '24h')");
    // Diselaraskan B-1647: label "Pemakaian 24 jam terakhir:" hilang
    // bersama kartu ringkas; pemakaian kini segmen baris meta.
    expect(src).toContain('dalam 24 jam terakhir');
  });
});

describe('B-1640 (render): daftar klien terkelompok per pemilik', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
  });

  it('kelompok pemilik + tanpa pemilik; kartu memuat scope, batas, pemakaian', async () => {
    render(<Client />);
    expect(await screen.findByText('Pemilik Uji')).toBeInTheDocument();
    expect(screen.getByText('pemilik@routex.local')).toBeInTheDocument();
    expect(screen.getByText('Tanpa Pemilik')).toBeInTheDocument();
    expect(screen.getByText('Laptop Pemilik')).toBeInTheDocument();
    expect(screen.getByText('Kunci Lepas')).toBeInTheDocument();
    // Isi kartu dari DTO: scope model terhitung, batas terpasang,
    // pemakaian 24 jam dari breakdown. (Diselaraskan B-1647: bentuk
    // ringkas — segmen ringkasan/meta, bukan label rincian lama.)
    expect(screen.getByText(/1 model/)).toBeInTheDocument();
    expect(screen.getByText(/RPM 60/)).toBeInTheDocument();
    expect(screen.getByText(/7 permintaan/)).toBeInTheDocument();
    expect(screen.getByText(/Belum ada pemakaian pada 24 jam terakhir/)).toBeInTheDocument();
    // Kunci lepas: akses penuh + belum pernah dipakai.
    expect(screen.getByText(/Akses penuh/)).toBeInTheDocument();
    // Dipertegas ke baris "Terakhir dipakai" (ronde 5 PR #54): pola
    // /Belum pernah/ juga cocok dengan catatan dorman B-1644
    // ("Belum pernah dipakai sejak dibuat N hari lalu.") yang muncul
    // bila kunci lepas berusia > 30 hari — fixture ini dibuat
    // 2 Nov 2026, jadi mulai 3 Des 2026 ada DUA kecocokan dan
    // getByText melempar. Yang diuji di sini adalah baris pemakaian,
    // bukan catatan dorman.
    expect(screen.getByText(/Terakhir dipakai: Belum pernah/)).toBeInTheDocument();
    // Wizard tertutup secara bawaan.
    expect(screen.queryByText('Kunci Khusus Perangkat')).not.toBeInTheDocument();
  });

  it('ubah: hanya mengubah RPM → PUT tepat {rate_limit_rpm}; scope tak berubah → setAllowed tidak terpanggil', async () => {
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Pemilik')).closest('article');
    expect(kartu).not.toBeNull();
    fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Ubah/ }));

    const isianRpm = await screen.findByLabelText(/Batas RPM/);
    fireEvent.change(isianRpm, { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledWith('k-1', {
        rate_limit_rpm: 120,
      });
    });
    expect(vi.mocked(api.apiKeys.setAllowed)).not.toHaveBeenCalled();
  });

  it('ubah scope model: setAllowed terpanggil dengan pilihan baru; update tidak terpanggil', async () => {
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Pemilik')).closest('article');
    fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Ubah/ }));

    const kotakModel = await screen.findByRole('checkbox', { name: /Model Uji/ });
    await waitFor(() => expect(kotakModel).toBeChecked());
    fireEvent.click(kotakModel);
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.setAllowed)).toHaveBeenCalledWith('k-1', {
        model_ids: [],
        provider_ids: [],
      });
    });
    expect(vi.mocked(api.apiKeys.update)).not.toHaveBeenCalled();
  });

  it('FE-18: setAllowed gagal sesudah update sukses → Simpan ulang tidak mengulang update', async () => {
    vi.mocked(api.apiKeys.setAllowed).mockRejectedValueOnce(new Error('jaringan putus'));
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Pemilik')).closest('article');
    expect(kartu).not.toBeNull();
    fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Ubah/ }));

    // Ubah metadata (RPM) DAN scope (lepas centang model) supaya kedua
    // panggilan berjalan dalam satu Simpan.
    const isianRpm = await screen.findByLabelText(/Batas RPM/);
    fireEvent.change(isianRpm, { target: { value: '120' } });
    const kotakModel = await screen.findByRole('checkbox', { name: /Model Uji/ });
    await waitFor(() => expect(kotakModel).toBeChecked());
    fireEvent.click(kotakModel);
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    // update sukses, setAllowed gagal → modal tetap terbuka.
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.setAllowed)).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).toBeInTheDocument();

    // Simpan ulang: potret metadata sudah maju, jadi update TIDAK
    // terpanggil lagi (di backend nyata pengulangan itu ditolak
    // 400 no_changes); hanya setAllowed yang dicoba ulang.
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.setAllowed)).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(api.apiKeys.update)).toHaveBeenCalledTimes(1);
  });

  it('FE-18 ronde 3: setAllowed gagal sesudah update sukses → daftar disegarkan + modal tetap terbuka', async () => {
    vi.mocked(api.apiKeys.setAllowed).mockRejectedValueOnce(new Error('jaringan putus'));
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Pemilik')).closest('article');
    expect(kartu).not.toBeNull();
    const muatAwal = vi.mocked(api.apiKeys.listAll).mock.calls.length;
    fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Ubah/ }));

    const isianRpm = await screen.findByLabelText(/Batas RPM/);
    fireEvent.change(isianRpm, { target: { value: '120' } });
    const kotakModel = await screen.findByRole('checkbox', { name: /Model Uji/ });
    await waitFor(() => expect(kotakModel).toBeChecked());
    fireEvent.click(kotakModel);
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));

    // update tersimpan di server, setAllowed gagal: daftar di belakang
    // modal wajib disegarkan (metadata baru sudah tersimpan) dan modal
    // tetap terbuka supaya operator bisa mencoba lagi / membatalkan
    // dengan keadaan yang sinkron.
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.setAllowed)).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.listAll).mock.calls.length).toBeGreaterThan(muatAwal);
    });
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).toBeInTheDocument();
  });

  it('cabut: konfirmasi jujur-permanen mendahului remove', async () => {
    render(<Client />);
    const kartu = (await screen.findByText('Kunci Lepas')).closest('article');
    fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Cabut/ }));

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
    const kartu = (await screen.findByText('Kunci Lepas')).closest('article');
    fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Paket Penyiapan/ }));

    expect(await screen.findByText('Kunci Khusus Perangkat')).toBeInTheDocument();
    expect(await screen.findByText(/Paket Penyiapan untuk "Kunci Lepas"/)).toBeInTheDocument();
    expect(screen.getByText('Ekspor Cepat Terminal Laptop')).toBeInTheDocument();
  });
});
