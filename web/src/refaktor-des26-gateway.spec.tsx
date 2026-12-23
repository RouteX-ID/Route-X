import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Providers } from './pages/Providers';
import { RoutingRules } from './pages/RoutingRules';
import { Egress } from './pages/Egress';
import { ToastProvider } from './context/ToastContext';
import type { EgressPool, Provider } from './types';

// Refaktor UI/UX Des 2026 — paket kerja Gateway (WP3). Pengunci
// struktur baru lintas halaman:
//   1. Penyedia: katalog preset ShowcasePreset DIHAPUS (pilih preset
//      hanya di wisaya Tambah Penyedia); ringkasan = KpiStrip; satu
//      aksi primer ("Tambah Penyedia"); "Kelola" per kartu sekunder.
//   2. Perutean: badan halaman hanya daftar aturan; simulasi di LACI
//      (aksi sekunder kepala); panel pemutus sirkuit TIDAK di sini
//      (pindah ke Kesehatan Sistem).
//   3. Pool Egress: sakelar konfigurasi (enabled) lencana netral —
//      warna hanya untuk kesehatan; satu aksi primer di kepala.

const baca = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf-8');

const PROV: Provider = {
  id: 'prov-1',
  name: 'openai-utama',
  display_name: 'OpenAI Utama',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  last_latency_ms: 25,
  created_at: '',
  updated_at: '',
};

const POOL: EgressPool = {
  id: 'pool-1',
  name: 'proxy-kantor',
  description: 'Squid kantor',
  kind: 'http',
  masked_hint: 'http://127.0.0.1:3128',
  enabled: true,
  weight: 1,
  region: 'id-jkt',
  last_health_status: 'unhealthy',
  created_at: '',
};

const mockBreakersList = vi.fn(async () => ({ items: [] }));
const mockModelsListAll = vi.fn(async () => ({ items: [] }));

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      providers: {
        listAll: vi.fn(async () => ({ items: [PROV] })),
        listOAuthSessions: vi.fn(async () => ({ items: [] })),
        models: vi.fn(async () => ({ items: [] })),
        toggle: vi.fn(async () => ({})),
      },
      credentials: { list: vi.fn(async () => ({ items: [] })) },
      egress: {
        list: vi.fn(async () => ({ items: [POOL] })),
        test: vi.fn(async () => ({})),
        delete: vi.fn(async () => undefined),
      },
      models: {
        listAll: () => mockModelsListAll(),
      },
      routing: {
        listAll: vi.fn(async () => ({ items: [] })),
        simulate: vi.fn(async () => ({})),
      },
      breakers: {
        list: () => mockBreakersList(),
        reset: vi.fn(async () => undefined),
      },
    },
  };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { default: Passthrough };
});

const bungkus = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );

// Tombol primer = varian Button primary (bg-accent penuh).
const tombolPrimer = () =>
  screen.getAllByRole('button').filter((b) => b.className.split(/\s+/).includes('bg-accent'));

describe('Refaktor Des 2026 — Penyedia', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ShowcasePreset dihapus: berkasnya tidak ada dan halaman tidak memakainya', () => {
    expect(existsSync(resolve(process.cwd(), 'src/components/providers/ShowcasePreset.tsx'))).toBe(false);
    const src = baca('pages/Providers.tsx');
    expect(src).not.toContain('ShowcasePreset');
    expect(src).toContain('<RingkasanPenyedia');
    expect(src).toContain('<PageHeader');
  });

  it('render: tanpa katalog preset, ringkasan KpiStrip, SATU aksi primer "Tambah Penyedia", "Kelola" sekunder', async () => {
    bungkus(<Providers />);
    const kelola = await screen.findByRole('button', { name: 'Kelola model dan akun penyedia OpenAI Utama' });
    expect(screen.queryByText('Katalog Preset Penyedia')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lihat Semua' })).toBeNull();
    const ringkasan = screen.getByTestId('ringkasan-penyedia');
    expect(ringkasan.className).toContain('grid grid-cols-2 lg:grid-cols-4');
    expect(within(ringkasan).getByText('Total Penyedia')).toBeInTheDocument();
    const primer = tombolPrimer();
    expect(primer).toHaveLength(1);
    expect(primer[0]).toHaveTextContent('Tambah Penyedia');
    expect(kelola).toHaveTextContent('Kelola');
    expect(kelola.className).not.toContain('bg-accent');
  });
});

describe('Refaktor Des 2026 — Perutean', () => {
  beforeEach(() => vi.clearAllMocks());

  it('simulasi tidak dirender di badan halaman; aksi sekunder "Simulasi Perutean" membukanya di laci', async () => {
    bungkus(<RoutingRules />);
    await screen.findByText('Belum Ada Aturan Perutean Aktif');
    expect(screen.queryByRole('button', { name: 'Jalankan Simulasi' })).toBeNull();
    expect(screen.queryByTestId('panel-simulasi-routing')).toBeNull();

    const buka = screen.getByRole('button', { name: 'Simulasi Perutean' });
    expect(buka.className).not.toContain('bg-accent');
    fireEvent.click(buka);
    const laci = await screen.findByRole('dialog');
    expect(within(laci).getByRole('heading', { name: /Simulasi Keputusan Routing/ })).toBeInTheDocument();
    expect(within(laci).getByTestId('panel-simulasi-routing')).toBeInTheDocument();
    expect(within(laci).getByText('Hipotesis keputusan awal — bukan jalur aktual')).toBeInTheDocument();
    expect(within(laci).getByRole('button', { name: 'Jalankan Simulasi' })).toBeDisabled();
  });

  it('panel pemutus sirkuit tidak di Perutean: api.breakers tak dimuat, sumber tak mengimpor panelnya', async () => {
    bungkus(<RoutingRules />);
    await screen.findByText('Belum Ada Aturan Perutean Aktif');
    await waitFor(() => expect(mockModelsListAll).toHaveBeenCalled());
    expect(mockBreakersList).not.toHaveBeenCalled();
    expect(screen.queryByText('Pemutus Sirkuit')).toBeNull();
    const src = baca('pages/RoutingRules.tsx');
    expect(src).not.toContain('CircuitBreakersPanel');
    expect(src).not.toContain('api.breakers');
    expect(baca('components/routing/index.ts')).not.toContain("export * from './CircuitBreakersPanel'");
  });

  it('PanelSimulasiRouting tanpa cangkang panel sendiri (tidak ada panel di dalam laci)', () => {
    const src = baca('components/routing/PanelSimulasiRouting.tsx');
    expect(src).not.toContain('rounded-card bg-bg-surface-1/40 border border-border/60');
    expect(src).not.toContain('<section');
  });
});

describe('Refaktor Des 2026 — Pool Egress', () => {
  beforeEach(() => vi.clearAllMocks());

  it('pool aktif tapi tak terhubung: lencana "Aktif" netral, merah hanya untuk kesehatan; satu aksi primer', async () => {
    bungkus(<Egress />);
    const flag = await screen.findByText('Aktif');
    expect(flag.className).not.toContain('text-emerald-400');
    expect(screen.getByText('Tidak Terhubung').parentElement?.className).toContain('text-rose-400');
    const primer = tombolPrimer();
    expect(primer).toHaveLength(1);
    expect(primer[0]).toHaveTextContent('Tambah Pool');
    const sebarkan = screen.getByRole('button', { name: /Sebarkan Otomatis/ });
    expect(sebarkan.className).not.toContain('border-accent');
  });
});
