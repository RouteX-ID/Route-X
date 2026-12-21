import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProviderHealthMatrix } from './ProviderHealthMatrix';
import type { Provider } from '../../types';

// B-375: matriks kesehatan provider ikut gerbang kejujuran hero
// (B-346). Daftar kosong yang BELUM pernah terukur — muatan
// pertama yang masih berjalan atau gagal total — tidak boleh
// diklaim definitif "belum ada provider" dan tidak boleh
// menawarkan CTA menambahkan provider.
describe('ProviderHealthMatrix (B-375 gerbang muat)', () => {
  it('belum terukur + sedang memuat: teks memuat netral, tanpa klaim dan CTA', () => {
    render(<ProviderHealthMatrix providers={[]} onNavigate={vi.fn()} memuat />);
    expect(screen.getByText('Memuat status penyedia…')).toBeInTheDocument();
    expect(screen.queryByText('Belum ada penyedia upstream yang terdaftar.')).toBeNull();
    expect(screen.queryByText('Tambahkan penyedia sekarang')).toBeNull();
  });

  it('belum terukur + tidak memuat: status tidak diketahui, tanpa klaim dan CTA', () => {
    render(<ProviderHealthMatrix providers={[]} onNavigate={vi.fn()} />);
    expect(screen.getByText('Status penyedia tidak diketahui.')).toBeInTheDocument();
    expect(screen.queryByText('Belum ada penyedia upstream yang terdaftar.')).toBeNull();
    expect(screen.queryByText('Tambahkan penyedia sekarang')).toBeNull();
  });

  it('sudah terukur kosong: klaim definitif dan CTA tetap tampil', () => {
    render(<ProviderHealthMatrix providers={[]} onNavigate={vi.fn()} providersTerukur />);
    expect(screen.getByText('Belum ada penyedia upstream yang terdaftar.')).toBeInTheDocument();
    expect(screen.getByText('Tambahkan penyedia sekarang')).toBeInTheDocument();
  });

  it('FE-14: penyedia aktif belum teruji berlabel "Belum Diuji", penyedia nonaktif "Nonaktif"', () => {
    const PENYEDIA: Provider[] = [
      {
        id: 'p-1', name: 'openai-utama', display_name: 'OpenAI Utama', kind: 'openai',
        base_url: 'https://api.openai.com', enabled: true, priority: 1, weight: 100,
        timeout_ms: 30000, max_retries: 3, consecutive_failures: 0,
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'p-2', name: 'anthropic-cadangan', display_name: 'Anthropic Cadangan', kind: 'anthropic',
        base_url: 'https://api.anthropic.com', enabled: false, priority: 2, weight: 50,
        timeout_ms: 30000, max_retries: 3, consecutive_failures: 0, last_health_status: 'healthy',
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
      },
    ];
    render(<ProviderHealthMatrix providers={PENYEDIA} onNavigate={vi.fn()} providersTerukur />);
    expect(screen.getByText('Belum Diuji')).toBeInTheDocument();
    expect(screen.getByText('Nonaktif')).toBeInTheDocument();
    // B-955: nilai API mentah tidak tampil apa adanya.
    expect(screen.queryByText('unknown')).toBeNull();
  });
});

// Refaktor UI/UX Des 2026: singkatan samar "P50 · W50" diganti label
// terbaca dari kamus, dan latensi TETAP disembunyikan untuk penyedia
// yang probe terakhirnya gagal (kejujuran: waktu-sampai-gagal bukan
// latensi layanan).
describe('ProviderHealthMatrix — label meta terbaca + kejujuran latensi', () => {
  const dasar: Provider = {
    id: 'p-9', name: 'gemini-lab', display_name: 'Gemini Lab', kind: 'openai',
    base_url: 'https://example.com/v1', enabled: true, priority: 50, weight: 50,
    timeout_ms: 15000, max_retries: 1, consecutive_failures: 0,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  };

  it('meta berbunyi "Prioritas 50 · Bobot 50 · Batas waktu 15 dtk", bukan "P50 · W50"', () => {
    const { container } = render(
      <ProviderHealthMatrix providers={[{ ...dasar, last_health_status: 'healthy', last_latency_ms: 25 }]} onNavigate={vi.fn()} providersTerukur />,
    );
    expect(container.textContent).toContain('Prioritas 50 · Bobot 50 · Batas waktu 15 dtk');
    expect(container.textContent).not.toContain('P50');
    expect(container.textContent).not.toContain('W50');
    expect(screen.getByText(/· 25 ms/)).toBeInTheDocument();
  });

  it('penyedia terganggu (probe gagal) tidak menampilkan latensi walau last_latency_ms terisi', () => {
    render(
      <ProviderHealthMatrix providers={[{ ...dasar, last_health_status: 'unhealthy', last_latency_ms: 0 }]} onNavigate={vi.fn()} providersTerukur />,
    );
    expect(screen.getByText('Terganggu')).toBeInTheDocument();
    expect(screen.queryByText(/· 0 ms/)).toBeNull();
  });
});
