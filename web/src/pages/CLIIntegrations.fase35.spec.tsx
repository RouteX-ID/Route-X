import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CLIIntegrations } from './CLIIntegrations';
import type { CLIDetectedResponse, Model, RoutingRule } from '../types';

// FASE 35 — B-692 (W5-K3, Putaran Bersih #22): CLIIntegrations
// "Terapkan ke CLI" tidak digerbang per mode atas sumber
// models. Sesudah Pindai Ulang dengan refetch models GAGAL,
// daftar model tertukar kotak galat tetapi konfigurasi tool
// lama dipertahankan (gabung F7) — Terapkan tetap aktif dan
// cli.configure terkirim dengan target model yang operator
// tidak bisa lihat/validasi saat itu (probe W22: target
// 'model-w22'). Perluasan pola B-683 (gerbang aksi atas sumber
// sekunder) ke permukaan CLI: Terapkan dibekukan PER MODE —
// hanya mode model_only yang targetnya berasal dari daftar
// model; mode routing/combo memakai sumber lain dan tidak
// ikut dibekukan. Handler halaman menolak di lapis kedua.

const MOCK_MODELS: Model[] = [
  {
    id: 'm-w22',
    model_id: 'model-w22',
    display_name: 'Model W22',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '',
    updated_at: '',
  },
] as Model[];

const MOCK_RULES: RoutingRule[] = [
  {
    id: 'r-w22',
    name: 'aturan-w22',
    description: '',
    priority: 10,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 1,
    backoff_ms: 200,
    failure_threshold: 5,
    open_duration_ms: 30000,
    half_open_probes: 2,
    enabled: true,
    created_at: '',
    updated_at: '',
  },
] as RoutingRule[];

const MOCK_CLI_DATA: CLIDetectedResponse = {
  total_detected: 1,
  total_available: 1,
  gateway_url: 'http://localhost:8080',
  default_env_file: '~/.routex/cli-env.sh',
  tools: [
    {
      id: 'claude',
      name: 'Claude Code',
      category: 'Coding Agent',
      installed: true,
      path: '/usr/local/bin/claude',
      version: '1.0.0',
      description: 'Official Anthropic CLI agent.',
      config_path: '~/.claude.json',
      supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only',
      active_target: 'model-w22',
      env_var_api_key: 'ANTHROPIC_API_KEY',
      env_vars: {
        ANTHROPIC_BASE_URL: 'http://localhost:8080',
      },
      export_snippet: "export ANTHROPIC_BASE_URL='http://localhost:8080'",
    },
  ],
} as unknown as CLIDetectedResponse;

const mockDetected = vi.fn(async () => MOCK_CLI_DATA);
const mockModelsListAll = vi.fn(async () => ({ items: MOCK_MODELS }));
const mockRulesListAll = vi.fn(async () => ({ items: MOCK_RULES }));
const mockConfigure = vi.fn(async (_payload: unknown) => ({
  success: true,
  tool: MOCK_CLI_DATA.tools[0],
}));

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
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
      detected: () => mockDetected(),
      configure: (payload: unknown) => mockConfigure(payload),
      exportScript: vi.fn(async () => ({
        content: '#!/usr/bin/env bash\nexport ROUTEX_GATEWAY="http://localhost:8080/v1"',
      })),
    },
    models: {
      list: () => mockModelsListAll(),
      listAll: () => mockModelsListAll(),
    },
    routing: {
      list: () => mockRulesListAll(),
      listAll: () => mockRulesListAll(),
    },
    apiKeys: {
      list: vi.fn(async () => ({ items: [] })),
      listAll: vi.fn(async () => ({ items: [] })),
    },
  },
}));

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

async function renderHalaman() {
  render(<CLIIntegrations />);
  await waitFor(() => {
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
  });
}

// Dua tombol bernama "Pindai Ulang" ada di halaman ini
// (header halaman + banner env); keduanya memanggil pemuat
// yang sama (loadAll), jadi ambil yang pertama.
function klikPindaiUlang() {
  fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/ })[0]);
}

describe('CLIIntegrations — gerbang Terapkan per mode atas models gagal (B-692)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDetected.mockResolvedValue(MOCK_CLI_DATA);
    mockModelsListAll.mockResolvedValue({ items: MOCK_MODELS });
    mockRulesListAll.mockResolvedValue({ items: MOCK_RULES });
    mockConfigure.mockResolvedValue({ success: true, tool: MOCK_CLI_DATA.tools[0] });
  });

  it('models segar: Terapkan aktif pada mode model_only', async () => {
    await renderHalaman();
    expect(screen.getByRole('button', { name: /Terapkan ke CLI/ })).not.toBeDisabled();
  });

  it('Pindai Ulang dengan models GAGAL → Terapkan mode model_only NONAKTIF dan configure tidak terkirim', async () => {
    await renderHalaman();
    expect(screen.getByRole('button', { name: /Terapkan ke CLI/ })).not.toBeDisabled();

    mockModelsListAll.mockRejectedValue(new Error('daftar model 502'));
    klikPindaiUlang();

    // Kotak galat sumber model tampil di panel konfigurasi.
    fireEvent.click(await screen.findByRole('button', { name: /Buka konfigurasi target/ }));
    expect(
      await screen.findByText(/Daftar model gagal dimuat — katalog belum dapat dipastikan kosong/),
    ).toBeInTheDocument();

    const terapkan = screen.getByRole('button', { name: /Terapkan ke CLI/ });
    expect(terapkan).toBeDisabled();
    fireEvent.click(terapkan);
    expect(mockConfigure).not.toHaveBeenCalled();
  });

  it('models GAGAL tetapi mode routing → Terapkan tetap aktif (gerbang per mode)', async () => {
    await renderHalaman();

    mockModelsListAll.mockRejectedValue(new Error('daftar model 502'));
    klikPindaiUlang();
    fireEvent.click(await screen.findByRole('button', { name: /Buka konfigurasi target/ }));
    expect(
      await screen.findByText(/Daftar model gagal dimuat — katalog belum dapat dipastikan kosong/),
    ).toBeInTheDocument();

    // Alihkan ke mode routing: targetnya nama aturan dari
    // sumber routing yang SEGAR — tidak ikut dibekukan.
    fireEvent.click(screen.getByRole('button', { name: '2. Perutean' }));
    expect(screen.getByRole('button', { name: /Terapkan ke CLI/ })).not.toBeDisabled();
  });
});
