import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InputBilangan } from './InputBilangan';

// Pengunci regresi (Putaran Bersih #41): kontrak prop onChange — "Dipanggil HANYA dengan bilangan
// bulat sah di dalam rentang." Regex /^-?\d+$/ lolos untuk digit
// sepanjang apa pun, tetapi Number() atas 400 digit adalah Infinity
// (bukan bilangan bulat), dan tanpa prop max nilai itu diteruskan
// ke induk sebagai nilai "sah".
describe('B-1503 InputBilangan × digit raksasa', () => {
  it('KONTROL: bilangan bulat biasa diteruskan', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={1} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Angka'), { target: { value: '42' } });
    expect(onChange).toHaveBeenCalledWith(42);
  });

  it('400 digit TIDAK diteruskan sebagai Infinity', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={1} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Angka'), {
      target: { value: '9'.repeat(400) },
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
