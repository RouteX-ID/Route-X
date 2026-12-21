import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MobileNav } from './MobileNav';

// MR-E (Putaran Bersih UI/UX #1): navigasi bawah adalah permukaan
// rezim mobile kerangka — ia harus menghilang mulai md (768px),
// bukan lg (1024px), sejajar dengan sidebar persisten yang mulai
// tampil pada lebar yang sama.
describe('MobileNav (MR-E)', () => {
  it('navigasi bawah bergerbang md:hidden, bukan lg:hidden', () => {
    render(
      <MobileNav currentPath="/" onNavigate={vi.fn()} onOpenMore={vi.fn()} />
    );
    const nav = screen.getByRole('navigation', { name: 'Navigasi Bawah Mobile' });
    expect(nav.classList.contains('md:hidden')).toBe(true);
    expect(nav.classList.contains('lg:hidden')).toBe(false);
  });

  // B-845: env() safe-area kini bercadangan eksplisit ,0px — konsisten
  // dengan seluruh permukaan lain; tanpa cadangan, peramban yang tidak
  // mengenal variabel env itu membatalkan seluruh deklarasi padding.
  it('padding bawah safe-area bercadangan ,0px (B-845)', () => {
    render(
      <MobileNav currentPath="/" onNavigate={vi.fn()} onOpenMore={vi.fn()} />
    );
    const nav = screen.getByRole('navigation', { name: 'Navigasi Bawah Mobile' });
    expect(nav.className).toContain('pb-[env(safe-area-inset-bottom,0px)]');
  });

  // PR-F1 — FE-40 (issue #49): rute ber-query tetap menandai item
  // aktif (perbandingan memotong '?query'), sama seperti Sidebar.
  it('menandai item aktif pada rute ber-query', () => {
    render(
      <MobileNav currentPath="/requests?status=error" onNavigate={vi.fn()} onOpenMore={vi.fn()} />
    );
    const btn = screen.getByRole('button', { name: 'Permintaan' });
    expect(btn).toHaveAttribute('aria-current', 'page');
  });
});

// Refaktor UI/UX Des 2026: empat tujuan diturunkan dari peta navigasi
// tunggal (lib/navigasi) — label, ikon, dan path sama dengan bilah sisi —
// dan ikon item aktif netral (warna hanya untuk status & aksi).
describe('MobileNav — peta navigasi tunggal (Refaktor UI/UX Des 2026)', () => {
  it('empat tujuan + Lainnya, menavigasi ke path kanonis', () => {
    const onNavigate = vi.fn();
    render(<MobileNav currentPath="/" onNavigate={onNavigate} onOpenMore={vi.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Navigasi Bawah Mobile' });
    const label = Array.from(nav.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'));
    expect(label).toEqual(['Dasbor', 'Permintaan', 'Penyedia', 'Kunci API', 'Lainnya, buka semua menu']);
    fireEvent.click(screen.getByRole('button', { name: 'Penyedia' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kunci API' }));
    expect(onNavigate.mock.calls).toEqual([['/gateway/providers'], ['/access/keys']]);
  });

  it('ikon item aktif netral, bukan aksen', () => {
    render(<MobileNav currentPath="/access/keys" onNavigate={vi.fn()} onOpenMore={vi.fn()} />);
    const btn = screen.getByRole('button', { name: 'Kunci API' });
    expect(btn).toHaveAttribute('aria-current', 'page');
    const ikon = btn.querySelector('span');
    expect(ikon!.className).toContain('text-text-primary');
    expect(ikon!.className).not.toContain('text-accent-text');
  });
});
