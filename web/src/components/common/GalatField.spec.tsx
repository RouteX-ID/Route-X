import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { GalatField } from './GalatField';

// B-812: pengunci pola field-error bersama — pesan galat adalah elemen
// ber-id stabil dengan role="alert", persis yang dirujuk
// aria-describedby field yang galat.
describe('GalatField (B-812)', () => {
  it('merender pesan sebagai alert ber-id yang diberikan', () => {
    render(<GalatField id="contoh-galat">Isi tidak valid</GalatField>);
    const el = screen.getByRole('alert');
    expect(el.id).toBe('contoh-galat');
    expect(el.textContent).toBe('Isi tidak valid');
    expect(document.getElementById('contoh-galat')).toBe(el);
  });

  it('kelas bawaan token galat; className pemanggil menimpa penuh', () => {
    const { rerender } = render(<GalatField id="a">x</GalatField>);
    expect(screen.getByRole('alert').classList.contains('text-status-error')).toBe(true);
    rerender(
      <GalatField id="a" className="text-xs text-rose-300">
        x
      </GalatField>,
    );
    expect(screen.getByRole('alert').classList.contains('text-rose-300')).toBe(true);
    expect(screen.getByRole('alert').classList.contains('text-status-error')).toBe(false);
  });
});
