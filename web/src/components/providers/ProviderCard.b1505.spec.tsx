import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProviderCard } from './ProviderCard';
import type { Provider } from '../../types';

// Pengunci regresi (Putaran Bersih #41, diperbarui B-1841): gerbang
// kejujuran latensi B-651 dulu menahan 0 karena backend menulis
// LatencyMS: &0 saat probe gagal menyiapkan adapter. Sejak B-1841
// backend menulis LatencyMS: nil untuk probe yang tidak pernah
// berjalan, jadi 0 adalah latensi TERUKUR dan wajib tampil "0ms";
// hanya null (belum terukur) yang tidak tampil.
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

describe('B-1505 ProviderCard × latensi 0 terukur (B-1841: 0 kini berarti terukur, bukan belum terukur)', () => {
  it('KONTROL: latensi terukur 250 tampil', () => {
    render(
      <ProviderCard
        provider={buatProvider({ last_health_status: 'healthy', last_latency_ms: 250 })}
        isCustom={false}
        {...handlers}
      />,
    );
    // Audit UI/UX Des 2026: satuan berspasi ("250 ms") seperti seluruh UI.
    expect(screen.getAllByText('250 ms').length).toBeGreaterThanOrEqual(1);
  });

  it('latensi 0 terukur tampil sebagai "0 ms" (B-1841: 0 bukan lagi penanda belum terukur)', () => {
    render(
      <ProviderCard
        provider={buatProvider({ last_health_status: 'healthy', last_latency_ms: 0 })}
        isCustom={false}
        {...handlers}
      />,
    );
    expect(screen.getByText('0 ms')).toBeInTheDocument();
  });

  it('tanpa latensi (null) → tidak ada angka ms', () => {
    render(
      <ProviderCard
        provider={buatProvider({ last_health_status: 'healthy', last_latency_ms: null })}
        isCustom={false}
        {...handlers}
      />,
    );
    expect(screen.queryByText(/\d+ms/)).toBeNull();
  });
});
