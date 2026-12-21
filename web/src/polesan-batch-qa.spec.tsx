import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BudgetCard } from './components/budgets/BudgetCard';
import { RateLimitCard } from './components/budgets/RateLimitCard';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import type { Budget, ObservabilitySummary, RateLimit } from './types';
import { bacaSumber as baca } from './test/mock-bersama';

// Uji pengunci Batch Polesan Q-A (Q-01..Q-04, Putaran Polesan UI/UX #2).
// Setiap asersi menegaskan perilaku LAMA hilang: merah di pohon
// 2ee7efbf (pra-terap), hijau sesudah terap. Render untuk komponen
// ber-props; penjaga sumber untuk permukaan drawer/halaman berat.

const tokenKelas = (el: Element) =>
  (el.getAttribute('class') ?? '').split(/\s+/);

const noop = () => {};
const scopeDisplay = { label: 'Gateway Global', isRaw: false };

const buatBudget = (overrides: Partial<Budget>): Budget => ({
  id: 'b-1',
  name: 'Anggaran Bulanan Uji',
  scope: 'global',
  period: 'monthly',
  max_spend_usd: '100.00',
  spent_usd: '25.00',
  alert_threshold: 80,
  action: 'block',
  period_start: '2026-09-01T00:00:00Z',
  period_end: '2026-10-01T00:00:00Z',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
  ...overrides,
});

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

describe('Q-01 — label formulir drawer seragam gaya KPI', () => {
  const berkasDanGayaLama: Array<[string, string[]]> = [
    ['components/providers/CreateProviderModal.tsx', [
      'block text-xs font-medium text-text-secondary mb-1.5',
      'block font-bold text-text-primary text-xs',
      'block font-semibold text-text-primary',
    ]],
    // B-1904 R7 tahap 3: label field registrasi/egress/lanjutan
    // pindah ke FieldRegistrasiProvider.tsx — penjaga negatif
    // yang sama menjangkau anak, dan situs induk di loop bawah
    // membaca induk + anak (token KPI kini hidup di anak).
    ['components/providers/FieldRegistrasiProvider.tsx', [
      'block text-xs font-medium text-text-secondary mb-1.5',
      'block font-bold text-text-primary text-xs',
      'block font-semibold text-text-primary',
    ]],
    ['components/providers/AddModelModal.tsx', [
      'block text-xs font-medium text-text-secondary mb-1.5',
    ]],
    ['components/providers/PricingDrawer.tsx', [
      'block text-xs text-text-secondary mb-1',
    ]],
    ['components/apikeys/CreateAPIKeyDrawer.tsx', [
      'block text-xs font-semibold text-text-primary',
      'block text-label text-text-muted mb-1',
    ]],
    // B-1904 R7 Users tahap 2-3: label drawer Buat+Kelola pindah
    // ke anak (halaman tak lagi memuat label KPI); penjaga negatif
    // + token KPI yang sama atas kedua berkas anak.
    ['components/users/DrawerBuatPengguna.tsx', [
      'block text-xs font-medium text-text-secondary',
      'text-text-secondary text-xs font-medium mb-2',
    ]],
    ['components/users/DrawerDetailPengguna.tsx', [
      'block text-xs font-medium text-text-secondary',
      'text-text-secondary text-xs font-medium mb-2',
    ]],
    // B-1904 R7 tahap 3: label detail pengiriman pindah dari
    // pages/Webhooks.tsx ke DrawerPengiriman; halaman sudah tidak
    // memuat label formulir sama sekali (form ada di baris
    // DrawerFormWebhook tahap 2 di bawah).
    ['components/webhooks/DrawerPengiriman.tsx', [
      'block text-xs font-medium text-text-secondary',
      '"text-xs font-medium text-text-secondary"',
    ]],
    ['components/webhooks/DrawerFormWebhook.tsx', [
      'block text-xs font-medium text-text-secondary',
      '"text-xs font-medium text-text-secondary"',
    ]],
    ['components/routing/CreateRuleDrawer.tsx', [
      'block text-xs font-medium text-text-secondary mb-1',
    ]],
    ['components/routing/EditRuleDrawer.tsx', [
      'block text-xs font-medium text-text-secondary mb-1',
    ]],
    ['components/routing/ComboBuilder.tsx', [
      'block text-xs font-semibold text-text-secondary uppercase mb-1',
    ]],
    ['components/routing/RuleProvidersDrawer.tsx', [
      'text-label text-text-secondary">Bobot',
    ]],
    ['components/budgets/CreateBudgetDrawer.tsx', [
      'block text-xs font-medium text-text-secondary mb-1.5',
    ]],
    ['components/budgets/CreateRateLimitDrawer.tsx', [
      'block text-xs font-medium text-text-secondary mb-1.5',
    ]],
    // Drawer Egress sudah uppercase sejak semula tetapi dengan bobot
    // 600 + tracking 0.09em — disamakan persis ke token KPI (500/wider).
    ['components/egress/CreateEgressDrawer.tsx', ['tracking-[0.09em]']],
    ['components/egress/EditEgressDrawer.tsx', ['tracking-[0.09em]']],
    ['components/egress/CloudProvisionDrawer.tsx', ['tracking-[0.09em]']],
  ];

  for (const [berkas, gayaLama] of berkasDanGayaLama) {
    it(`${berkas}: gaya label lama hilang, token KPI hadir`, () => {
      const isi = baca(berkas) + (berkas === 'components/providers/CreateProviderModal.tsx' ? baca('components/providers/FieldRegistrasiProvider.tsx') : '');
      for (const lama of gayaLama) {
        expect(isi, `${berkas} masih memuat gaya lama: ${lama}`).not.toContain(lama);
      }
      expect(isi).toContain('uppercase tracking-wider text-text-muted');
    });
  }

  it('pages/Users.tsx: gaya label lama tetap hilang (label pindah ke anak)', () => {
    const isi = baca('pages/Users.tsx');
    for (const lama of ['block text-xs font-medium text-text-secondary', 'text-text-secondary text-xs font-medium mb-2']) {
      expect(isi, `pages/Users.tsx memuat gaya lama: ${lama}`).not.toContain(lama);
    }
  });
});

describe('Q-02 — kepala kartu Anggaran lega', () => {
  it('pil periode satu baris (nowrap + shrink-0), judul truncate', () => {
    render(
      <BudgetCard
        budget={buatBudget({})}
        scopeDisplay={scopeDisplay}
        onToggle={noop}
        onReset={noop}
        onDelete={noop}
      />,
    );
    const teksPil = screen.getByText('Setel Ulang Bulanan');
    const pil = teksPil.parentElement as Element;
    expect(tokenKelas(pil)).toContain('whitespace-nowrap');
    expect(tokenKelas(pil)).toContain('shrink-0');
    const judul = screen.getByText('Anggaran Bulanan Uji');
    expect(tokenKelas(judul)).toContain('truncate');
  });
});

describe('Q-03 — nilai non-interaktif tidak lagi berwarna aksen', () => {
  it('BudgetCard: cakupan + aksi tanpa text-accent-text', () => {
    const isi = baca('components/budgets/BudgetCard.tsx');
    expect(isi).not.toContain('text-accent-text font-semibold');
  });

  it('RateLimitCard: nilai TOK/MNT sewarna tetangganya (teks utama)', () => {
    render(
      <RateLimitCard limit={buatLimit({})} scopeDisplay={scopeDisplay} onDelete={noop} />,
    );
    const nilai = screen.getByText('100.000');
    expect(tokenKelas(nilai)).toContain('text-text-primary');
    expect(tokenKelas(nilai)).not.toContain('text-accent-text');
  });

  it('penjaga sumber permukaan Q-03 lain', () => {
    const kasus: Array<[string, string]> = [
      // "Bawaan Server" — nilai Ambang Isolasi (ikon sky-400 di berkas
      // yang sama adalah ikon sah dan TIDAK dijaga).
      ['components/health/CircuitBreakersPanel.tsx', 'text-xs font-bold font-mono text-sky-400'],
      ['components/settings/DomainTab.tsx', 'font-mono text-accent-text font-semibold'],
      ['components/settings/BackupTab.tsx', 'text-[10px] text-accent-text font-mono'],
      ['components/requests/RequestInspectorModal.tsx', 'font-mono font-bold text-accent-text'],
      ['components/requests/RequestInspectorModal.tsx', 'font-mono text-accent-text font-bold'],
      ['components/apikeys/APIKeyCard.tsx', 'text-accent-text font-medium">Semua Model'],
      ['components/requests/RequestTableRow.tsx', 'text-label text-accent-text font-mono'],
      ['components/requests/RequestCardMobile.tsx', 'text-accent-text font-semibold'],
      ['components/cli/CLIToolCard.tsx', 'text-accent-text font-medium">Auto-Failover'],
    ];
    for (const [berkas, pola] of kasus) {
      expect(baca(berkas), `${berkas} masih memuat: ${pola}`).not.toContain(pola);
    }
  });
});

describe('Q-04 — format en-US lolos → formatter terpusat', () => {
  it('RateLimitCard: 100000 tampil "100.000" (id-ID), bukan "100,000"', () => {
    render(
      <RateLimitCard limit={buatLimit({})} scopeDisplay={scopeDisplay} onDelete={noop} />,
    );
    expect(screen.getByText('100.000')).toBeInTheDocument();
    expect(screen.queryByText('100,000')).toBeNull();
  });

  it('ribbon Dasbor: persen galat desimal koma "55,0% galat"', () => {
    const ringkasan = {
      window: '24h',
      total_requests: 20,
      success_requests: 9,
      error_requests: 11,
      error_rate: 55,
      total_tokens: 48,
      prompt_tokens: 30,
      completion_tokens: 18,
      total_cost_usd: '0.01',
      unpriced_requests: 0,
      avg_latency_ms: 120,
      p95_latency_ms: 300,
    } as ObservabilitySummary;
    render(<PerformanceMetricsRibbon summary={ringkasan} />);
    expect(screen.getByText(/55,0% galat/)).toBeInTheDocument();
    expect(screen.queryByText(/55\.0% galat/)).toBeNull();
  });

  it('penjaga sumber: tidak ada lagi toLocaleString() polos / toFixed persen / satuan Inggris', () => {
    const kasus: Array<[string, string]> = [
      ['components/budgets/RateLimitCard.tsx', 'toLocaleString()'],
      ['components/dashboard/LiveRequestsFeed.tsx', 'toLocaleString()'],
      ['components/dashboard/PerformanceMetricsRibbon.tsx', 'toLocaleString()'],
      ['components/dashboard/PerformanceMetricsRibbon.tsx', 'errorRate.toFixed(1)'],
      ['components/dashboard/TrafficChart.tsx', 'toLocaleString()'],
      ['components/requests/RequestCardMobile.tsx', 'toLocaleString()'],
      ['components/requests/RequestTableRow.tsx', 'toLocaleString()'],
      ['pages/Observability.tsx', 'toLocaleString()'],
      ['pages/Observability.tsx', '(item.percentage ?? 0).toFixed(1)'],
      // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke
      // panel Runtime Kesehatan Sistem — penjaga ikut pindah.
      ['components/health/PanelRuntime.tsx', 'toFixed(1)'],
      ['components/dashboard/utils.ts', '${m}m lalu'],
      ['components/dashboard/utils.ts', '${h}j lalu'],
      ['components/dashboard/utils.ts', '${m}m ${s}s'],
      ['components/settings/BackupTab.tsx', 'toFixed(1)} KB'],
      ['components/settings/BackupTab.tsx', 'toFixed(2)} MB'],
    ];
    for (const [berkas, pola] of kasus) {
      expect(baca(berkas), `${berkas} masih memuat: ${pola}`).not.toContain(pola);
    }
    // Ukuran basis data kini diformat dari byte mentah DTO, bukan
    // string pg_size_pretty bawaan server.
    expect(baca('components/settings/BackupTab.tsx')).toContain('database_bytes');
  });
});
