import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CircuitBreakersPanel } from '../components/routing/CircuitBreakersPanel';
import type { CircuitBreakerStatus, Model, Provider, RoutingRule } from '../types';
import { kamusId } from './bahasa/kamus-id';

// Putaran Bersih UI/UX #27 — B-1237: kata Inggris "rule" pada tiga
// kalimat tampil CircuitBreakersPanel diganti padanan Indonesia
// "aturan":
//   1. 'Belum terukur (daftar rule/model gagal dimuat)'
//      → 'Belum terukur (daftar aturan/model gagal dimuat)'
//   2. 'dari rule "…"' → 'dari aturan "…"'
//      (nilai data konf.rule.name TIDAK diubah — hanya kata bingkai)
//   3. '+… rule lain juga mencakup' → '+… aturan lain juga mencakup'
// Spec pengunci ditulis MERAH-DULU: asersi positif kalimat baru +
// asersi NEGATIF EKSPLISIT ketiadaan teks lama, di render komponen
// asli dan (untuk frasa tampil persisnya) di sumber.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Main',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 1,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 3,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const MODEL: Model = {
  id: 'model-uuid-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
} as unknown as Model;

function rule(partial: Partial<RoutingRule>): RoutingRule {
  return {
    id: 'rule-x',
    name: 'Rule',
    priority: 10,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 200,
    failure_threshold: 5,
    open_duration_ms: 60000,
    half_open_probes: 2,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...partial,
  } as unknown as RoutingRule;
}

const BREAKER_OPEN: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'open',
  failure_count: 7,
  next_probe_at: new Date(Date.now() + 45000).toISOString(),
};

const propsDasar = {
  providers: [PROVIDER],
  models: [MODEL],
  isBreakersLoading: false,
  breakersError: null,
  loadBreakers: vi.fn(async () => undefined),
  handleResetBreaker: vi.fn(async () => undefined),
};

describe('B-1237: sumber CircuitBreakersPanel memakai "aturan" pada kalimat tampil', () => {
  it('frasa tampil lama hilang dan frasa tampil baru hadir persis', () => {
    const src = baca('components/routing/CircuitBreakersPanel.tsx');
    // Negatif: frasa tampil lama (bentuk persis di sumber).
    expect(src).not.toContain('Belum terukur (daftar rule/model gagal dimuat)');
    expect(src).not.toContain('dari rule &quot;');
    expect(src).not.toContain('rule lain juga mencakup');
    // Positif: frasa tampil baru.
    expect(src).toContain('perutean.belumTerukurAturanModel'); expect(kamusId['perutean.belumTerukurAturanModel']).toContain('Belum terukur (daftar aturan/model gagal dimuat)');
    expect(src).toContain('perutean.dariAturan'); expect(kamusId['perutean.dariAturan']).toContain('dari aturan "');
    expect(src).toContain('perutean.aturanLainMencakupSatu'); expect(kamusId['perutean.aturanLainMencakupSatu']).toContain('aturan lain juga mencakup'); expect(kamusId['perutean.aturanLainMencakupLain']).toContain('aturan lain juga mencakup');
  });
});

describe('B-1237: render panel sirkuit memakai "aturan"', () => {
  it('daftar gagal dimuat → "Belum terukur (daftar aturan/model gagal dimuat)"', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_OPEN]}
        rules={[]}
        rulesGagal={true}
      />,
    );
    expect(
      screen.getByText('Belum terukur (daftar aturan/model gagal dimuat)'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/daftar rule\/model/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('daftar rule/model');
  });

  it('atribusi aturan → "dari aturan" dengan nama aturan dari data utuh', () => {
    const r = rule({ name: 'Utama', failure_threshold: 9 });
    render(<CircuitBreakersPanel {...propsDasar} breakers={[BREAKER_OPEN]} rules={[r]} />);
    expect(screen.getByText(/dari aturan "Utama"/)).toBeInTheDocument();
    expect(screen.queryByText(/dari rule "/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('dari rule "');
  });

  it('agregat → "+… aturan lain juga mencakup", bukan "rule lain"', () => {
    const utama = rule({ id: 'r-utama', name: 'Utama', priority: 50, failure_threshold: 9 });
    const lain = rule({ id: 'r-lain', name: 'Cadangan', priority: 10 });
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[BREAKER_OPEN]} rules={[utama, lain]} />,
    );
    // FE-05 (issue #49): pemenang atribusi kini "Cadangan"
    // (priority 10, terkecil) sesuai semantik FirstMatch backend;
    // asersi bahasa B-1237 di bawah tidak berubah.
    expect(screen.getByText(/dari aturan "Cadangan"/)).toBeInTheDocument();
    expect(screen.getByText(/\+1 aturan lain juga mencakup/)).toBeInTheDocument();
    expect(screen.queryByText(/rule lain juga mencakup/)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('rule lain juga mencakup');
    expect(document.body.textContent).not.toContain('dari rule "');
  });
});
