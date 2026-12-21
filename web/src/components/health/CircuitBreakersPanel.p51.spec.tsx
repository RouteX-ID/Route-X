import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CircuitBreakersPanel } from './CircuitBreakersPanel';
import type { CircuitBreakerStatus, Model, Provider, RoutingRule } from '../../types';

// Putaran Bersih #51 — dua kandidat tampilan panel breaker:
//   K-1: API admin mengirim state persis "half_open" (garis bawah,
//   gateway.State), dibuktikan live. Tipe web lama mendeklarasikan
//   'half-open' dan panel memeriksa string itu, sehingga breaker yang
//   sedang half-open jatuh ke lencana "Normal" (sukses) — kebohongan
//   status pada detik ia sedang diuji-coba. Spec ini memakai nilai
//   PERSIS kiriman API.
//   K-3: ringkasan ambang lama "5x Gagal" menyiratkan hitungan kegagalan,
//   padahal mekanik nyata (terbukti live) adalah rasio >= 50% dengan
//   sampel minimum sebesar failure_threshold dalam jendela 60 detik:
//   3 gagal dari 5 sampel sudah membuka; 5 gagal tersebar di 20 sampel
//   tidak. Teks kini menyebut rasio + sampel minimum.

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

const propsDasar = {
  providers: [PROVIDER],
  models: [MODEL],
  isBreakersLoading: false,
  breakersError: null,
  loadBreakers: vi.fn(async () => undefined),
  handleResetBreaker: vi.fn(async () => undefined),
};

// Nilai state PERSIS seperti yang dikirim API admin (state mentah Redis).
const BREAKER_HALF_OPEN: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'half_open',
  failure_count: 5,
  next_probe_at: new Date(Date.now() - 1000).toISOString(),
};

describe('CircuitBreakersPanel — Putaran #51', () => {
  it('K-1: breaker half_open (kiriman API) tampil "Uji Coba", bukan "Normal"', () => {
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[BREAKER_HALF_OPEN]} rules={[]} />,
    );
    expect(screen.getByText('Uji Coba')).toBeInTheDocument();
    expect(screen.queryByText('Normal')).not.toBeInTheDocument();
    expect(screen.queryByText('Terisolasi')).not.toBeInTheDocument();
  });

  it('K-3: ringkasan ambang menyebut rasio dan sampel minimum, bukan hitungan gagal', () => {
    const r = rule({ name: 'Global', failure_threshold: 5 });
    render(<CircuitBreakersPanel {...propsDasar} breakers={[]} rules={[r]} />);
    expect(screen.getByText('50% gagal (≥5 sampel)')).toBeInTheDocument();
    expect(screen.queryByText('5x Gagal')).not.toBeInTheDocument();
  });
});
