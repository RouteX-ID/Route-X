import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ProviderCard } from './ProviderCard';
import type { Provider } from '../../types';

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

describe('ProviderCard (audit3 B-075 & B-007)', () => {
  it('gagalMuat menampilkan penanda gagal-muat, BUKAN klaim belum ada kredensial', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [], gagalMuat: true }}
        isCustom={false}
        {...handlers}
      />
    );
    expect(screen.getByText('Ringkasan kredensial gagal dimuat')).toBeInTheDocument();
    expect(screen.queryByText('Belum ada kredensial')).toBeNull();
    expect(screen.queryByText(/Kredensial Aktif/)).toBeNull();
  });

  it('ringkasan kosong yang BENAR-BENAR terbaca tetap menampilkan Belum ada kredensial', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    expect(screen.getByText('Belum ada kredensial')).toBeInTheDocument();
    expect(screen.queryByText('Ringkasan kredensial gagal dimuat')).toBeNull();
  });

  // B-819: ikon pada tombol primer tidak boleh membawa text-black —
  // kelas itu mengalahkan pewarisan text-white tombol dan ikon tampil
  // hitam di atas biru (terbukti dari render untuk tiga titik saudara;
  // titik kartu ini dikunci dari pola kode yang identik).
  it('B-819: ikon panah tombol Kelola & Akun mewarisi text-white tombol primer (tanpa text-black)', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const tombol = screen.getByRole('button', { name: /Kelola model dan akun penyedia/ });
    expect(tombol.className).toContain('text-white');
    const svg = tombol.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('class') ?? '').not.toContain('text-black');
  });

  it('nama penyedia memakai <h3>, bukan <h4> (heading-order)', () => {
    const { container } = render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const judul = screen.getByRole('heading', { name: 'OpenAI Production' });
    expect(judul.tagName).toBe('H3');
    expect(container.querySelector('h4')).toBeNull();
  });
});

describe('ProviderCard — saklar enable/disable provider (B-086)', () => {
  it('provider aktif: saklar tercentang dan klik memanggil onToggle dengan provider itu', async () => {
    const onToggle = vi.fn();
    render(
      <ProviderCard
        provider={buatProvider({ enabled: true })}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
        onToggle={onToggle}
      />
    );
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan penyedia OpenAI Production' });
    expect(saklar).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(saklar);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle.mock.calls[0][0]).toMatchObject({ id: 'prov-1', enabled: true });
  });

  it('provider nonaktif: saklar tidak tercentang dengan label Aktifkan', () => {
    render(
      <ProviderCard
        provider={buatProvider({ enabled: false })}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const saklar = screen.getByRole('switch', { name: 'Aktifkan penyedia OpenAI Production' });
    expect(saklar).toHaveAttribute('aria-checked', 'false');
  });

  it('saklar nonaktif selama toggle berjalan (isToggling)', () => {
    render(
      <ProviderCard
        provider={buatProvider({ enabled: true })}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        isToggling
        {...handlers}
      />
    );
    expect(screen.getByRole('switch')).toBeDisabled();
  });

  // B-377: entri ringkasan yang belum tiba (query halaman induk
  // masih berjalan) menampilkan keadaan memuat — bukan klaim
  // "Belum ada kredensial" dan bukan penanda gagal-muat.
  it('memuat menampilkan keadaan memuat ringkasan, BUKAN klaim kosong/gagal', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [], memuat: true }}
        isCustom={false}
        {...handlers}
      />
    );
    expect(screen.getByText('Memuat ringkasan kredensial…')).toBeInTheDocument();
    expect(screen.queryByText('Belum ada kredensial')).toBeNull();
    expect(screen.queryByText('Ringkasan kredensial gagal dimuat')).toBeNull();
  });

  // Disposisi Neon ronde 1 PR #81 (temuan 2 + UI 1): area sentuh 44px
  // ponsel HARUS hidup pada tombol sakelarnya sendiri — pembungkus
  // <span> pasif sebelumnya hanya menambah ruang layout kosong
  // (elementFromPoint jatuh ke <span>, bukan tombol).
  it('saklar membawa perluasan hit-area 44px ponsel pada tombolnya sendiri, tanpa wrapper <span> pasif', () => {
    render(
      <ProviderCard
        provider={buatProvider({ enabled: true })}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan penyedia OpenAI Production' });
    expect(saklar.className).toContain("before:-inset-y-2");
    expect(saklar.className).toContain('sm:before:hidden');
    expect(saklar.parentElement?.tagName).toBe('DIV');
  });
});

describe('ProviderCard — tombol Tambah Kunci selaras 44px ponsel (disposisi Neon ronde 1 PR #81, UI 3)', () => {
  it('tombol "+ Tambah Kunci" berlantai 44px di ponsel, 32px di desktop', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const tombol = screen.getByRole('button', { name: 'Tambah kunci API untuk OpenAI Production' });
    expect(tombol.className).toContain('min-h-[44px]');
    expect(tombol.className).toContain('sm:min-h-[32px]');
  });
});
