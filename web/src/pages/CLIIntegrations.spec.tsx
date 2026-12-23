import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { CLIIntegrations } from './CLIIntegrations';
import { api } from '../api/client';
import type { CLIDetectedResponse, Model, RoutingRule, APIKey } from '../types';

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

const MOCK_RULES: RoutingRule[] = [
  {
    id: 'r-failover',
    name: 'smart-failover',
    priority: 100,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 200,
    failure_threshold: 5,
    open_duration_ms: 30000,
    half_open_probes: 2,
    enabled: true,
    created_at: '',
    updated_at: '',
    virtual_alias: 'smart-combo',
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
  total_detected: 2,
  total_available: 3,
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
    {
      id: 'opencode',
      name: 'OpenCode Interpreter',
      category: 'Terminal Assistant',
      installed: false,
      description: 'Open source terminal coder.',
      supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only',
      active_target: 'gpt-4o',
      env_vars: {},
      export_snippet: '',
    },
    {
      // Fixture fiktif (bukan entri registri): mewakili tool apa pun
      // yang suatu saat backend tandai tidak dapat diarahkan ke
      // gateway, supaya jalur tampilan jujur UI tetap teruji walau
      // registri kini hanya memuat tool yang didukung.
      id: 'contoh-non-gateway',
      name: 'Contoh Non-Gateway',
      category: 'Coding Agent',
      installed: true,
      path: '/usr/local/bin/contoh-non-gateway',
      version: '2.0.0',
      description: 'Fixture tool yang tidak dapat diarahkan ke gateway.',
      supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only',
      active_target: 'gpt-4o',
      env_vars: {},
      export_snippet: '',
      gateway_supported: false,
      unsupported_reason:
        'Tool contoh ini terikat akun vendor dan tidak membaca endpoint atau kunci OpenAI apa pun, sehingga tidak dapat diarahkan ke gateway Route-X.',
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
        configure: vi.fn(async (payload) => ({
          success: true,
          tool: {
            ...MOCK_CLI_DATA.tools[0],
            active_mode: payload.mode,
            active_target: payload.target,
          },
        })),
        exportScript: vi.fn(async () => ({
          content: '#!/usr/bin/env bash\nexport ROUTEX_GATEWAY="http://localhost:8080/v1"',
        })),
      },
      models: {
        list: vi.fn(async () => ({ items: MOCK_MODELS })),
        listAll: vi.fn(async () => ({ items: MOCK_MODELS })),
      },
      routing: {
        list: vi.fn(async () => ({ items: MOCK_RULES })),
        listAll: vi.fn(async () => ({ items: MOCK_RULES })),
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

describe('CLIIntegrations — Pengujian Unit Dekomposisi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('merender banner status dan perkakas terpasang secara default', async () => {
    render(<CLIIntegrations />);

    await waitFor(() => {
      // Judul halaman kini milik Header (App); halaman membuktikan diri
      // lewat deskripsi PageHeader-nya (W4-B01/B02).
      expect(
        screen.getByText('Pindai perkakas CLI koding yang terpasang di server ini dan kelola konfigurasinya agar terhubung ke gateway.')
      ).toBeInTheDocument();
    });

    // Menampilkan tab CLI Terpasang dengan count 2 (claude + fixture non-gateway)
    expect(screen.getByRole('button', { name: /CLI Terpasang/i })).toBeInTheDocument();
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
    expect(screen.getByText('Contoh Non-Gateway')).toBeInTheDocument();
    // OpenCode (belum ada) tidak muncul di tab default 'installed'
    expect(screen.queryByText('OpenCode Interpreter')).not.toBeInTheDocument();
  });

  it('beralih ke katalog lengkap untuk melihat perkakas yang belum terpasang', async () => {
    render(<CLIIntegrations />);

    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Katalog Lengkap/i }));

    await waitFor(() => {
      expect(screen.getByText('OpenCode Interpreter')).toBeInTheDocument();
    });
    expect(screen.getByText('Belum Ada')).toBeInTheDocument();
  });

  it('menangani tombol kunci API terdaftar untuk autofill session', async () => {
    render(<CLIIntegrations />);

    await waitFor(() => {
      expect(screen.getByText('Dev Key')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Dev Key/i }));

    // Input kunci API terisi dengan raw key
    const inputKey = screen.getByPlaceholderText('sk_...');
    expect(inputKey).toHaveValue('sk_live_abc123456789');
  });

  it('menampilkan label gateway yang jujur untuk tool bergateway_supported=false dari backend', async () => {
    render(<CLIIntegrations />);

    await waitFor(() => {
      expect(screen.getByText('Contoh Non-Gateway')).toBeInTheDocument();
    });

    // Tidak ada penanda kunci sistem khusus untuk tool mana pun.
    expect(screen.queryByText('Dilindungi Sistem')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Terkunci \(Sistem\)/i })).not.toBeInTheDocument();

    // Kartu tool non-gateway menampilkan status + alasan jujur dari
    // backend dan TIDAK menawarkan Configure.
    expect(screen.getByText('Tidak Dapat Diarahkan ke Gateway')).toBeInTheDocument();
    expect(screen.getByText(/terikat akun vendor/i)).toBeInTheDocument();

    // Hanya tool yang didukung gateway (claude) yang memiliki tombol
    // Terapkan; mengkliknya tetap memanggil API configure seperti biasa.
    const tombolTerapkan = screen.getAllByRole('button', { name: /Terapkan ke CLI/i });
    expect(tombolTerapkan).toHaveLength(1);
    expect(tombolTerapkan[0]).not.toBeDisabled();
    fireEvent.click(tombolTerapkan[0]);
    await waitFor(() => {
      expect(vi.mocked(api.cli.configure)).toHaveBeenCalledWith(
        expect.objectContaining({ tool_id: 'claude' }),
      );
    });
    expect(vi.mocked(api.cli.configure)).not.toHaveBeenCalledWith(
      expect.objectContaining({ tool_id: 'contoh-non-gateway' }),
    );
  });
});

describe('CLIIntegrations — uji koneksi tanpa model karangan (B-227)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('katalog kosong + tool tanpa target aktif → fetch TIDAK dipanggil dan pesan eksplisit tampil', async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error('fetch tidak boleh dipanggil pada jalur B-227');
    });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      // Tool tanpa active_target dan katalog model kosong: tidak ada
      // satu pun sumber target nyata untuk uji koneksi.
      vi.mocked(api.cli.detected).mockResolvedValueOnce({
        ...MOCK_CLI_DATA,
        total_detected: 1,
        tools: [{ ...MOCK_CLI_DATA.tools[0], active_target: '' }],
      });
      vi.mocked(api.models.listAll).mockResolvedValueOnce({ items: [] });

      render(<CLIIntegrations />);

      await waitFor(() => {
        expect(screen.getByText('Claude Code')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Uji sambungan Claude Code' }));

      expect(
        await screen.findByText(/belum ada model terdaftar di katalog untuk diuji/i),
      ).toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('B-525: daftar model GAGAL dimuat → pesan menyatakan kegagalan muat, bukan katalog kosong definitif', async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error('fetch tidak boleh dipanggil pada jalur B-525');
    });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      vi.mocked(api.cli.detected).mockResolvedValueOnce({
        ...MOCK_CLI_DATA,
        total_detected: 1,
        tools: [{ ...MOCK_CLI_DATA.tools[0], active_target: '' }],
      });
      // Sumber model gagal: katalog BUKAN terbukti kosong —
      // keadaannya belum terukur, dan pesan uji koneksi harus
      // mengatakannya (gerbang modelsGagal, saudara B-512).
      vi.mocked(api.models.listAll).mockRejectedValueOnce(new Error('jaringan putus'));

      render(<CLIIntegrations />);

      await waitFor(() => {
        expect(screen.getByText('Claude Code')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Uji sambungan Claude Code' }));

      expect(
        await screen.findByText(/daftar model gagal dimuat, jadi keadaan katalog belum dapat dipastikan/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/belum ada model terdaftar di katalog untuk diuji/i)).not.toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('target nyata dari katalog → uji tetap menembak model katalog (bukan literal karangan)', async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'pong' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    try {
      render(<CLIIntegrations />);

      await waitFor(() => {
        expect(screen.getByText('Claude Code')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Uji sambungan Claude Code' }));

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalled();
      });
      const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      const body = JSON.parse(String(init.body));
      expect(body.model).toBe('gpt-4o');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('CLIIntegrations — kejujuran muatan parsial (B-225)', () => {
  it('daftar model gagal dimuat → peringatan parsial menyebut sumbernya (bukan daftar kosong diam-diam)', async () => {
    vi.mocked(api.models.listAll).mockRejectedValueOnce(new Error('daftar model tidak terjangkau'));
    render(<CLIIntegrations />);

    expect(await screen.findByText(/Sebagian data gagal dimuat: model/)).toBeInTheDocument();
  });

  it('semua daftar sukses → tidak ada peringatan parsial', async () => {
    render(<CLIIntegrations />);

    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Sebagian data gagal dimuat/)).not.toBeInTheDocument();
  });
});

describe('CLIIntegrations — kegagalan pindai ulang sumber utama (B-534)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Pindai Ulang gagal pada cli.detected → banner basi tampil dan data lama tetap tampil bertanda', async () => {
    render(<CLIIntegrations />);

    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Pindai ulang gagal/)).not.toBeInTheDocument();

    // Pindai ulang: sumber utama gagal. Versi lama menelannya —
    // loadError hanya dirender bila belum ada data sama sekali.
    vi.mocked(api.cli.detected).mockRejectedValueOnce(new Error('server mati'));
    fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/i })[0]);

    expect(
      await screen.findByText(/Pindai ulang gagal: server mati\. Daftar di bawah adalah hasil pindai sebelumnya/),
    ).toBeInTheDocument();
    // Data lama tetap tampil (semantik keadaanMuat: data menang
    // untuk ditampilkan) — tetapi kini BERTANDA basi.
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
  });

  it('muat pertama gagal pada cli.detected → halaman tetap ter-render dengan QueryError sebaris (W3-13)', async () => {
    vi.mocked(api.cli.detected).mockRejectedValueOnce(new Error('server mati'));
    render(<CLIIntegrations />);

    expect(await screen.findByText(/server mati/)).toBeInTheDocument();
    expect(screen.queryByText('Claude Code')).not.toBeInTheDocument();
  });
});

describe('CLIIntegrations — keadaan kosong primitif EmptyState (B-863)', () => {
  it('judul keadaan kosong adalah H3 primitif dan aksi katalog tetap bekerja', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce({
      ...MOCK_CLI_DATA,
      tools: [],
      total_detected: 0,
      total_available: 0,
    });
    render(<CLIIntegrations />);
    const judul = await screen.findByRole('heading', {
      name: 'Belum ada perkakas CLI yang terdeteksi terpasang di host',
    });
    // Primitif EmptyState merender judul sebagai H3 (kartu kustom lama: H4).
    expect(judul.tagName).toBe('H3');
    expect(
      screen.getByText(
        'Periksa tab "Katalog Lengkap" untuk melihat seluruh perkakas AI CLI yang didukung Route-X.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Buka Katalog Lengkap/ }));
    const judulKatalog = await screen.findByRole('heading', {
      name: 'Tidak ada perkakas CLI yang cocok dengan pencarian',
    });
    expect(judulKatalog.tagName).toBe('H3');
  });
});

// B-1004 (Putaran Bersih UI/UX #17, Lane 5 K-04): pencarian/filter
// perkakas CLI wajib mengumumkan jumlah hasil lewat pengumum
// sr-only role="status" + aria-live="polite" (pola B-970).
describe('CLIIntegrations — pengumum live hasil pencarian tool CLI (B-1004)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pengumum menyebut jumlah perkakas tampil dan berubah mengikuti pencarian', async () => {
    render(<CLIIntegrations />);

    // Tab bawaan "CLI Terpasang": 2 tool terpasang pada fixture.
    const pengumum = await screen.findByText('2 perkakas CLI ditampilkan.');
    expect(pengumum).toHaveAttribute('role', 'status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
    expect(pengumum).toHaveClass('sr-only');

    fireEvent.change(screen.getByRole('textbox', { name: 'Cari alat CLI' }), {
      target: { value: 'claude' },
    });
    expect(await screen.findByText('1 perkakas CLI ditampilkan.')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Cari alat CLI' }), {
      target: { value: 'tidak-ada-sama-sekali' },
    });
    expect(await screen.findByText('0 perkakas CLI ditampilkan.')).toBeInTheDocument();
  });

  it('pindai gagal tanpa data: pengumum menyatakan gagal, bukan memuat selamanya', async () => {
    vi.mocked(api.cli.detected).mockRejectedValueOnce(new Error('server mati'));
    render(<CLIIntegrations />);
    const pengumum = await screen.findByText('Perkakas CLI gagal dimuat.');
    expect(pengumum).toHaveAttribute('role', 'status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
  });
});

// CL01 (B-1930, audit Astra): Pindai Ulang pada formulir BERSIH wajib
// mengadopsi konfigurasi host terbaru; draf yang bertabrakan dengan
// perubahan host dipertahankan dan konfliknya terlihat.
describe('CLIIntegrations — rekonsiliasi pindai ulang (CL01/B-1930)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const dataTarget = (target: string) => ({
    ...MOCK_CLI_DATA,
    total_detected: 1,
    tools: [{ ...MOCK_CLI_DATA.tools[0], active_mode: 'model_only' as const, active_target: target }],
  });

  it('formulir bersih model-a + pindai ulang model-b → tampilan dan payload Terapkan model-b', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce(dataTarget('model-a'));
    render(<CLIIntegrations />);
    expect(await screen.findByText(/\(model-a\)/)).toBeInTheDocument();

    vi.mocked(api.cli.detected).mockResolvedValueOnce(dataTarget('model-b'));
    fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/i })[0]);

    expect(await screen.findByText(/\(model-b\)/)).toBeInTheDocument();
    expect(screen.queryByText(/\(model-a\)/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Terapkan ke CLI/i }));
    await waitFor(() => {
      expect(vi.mocked(api.cli.configure)).toHaveBeenCalledWith(
        expect.objectContaining({ tool_id: 'claude', mode: 'model_only', target: 'model-b' }),
      );
    });
  });

  it('draf mode routing + pindai ulang model-b → draf dipertahankan, konflik terlihat, payload tetap draf', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce(dataTarget('model-a'));
    render(<CLIIntegrations />);
    expect(await screen.findByText(/\(model-a\)/)).toBeInTheDocument();

    // Draf operator: ganti mode ke routing (target aturan bawaan).
    fireEvent.click(screen.getByRole('button', { name: /^Ubah target/ }));
    fireEvent.click(screen.getByRole('button', { name: /Perutean|Routing/i }));
    expect(await screen.findByText(/\(smart-failover\)/)).toBeInTheDocument();

    vi.mocked(api.cli.detected).mockResolvedValueOnce(dataTarget('model-b'));
    fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/i })[0]);

    // Konflik menyebut nilai host baru; draf tidak ditimpa diam-diam.
    expect(await screen.findByText(/Konflik pindai ulang.*model-b/)).toBeInTheDocument();
    expect(screen.getByText(/\(smart-failover\)/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Terapkan ke CLI/i }));
    await waitFor(() => {
      expect(vi.mocked(api.cli.configure)).toHaveBeenCalledWith(
        expect.objectContaining({ tool_id: 'claude', mode: 'routing', target: 'smart-failover' }),
      );
    });
  });

  // CL01 celah ingatan targetPerMode (sensus zip kedua): entri
  // ingatan mode asal yang berasal dari potret bersih lama tidak
  // boleh menghidupkan target host lama saat operator kembali ke
  // mode itu sesudah konflik — yang tampil/payload adalah nilai
  // host terbaru, dan konflik bersih karena pilihan = host.
  it('draf routing + konflik model-b + kembali ke mode Model → target host model-b, bukan ingatan model-a', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce(dataTarget('model-a'));
    render(<CLIIntegrations />);
    expect(await screen.findByText(/\(model-a\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Ubah target/ }));
    fireEvent.click(screen.getByRole('button', { name: /Perutean|Routing/i }));
    expect(await screen.findByText(/\(smart-failover\)/)).toBeInTheDocument();

    vi.mocked(api.cli.detected).mockResolvedValueOnce(dataTarget('model-b'));
    fireEvent.click(screen.getAllByRole('button', { name: /Pindai Ulang/i })[0]);
    expect(await screen.findByText(/Konflik pindai ulang.*model-b/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /1\. Model/ }));
    expect(await screen.findByText(/\(model-b\)/)).toBeInTheDocument();
    expect(screen.queryByText(/\(model-a\)/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Konflik pindai ulang/)).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Terapkan ke CLI/i }));
    await waitFor(() => {
      expect(vi.mocked(api.cli.configure)).toHaveBeenCalledWith(
        expect.objectContaining({ tool_id: 'claude', mode: 'model_only', target: 'model-b' }),
      );
    });
  });
});

// Audit Astra CL03 (B-1932): res.ok saja bukan bukti inferensi —
// HTML 200, 204 kosong, JSON rusak, dan JSON galat berstatus 2xx
// tidak boleh dilabeli Terhubung; hanya bentuk jawaban sah sesuai
// dialek yang boleh, dengan status HTTP sebenarnya.
// Audit Astra CL04 (B-1933): alamat gateway yang ditampilkan dan
// disalin berasal dari gateway_url API (dinormalisasi), bukan
// origin dashboard; fallback origin hanya bila gateway_url kosong.
describe('CLIIntegrations — validitas protokol uji + alamat gateway API (B-1932/B-1933)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function renderDanKlikUji() {
    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Uji sambungan Claude Code' }));
  }

  const kasusTidakSah: Array<[string, () => Response, RegExp]> = [
    [
      'HTML 200 dari halaman perantara',
      () =>
        new Response('<html><body>halaman perantara</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      /respons HTTP 200 bukan jawaban inferensi yang sah/i,
    ],
    [
      '204 kosong',
      () => new Response(null, { status: 204 }),
      /respons HTTP 204 bukan jawaban inferensi yang sah/i,
    ],
    [
      'JSON rusak berstatus 200',
      () =>
        new Response('{rusak', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      /respons HTTP 200 bukan jawaban inferensi yang sah/i,
    ],
    [
      'JSON galat berstatus 200',
      () =>
        new Response(JSON.stringify({ error: { message: 'rahasia-hulu' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      /respons HTTP 200 bukan jawaban inferensi yang sah/i,
    ],
    [
      // Sisa CL03 (batch sesudah zip kedua): gateway tidak pernah
      // mengeluarkan content kosong — blok teks kosong disisipkan —
      // jadi array kosong hanya dari perantara/upstream asing.
      'Anthropic content array kosong berstatus 200',
      () =>
        new Response(JSON.stringify({ type: 'message', content: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      /respons HTTP 200 bukan jawaban inferensi yang sah/i,
    ],
  ];

  for (const [nama, buatRespons, polaPesan] of kasusTidakSah) {
    it(`CL03: ${nama} tidak dinyatakan Terhubung`, async () => {
      vi.stubGlobal('fetch', vi.fn(async () => buatRespons()));
      try {
        await renderDanKlikUji();
        expect(await screen.findByText(polaPesan)).toBeInTheDocument();
        expect(screen.queryByText(/• Terhubung/)).not.toBeInTheDocument();
        // Badan mentah tidak dipantulkan ke operator.
        expect(screen.queryByText(/halaman perantara|rahasia-hulu/)).not.toBeInTheDocument();
      } finally {
        vi.unstubAllGlobals();
      }
    });
  }

  it('CL03: badan terhenti sesudah header tidak dinyatakan Terhubung', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            new ReadableStream({
              pull(controller) {
                controller.error(new Error('aliran putus'));
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    try {
      await renderDanKlikUji();
      expect(
        await screen.findByText(/respons HTTP 200 bukan jawaban inferensi yang sah/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/• Terhubung/)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // CL03 celah cabang HTTP gagal (sensus zip kedua): pesan mentah
  // badan tidak boleh tampil dan kode status aktual wajib tampil.
  it('CL03: HTTP 401 ber-error.message tidak menampilkan pesan mentah, kode 401 tampil', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { message: 'detail-hulu-apa-pun' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    try {
      await renderDanKlikUji();
      expect(await screen.findByText(/Uji koneksi gagal: HTTP 401/)).toBeInTheDocument();
      expect(screen.queryByText(/detail-hulu-apa-pun/)).not.toBeInTheDocument();
      expect(screen.queryByText(/• Terhubung/)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL03: HTTP 502 tanpa badan JSON tidak menampilkan isi mentah, kode 502 tampil', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('halaman perantara mentah', {
            status: 502,
            headers: { 'Content-Type': 'text/html' },
          }),
      ),
    );
    try {
      await renderDanKlikUji();
      expect(await screen.findByText(/Uji koneksi gagal: HTTP 502/)).toBeInTheDocument();
      expect(screen.queryByText(/halaman perantara mentah/)).not.toBeInTheDocument();
      expect(screen.queryByText(/• Terhubung/)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL03: jawaban Anthropic sah menampilkan status sebenarnya (201)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              id: 'msg_1',
              type: 'message',
              role: 'assistant',
              content: [{ type: 'text', text: 'pong' }],
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    try {
      await renderDanKlikUji();
      // CL06 (B-1953): latensi hanya label kanan, bukan di kalimat.
      expect(await screen.findByText(/201 • Terhubung$/)).toBeInTheDocument();
      expect(screen.getByText(/^Latensi \d+ ms$/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL03: jawaban OpenAI sah (choices) dinyatakan Terhubung', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              id: 'chatcmpl_1',
              choices: [{ message: { role: 'assistant', content: 'pong' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    try {
      render(<CLIIntegrations />);
      await waitFor(() => {
        expect(screen.getByText('Claude Code')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /Katalog Lengkap/i }));
      await waitFor(() => {
        expect(screen.getByText('OpenCode Interpreter')).toBeInTheDocument();
      });
      fireEvent.click(
        screen.getByRole('button', { name: 'Uji sambungan OpenCode Interpreter' }),
      );
      expect(await screen.findByText(/200 OK • Terhubung$/)).toBeInTheDocument();
      expect(screen.getByText(/^Latensi \d+ ms$/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Sisa CL03: message objek kosong bukan jawaban inferensi dari
  // jalur mana pun; anti-pengetatan-berlebih: teks kosong Anthropic,
  // content kosong OpenAI, dan content null + tool_calls tetap sah
  // (gateway/model reasoning memang bisa mengeluarkannya).
  async function renderDanKlikUjiOpenAI() {
    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Katalog Lengkap/i }));
    await waitFor(() => {
      expect(screen.getByText('OpenCode Interpreter')).toBeInTheDocument();
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Uji sambungan OpenCode Interpreter' }),
    );
  }

  it('CL03 sisa: OpenAI choices message objek kosong tidak dinyatakan Terhubung', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ choices: [{ message: {} }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    try {
      await renderDanKlikUjiOpenAI();
      expect(
        await screen.findByText(/respons HTTP 200 bukan jawaban inferensi yang sah/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/• Terhubung/)).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL03 sisa anti-pengetatan: Anthropic blok teks kosong tetap Terhubung', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              type: 'message',
              content: [{ type: 'text', text: '' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    try {
      await renderDanKlikUji();
      expect(await screen.findByText(/200 OK • Terhubung$/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL03 sisa anti-pengetatan: OpenAI content kosong tetap Terhubung', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              choices: [{ message: { role: 'assistant', content: '' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    try {
      await renderDanKlikUjiOpenAI();
      expect(await screen.findByText(/200 OK • Terhubung$/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL03 sisa anti-pengetatan: OpenAI content null + tool_calls tetap Terhubung', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'call_1',
                        type: 'function',
                        function: { name: 'ping', arguments: '{}' },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );
    try {
      await renderDanKlikUjiOpenAI();
      expect(await screen.findByText(/200 OK • Terhubung$/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('CL04: gateway_url ber-/v1 dari API menang atas origin dashboard (banner + cuplikan)', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce({
      ...MOCK_CLI_DATA,
      gateway_url: 'https://gateway.example.test/v1',
    });
    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    // Banner: alamat gateway persis dari API, bukan origin browser.
    expect(screen.getByText('https://gateway.example.test/v1')).toBeInTheDocument();
    expect(
      screen.queryByText(`${window.location.origin}/v1`),
    ).not.toBeInTheDocument();
    // Cuplikan salin Claude (tanpa /v1) dari basis yang sama.
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    expect(
      screen.getByText(/export ANTHROPIC_BASE_URL='https:\/\/gateway\.example\.test'/),
    ).toBeInTheDocument();
  });

  it('CL04: gateway_url tanpa /v1 dan bergaris miring akhir dinormalisasi', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce({
      ...MOCK_CLI_DATA,
      gateway_url: 'https://gateway.example.test/',
    });
    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    expect(screen.getByText('https://gateway.example.test/v1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah target Claude Code' }));
    expect(
      screen.getByText(/export ANTHROPIC_BASE_URL='https:\/\/gateway\.example\.test'/),
    ).toBeInTheDocument();
  });

  it('CL04: gateway_url kosong jatuh ke origin dashboard', async () => {
    vi.mocked(api.cli.detected).mockResolvedValueOnce({
      ...MOCK_CLI_DATA,
      gateway_url: '',
    });
    render(<CLIIntegrations />);
    await waitFor(() => {
      expect(screen.getByText('Claude Code')).toBeInTheDocument();
    });
    expect(screen.getByText(`${window.location.origin}/v1`)).toBeInTheDocument();
  });
});
