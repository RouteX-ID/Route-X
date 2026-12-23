import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { CLIIntegrations } from './CLIIntegrations';
import type { CLIDetectedResponse, Model, RoutingRule } from '../types';

// FASE 36 — B-712 (W4-K1, Putaran Bersih #23): sensus mekanis
// gerbang Terapkan CLIIntegrations per MODE × SUMBER. Fase 35
// (B-692) menutup simetri separuh: Terapkan mode model_only
// dibekukan saat sumber models gagal. Pasangannya — mode
// routing/combo yang targetnya berasal dari sumber RULES —
// tetap menembak sesudah Pindai Ulang dengan refetch rules
// gagal (cli.configure terkirim dengan target aturan
// basi/tak-terlihat). Tabel sensus ini mengenumerasi
// kombinasi mode × sumber-gagal dan menegaskan gerbangnya
// dua arah: mode yang sumbernya gagal TERKUNCI; mode yang
// sumbernya segar TIDAK ikut terkunci (presisi per mode).

const MOCK_MODELS: Model[] = [
  {
    id: 'm-w23',
    model_id: 'model-w23',
    display_name: 'Model W23',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '',
    updated_at: '',
  },
] as Model[];

const MOCK_RULES: RoutingRule[] = [
  {
    id: 'r-w23',
    name: 'aturan-w23',
    // Beralias agar juga menjadi pilihan mode combo: target kosong kini
    // mengunci Terapkan dengan sendirinya (tahap 4).
    virtual_alias: 'combo-w23',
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
      active_target: 'model-w23',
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

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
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
  };
});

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

function klikPindaiUlang() {
  fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/ })[0]);
}

async function bukaKonfigurasi() {
  fireEvent.click(await screen.findByRole('button', { name: /^Ubah target/ }));
}

// Tabel sensus: mode × sumber yang gagal → Terapkan terkunci?
// Bukti basi tingkat halaman = banner "Sebagian data gagal
// dimuat: <sumber>"; bukti tingkat kartu (pemilih target mode
// routing/combo) = teks galat sumber di dalam panel.
const BARIS_SENSUS: Array<{
  mode: 'model_only' | 'routing' | 'combo';
  tombolMode?: string;
  sumberGagal: 'models' | 'rules';
  teksKartu?: RegExp;
  terkunci: boolean;
}> = [
  { mode: 'routing', tombolMode: '2. Perutean', sumberGagal: 'rules', teksKartu: /Daftar aturan perutean gagal dimuat/, terkunci: true },
  { mode: 'combo', tombolMode: '3. Combo', sumberGagal: 'rules', teksKartu: /Daftar aturan perutean gagal dimuat/, terkunci: true },
  { mode: 'model_only', sumberGagal: 'rules', terkunci: false },
  { mode: 'routing', tombolMode: '2. Perutean', sumberGagal: 'models', terkunci: false },
  { mode: 'combo', tombolMode: '3. Combo', sumberGagal: 'models', terkunci: false },
];

describe('CLIIntegrations — sensus gerbang Terapkan per mode × sumber (B-712)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDetected.mockResolvedValue(MOCK_CLI_DATA);
    mockModelsListAll.mockResolvedValue({ items: MOCK_MODELS });
    mockRulesListAll.mockResolvedValue({ items: MOCK_RULES });
    mockConfigure.mockResolvedValue({ success: true, tool: MOCK_CLI_DATA.tools[0] });
  });

  for (const baris of BARIS_SENSUS) {
    it(`mode ${baris.mode} + ${baris.sumberGagal} gagal → Terapkan ${baris.terkunci ? 'TERKUNCI' : 'tetap aktif'}`, async () => {
      await renderHalaman();
      if (baris.sumberGagal === 'rules') {
        mockRulesListAll.mockRejectedValue(new Error('daftar aturan 502'));
      } else {
        mockModelsListAll.mockRejectedValue(new Error('daftar model 502'));
      }
      klikPindaiUlang();
      // Banner halaman menamai sumber yang gagal — bukti basi.
      expect(await screen.findByText(/Sebagian data gagal dimuat/)).toBeInTheDocument();
      await bukaKonfigurasi();

      if (baris.tombolMode) {
        fireEvent.click(screen.getByRole('button', { name: baris.tombolMode }));
      }
      if (baris.teksKartu) {
        expect(await screen.findByText(baris.teksKartu)).toBeInTheDocument();
      }
      const terapkan = within(screen.getByRole('dialog')).getByRole('button', { name: /Terapkan ke CLI/ });
      if (baris.terkunci) {
        expect(terapkan).toBeDisabled();
        fireEvent.click(terapkan);
        expect(mockConfigure).not.toHaveBeenCalled();
      } else {
        expect(terapkan).not.toBeDisabled();
      }
    });
  }
});
