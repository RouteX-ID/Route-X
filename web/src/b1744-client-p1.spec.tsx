/**
 * b1744-client-p1.spec.tsx — pengunci paket P1 Neon untuk Client
 * (B-1744..B-1748, issue #48; dikerjakan 6 Des 2026 mengikuti
 * instruksi Arpay "ikuti rekomendasi Neon").
 *
 * Yang dikunci di sini (render):
 *  B-1745 — Putar Kunci memasang id kunci BARU (res.key.id) ke
 *    wizard: sesudah putaran + muat ulang daftar (kunci lama tampil
 *    tercabut/nonaktif, kunci baru aktif), Select kunci lama TIDAK
 *    jatuh ke fallback "nilai tersimpan tidak ada dalam daftar".
 *  B-1746 — tombol Paket Penyiapan hanya ada di kartu berstatus
 *    Aktif; kartu Nonaktif & Kedaluwarsa tidak memuatnya, tetapi
 *    Putar Kunci tetap tampil di kartu Nonaktif.
 * B-1744 dikunci di b1640-client-v2.spec.tsx (fixture getAllowed
 * kini UUID), B-1747 di b1639-client.spec.tsx, B-1748 dikunci
 * sebagai asersi sumber di bawah.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Client } from './pages/Client';
import { api } from './api/client';
import type { APIKey, CLITool, KeyCreatedResponse, Model, Provider, User } from './types';

const baca = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');
const HARI = 86_400_000;
const hariLalu = (n: number) => new Date(Date.now() - n * HARI).toISOString();

const PEMILIK: User = {
  id: 'u-1',
  email: 'pemilik@routex.local',
  display_name: 'Pemilik Uji',
  status: 'active',
  must_change_password: false,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
} as User;

const PENYEDIA_UJI = {
  id: 'p-1',
  name: 'Penyedia Uji',
  kind: 'openai',
  base_url: 'https://penyedia.uji',
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
} as unknown as Provider;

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

const TOOL_UJI = {
  id: 'claude',
  name: 'Claude Code',
  description: 'Tool uji.',
  category: 'Coding Agent',
  installed: false,
  env_vars: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' },
  env_var_api_key: 'ANTHROPIC_API_KEY',
  export_snippet: '',
  gateway_supported: true,
} as unknown as CLITool;

const kunciDasar = {
  masked_key: 'sk_test_••••0000',
  prefix: 'sk_test_',
  owner_user_id: 'u-1',
  scopes: ['inference'],
  allowed_models: [] as string[],
  allowed_providers: [] as string[],
  ip_allowlist: [] as string[],
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
};

const KUNCI_AKTIF: APIKey = {
  ...kunciDasar,
  id: 'k-aktif',
  name: 'Laptop Aktif',
  last4: '1111',
  status: 'active',
  enabled: true,
  last_used_at: '2026-12-01T00:00:00Z',
} as APIKey;

const KUNCI_NONAKTIF: APIKey = {
  ...kunciDasar,
  id: 'k-nonaktif',
  name: 'Laptop Nonaktif',
  last4: '2222',
  status: 'disabled',
  enabled: false,
} as APIKey;

const KUNCI_KEDALUWARSA: APIKey = {
  ...kunciDasar,
  id: 'k-lewat',
  name: 'Laptop Kedaluwarsa',
  last4: '3333',
  status: 'active',
  enabled: true,
  expires_at: hariLalu(2),
} as APIKey;

const KUNCI_BARU: APIKey = {
  ...KUNCI_AKTIF,
  id: 'k-baru',
  last4: '9999',
} as APIKey;

const KUNCI_AKTIF_TERCABUT: APIKey = {
  ...KUNCI_AKTIF,
  status: 'revoked',
  enabled: false,
  revoked_at: '2026-12-06T00:00:00Z',
} as APIKey;

const confirmModalMock = vi.fn(async () => true);
const { listAllMock, rotateMock, toastMock } = vi.hoisted(() => ({
  listAllMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  // Ronde 4 PR #55: rotateMock diketik KeyCreatedResponse agar
  // mockResolvedValueOnce dapat memakai kunci APIKey utuh
  // (mis. expires_at pada kasus rotasi Kedaluwarsa).
  rotateMock: vi.fn(async (): Promise<KeyCreatedResponse> => ({
    // Kunci baru hasil putaran: Aktif penuh (status + enabled
    // eksplisit) — statusKlien atas objek ini harus 'Aktif', bila
    // tidak, handlePutar mengambil cabang "mewarisi Nonaktif"
    // (temuan Neon ronde 2 #4) dan uji B-1745 menguji cabang
    // yang salah.
    key: {
      id: 'k-baru',
      name: 'Laptop Aktif',
      masked_key: 'sk_test_••••9999',
      prefix: 'sk_test_',
      last4: '9999',
      status: 'active',
      enabled: true,
      scopes: ['inference'],
      allowed_models: [],
      allowed_providers: [],
      ip_allowlist: [],
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
    },
    masked: 'sk_test_••••9999',
    raw_key: 'sk_test_RAWPUTAR789',
  })),
}));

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
      listAll: listAllMock,
      create: vi.fn(async () => ({
        key: KUNCI_AKTIF,
        masked: 'sk_test_••••1111',
        raw_key: 'sk_test_RAWBARU123',
      })),
      update: vi.fn(async () => KUNCI_AKTIF),
      remove: vi.fn(async () => ({ status: 'ok' })),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => KUNCI_AKTIF),
      toggle: vi.fn(async () => ({})),
      rotate: rotateMock,
    },
  },
}));

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: toastMock,
    confirmModal: confirmModalMock,
  }),
}));

const kartuDariNama = async (nama: string) => {
  const judul = await screen.findByText(nama);
  const kartu = judul.closest('article');
  if (!kartu) throw new Error('kartu tidak ditemukan');
  return within(kartu as HTMLElement);
};

describe('B-1746 (render): Paket Penyiapan hanya untuk kunci Aktif', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    listAllMock.mockResolvedValue({
      items: [KUNCI_AKTIF, KUNCI_NONAKTIF, KUNCI_KEDALUWARSA],
    });
  });

  it('kartu Aktif memuat Paket Penyiapan; Nonaktif & Kedaluwarsa tidak', async () => {
    render(<Client />);
    const aktif = await kartuDariNama('Laptop Aktif');
    expect(aktif.getByRole('button', { name: /Paket penyiapan/ })).toBeTruthy();

    const nonaktif = await kartuDariNama('Laptop Nonaktif');
    expect(nonaktif.queryByRole('button', { name: /Paket penyiapan/ })).toBeNull();
    // Putar Kunci tetap tampil — rotasi mengganti rahasia (kunci
    // lama langsung dicabut) meski statusnya DIPERTAHANKAN: kunci
    // Nonaktif tetap Nonaktif sesudah diputar (temuan Neon ronde 2
    // #4; mutate.go) — aktifkan lagi dari kartunya.
    expect(nonaktif.getByRole('button', { name: /Rotasi/ })).toBeTruthy();

    const lewat = await kartuDariNama('Laptop Kedaluwarsa');
    expect(lewat.queryByRole('button', { name: /Paket penyiapan/ })).toBeNull();
  });
});

describe('B-1745 (render): Putar Kunci memasang id kunci baru ke wizard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    // Muat pertama: daftar awal. Muat ulang sesudah putaran: kunci
    // lama tercabut (nonaktif) dan kunci baru aktif — keadaan nyata
    // yang dulu membuat Select jatuh ke fallback.
    listAllMock
      .mockResolvedValueOnce({ items: [KUNCI_AKTIF] })
      .mockResolvedValue({ items: [KUNCI_AKTIF_TERCABUT, KUNCI_BARU] });
  });

  it('wizard terbuka tanpa fallback nilai-tersimpan-tidak-terdaftar', async () => {
    render(<Client />);
    const aktif = await kartuDariNama('Laptop Aktif');
    fireEvent.click(aktif.getByRole('button', { name: /Rotasi/ }));

    await waitFor(() => expect(rotateMock).toHaveBeenCalledWith('k-aktif'));
    expect(await screen.findByText(/Paket Penyiapan untuk/)).toBeTruthy();
    // Dengan bug B-1745 (idKunciLama = id lama yang tercabut),
    // Select menampilkan peringatan fallback ini.
    expect(screen.queryByText(/tidak ada dalam daftar opsi/)).toBeNull();
    expect(screen.queryByText(/nilai tersimpan/)).toBeNull();
    // Kunci BARU terpilih di Select (bukan id lama, bukan kosong).
    // Nama aksesibel pemicu adalah aria-label-nya, jadi label opsi
    // dibaca sebagai teks, bukan nama peran.
    expect(screen.getByText(/Laptop Aktif \(sk_test_••••0000\)/)).toBeTruthy();
  });

  it('memutar kunci Nonaktif: wizard tetap dibuka untuk nilai mentah, Select di placeholder', async () => {
    // Ronde 2 PR #55 temuan #4: rotasi mempertahankan status —
    // kunci baru mewarisi Nonaktif dan tidak masuk opsi Select;
    // id-nya TIDAK dipasang ke Select (tanpa fallback UUID),
    // tetapi nilai mentah (hanya tampil sekali) tetap terlihat.
    // Catatan: beforeEach describe ini hanya memuat 1 kunci awal —
    // muat ulang daftar 3 kunci di sini agar kartu Nonaktif ada.
    listAllMock.mockReset();
    listAllMock.mockResolvedValue({
      items: [KUNCI_AKTIF, KUNCI_NONAKTIF, KUNCI_KEDALUWARSA],
    });
    rotateMock.mockResolvedValueOnce({
      key: {
        id: 'k-baru-nonaktif',
        name: 'Laptop Nonaktif',
        masked_key: 'sk_test_••••8888',
        prefix: 'sk_test_',
        last4: '8888',
        status: 'disabled',
        enabled: false,
        scopes: ['inference'],
        allowed_models: [],
        allowed_providers: [],
        ip_allowlist: [],
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
      masked: 'sk_test_••••8888',
      raw_key: 'sk_test_RAWPUTAR789',
    });
    render(<Client />);
    const nonaktif = await kartuDariNama('Laptop Nonaktif');
    fireEvent.click(nonaktif.getByRole('button', { name: /Rotasi/ }));

    await waitFor(() => expect(rotateMock).toHaveBeenCalledWith('k-nonaktif'));
    expect(await screen.findByText(/Paket Penyiapan untuk/)).toBeTruthy();
    expect(screen.queryByText(/tidak ada dalam daftar opsi/)).toBeNull();
    expect(screen.queryByText(/nilai tersimpan/)).toBeNull();
    // Nilai mentah baru tetap terlihat di Ekspor Cepat.
    expect(screen.getByText(/OPENAI_API_KEY="sk_test_RAWPUTAR789"/)).toBeTruthy();
    // Select menampilkan opsi kosong "— Pilih kunci aktif —"
    // (bukan placeholder, bukan fallback UUID kunci baru).
    expect(screen.getByText('— Pilih kunci aktif —')).toBeTruthy();
  });

  it('rotasi kunci Kedaluwarsa: pemberitahuan mengarahkan ke tombol Ubah, bukan "aktifkan dari kartunya"', async () => {
    // Ronde 4 PR #55 temuan baru #1: kartu Kedaluwarsa TIDAK punya
    // sakelar (bisaDisakelar hanya Aktif/Nonaktif), jadi arahan
    // "aktifkan dari kartunya" tidak bisa dijalankan — pemberitahuan
    // mengarahkan ke tombol Ubah untuk memperpanjang/menghapus
    // tanggal kedaluwarsa.
    // Catatan: beforeEach describe ini hanya memuat 1 kunci awal —
    // muat ulang daftar 3 kunci di sini agar kartu Kedaluwarsa ada.
    listAllMock.mockReset();
    listAllMock.mockResolvedValue({
      items: [KUNCI_AKTIF, KUNCI_NONAKTIF, KUNCI_KEDALUWARSA],
    });
    rotateMock.mockResolvedValueOnce({
      // Kunci baru mewarisi Kedaluwarsa: status 'active' + enabled
      // tetapi expires_at sudah lampau (dibangun dari
      // KUNCI_KEDALUWARSA agar tipenya APIKey utuh).
      key: { ...KUNCI_KEDALUWARSA, id: 'k-baru-lewat', last4: '7777', masked_key: 'sk_test_••••7777' },
      masked: 'sk_test_••••7777',
      raw_key: 'sk_test_RAWPUTAR456',
    });
    render(<Client />);
    const lewat = await kartuDariNama('Laptop Kedaluwarsa');
    fireEvent.click(lewat.getByRole('button', { name: /Rotasi/ }));

    await waitFor(() => expect(rotateMock).toHaveBeenCalledWith('k-lewat'));
    expect(await screen.findByText(/Paket Penyiapan untuk/)).toBeTruthy();
    expect(toastMock.warn).toHaveBeenCalledWith(
      expect.stringContaining('perpanjang atau hapus tanggal kedaluwarsa lewat tombol Ubah'),
      'Kunci Diputar (Kedaluwarsa)',
    );
    expect(toastMock.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('aktifkan dari kartunya'),
      expect.anything(),
    );
    expect(screen.getByText('— Pilih kunci aktif —')).toBeTruthy();
  });
});

describe('B-1745 lanjutan (render): opsi Select wizard hanya kunci Aktif', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    listAllMock.mockResolvedValue({
      items: [KUNCI_AKTIF, KUNCI_NONAKTIF, KUNCI_KEDALUWARSA],
    });
  });

  it('kunci Kedaluwarsa (enabled tetapi lewat tanggal) tidak ada di opsi Select', async () => {
    // Ronde 2 PR #55 temuan #5: kunciAktif disaring statusKlien,
    // bukan k.enabled — kunci Kedaluwarsa tidak boleh dipilih di
    // wizard walau masih enabled.
    render(<Client />);
    const aktif = await kartuDariNama('Laptop Aktif');
    fireEvent.click(aktif.getByRole('button', { name: /Paket penyiapan/ }));
    expect(await screen.findByText(/Paket Penyiapan untuk "Laptop Aktif"/)).toBeTruthy();
    // Nama aksesibel pemicu adalah aria-label "Kunci yang dapat
    // dipakai klien" (bukan placeholder-nya).
    const pemicu = screen.getByRole('button', { name: 'Kunci yang dapat dipakai klien' });
    fireEvent.click(pemicu);
    // Label kunci Aktif tampil di daftar opsi (listbox); kunci
    // Kedaluwarsa/Nonaktif tidak ada di daftar. Pencarian dibatasi
    // ke listbox — judul kartu "Laptop Kedaluwarsa" di daftar bawah
    // halaman memang tetap tampil dan bukan bagian dari opsi.
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getByText(/Laptop Aktif \(sk_test_/)).toBeTruthy();
    expect(within(listbox).queryByText(/Laptop Kedaluwarsa/)).toBeNull();
    expect(within(listbox).queryByText(/Laptop Nonaktif/)).toBeNull();
  });
});

describe('B-1748 (sumber): CommandPalette mendaftarkan rute /client', () => {
  it('CommandPalette.tsx memuat entri nav-client', () => {
    const src = baca('components/layout/CommandPalette.tsx');
    expect(src).toContain("id: 'nav-client'");
    expect(src).toContain("onNavigate('/client')");
  });
});

describe('P1 Codex PR #55 (render): peringatan OPENAI_API_BASE di samping Ekspor Cepat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
    listAllMock.mockResolvedValue({
      items: [KUNCI_AKTIF, KUNCI_NONAKTIF, KUNCI_KEDALUWARSA],
    });
  });

  it('wizard menampilkan peringatan bahwa Codex tidak membaca OPENAI_API_BASE', async () => {
    render(<Client />);
    const aktif = await kartuDariNama('Laptop Aktif');
    fireEvent.click(aktif.getByRole('button', { name: /Paket penyiapan/ }));
    expect(await screen.findByText(/Perhatian untuk Codex/)).toBeTruthy();
    expect(screen.getByText(/tidak membaca/)).toBeTruthy();
    expect(screen.getByText(/\.codex\/config\.toml/)).toBeTruthy();
    // Ronde 2 PR #55 temuan #1: peringatan menyebut konfigurasi
    // lengkap (model_provider akar + wire_api) dan memakai
    // "penyedia", bukan "provider". Regex dibuat persis agar tidak
    // menangkap [model_providers.routex] di sampingnya.
    expect(screen.getByText(/model_provider = "routex"/)).toBeTruthy();
    expect(screen.getByText(/wire_api = "responses"/)).toBeTruthy();
    expect(screen.queryByText(/Tanpa provider di/)).toBeNull();
  });

  it('cuplikan Codex membawa catatan berkas konfigurasi', async () => {
    // Ronde 2 PR #55 temuan #2: perkakas tanpa permukaan env
    // (codex) hanya mengekspor kunci — catatan di bawah cuplikan
    // mengingatkan bahwa endpoint-nya hidup di berkas konfigurasi.
    const TOOL_CODEX = {
      id: 'codex',
      name: 'OpenAI Codex CLI',
      description: 'Tool uji Codex.',
      category: 'Coding Agent',
      installed: false,
      env_vars: {},
      env_var_api_key: 'OPENAI_API_KEY',
      export_snippet: '',
      gateway_supported: true,
    } as unknown as CLITool;
    vi.mocked(api.cli.detected).mockResolvedValue({
      tools: [TOOL_CODEX],
      total_detected: 1,
      total_available: 1,
      gateway_url: 'http://localhost:3000',
      default_env_file: '',
    });
    render(<Client />);
    const aktif = await kartuDariNama('Laptop Aktif');
    fireEvent.click(aktif.getByRole('button', { name: /Paket penyiapan/ }));
    expect(await screen.findByText('OpenAI Codex CLI')).toBeTruthy();
    expect(screen.getByText(/memakai berkas konfigurasi/)).toBeTruthy();
    expect(screen.getByText(/hanya mengekspor kuncinya/)).toBeTruthy();
    vi.mocked(api.cli.detected).mockResolvedValue({
      tools: [TOOL_UJI],
      total_detected: 1,
      total_available: 1,
      gateway_url: 'http://localhost:3000',
      default_env_file: '',
    });
  });
});
