import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ToastProvider } from './context/ToastContext';
import { Login } from './pages/Login';
import { ChangePassword } from './pages/ChangePassword';
import { AuditLogs } from './pages/AuditLogs';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import { RateLimitCard } from './components/budgets/RateLimitCard';
import { getScopeDisplay } from './components/budgets/utils';
import { PanelPekerjaLatar } from './components/health/PanelPekerjaLatar';
import { RuleCard } from './components/routing/RuleCard';
import { CreateAPIKeyDrawer } from './components/apikeys/CreateAPIKeyDrawer';
import {
  labelNamaPekerjaan,
  labelAksiAudit,
  labelSumberDayaAudit,
} from './lib/labelStatus';
import { formatIntervalPekerjaan } from './lib/formatWaktu';
import type { AuditLogEntry, EgressPool, RateLimit, RoutingRule } from './types';
import { bacaSumber } from './test/mock-bersama';

// Spec pengunci Batch Polesan Q-B (Putaran Polesan UI/UX #2,
// kandidat RENDAH Q-05..Q-11). Setiap asersi menarget perilaku BARU:
// di pohon pra-batch asersi-asersi ini GAGAL oleh asersi (kelas lama
// terdeteksi, label belum ada, teks Inggris masih tampil).

const mockAuditLogs = vi.fn();
const mockJobs = vi.fn();
const mockDiagnostics = vi.fn();
const mockCacheStats = vi.fn();
const mockHealth = vi.fn();
const mockSetupHint = vi.fn();
const mockChangePassword = vi.fn();

vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
  }),
}));

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        setupHint: () => mockSetupHint(),
        changePassword: (...args: unknown[]) => mockChangePassword(...args),
      },
      system: {
        auditLogs: (params?: Record<string, string>) => mockAuditLogs(params),
        diagnostics: () => mockDiagnostics(),
        jobs: () => mockJobs(),
        cacheStats: () => mockCacheStats(),
        triggerJob: vi.fn(),
      },
      observability: {
        health: () => mockHealth(),
      },
    },
  };
});

const kelas = (el: Element) => el.className.split(/\s+/);

beforeEach(() => {
  vi.clearAllMocks();
  mockSetupHint.mockResolvedValue({ has_default_admin: false, default_email: null });
  mockDiagnostics.mockResolvedValue({
    version: 'v-test',
    num_goroutine: 42,
    db_pool: { max_conns: 10, acquired_conns: 2 },
  });
  mockCacheStats.mockResolvedValue({
    enabled: true,
    total_entries: 5,
    hits: 3,
    misses: 1,
    hit_ratio: 0.75,
  });
  mockHealth.mockResolvedValue({ providers: [{ status: 'healthy' }] });
  mockJobs.mockResolvedValue({ items: [] });
  mockAuditLogs.mockResolvedValue({ items: [], next_cursor: undefined });
});

// ---------------------------------------------------------------- Q-05
describe('Q-05 — fokus bingkai tunggal + label KPI pra-otentikasi', () => {
  it('Login: input email & kata sandi memakai focus:outline-none (bukan outline-none polos)', () => {
    render(
      <ToastProvider>
        <Login />
      </ToastProvider>,
    );
    for (const id of ['login-email', 'login-password']) {
      const input = document.getElementById(id);
      expect(input).not.toBeNull();
      expect(kelas(input!)).toContain('focus:outline-none');
      expect(kelas(input!)).not.toContain('outline-none');
      expect(kelas(input!)).toContain('focus:border-accent');
    }
  });

  it('Login: kedua label memakai token KPI (11px uppercase redup)', () => {
    render(
      <ToastProvider>
        <Login />
      </ToastProvider>,
    );
    for (const htmlFor of ['login-email', 'login-password']) {
      const label = document.querySelector(`label[for="${htmlFor}"]`);
      expect(label).not.toBeNull();
      expect(kelas(label!)).toContain('text-label');
      expect(kelas(label!)).toContain('uppercase');
      expect(kelas(label!)).toContain('tracking-wider');
      expect(kelas(label!)).toContain('text-text-muted');
      expect(kelas(label!)).not.toContain('tracking-wide');
    }
  });

  it('ChangePassword: ketiga input memakai focus:outline-none dan labelnya bergaya KPI', () => {
    render(<ChangePassword />);
    for (const id of ['current-password', 'new-password', 'confirm-password']) {
      const input = document.getElementById(id);
      expect(input).not.toBeNull();
      expect(kelas(input!)).toContain('focus:outline-none');
      expect(kelas(input!)).not.toContain('outline-none');
    }
    for (const htmlFor of ['current-password', 'new-password', 'confirm-password']) {
      const label = document.querySelector(`label[for="${htmlFor}"]`);
      expect(label).not.toBeNull();
      expect(kelas(label!)).toContain('text-label');
      expect(kelas(label!)).toContain('uppercase');
      expect(kelas(label!)).toContain('text-text-muted');
      expect(kelas(label!)).not.toContain('tracking-wide');
    }
  });
});

// ---------------------------------------------------------------- Q-06
describe('Q-06 — geometri baris EgressPoolCard: URL memakai ruang sisa', () => {
  const POOL: EgressPool = {
    id: 'pool-1',
    name: 'Pool Uji',
    description: '',
    kind: 'PROXY',
    enabled: true,
    weight: 1,
    region: 'global',
    last_health_status: 'healthy',
    masked_hint: 'http://pengguna:****@pool-egress-contoh-yang-sangat-panjang.example.com:8080',
    created_at: '',
  };

  it('blok nama TIDAK flex-1 (tetap basis-56 + min-w-0 agar nama bisa truncate)', () => {
    render(
      <EgressPoolCard
        pool={POOL}
        isTesting={false}
        onTestProbe={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const judul = screen.getByRole('heading', { name: 'Pool Uji' });
    const blokNama = judul.parentElement?.parentElement;
    expect(blokNama).not.toBeNull();
    expect(kelas(blokNama!)).not.toContain('flex-1');
    expect(kelas(blokNama!)).toContain('basis-56');
    expect(kelas(blokNama!)).toContain('min-w-0');
  });

  it('grup status+URL tetap flex-1 dan span URL flex-1 min-w-0 truncate', () => {
    render(
      <EgressPoolCard
        pool={POOL}
        isTesting={false}
        onTestProbe={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const spanUrl = screen.getByText(POOL.masked_hint!);
    expect(kelas(spanUrl)).toContain('flex-1');
    expect(kelas(spanUrl)).toContain('min-w-0');
    expect(kelas(spanUrl)).toContain('truncate');
    expect(kelas(spanUrl.parentElement!)).toContain('flex-1');
  });
});

// ---------------------------------------------------------------- Q-07
describe('Q-07 — nama & interval pekerja Observabilitas manusiawi', () => {
  it('labelNamaPekerjaan memetakan 8 nama pekerja terdaftar', () => {
    expect(labelNamaPekerjaan('partition_maintainer')).toBe('Pemelihara Partisi');
    expect(labelNamaPekerjaan('budget_period_resetter')).toBe('Penyetel Ulang Periode Anggaran');
    expect(labelNamaPekerjaan('budget_announcer')).toBe('Pengumum Anggaran');
    expect(labelNamaPekerjaan('webhook_delivery_worker')).toBe('Pekerja Pengiriman Webhook');
    expect(labelNamaPekerjaan('oauth_token_refresher')).toBe('Penyegar Token OAuth');
    expect(labelNamaPekerjaan('session_cleanup')).toBe('Pembersih Sesi');
    expect(labelNamaPekerjaan('ban_expired_purge')).toBe('Pembersih Larangan Kedaluwarsa');
    expect(labelNamaPekerjaan('response_cache_rekonsiliasi')).toBe('Rekonsiliasi Cache Respons');
  });

  it('labelNamaPekerjaan: nama tak dikenal kembali mentah (aturan kejujuran label)', () => {
    expect(labelNamaPekerjaan('pekerja_ngawur')).toBe('pekerja_ngawur');
    expect(labelNamaPekerjaan('')).toBe('');
    expect(labelNamaPekerjaan(null)).toBe('');
  });

  it('formatIntervalPekerjaan menerjemahkan jadwal backend ke Indonesia', () => {
    expect(formatIntervalPekerjaan('every 12h')).toBe('setiap 12 jam');
    expect(formatIntervalPekerjaan('every 1m')).toBe('setiap 1 menit');
    expect(formatIntervalPekerjaan('every 1s')).toBe('setiap 1 detik');
    expect(formatIntervalPekerjaan('every 90s')).toBe('setiap 1 menit 30 detik');
    expect(formatIntervalPekerjaan('every 1h30m0s')).toBe('setiap 1 jam 30 menit');
    expect(formatIntervalPekerjaan('kapan-kapan')).toBe('kapan-kapan');
    expect(formatIntervalPekerjaan('')).toBe('');
  });

  // Refaktor UI/UX Des 2026: kartu pekerja menjadi baris padat
  // PanelPekerjaLatar (Kesehatan Sistem); jadwal tampil di kolom
  // "Jadwal" sendiri, jadi awalan "Interval:" tidak diulang per baris.
  it('kartu pekerja menampilkan label Indonesia + nama mentah subteks + interval Indonesia', async () => {
    render(
      <PanelPekerjaLatar
        jobs={[
          {
            name: 'partition_maintainer',
            interval: 'every 12h',
            last_status: 'ok',
            last_run_at: '2026-11-20T01:00:00Z',
            last_duration_ms: 12,
          },
        ]}
        memuat={false}
        gagal={false}
        sedangDipicu={new Set()}
        onJalankan={vi.fn()}
      />,
    );
    expect(await screen.findByText('Pemelihara Partisi')).toBeInTheDocument();
    expect(screen.getByText('partition_maintainer')).toBeInTheDocument();
    expect(screen.getByText('setiap 12 jam')).toBeInTheDocument();
    expect(screen.getByText('Jadwal')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- Q-08
describe('Q-08 — subteks kartu Batas Laju tidak menduplikasi judul', () => {
  const buatLimit = (overrides: Partial<RateLimit>): RateLimit => ({
    id: 'rl-1',
    scope: 'global',
    scope_id: 'global',
    requests_per_minute: 600,
    tokens_per_minute: 100000,
    requests_per_second: 10,
    enabled: true,
    created_at: '2026-09-01T00:00:00Z',
    updated_at: '2026-09-01T00:00:00Z',
    ...overrides,
  });

  it('cakupan global: "Gateway Global" tampil SEKALI (judul saja)', () => {
    render(
      <RateLimitCard
        limit={buatLimit({})}
        scopeDisplay={getScopeDisplay('global', 'global')}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getAllByText('Gateway Global')).toHaveLength(1);
  });

  it('cakupan per kunci: subteks target tetap tampil di bawah judul jenis', () => {
    render(
      <RateLimitCard
        limit={buatLimit({ scope: 'api_key', scope_id: 'key-1' })}
        scopeDisplay={{ label: 'Dev Key Riset', isRaw: false }}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('Per Kunci API')).toBeInTheDocument();
    expect(screen.getByText('Dev Key Riset')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- Q-10
describe('Q-10 — Log Audit berlabel Indonesia, nilai filter tetap enum persis', () => {
  it('labelAksiAudit & labelSumberDayaAudit memetakan enum audit', () => {
    expect(labelAksiAudit('auth.login')).toBe('Masuk');
    expect(labelAksiAudit('auth.login_failed')).toBe('Masuk Gagal');
    expect(labelAksiAudit('provider.create')).toBe('Buat Penyedia');
    expect(labelAksiAudit('create')).toBe('Buat');
    expect(labelAksiAudit('put')).toBe('Simpan');
    expect(labelAksiAudit('add_provider_model')).toBe('Tambah Model Penyedia');
    expect(labelAksiAudit('aksi.ngawur')).toBe('aksi.ngawur');
    expect(labelSumberDayaAudit('routing_rule')).toBe('Aturan Perutean');
    expect(labelSumberDayaAudit('provider_model')).toBe('Model Penyedia');
    expect(labelSumberDayaAudit('provider')).toBe('Penyedia');
    expect(labelSumberDayaAudit('sumber_ngawur')).toBe('sumber_ngawur');
  });

  const ENTRI: AuditLogEntry[] = [
    {
      id: 1,
      occurred_at: '2026-11-20T01:15:00Z',
      actor_user_id: 'u-1',
      actor_email: 'admin@routex.local',
      actor_role: 'Admin',
      action: 'auth.login',
      resource_type: 'routing_rule',
      resource_id: 'rule-1',
      ip: '127.0.0.1',
    },
    {
      id: 2,
      occurred_at: '2026-11-20T01:16:00Z',
      actor_user_id: 'u-1',
      actor_email: 'admin@routex.local',
      actor_role: 'Admin',
      action: 'create',
      resource_type: 'provider_model',
      resource_id: 'pm-1',
      ip: '127.0.0.1',
    },
  ];

  it('tabel menampilkan label terbaca + nilai mentah sebagai subteks', async () => {
    mockAuditLogs.mockResolvedValue({ items: ENTRI, next_cursor: undefined });
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    // Tabel desktop + daftar mobile sama-sama ter-render di jsdom —
    // label boleh muncul lebih dari sekali.
    expect((await screen.findAllByText('Masuk')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('auth.login').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Buat').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Aturan Perutean').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Model Penyedia').length).toBeGreaterThanOrEqual(1);
  });

  it('filter tetap mengirim nilai enum persis ke API', async () => {
    mockAuditLogs.mockResolvedValue({ items: ENTRI, next_cursor: undefined });
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    await screen.findAllByText('Masuk');
    const inputAksi = screen.getByPlaceholderText('Contoh: provider.create');
    fireEvent.change(inputAksi, { target: { value: 'provider.create' } });
    fireEvent.click(screen.getByRole('button', { name: /Terapkan Filter/ }));
    await waitFor(() => {
      expect(mockAuditLogs).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'provider.create' }),
      );
    });
  });
});

// ---------------------------------------------------------------- Q-11
describe('Q-11 — singkatan & parentetikal Inggris dibersihkan', () => {
  const buatRule = (overrides: Partial<RoutingRule>): RoutingRule => ({
    id: 'r-1',
    name: 'Aturan Uji',
    priority: 100,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 100,
    failure_threshold: 5,
    open_duration_ms: 30000,
    half_open_probes: 1,
    enabled: true,
    created_at: '',
    updated_at: '',
    providers: [],
    ...overrides,
  });

  it('RuleCard: "Prioritas: 100" (bukan "Prio:") dan target "Semua Model" tanpa "(Catch-All)"', () => {
    const { container } = render(
      <RuleCard
        rule={buatRule({})}
        models={[]}
        providers={[]}
        onEdit={vi.fn()}
        onConfigureProviders={vi.fn()}
        onToggle={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('Prioritas: 100')).toBeInTheDocument();
    expect(container.textContent).not.toContain('Prio:');
    expect(screen.getByText('Semua Model')).toBeInTheDocument();
    expect(container.textContent).not.toContain('Catch-All');
  });

  it('CreateAPIKeyDrawer: label "Masa Berlaku Kunci" tanpa "(Expiration Badge)"', async () => {
    const { container } = render(
      <ToastProvider>
        <CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn(async () => {})} />
      </ToastProvider>,
    );
    expect(await screen.findByText(/Masa Berlaku Kunci/)).toBeInTheDocument();
    expect(container.textContent).not.toContain('Expiration Badge');
  });

  it('Observability: satuan komposisi & tooltip memakai "permintaan", bukan "reqs"', () => {
    const src = bacaSumber('pages/Observability.tsx');
    expect(src).not.toContain('} reqs (');
    expect(src).not.toContain(' reqs`');
  });
});
