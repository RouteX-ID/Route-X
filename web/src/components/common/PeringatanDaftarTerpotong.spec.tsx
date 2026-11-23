import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PeringatanDaftarTerpotong } from './PeringatanDaftarTerpotong';

describe('PeringatanDaftarTerpotong (sisa audit3 V-FF-28)', () => {
  it('menyebut sumber daftar dan menyatakan daftar mungkin tidak lengkap', () => {
    render(<PeringatanDaftarTerpotong sumber="provider" />);
    expect(screen.getByText(/Daftar provider mungkin tidak lengkap/)).toBeInTheDocument();
  });

  it('mendukung frasa sumber majemuk', () => {
    render(<PeringatanDaftarTerpotong sumber="aturan routing, model" />);
    expect(screen.getByText(/Daftar aturan routing, model mungkin tidak lengkap/)).toBeInTheDocument();
  });
});

// B-1009 (Putaran Bersih UI/UX #17, Lane 5 K-09): banner daftar
// terpotong muncul SESUDAH muatan asinkron di 7 halaman — akarnya
// wajib live region sopan (role="status" + aria-live="polite").
// Perbaikan di tingkat PeringatanDaftarTerpotong, BUKAN InfoBanner:
// InfoBanner juga dipakai konten statis yang memang tidak boleh
// menjadi live region (observasi O-03 Lane 5).
describe('PeringatanDaftarTerpotong — live region banner (B-1009)', () => {
  it('akar banner membawa role=status aria-live=polite', () => {
    render(<PeringatanDaftarTerpotong sumber="provider" />);
    const teks = screen.getByText(/Daftar provider mungkin tidak lengkap/);
    const banner = teks.closest('[role="status"]');
    expect(banner).not.toBeNull();
    expect(banner).toHaveAttribute('aria-live', 'polite');
  });
});
