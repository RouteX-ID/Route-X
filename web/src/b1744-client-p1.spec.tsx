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
import type { APIKey, CLITool, Model, Provider, User } from './types';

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
const { listAllMock, rotateMock } = vi.hoisted(() => ({
  listAllMock: vi.fn(),
  rotateMock: vi.fn(async () => ({
    key: { id: 'k-baru', name: 'Laptop Aktif' },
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
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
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
    expect(aktif.getByRole('button', { name: /Paket Penyiapan/ })).toBeTruthy();

    const nonaktif = await kartuDariNama('Laptop Nonaktif');
    expect(nonaktif.queryByRole('button', { name: /Paket Penyiapan/ })).toBeNull();
    // Putar Kunci tetap tampil — rotasi adalah jalur menghidupkan
    // kembali kredensial nonaktif.
    expect(nonaktif.getByRole('button', { name: /Putar Kunci/ })).toBeTruthy();

    const lewat = await kartuDariNama('Laptop Kedaluwarsa');
    expect(lewat.queryByRole('button', { name: /Paket Penyiapan/ })).toBeNull();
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
    fireEvent.click(aktif.getByRole('button', { name: /Putar Kunci/ }));

    await waitFor(() => expect(rotateMock).toHaveBeenCalledWith('k-aktif'));
    expect(await screen.findByText(/Paket Penyiapan untuk/)).toBeTruthy();
    // Dengan bug B-1745 (idKunciLama = id lama yang tercabut),
    // Select menampilkan peringatan fallback ini.
    expect(screen.queryByText(/tidak ada dalam daftar opsi/)).toBeNull();
    expect(screen.queryByText(/nilai tersimpan/)).toBeNull();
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
    fireEvent.click(aktif.getByRole('button', { name: /Paket Penyiapan/ }));
    expect(await screen.findByText(/Perhatian untuk Codex/)).toBeTruthy();
    expect(screen.getByText(/tidak membaca/)).toBeTruthy();
    expect(screen.getByText(/\.codex\/config\.toml/)).toBeTruthy();
  });
});
