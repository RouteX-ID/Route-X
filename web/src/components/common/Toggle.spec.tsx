import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Toggle } from './Toggle';

describe('Toggle (W3-17)', () => {
  it('aktif: role switch, aria-checked true, latar aksen, knob putih', () => {
    render(<Toggle checked onToggle={vi.fn()} ariaLabel="Nonaktifkan item" />);
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan item' });
    expect(saklar.tagName).toBe('BUTTON');
    expect(saklar).toHaveAttribute('aria-checked', 'true');
    expect(saklar.className).toContain('bg-accent');
    expect(saklar.className).not.toContain('emerald');
    const knob = saklar.querySelector('span');
    expect(knob?.className).toContain('bg-white');
    // Ukuran sakelar: 46x28, knob 20 — diperbesar dari sampel 38x22
    // oleh Standar Tata Letak baris 12 kelas padat (B-1636 DS-10
    // opsi A: lantai target sentuh kelas padat 28px).
    expect(saklar.className).toContain('w-[46px]');
    expect(saklar.className).toContain('h-[28px]');
    expect(knob?.className).toContain('w-5');
    expect(knob?.className).toContain('h-5');
  });

  it('nonaktif: aria-checked false tanpa latar aksen', () => {
    render(<Toggle checked={false} onToggle={vi.fn()} ariaLabel="Aktifkan item" />);
    const saklar = screen.getByRole('switch', { name: 'Aktifkan item' });
    expect(saklar).toHaveAttribute('aria-checked', 'false');
    expect(saklar.className).not.toContain('bg-accent');
  });

  it('klik memanggil onToggle; semantik tombol memberi akses keyboard', () => {
    const onToggle = vi.fn();
    render(<Toggle checked onToggle={onToggle} ariaLabel="Nonaktifkan item" />);
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan item' });
    // Elemen <button> asli: Enter/Spasi mengaktifkan klik secara
    // bawaan di peramban — tidak ada penangan keyboard rakitan.
    expect(saklar).toHaveAttribute('type', 'button');
    fireEvent.click(saklar);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('disabled: tombol nonaktif dan klik tidak memanggil onToggle', () => {
    const onToggle = vi.fn();
    render(<Toggle checked disabled onToggle={onToggle} ariaLabel="Nonaktifkan item" />);
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan item' });
    expect(saklar).toBeDisabled();
    fireEvent.click(saklar);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe('Toggle — cincin fokus konteks surface-3 (B-914)', () => {
  it('nonaktif (beralas surface-3): cincin memakai accent-text, bukan aksen-penuh', () => {
    render(<Toggle checked={false} onToggle={vi.fn()} ariaLabel="Aktifkan item" />);
    const saklar = screen.getByRole('switch', { name: 'Aktifkan item' });
    expect(saklar.className).toContain('ring-accent-text');
    expect(saklar.className).not.toContain('focus-visible:ring-accent ');
  });

  it('aktif (beralas aksen): cincin tetap aksen-penuh', () => {
    render(<Toggle checked onToggle={vi.fn()} ariaLabel="Nonaktifkan item" />);
    const saklar = screen.getByRole('switch', { name: 'Nonaktifkan item' });
    expect(saklar.className).toContain('focus-visible:ring-accent');
  });
});
