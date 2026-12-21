import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import { ProviderCard } from './components/providers/ProviderCard';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import { CLIEnvBanner, type CLIEnvBannerProps } from './components/cli/CLIEnvBanner';
import { APIKeyCard } from './components/apikeys/APIKeyCard';
import { ToastProvider } from './context/ToastContext';
import { kamusId } from './lib/bahasa/kamus-id';
import type {
  APIKey,
  EgressPool,
  ObservabilitySummary,
  Provider,
  RequestLog,
} from './types';
import { bacaSumber as baca } from './test/mock-bersama';

// Uji pengunci Batch Polesan B (P-06..P-21, Putaran Polesan UI/UX #1).
// Setiap asersi menegaskan perilaku LAMA hilang: merah di pohon
// c101cba1 (pra-polesan), hijau sesudah terap. Penjaga sumber dipakai
// untuk permukaan halaman berat; render untuk komponen ber-props.

const tokenKelas = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/);

const RINGKASAN: ObservabilitySummary = {
  window: '24h',
  total_requests: 10,
  success_requests: 9,
  error_requests: 1,
  error_rate: 10,
  total_tokens: 48,
  prompt_tokens: 30,
  completion_tokens: 18,
  total_cost_usd: '0.01',
  unpriced_requests: 8,
  avg_latency_ms: 120,
  p95_latency_ms: 300,
} as ObservabilitySummary;

describe('P-07 + P-19 — ribbon Dasbor', () => {
  it('P-07: total token 48 tampil "48", bukan "0.0k"', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN} />);
    expect(screen.getByText('48')).toBeInTheDocument();
    expect(screen.queryByText('0.0k')).toBeNull();
  });

  it('P-19: sub-keterangan KPI memakai truncate responsif, bukan truncate polos', () => {
    render(<PerformanceMetricsRibbon summary={RINGKASAN} />);
    const sub = screen.getByText(/permintaan belum bertarif/);
    const token = tokenKelas(sub);
    expect(token).toContain('min-[480px]:truncate');
    expect(token).not.toContain('truncate');
  });
});

const PENYEDIA: Provider = {
  id: 'prov-1',
  name: 'gerbang-lokal',
  display_name: 'Gerbang Lokal',
  kind: 'custom',
  base_url: 'https://example.local/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as Provider;

const renderKartuPenyedia = (p: Provider, isCustom: boolean) =>
  render(
    <ProviderCard
      provider={p}
      isCustom={isCustom}
      onOpenDrawer={vi.fn()}
      onProbe={vi.fn()}
      onQuickAddAccount={vi.fn()}
      onCopyBaseUrl={vi.fn()}
      onToggle={vi.fn()}
    />
  );

describe('P-08 + P-09 — kartu penyedia', () => {
  it('P-08: lencana sudut ikon menempel di dalam kotak (bottom-0 right-0)', () => {
    const { container } = renderKartuPenyedia(PENYEDIA, true);
    const lencana = container.querySelector('span.absolute');
    expect(lencana).not.toBeNull();
    const token = tokenKelas(lencana as Element);
    expect(token).toContain('bottom-0');
    expect(token).toContain('right-0');
    expect(token).not.toContain('-bottom-1');
    expect(token).not.toContain('-right-1');
  });

  it('P-09: kind "custom" tidak tampil ganda di samping badge Kustom', () => {
    renderKartuPenyedia(PENYEDIA, true);
    expect(screen.getByText('Kustom')).toBeInTheDocument();
    expect(screen.queryByText('custom')).toBeNull();
  });

  it('P-09: kind sah lain pada provider kustom tetap tampil', () => {
    renderKartuPenyedia({ ...PENYEDIA, kind: 'openai' } as Provider, true);
    expect(screen.getByText('openai')).toBeInTheDocument();
  });
});

describe('P-12 — kartu pool egress', () => {
  it('span URL fleksibel (flex-1 min-w-0), bukan max-w-[180px]', () => {
    const pool = {
      id: 'pool-1',
      name: 'Pool Uji',
      masked_hint: 'http://proxy.contoh.panjang:8080',
    } as unknown as EgressPool;
    render(
      <EgressPoolCard
        pool={pool}
        isTesting={false}
        onTestProbe={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    const span = screen.getByTitle('http://proxy.contoh.panjang:8080');
    const token = tokenKelas(span);
    expect(token).toContain('flex-1');
    expect(token).toContain('min-w-0');
    expect(token).not.toContain('max-w-[180px]');
  });
});

describe('P-13 — umpan permintaan Dasbor', () => {
  const req = (id: number, is_stream: boolean) =>
    ({
      id,
      requested_model: 'model-dengan-nama-sangat-panjang-sekali',
      provider_name: 'Penyedia',
      status_code: 200,
      is_stream,
      created_at: new Date().toISOString(),
    }) as unknown as RequestLog;

  // SUPERSESI B-1673 (tinjauan menyeluruh Issue #20): niat P-13
  // (titik potong nama + posisi meta sejajar antarbaris) terbukti
  // menekan nama model hingga 19px di panel sempit — nama kini
  // flex-1 dan slot SSE hanya dirender saat streaming.
  it('nama model flex-1 min-w-0; slot badge SSE hanya saat streaming', () => {
    const { container } = render(
      <LiveRequestsFeed
        recentRequests={[req(1, true), req(2, false)]}
        onNavigate={vi.fn()}
      />
    );
    const nama = screen.getAllByTitle('model-dengan-nama-sangat-panjang-sekali');
    expect(nama.length).toBe(2);
    for (const el of nama) {
      expect(tokenKelas(el)).toContain('flex-1');
      expect(tokenKelas(el)).toContain('min-w-0');
      expect(tokenKelas(el)).not.toContain('w-24');
    }
    expect(container.querySelectorAll('span.w-\\[34px\\]').length).toBe(0);
    expect(screen.getByText('SSE')).toBeInTheDocument();
  });
});

describe('P-15 — banner lingkungan CLI bebas emoji', () => {
  // Anotasi tipe eksplisit (arahan review otomatis PR #14): kontrak
  // prop yang berubah tertangkap tsc, bukan lolos lewat spread.
  const props: CLIEnvBannerProps = {
    installedCount: 3,
    totalCount: 11,
    publicBaseURL: 'https://contoh.id',
    copiedKey: null,
    onCopy: vi.fn(),
    onOpenExportModal: vi.fn(),
  };

  it('banner server: tanpa 🟢 dan tanpa 💡', () => {
    const { container } = render(<CLIEnvBanner {...props} />);
    expect(container.textContent).toContain('Mode Host Server');
    expect(container.textContent).not.toContain('🟢');
    expect(container.textContent).not.toContain('💡');
    // B-1639: cabang remote (🌐/Klien Remote) sudah pindah ke halaman
    // Client — banner ini murni server.
    expect(container.textContent).not.toContain('🌐');
    expect(container.textContent).not.toContain('Klien Remote');
  });
});

describe('P-21 — densitas kartu kunci API', () => {
  it('kartu py-4 (bukan py-5); wadah metrik tanpa space-y-2', () => {
    const kunci = {
      id: 'key-1',
      name: 'Kunci Uji',
      masked_key: 'sk_test_••••1234',
      prefix: 'sk_test_',
      scopes: [],
      allowed_models: [],
      allowed_providers: [],
      enabled: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as APIKey;
    const { container } = render(
      <ToastProvider>
        <APIKeyCard
          apiKey={kunci}
          onOpenAllowed={vi.fn()}
          onRotate={vi.fn()}
          onToggleEnabled={vi.fn()}
          onDelete={vi.fn()}
        />
      </ToastProvider>
    );
    const akar = container.firstElementChild as Element;
    expect(tokenKelas(akar)).toContain('py-4');
    expect(tokenKelas(akar)).not.toContain('py-5');
    const metrik = container.querySelector('.divide-y');
    expect(metrik).not.toBeNull();
    expect(tokenKelas(metrik as Element)).not.toContain('space-y-2');
  });
});

describe('penjaga sumber Batch B', () => {
  it('P-06: warna rasio Status Sehat mengikuti keadaan di RingkasanPenyedia.tsx', () => {
    // Refaktor UI/UX Des 2026: strip pindah dari ShowcasePreset (dihapus)
    // ke RingkasanPenyedia (KpiStrip); semantik warna rasio tidak berubah.
    const src = baca('components/providers/RingkasanPenyedia.tsx');
    // Peralihan disengaja (PR #53 ronde 4, FE-14 arahan Neon): penyebut rasio kini
    // jumlah provider AKTIF (jumlahProviderAktif), bukan providers.length — provider
    // nonaktif yang sehat tidak lagi mengencerkan rasio. Asersi lama yang mengunci
    // penyebut lama diperbarui mengikuti kontrak baru ini.
    expect(src).toContain('healthyCount === jumlahProviderAktif');
    expect(src).toContain('healthyCount === 0');
    expect(src).toContain("'text-rose-400'");
    expect(src).toContain("'text-amber-400'");
  });

  it('P-09: subteks kind drawer disembunyikan saat menduplikasi badge', () => {
    const src = baca('components/providers/DrawerProvider.tsx');
    expect(src).toContain("selectedProvider?.kind === 'custom'");
  });

  it('P-07: ribbon + Observability memakai formatToken bersama', () => {
    const ribbon = baca('components/dashboard/PerformanceMetricsRibbon.tsx');
    expect(ribbon).toContain('formatToken(');
    expect(ribbon).not.toContain('toFixed(1)}k');
    const obs = baca('pages/Observability.tsx');
    expect(obs).toContain('formatToken(');
  });

  it('P-10: satu gaya label formulir', () => {
    expect(baca('components/settings/DomainTab.tsx')).toContain(
      'text-label font-medium uppercase tracking-wider text-text-muted'
    );
    expect(baca('components/common/Select.tsx')).toContain('tracking-wider text-text-muted');
    expect(baca('components/settings/CreateSettingModal.tsx')).toContain(
      'uppercase tracking-wider'
    );
    expect(baca('components/settings/CacheTab.tsx')).toContain('uppercase tracking-wider');
  });

  it('P-11: nilai statistik tidak lagi beraksen biru', () => {
    const obs = baca('pages/Observability.tsx');
    expect(obs).not.toContain('font-mono font-bold text-accent-text');
    expect(obs).not.toContain('font-mono text-accent-text');
    // Refaktor UI/UX Des 2026: isi SystemHealthSection pindah ke
    // halaman Kesehatan Sistem (components/health) — penjaga ikut pindah.
    for (const rel of [
      'components/health/PanelPemeriksaan.tsx',
      'components/health/PanelPekerjaLatar.tsx',
      'components/health/PanelRuntime.tsx',
    ]) {
      expect(baca(rel), rel).not.toContain('font-mono text-accent-text');
    }
    expect(baca('components/settings/CacheTab.tsx')).not.toContain(
      'font-mono text-accent-text'
    );
  });

  it('P-14: CredentialsTab memakai Badge bersama; Webhooks berlencana Aktif', () => {
    const cred = baca('components/providers/CredentialsTab.tsx');
    expect(cred + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx')).not.toContain('bg-emerald-500/10 text-emerald-400 border-emerald-500/30');
    const wh = baca('pages/Webhooks.tsx');
    expect(wh).toContain("<Badge variant=\"success\">{t('umum.statusAktif')}</Badge>"); expect(kamusId['umum.statusAktif']).toBe('Aktif');
  });

  it('P-16 (disesuaikan B-896/B-900): bingkai fokus tunggal — ring ganda gugur, tanpa alfa', () => {
    // Usulan sensus ring-accent/35 GUGUR oleh B-896/B-900 (cincin fokus
    // beralfa terukur <3:1 di semua permukaan — korpus terkunci).
    // Bentuk sahnya: ring dihapus, bingkai tunggal = border aksen.
    const berkas = [
      'pages/Login.tsx',
      'pages/ChangePassword.tsx',
      'components/routing/CreateRuleDrawer.tsx',
      'components/routing/EditRuleDrawer.tsx',
      'components/routing/ComboBuilder.tsx',
      'components/routing/RuleProvidersDrawer.tsx',
      'components/requests/RequestFilterBar.tsx',
      'components/budgets/CreateBudgetDrawer.tsx',
    ];
    for (const f of berkas) {
      expect(baca(f), f).not.toContain('focus:ring-1 focus:ring-accent');
      expect(baca(f), f).not.toContain('focus:ring-accent/');
    }
    expect(baca('pages/Login.tsx')).toContain('focus:border-accent');
    expect(baca('components/common/Select.tsx')).toContain('focus:ring-2 focus:ring-accent');
    expect(baca('components/common/Select.tsx')).not.toContain('focus:ring-accent/35');
  });

  it('P-17: nilai JSON membungkus (pre-wrap + break-all)', () => {
    expect(baca('components/settings/AdvancedSettingsTab.tsx')).toContain(
      'whitespace-pre-wrap break-all'
    );
  });

  it('P-20: tombol Pemulihan netral tanpa berkas terpilih', () => {
    expect(baca('components/settings/BackupTab.tsx')).toContain(
      "selectedBackupFile ? 'danger' : 'secondary'"
    );
  });

  // B-1700: `*` aktif → hanya chip `*` yang dirender; chip event
  // individual disembunyikan. Penjaga tetap: dirender per chip,
  // bukan join(', ').
  it('P-18: events webhook dirender per chip', () => {
    // Tahap 2 Pantau: Webhook (Sistem) belum migrasi — asersi perilaku saat ini;
    // bentuk final refaktor menyusul pada tahapnya.
    const wh = baca('pages/Webhooks.tsx');
    expect(wh).toContain("(wh.events.includes('*') ? ['*'] : wh.events).map(");
    expect(wh).not.toContain("wh.events.join(', ')");
  });
});
