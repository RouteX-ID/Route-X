import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProviderCard } from './ProviderCard';
import type { Provider } from '../../types';

// Pengunci regresi (Putaran Bersih #41): gerbang kejujuran latensi B-651 (lihat EgressPoolCard:
// "angka latensi hanya tampil bila sungguh terukur — gerbang yang
// sama dengan ProviderCard (last_latency_ms != null && > 0)").
// Baris meta ProviderCard mematuhi gerbang itu, tetapi StatusDot di
// kartu yang sama menerima latencyMs TANPA gerbang dan merender
// "0ms" untuk latensi 0 (penanda belum terukur) seolah terukur.
const buatProvider = (overrides: Partial<Provider>): Provider => ({
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Production',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...overrides,
});

const handlers = {
  onOpenDrawer: vi.fn(),
  onProbe: vi.fn(),
  onQuickAddAccount: vi.fn(),
  onCopyBaseUrl: vi.fn(),
  onToggle: vi.fn(),
};

describe('B-1505 ProviderCard × latensi 0 (belum terukur)', () => {
  it('KONTROL: latensi terukur 250 tampil', () => {
    render(
      <ProviderCard
        provider={buatProvider({ last_health_status: 'healthy', last_latency_ms: 250 })}
        isCustom={false}
        {...handlers}
      />,
    );
    expect(screen.getAllByText('250ms').length).toBeGreaterThanOrEqual(1);
  });

  it('latensi 0 tidak tampil sebagai "0ms" terukur', () => {
    render(
      <ProviderCard
        provider={buatProvider({ last_health_status: 'healthy', last_latency_ms: 0 })}
        isCustom={false}
        {...handlers}
      />,
    );
    expect(screen.queryByText('0ms')).toBeNull();
  });
});
