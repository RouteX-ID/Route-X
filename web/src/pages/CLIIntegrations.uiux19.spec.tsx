import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CLIIntegrations } from './CLIIntegrations';
import { api } from '../api/client';
import type { CLIDetectedResponse, Model, APIKey } from '../types';

// Putaran Bersih UI/UX #19 — B-1047 (Lane 3 K-06): tombol Terapkan
// (handleApply) tanpa penjaga lapis 1, asimetris dengan Uji di
// berkas yang sama yang sudah berpenjaga B-1027. Klik ganda
// Terapkan = cli.configure ganda (tulis konfigurasi ke tool lokal
// pengguna). Spec ini mengunci guard handler-nya: selama apply
// berjalan, klik ulang tidak menerbitkan configure kedua.
// MERAH di basis, HIJAU sesudah perbaikan.

const MOCK_MODELS: Model[] = [
  {
    id: 'm-gpt4o',
    model_id: 'gpt-4o',
    display_name: 'GPT-4o',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '',
    updated_at: '',
  },
];

const MOCK_KEYS: APIKey[] = [
  {
    id: 'key-1',
    name: 'Dev Key',
    masked_key: 'sk_live_...1234',
    raw_key: 'sk_live_abc123456789',
    scopes: ['read', 'write'],
    allowed_models: [],
    allowed_providers: [],
    rate_limit_rps: 10,
    enabled: true,
    created_at: '',
    updated_at: '',
  },
];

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
      active_target: 'gpt-4o',
      env_var_api_key: 'ANTHROPIC_API_KEY',
      env_vars: {
        ANTHROPIC_BASE_URL: 'http://localhost:8080',
      },
      export_snippet: "export ANTHROPIC_BASE_URL='http://localhost:8080'",
    },
  ],
};

const mockConfigure = vi.fn();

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
        detected: vi.fn(async () => MOCK_CLI_DATA),
        configure: (...a: unknown[]) => mockConfigure(...a),
        exportScript: vi.fn(async () => ({ content: '#!/usr/bin/env bash' })),
      },
      models: {
        list: vi.fn(async () => ({ items: MOCK_MODELS })),
        listAll: vi.fn(async () => ({ items: MOCK_MODELS })),
      },
      routing: {
        list: vi.fn(async () => ({ items: [] })),
        listAll: vi.fn(async () => ({ items: [] })),
      },
      apiKeys: {
        list: vi.fn(async () => ({ items: MOCK_KEYS })),
        listAll: vi.fn(async () => ({ items: MOCK_KEYS })),
      },
    },
  };
});

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

describe('CLIIntegrations — penjaga pending Terapkan (B-1047, pola B-1027)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfigure.mockResolvedValue({ success: true, tool: MOCK_CLI_DATA.tools[0] });
  });

  it('selama apply berjalan: tombol Terapkan nonaktif, klik ulang tidak menerbitkan configure kedua', async () => {
    let resolve!: (v: { success: boolean }) => void;
    const promise = new Promise<{ success: boolean }>((r) => {
      resolve = r;
    });
    mockConfigure.mockImplementation(() => promise);

    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });

    const tombol = screen.getByRole('button', { name: /Terapkan ke CLI/ });
    // Dua klik dalam SATU batch act: klik kedua tiba SEBELUM render
    // ulang menonaktifkan tombol — hanya penjaga handler (lapis 1,
    // ref sinkron) yang dapat menahannya; lapis 2 saja lolos 2x.
    act(() => {
      fireEvent.click(tombol);
      fireEvent.click(tombol);
    });
    expect(mockConfigure).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockConfigure).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve({ success: true });
    });
    await waitFor(() => {
      expect(tombol).not.toBeDisabled();
    });
  });
});

// CL02 (B-1931, audit Astra): penjaga Terapkan per alat — klik lintas
// kartu A-B-A tidak boleh menerbitkan penerapan kedua untuk A.
describe('CLIIntegrations — penjaga Terapkan lintas kartu (CL02/B-1931)', () => {
  const duaTool = {
    ...MOCK_CLI_DATA,
    total_detected: 2,
    total_available: 2,
    tools: [
      { ...MOCK_CLI_DATA.tools[0], id: 'goose', name: 'Goose' },
      { ...MOCK_CLI_DATA.tools[0], id: 'aider', name: 'Aider' },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('A, B, A tertunda → dua POST; B selesai dulu, A tetap nonaktif sampai A selesai', async () => {
    vi.mocked(api.cli.detected).mockResolvedValue(duaTool);
    const selesai: Array<(v: { success: boolean; tool: unknown }) => void> = [];
    mockConfigure.mockImplementation(
      () => new Promise((r) => { selesai.push(r); }),
    );
    render(<CLIIntegrations />);
    expect(await screen.findByText('Goose')).toBeInTheDocument();
    expect(screen.getByText('Aider')).toBeInTheDocument();

    const tombol = screen.getAllByRole('button', { name: /Terapkan ke CLI/ });
    expect(tombol).toHaveLength(2);
    fireEvent.click(tombol[0]); // goose
    fireEvent.click(tombol[1]); // aider
    fireEvent.click(tombol[0]); // goose lagi — wajib tertahan
    expect(mockConfigure).toHaveBeenCalledTimes(2);
    expect(mockConfigure.mock.calls.map((c) => (c[0] as { tool_id: string }).tool_id)).toEqual(['goose', 'aider']);
    expect(tombol[0]).toBeDisabled();
    expect(tombol[1]).toBeDisabled();

    // B (aider) selesai dahulu: hanya B yang bebas kembali.
    await act(async () => { selesai[1]({ success: true, tool: duaTool.tools[1] }); });
    await waitFor(() => expect(tombol[1]).not.toBeDisabled());
    expect(tombol[0]).toBeDisabled();
    fireEvent.click(tombol[0]);
    expect(mockConfigure).toHaveBeenCalledTimes(2);

    await act(async () => { selesai[0]({ success: true, tool: duaTool.tools[0] }); });
    await waitFor(() => expect(tombol[0]).not.toBeDisabled());
  });

  it('A gagal → A bisa dicoba lagi satu kali, B tetap bebas', async () => {
    vi.mocked(api.cli.detected).mockResolvedValue(duaTool);
    const selesai: Array<(v: { success: boolean; tool: unknown }) => void> = [];
    mockConfigure.mockImplementation(
      () => new Promise((r) => { selesai.push(r); }),
    );
    mockConfigure.mockRejectedValueOnce(new Error('host menolak'));
    render(<CLIIntegrations />);
    expect(await screen.findByText('Goose')).toBeInTheDocument();
    const tombol = screen.getAllByRole('button', { name: /Terapkan ke CLI/ });

    fireEvent.click(tombol[0]);
    await waitFor(() => expect(tombol[0]).not.toBeDisabled());
    fireEvent.click(tombol[0]); // coba lagi: satu operasi baru
    fireEvent.click(tombol[0]); // tertahan
    fireEvent.click(tombol[1]); // B bebas
    expect(mockConfigure).toHaveBeenCalledTimes(3);
    expect(mockConfigure.mock.calls.map((c) => (c[0] as { tool_id: string }).tool_id)).toEqual(['goose', 'goose', 'aider']);

    await act(async () => { selesai.forEach((r, i) => r({ success: true, tool: duaTool.tools[i] })); });
    await waitFor(() => expect(tombol[0]).not.toBeDisabled());
    await waitFor(() => expect(tombol[1]).not.toBeDisabled());
  });
});
