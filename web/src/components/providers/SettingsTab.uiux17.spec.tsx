import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsTab } from './SettingsTab';
import type { SettingsTabProps } from './SettingsTab';
import type { Provider, EgressPool } from '../../types';

// B-987 (Putaran Bersih UI/UX #17, L3-K04): ubin preset jalur
// egress (div role="button", bukan <button>) tanpa penjaga
// pending — termasuk jalur keyboard Enter/Spasi (pola B-879).
// Kelas ini lolos sapuan tombol #16 karena pemicunya bukan
// <Button>/<button>. Spec ini mengunci penjaga pending yang
// menutup jalur klik DAN keyboard: selama pemilihan preset
// berjalan seluruh ubin ber-aria-disabled dan aktivasi apa pun
// tidak memanggil handler kedua; sesudah selesai ubin aktif
// kembali. Keadaan visual ubin tidak berubah selama pending.

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'provider-uji',
  display_name: 'Provider Uji',
  kind: 'openai',
  base_url: 'https://api.example.com',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 5000,
  max_retries: 3,
  consecutive_failures: 0,
  egress_pool_id: 'pool-1',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const POOLS: EgressPool[] = [
  {
    id: 'pool-1',
    name: 'Pool Jakarta',
    description: '',
    kind: 'proxy',
    enabled: true,
    weight: 1,
    created_at: new Date().toISOString(),
  },
  {
    id: 'pool-2',
    name: 'Pool Singapura',
    description: '',
    kind: 'proxy',
    enabled: true,
    weight: 1,
    created_at: new Date().toISOString(),
  },
];

const mockSelect = vi.fn(async (_poolId: string | null, _poolName: string) => {});

const propsDasar = (tambahan: Record<string, unknown> = {}): SettingsTabProps => ({
  selectedProvider: PROVIDER,
  isManualProvider: false,
  egressPools: POOLS,
  poolsTerkunci: false,
  handleSelectProxyPreset: mockSelect,
  handleDeleteProvider: vi.fn(async () => {}),
  loadData: vi.fn(async () => {}),
  handleOpenDrawer: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  api: {
    providers: { update: vi.fn(async () => ({})) },
  } as unknown as SettingsTabProps['api'],
  ...tambahan,
});

describe('SettingsTab — penjaga pending ubin preset jalur egress (B-987)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('klik: ubin aktif saat bebas, ber-aria-disabled dan diam saat preset sedang dipilih', () => {
    const { rerender } = render(<SettingsTab {...propsDasar({ selectingProxyPresetId: null })} />);

    const ubinDirect = screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ });
    expect(ubinDirect).not.toHaveAttribute('aria-disabled');
    fireEvent.click(ubinDirect);
    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(mockSelect).toHaveBeenCalledWith(null, 'Langsung (Tanpa Proksi)');

    // Induk (Providers) menandai preset sedang dipilih.
    rerender(<SettingsTab {...propsDasar({ selectingProxyPresetId: 'direct' })} />);
    expect(ubinDirect).toHaveAttribute('aria-disabled', 'true');
    const ubinPool = screen.getByRole('button', { name: /Pool Singapura/ });
    expect(ubinPool).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(ubinDirect);
    fireEvent.click(ubinPool);
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it('keyboard: Enter/Spasi pada ubin saat preset sedang dipilih tidak memanggil handler', () => {
    const { rerender } = render(<SettingsTab {...propsDasar({ selectingProxyPresetId: null })} />);

    const ubinPool = screen.getByRole('button', { name: /Pool Singapura/ });
    fireEvent.keyDown(ubinPool, { key: 'Enter' });
    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(mockSelect).toHaveBeenCalledWith('pool-2', 'Pool Singapura');

    rerender(<SettingsTab {...propsDasar({ selectingProxyPresetId: 'pool-2' })} />);
    fireEvent.keyDown(ubinPool, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ }), { key: ' ' });
    expect(mockSelect).toHaveBeenCalledTimes(1);
  });

  it('kontrol: tanpa preset pending, Enter dan Spasi tetap memanggil handler sekali', () => {
    render(<SettingsTab {...propsDasar({ selectingProxyPresetId: null })} />);

    fireEvent.keyDown(screen.getByRole('button', { name: /Pool Singapura/ }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ }), { key: ' ' });
    expect(mockSelect).toHaveBeenCalledTimes(2);
  });
});
