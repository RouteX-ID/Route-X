import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CircuitBreakersPanel } from './CircuitBreakersPanel';
import type { CircuitBreakerStatus, Model, Provider } from '../../types';

// FASE 33 — B-680 (PB20-06, Putaran Bersih #20): turunan terakhir
// keluarga basi per-sumber-data di panel ini. Nama provider pada
// kartu grid diturunkan dari sumber `providers` — sumber terpisah
// dari `breakers` — tetapi cabang grid tidak memakai
// `providersGagal` sama sekali, sementara chip hitungan dan
// konfigurasi efektif di panel yang sama sudah digerbang per
// sumber. Akibatnya saat refetch providers gagal, nama lama
// tampil definitif tanpa penanda. Spec ini mengunci: nama yang
// berasal dari daftar penyedias yang gagal WAJIB berpenanda
// "data terakhir" per kartu (pola B-674 RuleCard); nama yang
// jatuh ke id mentah dari sumber breakers sendiri TIDAK
// berpenanda (id itu bukan data basi).

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'zeta-main',
  display_name: 'ZetaCloud W33',
  kind: 'openai',
  base_url: 'https://example.invalid/v1',
  enabled: true,
} as unknown as Provider;

const MODEL: Model = {
  id: 'model-uuid-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
} as unknown as Model;

const BREAKER_OPEN: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'open',
  failure_count: 9,
  next_probe_at: new Date(Date.now() + 45000).toISOString(),
};

const BREAKER_ASING: CircuitBreakerStatus = {
  provider_id: 'prov-asing-9',
  model: 'gpt-5',
  state: 'open',
  failure_count: 4,
};

const propsDasar = {
  models: [MODEL],
  rules: [],
  isBreakersLoading: false,
  breakersError: null,
  loadBreakers: vi.fn(async () => undefined),
  handleResetBreaker: vi.fn(async () => undefined),
};

describe('CircuitBreakersPanel — nama penyedia grid digerbang providersGagal (B-680)', () => {
  it('providersGagal dengan nama dari daftar lama: nama tetap tampil DENGAN penanda data terakhir per kartu', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_OPEN]}
        providers={[PROVIDER]}
        providersGagal
      />,
    );
    expect(screen.getByText('ZetaCloud W33')).toBeInTheDocument();
    expect(
      screen.getByText(/Nama provider pada kartu ini berasal dari data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
  });

  it('providers segar: nama tampil tanpa penanda (perilaku normal tidak berubah)', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_OPEN]}
        providers={[PROVIDER]}
        providersGagal={false}
      />,
    );
    expect(screen.getByText('ZetaCloud W33')).toBeInTheDocument();
    expect(
      screen.queryByText(/Nama provider pada kartu ini berasal dari data terakhir/),
    ).not.toBeInTheDocument();
  });

  it('providersGagal tetapi provider tak ada di daftar: yang tampil id dari sumber breakers sendiri — tanpa penanda nama basi', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_ASING]}
        providers={[]}
        providersGagal
      />,
    );
    expect(screen.getByText('prov-asing-9')).toBeInTheDocument();
    expect(
      screen.queryByText(/Nama provider pada kartu ini berasal dari data terakhir/),
    ).not.toBeInTheDocument();
  });
});
