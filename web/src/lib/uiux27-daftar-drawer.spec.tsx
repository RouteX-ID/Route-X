import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from '../App';
import { ToastProvider } from '../context/ToastContext';
import { adaPerubahanBelumTersimpan } from './penjagaNavigasi';
import { CreateBudgetDrawer } from '../components/budgets/CreateBudgetDrawer';
import { CreateEgressDrawer } from '../components/egress/CreateEgressDrawer';
import { EditEgressDrawer } from '../components/egress/EditEgressDrawer';
import { CreateRuleDrawer } from '../components/routing/CreateRuleDrawer';
import { EditRuleDrawer } from '../components/routing/EditRuleDrawer';
import type { EgressPool, RoutingRule } from '../types';

// Spec pengunci Putaran Bersih UI/UX #27, MR-2 — B-1234:
// lima drawer yang SUDAH punya penjaga tutup lokal
// (usePenjagaPerubahan, B-1053) dulu TIDAK terdaftar ke registri
// penjaga navigasi global (lib/penjagaNavigasi), sehingga draf
// kotornya tertembus tombol Kembali/maju peramban dan hashchange
// dari luar navigate() (penahan B-1222 hanya berkonsultasi ke
// registri itu — probe PR-2 Sensus #27 membuktikannya pada
// CreateBudgetDrawer). Kini tiap drawer mendaftarkan formKotor-nya
// selama terbuka lewat useDaftarkanPemeriksaKotor.
//
// Dua lapis asersi:
// 1. Probe App SUNGGUHAN sejajar PR-2 Lane 3 Sensus #27 (harness
//    sejajar uiux26-penjaga-lanjutan: Shell + confirmModal asli;
//    mock hanya auth, cliCount, status gateway, Dashboard
//    rintisan, dan API client): CreateBudgetDrawer kotor +
//    hashchange luar → dialog buang muncul dan navigasi tertahan;
//    batal → tetap di Budgets; konfirmasi → pindah ke Dasbor.
// 2. Registrasi per drawer (render komponen langsung, dimodelkan
//    pada uiux19-penjaga-drawer.spec.tsx): terbuka + kotor →
//    adaPerubahanBelumTersimpan() === true; terbuka + bersih →
//    false; tertutup sesudah kotor → false (pendaftaran dilepas).
//
// MERAH di basis de5ad406 (probe gagal + registrasi false),
// HIJAU sesudah pendaftaran B-1234.

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    principal: {
      user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'Admin Uji' },
      roles: ['Administrator'],
    },
    user: {
      id: 'usr-1',
      email: 'admin@routex.local',
      display_name: 'Admin Uji',
      must_change_password: false,
    },
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('./cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

vi.mock('../pages/Dashboard', async () => {
  const ReactMod = await import('react');
  const Dashboard: React.FC = () => <div>Dasbor Uji</div>;
  return { Dashboard: () => <>{ReactMod.createElement(Dashboard)}</> };
});

const MOCK_SETTINGS = [
  { key: 'custom:timeout_threshold', value: 5000, description: 'Custom global timeout' },
];
const MOCK_CACHE_STATS = {
  enabled: true, ttl_seconds: 3600, total_entries: 5, hits: 3, misses: 1, hit_ratio: 0.75,
};
const MOCK_DOMAIN_CONFIG = {
  domain: 'ai.routex.io', mode: 'letsencrypt', status: 'active',
  public_url: 'https://ai.routex.io', base_url: 'https://ai.routex.io/v1',
  server_ip: '203.0.113.10', dns_matched: true,
};
const MOCK_BACKUP_STATUS = {
  database_name: 'routex_prod', database_size: '12.4 MB', database_bytes: 13002342,
  total_tables: 24, models_count: 8, providers_count: 4, routing_rules_count: 6,
  api_keys_count: 12,
  last_server_backup: { file_name: 'backup_2026-09-25.sql.gz', file_size_bytes: 1887437, created_at: '2026-09-25T12:00:00Z' },
};
const diagOk = { version: 'v-test', num_goroutine: 42, db_pool: { max_conns: 10, acquired_conns: 2 } };
const MOCK_MODELS = [
  { id: 'm-1', model_id: 'gpt-4o', display_name: 'GPT-4o', family: 'openai', created_at: '', updated_at: '' },
];
const MOCK_CLI_DATA = {
  total_detected: 1, total_available: 2, gateway_url: 'http://localhost:8080',
  default_env_file: '~/.routex/cli-env.sh',
  tools: [
    {
      id: 'claude', name: 'Claude Code', category: 'Coding Agent', installed: true,
      path: '/usr/local/bin/claude', version: '1.0.0', description: 'Official Anthropic CLI agent.',
      config_path: '~/.claude.json', supported_modes: ['model_only', 'routing', 'combo'],
      active_mode: 'model_only', active_target: 'gpt-4o', env_vars: {}, export_snippet: '',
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
      observability: {
        series: vi.fn(async () => ({ points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }] })),
        breakdown: vi.fn(async () => ({ items: [] })),
        summary: vi.fn(async () => ({ total_requests: 10, error_requests: 0, error_rate: 0, total_tokens: 100, total_cost_usd: 0.1 })),
        health: vi.fn(async () => ({ providers: [] })),
      },
      system: {
        settings: vi.fn(async () => ({ items: MOCK_SETTINGS })),
        updateSetting: vi.fn(async () => {}),
        deleteSetting: vi.fn(async () => {}),
        createSetting: vi.fn(async () => {}),
        cacheStats: vi.fn(async () => MOCK_CACHE_STATS),
        diagnostics: vi.fn(async () => diagOk),
        jobs: vi.fn(async () => ({ items: [] })),
        triggerJob: vi.fn(async () => ({})),
        domain: {
          get: vi.fn(async () => MOCK_DOMAIN_CONFIG),
          update: vi.fn(async () => ({})),
          delete: vi.fn(async () => ({ status: 'ok' })),
        },
        backup: {
          status: vi.fn(async () => MOCK_BACKUP_STATUS),
          download: vi.fn(async () => {}),
          restore: vi.fn(async () => ({ status: 'ok' })),
        },
      },
      budgets: { listAll: vi.fn(async () => ({ items: [] })), create: vi.fn(async () => ({})), reset: vi.fn(), toggle: vi.fn(), delete: vi.fn() },
      rateLimits: { list: vi.fn(async () => ({ items: [] })), create: vi.fn(async () => null), delete: vi.fn() },
      apiKeys: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
      models: { listAll: vi.fn(async () => ({ items: MOCK_MODELS })), list: vi.fn(async () => ({ items: MOCK_MODELS })) },
      routing: {
        listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })),
        create: vi.fn(async () => ({})), update: vi.fn(async () => ({})),
      },
      egress: { create: vi.fn(async () => ({})), update: vi.fn(async () => ({})) },
      cli: {
        detected: vi.fn(async () => MOCK_CLI_DATA),
        configure: vi.fn(async () => ({ success: true })),
        exportScript: vi.fn(async () => ({ content: '# skrip' })),
      },
    },
  };
});

const POOL = {
  id: 'pool-1',
  name: 'Pool Lama',
  description: 'catatan',
  kind: 'socks5',
  enabled: true,
  weight: 100,
  region: 'auto',
  created_at: '2026-01-01T00:00:00Z',
} as unknown as EgressPool;

const RULE = {
  id: 'rule-1',
  name: 'Aturan Lama',
  description: '',
  priority: 100,
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  match_model_id: '',
  providers: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as RoutingRule;

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '#/';
  sessionStorage.clear();
  localStorage.clear();
});

// Simulasi perubahan hash dari luar navigate(): tombol
// kembali/maju peramban atau edit hash manual (pola probe PR-2 /
// uiux26-penjaga-lanjutan).
function ubahHashDariLuar(hashBaru: string) {
  window.location.hash = hashBaru;
  fireEvent(window, new Event('hashchange'));
}

async function dialogBuang() {
  return screen.findByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' }, { timeout: 1500 });
}

function dialogBuangHilang() {
  return waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Buang Perubahan Belum Tersimpan?' })).toBeNull(),
  );
}

async function bukaBudgetsDenganDrawerKotor() {
  // Refaktor UI/UX Des 2026: rute kanonis halaman ini di grup Akses.
  window.location.hash = '#/access/budgets';
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App />
    </QueryClientProvider>,
  );
  // B-1665: sesudah muat selesai, daftar kosong menyembunyikan CTA
  // kepala (keadaan kosong membawa CTA-nya sendiri) — tunggu keadaan
  // kosong stabil dulu agar tombol yang diklik tidak terlepas dari
  // DOM di tengah jalan (dulu tombol kepala selalu ada).
  await screen.findByTestId('budgets-empty-state');
  const tombol = await screen.findByRole('button', { name: /Alokasikan Anggaran/i });
  fireEvent.click(tombol);
  const inputNama = await screen.findByLabelText(/Nama Anggaran/);
  fireEvent.change(inputNama, { target: { value: 'Anggaran Probe' } });
}

describe('B-1234 — probe App: CreateBudgetDrawer kotor tertahan penahan hashchange', () => {
  it('hashchange luar → dialog muncul dan navigasi tertahan; batal → tetap di Budgets + hash kembali', async () => {
    await bukaBudgetsDenganDrawerKotor();

    ubahHashDariLuar('#/');

    await dialogBuang();
    expect(screen.queryByText('Dasbor Uji')).toBeNull();
    expect(screen.getByLabelText(/Nama Anggaran/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await dialogBuangHilang();
    await waitFor(() => expect(window.location.hash).toBe('#/access/budgets'));
    expect(screen.queryByText('Dasbor Uji')).toBeNull();
    expect(screen.getByLabelText(/Nama Anggaran/)).toBeInTheDocument();
  });

  it('hashchange luar → konfirmasi buang → pindah ke Dasbor', async () => {
    await bukaBudgetsDenganDrawerKotor();

    ubahHashDariLuar('#/');
    await dialogBuang();
    fireEvent.click(screen.getByRole('button', { name: 'Buang Perubahan & Pindah' }));

    expect(await screen.findByText('Dasbor Uji')).toBeInTheDocument();
    await waitFor(() => expect(window.location.hash).toBe('#/'));
  });
});

describe('B-1234 — registrasi global CreateBudgetDrawer', () => {
  it('terbuka bersih → tidak terdaftar; kotor → terdaftar; tertutup → dilepas', () => {
    const props = {
      onClose: vi.fn(),
      onSubmit: vi.fn(async () => null),
      apiKeys: [],
      models: [],
    };
    const { rerender } = render(
      <ToastProvider>
        <CreateBudgetDrawer isOpen {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(document.getElementById('budget-nama') as HTMLInputElement, {
      target: { value: 'Anggaran Baru' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <CreateBudgetDrawer isOpen={false} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

describe('B-1234 — registrasi global CreateEgressDrawer', () => {
  it('terbuka bersih → tidak terdaftar; kotor → terdaftar; tertutup → dilepas', () => {
    const props = { onClose: vi.fn(), onSuccess: vi.fn() };
    const { rerender } = render(
      <ToastProvider>
        <CreateEgressDrawer isOpen {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(document.getElementById('create-egress-name') as HTMLInputElement, {
      target: { value: 'pool-baru' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <CreateEgressDrawer isOpen={false} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

describe('B-1234 — registrasi global EditEgressDrawer', () => {
  it('terbuka bersih → tidak terdaftar; kotor → terdaftar; pool gugur → dilepas', () => {
    const props = { onClose: vi.fn(), onSuccess: vi.fn() };
    const { rerender } = render(
      <ToastProvider>
        <EditEgressDrawer pool={POOL} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(document.getElementById('edit-egress-name') as HTMLInputElement, {
      target: { value: 'Pool Berubah' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <EditEgressDrawer pool={null} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

describe('B-1234 — registrasi global CreateRuleDrawer', () => {
  it('terbuka bersih → tidak terdaftar; kotor → terdaftar; tertutup → dilepas', () => {
    const props = { onClose: vi.fn(), models: [], providers: [], onReconcile: vi.fn() };
    const { rerender } = render(
      <ToastProvider>
        <CreateRuleDrawer isOpen {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    fireEvent.change(document.getElementById('create-rule-nama') as HTMLInputElement, {
      target: { value: 'aturan-baru' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <CreateRuleDrawer isOpen={false} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});

describe('B-1234 — registrasi global EditRuleDrawer', () => {
  // CATATAN KEADAAN BASIS (temuan luar cakupan MR ini, dibuktikan
  // probe pada basis de5ad406): formKotor EditRuleDrawer sudah
  // bernilai true sejak drawer dibuka — potret awal B-1053
  // tertangkap dari render pra-inisialisasi, sehingga penjaga
  // tutup LOKAL-nya pun memicu konfirmasi buang pada klik Batal
  // tanpa perubahan apa pun. Memperbaiki potret itu mengubah
  // perilaku tutup = di luar cakupan B-1234, jadi spec ini TIDAK
  // mengarang asersi bersih→false untuk drawer ini; yang dikunci
  // adalah gerbang pendaftarannya: tertutup → tidak terdaftar
  // (walau formKotor semu true), terbuka → terdaftar mengikuti
  // formKotor, berubah → tetap terdaftar, tutup → dilepas.
  //
  // DIPERBARUI B-1241 (Putaran #28): potret kini ditangkap dari
  // render sesudah inisialisasi (penanda init sebagai state),
  // jadi kekotoran semu itu hilang — asersi di bawah kini pola
  // kanonis penuh: tertutup → tidak terdaftar; terbuka bersih →
  // tidak terdaftar; ubah nama → terdaftar; tutup → dilepas.
  // Penguncian rinci potret ada di uiux28-potret-editrule.spec.tsx.
  it('tertutup → tidak terdaftar; terbuka bersih → tidak terdaftar; ubah nama → terdaftar; tutup → dilepas', async () => {
    const props = {
      onClose: vi.fn(),
      rule: RULE,
      models: [],
      providers: [],
      onReconcile: vi.fn(),
    };
    const { rerender } = render(
      <ToastProvider>
        <EditRuleDrawer isOpen={false} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    rerender(
      <ToastProvider>
        <EditRuleDrawer isOpen {...props} />
      </ToastProvider>,
    );
    // Tunggu inisialisasi selesai, lalu drawer harus BERSIH.
    await waitFor(() =>
      expect((document.getElementById('edit-rule-nama') as HTMLInputElement)?.value).toBe(
        'Aturan Lama',
      ),
    );
    await waitFor(() => expect(adaPerubahanBelumTersimpan()).toBe(false));
    fireEvent.change(document.getElementById('edit-rule-nama') as HTMLInputElement, {
      target: { value: 'Aturan Berubah' },
    });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender(
      <ToastProvider>
        <EditRuleDrawer isOpen={false} {...props} />
      </ToastProvider>,
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});
