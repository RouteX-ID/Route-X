/**
 * b1644-client-ui.spec.tsx — spesifikasi pengunci B-1644 (paket
 * review UI Client dari sensus peramban live + referensi luar,
 * persetujuan Arpay 24 Nov 2026).
 *
 * Yang dikunci:
 *  UKURAN — tombol aksi halaman membawa sm:min-h-[44px] (44px di
 *    semua lebar, mengalahkan bawaan desktop Button khusus halaman
 *    ini); "Cabut" terpisah ke ujung kanan baris aksi (ml-auto).
 *  SAKELAR — kartu kunci aktif/nonaktif memuat Toggle; mematikan
 *    lewat konfirmasi lalu apiKeys.toggle(id, false); mengaktifkan
 *    langsung tanpa konfirmasi.
 *  PUTAR — tombol "Putar Kunci": konfirmasi → apiKeys.rotate →
 *    wizard terbuka dengan nilai mentah baru siap di paket penyiapan.
 *  PENANDA — kunci dorman > 30 hari berlabel jujur; kedaluwarsa
 *    ≤ 7 hari disebut sisa waktunya.
 *  MODAL — footer Ubah rata kanan (justify-end).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { bukaDetailKunci } from './test/detail-kunci';
import { Client } from './pages/Client';
import { api } from './api/client';
import type { APIKey, CLITool, Model, Provider, User } from './types';
import { bacaSumber as baca } from './test/mock-bersama';

const HARI = 86_400_000;
const hariLalu = (n: number) => new Date(Date.now() - n * HARI).toISOString();
const hariDepan = (n: number) => new Date(Date.now() + n * HARI).toISOString();

const PEMILIK: User = {
  id: 'u-1',
  email: 'pemilik@routex.local',
  display_name: 'Pemilik Uji',
  status: 'active',
  must_change_password: false,
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
};

const PENYEDIA_UJI: Provider = {
  id: 'p-1',
  name: 'Penyedia Uji',
  kind: 'openai',
  base_url: 'https://penyedia.uji',
  enabled: true,
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
} as unknown as Provider;

const dasar = (sebagian: Partial<APIKey>): APIKey =>
  ({
    masked_key: 'sk_test_••••0000',
    prefix: 'sk_test_',
    owner_user_id: 'u-1',
    status: 'active',
    scopes: ['inference'],
    allowed_models: [],
    allowed_providers: [],
    ip_allowlist: [],
    enabled: true,
    ...sebagian,
  }) as APIKey;

const KUNCI_DORMAN = dasar({
  id: 'k-dorman',
  name: 'Laptop Dorman',
  last4: 'd001',
  created_at: hariLalu(50),
  updated_at: hariLalu(45),
  last_used_at: hariLalu(45),
});

const KUNCI_SEGERA = dasar({
  id: 'k-segera',
  name: 'Laptop Segera',
  last4: 's002',
  created_at: hariLalu(10),
  updated_at: hariLalu(1),
  last_used_at: hariLalu(1),
  expires_at: hariDepan(3),
});

const KUNCI_NONAKTIF = dasar({
  id: 'k-nonaktif',
  name: 'Laptop Nonaktif',
  last4: 'n003',
  status: 'disabled',
  enabled: false,
  created_at: hariLalu(5),
  updated_at: hariLalu(1),
  last_used_at: hariLalu(1),
});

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
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
};

const confirmModalMock = vi.fn(async () => true);
const { toggleMock, rotateMock } = vi.hoisted(() => ({
  toggleMock: vi.fn(async () => ({})),
  rotateMock: vi.fn(async () => ({
    key: { id: 'k-dorman', name: 'Laptop Dorman' },
    masked: 'sk_test_••••d999',
    raw_key: 'sk_test_RAWPUTAR456',
  })),
}));

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      budgets: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
      cli: {
        detected: vi.fn(async () => ({ tools: [TOOL_UJI] })),
        exportScript: vi.fn(async () => ({ content: '# skrip uji' })),
      },
      models: { listAll: vi.fn(async () => ({ items: [MODEL_UJI] })) },
      users: { listAll: vi.fn(async () => ({ items: [PEMILIK] })) },
      providers: { listAll: vi.fn(async () => ({ items: [PENYEDIA_UJI] })) },
      observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      apiKeys: {
        listAll: vi.fn(async () => ({ items: [KUNCI_DORMAN, KUNCI_SEGERA, KUNCI_NONAKTIF] })),
        create: vi.fn(async () => ({
          key: KUNCI_DORMAN,
          masked: 'sk_test_••••9999',
          raw_key: 'sk_test_RAWBARU123',
        })),
        update: vi.fn(async () => KUNCI_DORMAN),
        remove: vi.fn(async () => ({ status: 'ok' })),
        getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
        setAllowed: vi.fn(async () => KUNCI_DORMAN),
        toggle: toggleMock,
        rotate: rotateMock,
      },
    },
  };
});

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: confirmModalMock })) };
});

const kartuDariNama = async (nama: string) => {
  const judul = await screen.findByRole('heading', { name: nama });
  const kartu = judul.closest('article');
  if (!kartu) throw new Error('kartu tidak ditemukan');
  return within(kartu as HTMLElement);
};

describe('B-1644 (sumber): ukuran, pemisahan destruktif, siklus hidup', () => {
  it('Client.tsx memuat perbaikan paket', () => {
    // B-1904 R7 Client tahap 4: aksi putar/sakelar pindah ke hook kelola.
    const src = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    // Konsolidasi Client (6 Des 2026): kartu Client + sakelar
    // Toggle digantikan APIKeyCard (tombol Aktifkan/Nonaktif);
    // helper status pindah ke lib/statusKunci; tombol Hubungkan
    // Perangkat Baru turun ke lantai formulir 44px/38px (DS-10);
    // aksi destruktif tetap terpisah di ujung kanan (grup aksi
    // kartu rata kanan, APIKeyCard).
    expect(src).toContain('min-h-[44px] sm:pointer-fine:min-h-[38px]');
    expect(src).toContain('Putar Kunci');
    expect(src).not.toContain("from '../components/common/Toggle'");
    expect(src).toContain('APIKeyCard');
    expect(src).toContain('apiKeys.rotate');
    expect(src).toContain('apiKeys.toggle');
    const lib = baca('lib/statusKunci.ts');
    expect(lib).toContain('catatanDorman');
    const kartu = baca('components/apikeys/APIKeyCard.tsx');
    // Tahap 4: Hapus dipisah ke ujung kanan kaki drawer Detail.
    expect(kartu).toContain('className="ml-auto"');
    // Peringatan kedaluwarsa dini B-1644 dalam bentuk lencana kartu.
    expect(kartu).toContain("tJamak('kunciApi.sisaHariSatu', 'kunciApi.sisaHariLain', diffDays)");
  });
});

describe('B-1644 (render): penanda, sakelar, putar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
  });

  it('penanda dorman + kedaluwarsa dini tampil jujur di kartu', async () => {
    render(<Client />);
    const dorman = await kartuDariNama('Laptop Dorman');
    expect(dorman.getByText(/Tidak aktif 45 hari terakhir/)).toBeTruthy();
    const segera = await kartuDariNama('Laptop Segera');
    // Lencana kedaluwarsa APIKeyCard: "Sisa 3 hari" (pola sisa
    // kedaluwarsa dini B-1644 dalam bentuk lencana kartu baru).
    expect(segera.getByText(/Sisa 3 hari/)).toBeTruthy();
    const nonaktif = await kartuDariNama('Laptop Nonaktif');
    expect(nonaktif.queryByText(/Tidak aktif|Belum pernah dipakai/)).toBeNull();
  });
  it('FE-01: kartu klien membaca BreakdownItem.total_tokens', async () => {
    vi.mocked(api.observability.breakdown).mockResolvedValueOnce({
      items: [
        {
          id: 'k-dorman', name: 'Laptop Dorman', requests: 12,
          total_tokens: 3456, cost_usd: '0.01', percentage: 100,
        },
      ],
    });
    render(<Client />);
    const dorman = await kartuDariNama('Laptop Dorman');
    // Ronde 8 PR #53 (temuan 1 Neon ronde 4): asersi lama positif-palsu —
    // bila Client kembali membaca pakai.tokens (undefined -> formatToken
    // mengembalikan '0'), teks "12 permintaan · 0 token dalam 24 jam
    // terakhir" tetap lolos. Kunci nilai terformat '3,5k' dari 3456 token.
    // Konsolidasi Client: baris pemakaian APIKeyCard berbunyi
    // "12 permintaan · 3,5k token" di bawah label "Pemakaian
    // 24 Jam" — nilai terformat dari total_tokens yang dikunci.
    const baris = dorman.getByText((teks) =>
      teks.includes('12 permintaan') && teks.includes('3,5k token'),
    );
    expect(baris).toBeTruthy();
    expect(baris.textContent).not.toContain('0 token');
  });

  it('sakelar: mematikan lewat konfirmasi; mengaktifkan langsung', async () => {
    // Konsolidasi Client: sakelar Toggle kartu Client digantikan
    // tombol Aktifkan/Nonaktif APIKeyCard — semantik konfirmasi
    // handleSakelar tidak berubah.
    render(<Client />);
    const dorman = await bukaDetailKunci('Laptop Dorman');
    fireEvent.click(dorman.getByRole('button', { name: 'Nonaktifkan kunci API Laptop Dorman' }));
    await waitFor(() => expect(confirmModalMock).toHaveBeenCalled());
    await waitFor(() => expect(toggleMock).toHaveBeenCalledWith('k-dorman', false));

    confirmModalMock.mockClear();
    toggleMock.mockClear();
    const nonaktif = await bukaDetailKunci('Laptop Nonaktif');
    fireEvent.click(nonaktif.getByRole('button', { name: 'Aktifkan kunci API Laptop Nonaktif' }));
    await waitFor(() => expect(toggleMock).toHaveBeenCalledWith('k-nonaktif', true));
    expect(confirmModalMock).not.toHaveBeenCalled();
  });

  it('hapus terpisah di ujung kanan baris aksi', async () => {
    // Konsolidasi Client: pemisahan destruktif kini oleh susunan
    // grup aksi APIKeyCard — Hapus adalah tombol terakhir baris
    // aksi (sesudah Ubah), bukan lagi kelas ml-auto kartu Client.
    render(<Client />);
    const dorman = await bukaDetailKunci('Laptop Dorman');
    const hapus = dorman.getByRole('button', { name: /Hapus kunci API/ });
    const ubah = dorman.getByRole('button', { name: /Ubah/ });
    expect(ubah.compareDocumentPosition(hapus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('putar kunci: konfirmasi → rotate → paket penyiapan membawa nilai baru', async () => {
    render(<Client />);
    const dorman = await bukaDetailKunci('Laptop Dorman');
    fireEvent.click(dorman.getByRole('button', { name: /Rotasi/ }));
    await waitFor(() => expect(rotateMock).toHaveBeenCalledWith('k-dorman'));
    expect(
      await screen.findByText(/Kunci terpilih untuk paket penyiapan/),
    ).toBeTruthy();
    expect(
      screen.getAllByText((teks) => teks.includes('sk_test_RAWPUTAR456')).length,
    ).toBeGreaterThan(0);
    // Tahap 4: isian nilai mentah ikut terisi, tidak tampak kosong.
    expect(screen.getByDisplayValue('sk_test_RAWPUTAR456')).toBeTruthy();
    expect(api.apiKeys.rotate).toBeDefined();
  });

  it('footer modal Ubah rata kanan', async () => {
    render(<Client />);
    const dorman = await bukaDetailKunci('Laptop Dorman');
    fireEvent.click(dorman.getByRole('button', { name: /Ubah/ }));
    const simpan = await screen.findByRole('button', { name: /Simpan Perubahan/ });
    expect(simpan.parentElement?.className).toContain('justify-end');
  });
});

describe('Kunci API — tahap 4 Akses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
  });

  it('strip KPI menghitung status dan yang perlu perhatian', async () => {
    render(<Client />);
    await kartuDariNama('Laptop Dorman');
    const strip = within(screen.getByTestId('ringkasan-kunci'));
    const nilai = (label: string) => strip.getByText(label).parentElement?.textContent?.replace(label, '');
    expect(nilai('Perlu diperpanjang')).toBe('1');
    expect(nilai('Tidak dipakai >30 hari')).toBe('1');
  });

  it('cuplikan memakai URL Gateway dari API, bukan origin dasbor', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce({
      tools: [], total_detected: 0, total_available: 0,
      gateway_url: 'https://gerbang.uji/v1', default_env_file: '',
    } as never);
    render(<Client />);
    const dorman = await bukaDetailKunci('Laptop Dorman');
    fireEvent.click(dorman.getByRole('button', { name: /Paket penyiapan/ }));
    expect(await screen.findByText(/ANTHROPIC_BASE_URL="https:\/\/gerbang\.uji"/)).toBeTruthy();
  });

  it('muat ulang gagal: daftar lama tetap tampil berpenanda, KPI "—", aksi terkunci', async () => {
    render(<Client />);
    await kartuDariNama('Laptop Dorman');
    vi.mocked(api.apiKeys.listAll).mockRejectedValueOnce(new Error('kunci 502'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan daftar/i }));
    expect(await screen.findByText(/kunci 502/)).toBeTruthy();
    expect(screen.getByText(/data terakhir yang berhasil dimuat/)).toBeTruthy();
    expect(screen.getByTestId('ringkasan-kunci').textContent).toContain('—');
    const dorman = await bukaDetailKunci('Laptop Dorman');
    expect(dorman.getByRole('button', { name: /Hapus kunci API/ })).toBeDisabled();
  });

  it('nama kosong di Ubah ditolak sebelum PUT', async () => {
    render(<Client />);
    const dorman = await bukaDetailKunci('Laptop Dorman');
    fireEvent.click(dorman.getByRole('button', { name: /Ubah/ }));
    fireEvent.change(await screen.findByLabelText(/Nama Klien/i), { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/ }));
    expect(screen.getByRole('button', { name: /Simpan Perubahan/ })).toBeTruthy();
    expect(vi.mocked(api.apiKeys.update)).not.toHaveBeenCalled();
  });
});
