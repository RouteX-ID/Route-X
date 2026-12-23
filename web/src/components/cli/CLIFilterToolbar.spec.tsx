// Audit tahap 3: lantai desktop 34px hanya pointer-fine (selaras pengunci B-1834).
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CLIFilterToolbar } from './CLIFilterToolbar';

const renderToolbar = (mainTab: 'installed' | 'all') =>
  render(
    <CLIFilterToolbar
      mainTab={mainTab}
      setMainTab={vi.fn()}
      searchQuery=""
      setSearchQuery={vi.fn()}
      selectedCategory="all"
      setSelectedCategory={vi.fn()}
      categories={['all']}
    />,
  );

// Tahap 4 (menggantikan B-851): tab terpilih memakai segmen netral, bukan
// aksen penuh, dan hitungan perkakas hanya ada di strip KPI.
describe('CLIFilterToolbar — tab segmen netral tanpa hitungan', () => {
  it.each(['installed', 'all'] as const)('tab %s terpilih: surface-3 + teks primer, tanpa aksen', (aktif) => {
    renderToolbar(aktif);
    const [terpasang, katalog] = screen.getAllByRole('button').slice(0, 2);
    const terpilih = aktif === 'installed' ? terpasang : katalog;
    const lain = aktif === 'installed' ? katalog : terpasang;
    expect(terpilih).toHaveAttribute('aria-pressed', 'true');
    expect(terpilih.className).toContain('bg-bg-surface-3 text-text-primary');
    expect(terpilih.className).not.toContain('bg-accent');
    expect(lain).toHaveAttribute('aria-pressed', 'false');
    expect(terpasang.textContent).toBe('CLI Terpasang');
    expect(katalog.textContent).toBe('Katalog Lengkap');
  });
});

// B-906 (Putaran Bersih UI/UX #11): kolom cari toolbar ini
// sebelumnya berlabel HANYA placeholder — tanpa nama aksesibel.
// Pola kolom cari yang sudah hidup (RequestFilterBar, ModelsTab):
// aria-label deskriptif pada kontrolnya.
describe('CLIFilterToolbar — nama aksesibel kolom cari (B-906)', () => {
  it('kolom cari bernama "Cari alat CLI"', () => {
    renderToolbar('installed');
    expect(
      screen.getByRole('textbox', { name: 'Cari alat CLI' }),
    ).toBeInTheDocument();
  });
});

// B-1704: tab utama berlantai sentuh 44px; lantai desktop 30px hanya
// untuk pointer halus (tahap 4).
describe('CLIFilterToolbar — tab utama 44px di ponsel (B-1704)', () => {
  const kelasTab = (nama: RegExp) => {
    renderToolbar('installed');
    return screen.getByRole('button', { name: nama }).className.split(/\s+/);
  };

  it.each([/CLI Terpasang/, /Katalog Lengkap/])(
    'tab "%s" punya lantai 44px di ponsel, 30px di desktop pointer halus',
    (nama) => {
      const kelas = kelasTab(nama);
      // Lantai 44px di ponsel (tanpa prefiks sm:).
      expect(kelas).toContain('min-h-[44px]');
      expect(kelas).toContain('sm:pointer-fine:min-h-[30px]');
      expect(kelas).not.toContain('sm:min-h-0');
      // Tidak ada lagi lantai di bawah 44px tanpa prefiks (keadaan lama).
      expect(kelas).not.toContain('min-h-[28px]');
      expect(kelas).not.toContain('min-h-[30px]');
      expect(kelas).not.toContain('min-h-[31px]');
      expect(kelas).not.toContain('min-h-[32px]');
      expect(kelas).not.toContain('min-h-[36px]');
    },
  );

  it('kolom cari 44px ponsel / 34px desktop (amendemen B-1759)', () => {
    renderToolbar('installed');
    const cari = screen.getByRole('textbox', { name: 'Cari alat CLI' });
    expect(cari.className.split(/\s+/)).toContain('min-h-[44px]');
    expect(cari.className.split(/\s+/)).toContain('sm:pointer-fine:min-h-[34px]');
  });

  // B-1834 (triase VL PR #70-72): pemicu filter 44px di ponsel,
  // desktop 34px sejajar bilah pencarian — KOREKSI Agen A
  // (komentar 7551946569, disposisi Neon ronde 1): "desktop tetap
  // 32px" pada triase awal salah (mengembalikan selisih 2px
  // B-1848); desktop kini 34px.
  it('pemicu filter kategori 44px di ponsel, 34px di desktop (B-1834)', () => {
    renderToolbar('installed');
    const pemicu = screen.getByRole('button', {
      name: 'Filter kategori alat CLI',
    });
    const kelas = pemicu.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:pointer-fine:min-h-[34px]');
    expect(kelas).not.toContain('min-h-[34px]');
    expect(kelas).not.toContain('min-h-[32px]');
  });
});

// B-1704 ronde 1 (Neon, Tinjauan UI Rinci PR #35 butir 2): ikon SVG di
// dalam kedua tab utama (CheckCircle2, Terminal) terukur 13,2 × 14px di
// ponsel 390px — menyusut 0,8px horizontal dari w-3.5 h-3.5 (14 × 14px)
// saat label tab membungkus dua baris, karena ikon flex tanpa shrink-0
// ikut menyusut. Pola saudara: CredentialsTab.tsx memakai flex-shrink-0
// pada ikon di samping teks. jsdom tidak menghitung gaya Tailwind, jadi
// bukti berupa kelas yang dirender (preseden B-819, B-1703).
describe('CLIFilterToolbar — ikon tab tidak menyusut (B-1704 ronde 1)', () => {
  it.each([/CLI Terpasang/, /Katalog Lengkap/])(
    'ikon tab "%s" memakai shrink-0 agar tetap 14 × 14px saat label membungkus',
    (nama) => {
      renderToolbar('installed');
      const tab = screen.getByRole('button', { name: nama });
      const ikon = tab.querySelector('svg');
      expect(ikon).not.toBeNull();
      expect((ikon?.getAttribute('class') ?? '').split(/\s+/)).toContain(
        'shrink-0',
      );
    },
  );
});

// Lebar-konsol 320px (CI e2e-singkat): grup tab membungkus, bukan
// gulir mendatar — total kedua tab ~313px membuat tab "Katalog
// Lengkap" terpotong kanan viewport (right 346) di 320px walau
// grupnya bisa digulir. flex-wrap membuat tab kedua turun baris
// utuh di 320px; di 390px total ~326px < wadah 330px (B-1712)
// sehingga tetap satu baris, desktop tidak berubah. jsdom tidak
// menghitung tata letak Tailwind, jadi bukti berupa kelas wadah
// yang dirender (preseden B-1704 di atas); bukti lebar utuh dari
// CI e2e-singkat.
describe('CLIFilterToolbar — grup tab membungkus di 320px (lebar-konsol)', () => {
  it('wadah grup tab flex-wrap tanpa gulir mendatar', () => {
    renderToolbar('installed');
    const grup = screen.getByRole('button', { name: /CLI Terpasang/ })
      .parentElement;
    expect(grup).not.toBeNull();
    const kelas = (grup?.className ?? '').split(/\s+/);
    expect(kelas).toContain('flex-wrap');
    expect(kelas).not.toContain('overflow-x-auto');
    // Kedua tab tetap satu grup yang sama.
    expect(grup?.contains(screen.getByRole('button', { name: /Katalog Lengkap/ }))).toBe(true);
  });
});
