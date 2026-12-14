/**
 * b1647-client-ringkas.spec.tsx — spesifikasi pengunci B-1647
 * (kartu Client ringkas, persetujuan Arpay 24 Nov 2026).
 *
 * Yang dikunci:
 *  RINGKASAN — kartu tidak lagi mengulang baris rincian berbahasa
 *    kalimat untuk nilai bawaan; satu baris ringkasan memuat scope +
 *    pembatas yang benar-benar terpasang, atau "Akses penuh" /
 *    "Tanpa batas" bila tidak ada pembatas.
 *  META — dibuat + terakhir dipakai + pemakaian 24 jam menjadi satu
 *    baris meta kecil.
 *  LABEL LAMA HILANG — "Scope model", "Semua model",
 *    "Tanpa batas tambahan" tidak boleh kembali ke kartu.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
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
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
} as User;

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

const KUNCI_BAWAAN = dasar({
  id: 'k-bawaan',
  name: 'Laptop Bawaan',
  last4: 'b001',
  created_at: hariLalu(20),
  updated_at: hariLalu(2),
  last_used_at: hariLalu(2),
});

const KUNCI_TERBATAS = dasar({
  id: 'k-terbatas',
  name: 'Laptop Terbatas',
  last4: 't002',
  created_at: hariLalu(30),
  updated_at: hariLalu(1),
  last_used_at: hariLalu(1),
  allowed_models: ['m-1', 'm-2'],
  allowed_providers: ['p-1'],
  rate_limit_rpm: 45,
  ip_allowlist: ['10.0.0.8'],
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
} as CLITool;

const MODEL_UJI: Model = {
  id: 'm-1',
  model_id: 'model-uji',
  display_name: 'Model Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
} as Model;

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
    budgets: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
    cli: {
      detected: vi.fn(async () => ({ tools: [TOOL_UJI] })),
      exportScript: vi.fn(async () => ({ content: '# skrip uji' })),
    },
    models: { listAll: vi.fn(async () => ({ items: [MODEL_UJI] })) },
    users: { listAll: vi.fn(async () => ({ items: [PEMILIK] })) },
    providers: { listAll: vi.fn(async () => ({ items: [PENYEDIA_UJI] })) },
    observability: {
      breakdown: vi.fn(async () => ({
        items: [
          {
            id: 'k-terbatas',
            name: 'Laptop Terbatas',
            requests: 12,
            total_tokens: 3400,
            cost_usd: '0.02',
            percentage: 100,
          },
        ],
      })),
    },
    apiKeys: {
      listAll: vi.fn(async () => ({ items: [KUNCI_BAWAAN, KUNCI_TERBATAS] })),
      create: vi.fn(async () => ({
        key: KUNCI_BAWAAN,
        masked: 'sk_test_••••9999',
        raw_key: 'sk_test_RAWBARU123',
      })),
      update: vi.fn(async () => KUNCI_BAWAAN),
      remove: vi.fn(async () => ({ status: 'ok' })),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => KUNCI_BAWAAN),
      toggle: vi.fn(async () => ({})),
      rotate: vi.fn(async () => ({
        key: { id: 'k-bawaan', name: 'Laptop Bawaan' },
        masked: 'sk_test_••••b999',
        raw_key: 'sk_test_RAWPUTAR789',
      })),
    },
  },
}));

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: confirmModalMock,
  }),
}));

describe('B-1647: struktur ringkas terkunci (sumber)', () => {
  it('ringkasan dibangun dari pembatas nyata; label rincian lama hilang dari kartu', () => {
    // Konsolidasi Client (6 Des 2026): kartu Client ringkas B-1647
    // digantikan APIKeyCard gabungan — ringkasan satu baris menjadi
    // baris metrik terstruktur; niat B-1647 dipertahankan: hanya
    // pembatas yang benar-benar terpasang yang ditampilkan
    // (ringkasanBatas di lib/statusKunci), label rincian lama
    // tidak kembali.
    const lib = baca('lib/statusKunci.ts');
    expect(lib).toContain('ringkasanBatas');
    const kartu = baca('components/apikeys/APIKeyCard.tsx');
    expect(kartu).toContain("t('kunciApi.semuaModelBebas')");
    expect(kartu).toContain("tJamak('kunciApi.modelDibatasiSatu', 'kunciApi.modelDibatasiLain'");
    expect(kartu).not.toContain('Scope model: ');
    expect(kartu).not.toContain('Scope penyedia: ');
    expect(kartu).not.toContain('Tanpa batas tambahan');
    expect(kartu).not.toContain('model diizinkan`');
    const src = baca('pages/Client.tsx');
    expect(src).not.toContain('Scope model: ');
    expect(src).not.toContain('Tanpa batas tambahan');
  });
});

describe('B-1647 (render): kartu ringkas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
  });

  it('kunci bawaan: cakupan bebas + baris meta Dibuat/Terakhir Digunakan + tanpa pemakaian', async () => {
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Bawaan')).closest('article') as HTMLElement;
    // Bentuk gabungan: cakupan bebas dibaca dari chip kartu;
    // tanpa batas kuota -> baris Batas Kuota tidak dirender sama
    // sekali (kejujuran B-1647: bawaan tidak diulang sebagai teks).
    expect(within(kartu).getByText('Semua Model (Bebas)')).toBeInTheDocument();
    expect(within(kartu).queryByText('Batas Kuota')).not.toBeInTheDocument();
    expect(within(kartu).getByText('Dibuat')).toBeInTheDocument();
    expect(within(kartu).getByText('Terakhir Digunakan')).toBeInTheDocument();
    expect(within(kartu).getByText('Belum ada pemakaian')).toBeInTheDocument();
    // Label rincian lama tidak muncul di kartu mana pun.
    expect(screen.queryByText('Semua model')).not.toBeInTheDocument();
    expect(screen.queryByText('Semua penyedia')).not.toBeInTheDocument();
    expect(screen.queryByText('Tanpa batas tambahan')).not.toBeInTheDocument();
  });

  it('kunci terbatas: pembatas yang berbicara — 2 model · 1 penyedia · RPM 45 + IP + pemakaian', async () => {
    render(<Client />);
    const kartu = (await screen.findByText('Laptop Terbatas')).closest('article') as HTMLElement;
    // Baris cakupan gabungan kartu: "2 Model Dibatasi (1 Penyedia)".
    expect(within(kartu).getByText(/2 Model Dibatasi \(1 Penyedia\)/)).toBeInTheDocument();
    expect(within(kartu).getByText(/45 RPM/)).toBeInTheDocument();
    expect(within(kartu).queryByText(/Semua Model \(Bebas\)/)).not.toBeInTheDocument();
    expect(within(kartu).getByText('IP Diizinkan')).toBeInTheDocument();
    expect(within(kartu).getByText(/10\.0\.0\.8/)).toBeInTheDocument();
    expect(within(kartu).getByText(/12 permintaan · 3,4k token/)).toBeInTheDocument();
  });
});
