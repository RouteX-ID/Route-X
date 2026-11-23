import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CircuitBreakersPanel } from './CircuitBreakersPanel';
import type { CircuitBreakerStatus, Model, Provider } from '../../types';

// FASE 32 — B-673 (PB19-06, Putaran Bersih #19): sub-permukaan
// turunan yang luput dari payung B-668. Panel ini memuat lewat
// loader TERPISAH (breakers) di halaman RoutingRules; penanda
// B-668 halaman hanya dikunci rulesError, jadi saat refetch
// breakers gagal kartu abnormal lama tampil definitif — lencana
// "Terisolasi", hitungan kegagalan lama — dan tombol
// Reset tetap aktif di atas keadaan basi. Spec ini mengunci
// standar per SUMBER DATA: penanda "data terakhir" dikunci
// breakersError panel ini sendiri + tombol Reset digerbang
// selama sumbernya basi.

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Main',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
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

const BREAKER_CLOSED: CircuitBreakerStatus = {
  provider_id: 'prov-1',
  model: 'gpt-5',
  state: 'closed',
  failure_count: 0,
};

const propsDasar = {
  providers: [PROVIDER],
  models: [MODEL],
  rules: [],
  isBreakersLoading: false,
  loadBreakers: vi.fn(async () => undefined),
  handleResetBreaker: vi.fn(async () => undefined),
};

describe('CircuitBreakersPanel — penanda per sumber data breakers (B-673)', () => {
  it('refetch breakers gagal: kartu abnormal lama tampil DENGAN penanda data terakhir dan Reset digerbang', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_OPEN]}
        breakersError="status breaker 502"
      />,
    );
    expect(screen.getByText('Terisolasi')).toBeInTheDocument();
    expect(screen.getByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Pulihkan sirkuit untuk provider/ }),
    ).toBeDisabled();
  });

  it('refetch breakers gagal atas daftar closed: panel tetap netral, tanpa klaim sehat (jaga regresi B-312/B-555)', () => {
    render(
      <CircuitBreakersPanel
        {...propsDasar}
        breakers={[BREAKER_CLOSED]}
        breakersError="status breaker 502"
      />,
    );
    expect(screen.getByText(/Status sirkuit tidak tersedia/)).toBeInTheDocument();
    expect(screen.queryByText(/Seluruh Sirkuit Provider Normal/)).not.toBeInTheDocument();
  });

  it('tanpa galat: tak ada penanda dan Reset aktif (perilaku segar tidak berubah)', () => {
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[BREAKER_OPEN]} breakersError={null} />,
    );
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Pulihkan sirkuit untuk provider/ }),
    ).not.toBeDisabled();
  });

  it('galat tanpa data lama (daftar kosong): panel netral, tanpa penanda data terakhir', () => {
    render(
      <CircuitBreakersPanel {...propsDasar} breakers={[]} breakersError="status breaker 502" />,
    );
    expect(screen.getByText(/Status sirkuit tidak tersedia/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });
});
