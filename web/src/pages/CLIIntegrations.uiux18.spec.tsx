import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CLIIntegrations } from './CLIIntegrations';
import type { CLIDetectedResponse, Model, APIKey } from '../types';

// Putaran Bersih UI/UX #18 — B-1027 (Lane 3 K-09, preseden B-985):
// uji koneksi CLI (handleTestConnection) menjalankan inferensi live
// nyata ke model target (berbayar) tetapi handler-nya tanpa penjaga
// pending — hanya bertumpu pada lapis-1 (tombol Uji nonaktif selama
// `diag.testing`). Spec ini mengunci penjaga handler-nya: klik kedua
// selama uji berjalan tidak menerbitkan fetch inferensi kedua.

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
        configure: vi.fn(async () => ({ success: true, tool: MOCK_CLI_DATA.tools[0] })),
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

describe('CLIIntegrations — penjaga pending uji koneksi CLI (B-1027, preseden B-985)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('selama uji berjalan: tombol Uji nonaktif, klik ulang tidak menerbitkan fetch inferensi kedua', async () => {
    let resolve!: (v: Response) => void;
    const promise = new Promise<Response>((r) => {
      resolve = r;
    });
    const fetchFn = vi.fn(() => promise);
    vi.stubGlobal('fetch', fetchFn);
    try {
      render(<CLIIntegrations />);
      await waitFor(() => {
        expect(screen.getByText('Claude Code')).toBeInTheDocument();
      });

      const tombol = screen.getByRole('button', { name: 'Uji sambungan Claude Code' });
      fireEvent.click(tombol);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(tombol).toBeDisabled();
      fireEvent.click(tombol);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await act(async () => {
        resolve(
          new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'pong' }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      });
      await waitFor(() => {
        expect(tombol).not.toBeDisabled();
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
