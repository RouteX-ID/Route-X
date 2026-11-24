import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CLIFilterToolbar } from './CLIFilterToolbar';

// B-851: lencana hitung di dalam tab filter aktif (bg-accent) dulu memakai
// teks hitam di atas latar biru efektif #005AB3 — kontras 3,11:1, gagal
// WCAG AA. Teks lencana aktif kini putih (6,75:1), sejajar konstruksi
// B-819; keadaan tak-aktif tetap token permukaan standar.

const renderToolbar = (mainTab: 'installed' | 'all') =>
  render(
    <CLIFilterToolbar
      mainTab={mainTab}
      setMainTab={vi.fn()}
      installedCount={5}
      totalCount={11}
      searchQuery=""
      setSearchQuery={vi.fn()}
      selectedCategory="all"
      setSelectedCategory={vi.fn()}
      categories={['all']}
    />,
  );

describe('CLIFilterToolbar — lencana hitung tab (B-851)', () => {
  it('tab "CLI Terpasang" aktif: lencana hitungan berteks putih, bukan hitam', () => {
    renderToolbar('installed');

    const lencanaAktif = screen.getByText('5');
    expect(lencanaAktif.className).toContain('text-white');
    expect(lencanaAktif.className).not.toContain('text-black');
    expect(lencanaAktif.className).toContain('bg-black/20');

    const lencanaPasif = screen.getByText('11');
    expect(lencanaPasif.className).toContain('bg-bg-surface-3');
    expect(lencanaPasif.className).toContain('text-text-secondary');
    expect(lencanaPasif.className).not.toContain('text-black');
  });

  it('tab "Katalog Lengkap" aktif: lencana hitungan berteks putih, bukan hitam', () => {
    renderToolbar('all');

    const lencanaAktif = screen.getByText('11');
    expect(lencanaAktif.className).toContain('text-white');
    expect(lencanaAktif.className).not.toContain('text-black');
    expect(lencanaAktif.className).toContain('bg-black/20');

    const lencanaPasif = screen.getByText('5');
    expect(lencanaPasif.className).toContain('bg-bg-surface-3');
    expect(lencanaPasif.className).toContain('text-text-secondary');
    expect(lencanaPasif.className).not.toContain('text-black');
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
