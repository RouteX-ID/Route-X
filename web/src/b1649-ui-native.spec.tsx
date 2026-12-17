import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import { kamusId } from './lib/bahasa/kamus-id';

// B-1649 — pengunci aturan render UI (Arpay, 24 Nov 2026): SEMUA UI
// wajib dirender aplikasi/project; tidak boleh ada kontrol yang
// mengambil render bawaan browser. Temuan awalnya: dropdown filter
// Provider di halaman Permintaan terbuka sebagai daftar radio native
// Android Chrome di preview. Sensus mekanis menemukan 4 elemen select
// native (RequestFilterBar x3 + wizard Client), 1 pemilih
// datetime-local (modal Ubah Client), dan stepper bawaan pada input
// angka. Spec ini menyapu SELURUH sumber produksi web/src agar elemen
// native tidak bisa kembali diam-diam.

const AKAR_SRC = resolve(process.cwd(), 'src');

function kumpulkanProduksi(dir: string): string[] {
  const hasil: string[] = [];
  for (const entri of readdirSync(dir, { withFileTypes: true })) {
    const penuh = join(dir, entri.name);
    if (entri.isDirectory()) {
      hasil.push(...kumpulkanProduksi(penuh));
    } else if (
      (entri.name.endsWith('.tsx') || entri.name.endsWith('.ts')) &&
      !entri.name.includes('.spec.') &&
      !entri.name.includes('.test.')
    ) {
      hasil.push(penuh);
    }
  }
  return hasil;
}

const POLA_TERLARANG: Array<[string, RegExp]> = [
  ['elemen select native', /<select[\s>]/],
  ['elemen option native', /<option[\s>]/],
  ['elemen optgroup native', /<optgroup[\s>]/],
  ['elemen datalist native', /<datalist[\s>]/],
  ['elemen progress/meter native', /<(progress|meter)[\s>]/],
  ['elemen details/summary native', /<(details|summary)[\s>]/],
  ['pemilih tanggal/jam native', /type\s*=\s*["'](datetime-local|date|time|month|week|color)["']/],
  ['input range/search native', /type\s*=\s*["'](range|search)["']/],
  [
    'tipe native via ekspresi JSX',
    /type\s*=\s*\{\s*["'](datetime-local|date|time|month|week|color|range|search)["']\s*\}/,
  ],
  // B-1655: dialog bawaan dalam segala bentuk pemanggilan — window.*,
  // globalThis.*, maupun telanjang. Penjaga [^.\w] memastikan panggilan
  // metode objek lain (mis. sesuatu.confirm(...)) tidak ikut tertuduh.
  ['dialog bawaan browser', /(?:^|[^.\w]|window\.|globalThis\.)(confirm|alert|prompt)\s*\(/],
];

describe('B-1649 — sensus mekanis: nol elemen render bawaan browser di sumber produksi', () => {
  const berkas = kumpulkanProduksi(AKAR_SRC);

  it('sensus benar-benar menyapu pohon sumber (seratusan berkas)', () => {
    expect(berkas.length).toBeGreaterThan(100);
  });

  for (const [nama, pola] of POLA_TERLARANG) {
    it(`tidak ada ${nama} di berkas produksi mana pun`, () => {
      const pelanggar = berkas.filter((f) => pola.test(readFileSync(f, 'utf8')));
      expect(pelanggar).toEqual([]);
    });
  }

  it('RequestFilterBar memakai Select kustom proyek untuk ketiga filternya', () => {
    const src = readFileSync(join(AKAR_SRC, 'components/requests/RequestFilterBar.tsx'), 'utf8');
    expect(src).toContain("from '../common/Select'");
    expect(src.match(/variant="compact"/g)?.length).toBe(3);
  });

  it('Client memakai Select kustom + dua input aplikasi untuk kedaluwarsa', () => {
    const src = readFileSync(join(AKAR_SRC, 'pages/Client.tsx'), 'utf8');
    // B-1904 R7 Client tahap 1: dua input kedaluwarsa pindah ke
    // ModalUbahKlien — penjaga diarahkan ke anak, negatif dicek
    // di halaman + anak.
    const anak = readFileSync(join(AKAR_SRC, 'components/client/ModalUbahKlien.tsx'), 'utf8');
    // B-1904 R7 Client tahap 3: Select wizard pindah ke
    // SeksiHubungkanPerangkat (path relatif anak).
    const anakWizard = readFileSync(join(AKAR_SRC, 'components/client/SeksiHubungkanPerangkat.tsx'), 'utf8');
    expect(anakWizard).toContain("from '../common/Select'");
    expect(anak).toContain("aria-label={t('client.tanggalKedaluwarsaAria')}"); expect(kamusId['client.tanggalKedaluwarsaAria']).toBe('Tanggal kedaluwarsa');
    expect(anak).toContain("aria-label={t('client.jamKedaluwarsaAria')}"); expect(kamusId['client.jamKedaluwarsaAria']).toBe('Jam kedaluwarsa');
    expect(src).not.toContain('type="datetime-local"');
    expect(anak).not.toContain('type="datetime-local"');
  });

  it('B-1652: semai kedaluwarsa mengonversi UTC ke waktu lokal, bukan memotong string', () => {
    const src = readFileSync(join(AKAR_SRC, 'pages/Client.tsx'), 'utf8');
    // B-1904 R7 Client tahap 1: helper semai pindah ke
    // ModalUbahKlien — positif di anak, negatif halaman + anak.
    const anak = readFileSync(join(AKAR_SRC, 'components/client/ModalUbahKlien.tsx'), 'utf8');
    expect(anak).toContain('semaiKedaluwarsaLokal');
    expect(src).not.toContain('k.expires_at.slice(0, 16)');
    expect(anak).not.toContain('k.expires_at.slice(0, 16)');
    expect(src).not.toContain('expires_at ? k.expires_at.slice');
    expect(anak).not.toContain('expires_at ? k.expires_at.slice');
  });

  it('B-1654: wizard Client berlabel htmlFor + blok kedaluwarsa ber-fieldset', () => {
    // B-1904 R7 Client tahap 3: wizard pindah ke SeksiHubungkanPerangkat.
    const src = readFileSync(join(AKAR_SRC, 'components/client/SeksiHubungkanPerangkat.tsx'), 'utf8');
    expect(src).toContain('htmlFor={idPilihKunciLama}');
    expect(src).toContain("placeholder={t('client.pilihKunciDapatDipakaiKlien')}"); expect(kamusId['client.pilihKunciDapatDipakaiKlien']).toBe('Pilih kunci yang dapat dipakai klien');
    // B-1904 R7 Client tahap 1: blok kedaluwarsa di ModalUbahKlien.
    const anak = readFileSync(join(AKAR_SRC, 'components/client/ModalUbahKlien.tsx'), 'utf8');
    expect(anak).toContain('aria-describedby={idPetunjukKedaluwarsa}');
  });

  it('B-1654: ketiga Select RequestFilterBar ber-placeholder deskriptif + opsi galat provider', () => {
    const src = readFileSync(join(AKAR_SRC, 'components/requests/RequestFilterBar.tsx'), 'utf8');
    expect(src).toContain('permintaan.pilihPenyedia'); expect(kamusId['permintaan.pilihPenyedia']).toContain('Pilih penyedia');
    expect(src).toContain('permintaan.pilihStatus'); expect(kamusId['permintaan.pilihStatus']).toContain('Pilih status');
    expect(src).toContain('permintaan.pilihRentangWaktu'); expect(kamusId['permintaan.pilihRentangWaktu']).toContain('Pilih rentang waktu');
    expect(src).toContain('__galat_provider');
  });

  it('CSS global menyembunyikan stepper bawaan browser pada input angka', () => {
    const css = readFileSync(join(AKAR_SRC, 'index.css'), 'utf8');
    expect(css).toContain('::-webkit-inner-spin-button');
    expect(css).toContain('appearance: textfield');
  });

  it('B-1653: aturan stepper TUNGGAL (duplikat dihapus) + nol aturan elemen native mati', () => {
    const css = readFileSync(join(AKAR_SRC, 'index.css'), 'utf8');
    expect(css.match(/-webkit-inner-spin-button/g)?.length).toBe(1);
    expect(css).not.toContain('select option');
    expect(css).not.toMatch(/input\[type="datetime-local"\]\s*\{/);
  });
});

describe('B-1649 — perilaku: dropdown filter Permintaan dirender aplikasi', () => {
  const propsDasar = {
    activeTab: 'all' as const,
    onTabChange: vi.fn(),
    search: '',
    onSearchChange: vi.fn(),
    providerFilter: '',
    onProviderFilterChange: vi.fn(),
    providers: [{ id: 'p-1', name: 'antigravity-deepmind' }],
    statusFilter: '',
    onStatusFilterChange: vi.fn(),
    timeRangeFilter: '',
    onTimeRangeFilterChange: vi.fn(),
  };

  it('tidak ada elemen select native; membuka filter Provider menampilkan listbox aplikasi dan memilih memanggil callback', () => {
    const onProviderFilterChange = vi.fn();
    const { container } = render(
      <RequestFilterBar {...propsDasar} onProviderFilterChange={onProviderFilterChange} />,
    );
    expect(container.querySelector('select')).toBeNull();

    fireEvent.click(screen.getByLabelText('Filter berdasarkan penyedia upstream'));
    const listbox = screen.getByRole('listbox');
    expect(listbox).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'antigravity-deepmind' }));
    expect(onProviderFilterChange).toHaveBeenCalledWith('p-1');
  });
});
