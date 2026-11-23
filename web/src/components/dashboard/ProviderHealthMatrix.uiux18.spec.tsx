import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ProviderHealthMatrix } from './ProviderHealthMatrix';
import type { Provider } from '../../types';

// B-1029 (Putaran Bersih UI/UX #18, Lane 4 K-06): fallback
// getProtocolBadge untuk jenis provider tak dikenal memakai kata
// umum Indonesia 'Protokol' (kanon basis kode: 'Protokol: ...' di
// deskripsi egress), bukan 'Protocol' Inggris. Kasus nama merek
// yang dikenal tidak berubah. Ditulis MERAH-DULU atas basis.

const providerTakDikenal: Provider = {
  id: 'p-1',
  name: 'Penyedia Kustom',
  display_name: 'Penyedia Kustom',
  kind: 'customproto',
  base_url: 'https://example.com/v1',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 1,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('ProviderHealthMatrix — fallback protokol (B-1029)', () => {
  it('jenis tak dikenal tampil sebagai "<KIND> Protokol", bukan "Protocol"', () => {
    const { container } = render(
      <ProviderHealthMatrix providers={[providerTakDikenal]} onNavigate={vi.fn()} providersTerukur />
    );
    expect(container.textContent).toContain('CUSTOMPROTO Protokol');
    expect(container.textContent).not.toContain('CUSTOMPROTO Protocol');
  });

  it('jenis yang dikenal tetap nama mereknya (bukan kandidat)', () => {
    const { container } = render(
      <ProviderHealthMatrix
        providers={[{ ...providerTakDikenal, kind: 'openai' }]}
        onNavigate={vi.fn()}
        providersTerukur
      />
    );
    expect(container.textContent).toContain('OpenAI REST');
  });
});
