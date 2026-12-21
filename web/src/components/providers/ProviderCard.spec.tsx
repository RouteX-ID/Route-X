import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  // Refaktor UI/UX Des 2026: "Kelola & Akun" primer per kartu menjadi
  // "Kelola" SEKUNDER — satu aksi primer per halaman ("Tambah
  // Penyedia"). Maksud B-819 tetap: ikon mewarisi warna teks tombol
  // (tanpa text-black / warna paksa).
  it('B-819 + Refaktor: tombol Kelola sekunder, ikon panah mewarisi warna teks tombol (tanpa text-black)', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const tombol = screen.getByRole('button', { name: /Kelola model dan akun penyedia/ });
    expect(tombol).toHaveTextContent('Kelola');
    expect(tombol).not.toHaveTextContent('Kelola & Akun');
    expect(tombol.className).toContain('bg-bg-surface-1');
    expect(tombol.className).not.toContain('bg-accent');
    const svg = tombol.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute('class') ?? '').not.toContain('text-black');
  });

  // Refaktor UI/UX Des 2026: hitungan model teks polos — jujur saat
  // belum terukur ("— model"), angka nyata saat terukur.
  it('hitungan model: "—" saat belum terukur, angka saat terukur', () => {
    const { rerender } = render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        jumlahModel={null}
        isCustom={false}
        {...handlers}
      />
    );
    expect(screen.getByText('— model')).toBeInTheDocument();
    rerender(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        jumlahModel={7}
        isCustom={false}
        {...handlers}
      />
    );
    expect(screen.getByText('7 model')).toBeInTheDocument();
    expect(screen.queryByText('— model')).toBeNull();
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
    expect(saklar.className).toContain('sm:pointer-fine:before:hidden');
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
    expect(tombol.className).toContain('sm:pointer-fine:min-h-[32px]');
  });
});

describe('ProviderCard — tombol salin URL dasar 44px di ponsel (B-1835+B-1855, triase VL PR #70-72)', () => {
  it('tombol salin URL dasar berlantai 44px di ponsel, 32px di desktop, tanpa mengubah ukuran visual', () => {
    render(
      <ProviderCard
        provider={buatProvider({})}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        {...handlers}
      />
    );
    const tombol = screen.getByRole('button', { name: 'Salin URL Dasar penyedia OpenAI Production' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-[32px]');
    expect(kelas).toContain('sm:pointer-fine:min-w-[32px]');
    // Ukuran visual tidak berubah: ikon tetap w-3.5 h-3.5, padding p-1.5.
    expect(kelas).toContain('p-1.5');
    expect(tombol.querySelector('svg')?.getAttribute('class') ?? '').toContain('w-3.5 h-3.5');
  });
});

// Disposisi Neon ronde 2 PR #81: uji jsdom di atas TIDAK bisa mengunci
// temuan ini — string className runtime kebetulan utuh saat
// isToggling false, sementara pemindai statis Tailwind membaca sumber
// dan gagal membangkitkan `.sm\:before\:hidden`. Kunci di sumbernya
// (pola sensus B-1649): token harus utuh, tidak menempel `${`.
const SUMBER_PROVIDER_CARD = readFileSync(resolve(process.cwd(), 'src/components/providers/ProviderCard.tsx'), 'utf-8');
// Audit UI/UX Des 2026: perluasan area sentuh dipindah ke komponen
// bersama Toggle (berlaku untuk SEMUA sakelar) — token dikunci di sana.
const SUMBER_TOGGLE = readFileSync(resolve(process.cwd(), 'src/components/common/Toggle.tsx'), 'utf-8');

describe('ProviderCard — token sm:pointer-fine:before:hidden sakelar utuh di sumber (disposisi Neon ronde 2 PR #81)', () => {
  it('sakelar memakai cn() dengan token statis sm:pointer-fine:before:hidden, bukan interpolasi menempel ${', () => {
    expect(SUMBER_TOGGLE).toContain(
      "before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 sm:pointer-fine:before:hidden"
    );
    // Bentuk menempel ditulis terbelah agar spec ini sendiri tidak
    // mengandungnya saat disapu.
    const menempel = 'sm:pointer-fine:before:hidden' + '${';
    expect(SUMBER_PROVIDER_CARD).not.toContain(menempel);
    expect(SUMBER_TOGGLE).not.toContain(menempel);
  });

  it('sakelar tetap membawa cursor-wait saat isToggling', () => {
    render(
      <ProviderCard
        provider={buatProvider({ enabled: true })}
        poolSummary={{ credentials: [], oauthSessions: [] }}
        isCustom={false}
        isToggling
        {...handlers}
      />
    );
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan penyedia OpenAI Production' });
    expect(saklar.className).toContain('sm:pointer-fine:before:hidden');
    expect(saklar.className).toContain('cursor-wait');
  });
});
