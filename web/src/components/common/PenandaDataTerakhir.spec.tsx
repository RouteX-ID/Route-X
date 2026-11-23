import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PenandaDataTerakhir } from './PenandaDataTerakhir';

// PenandaDataTerakhir — komponen penanda "data terakhir" standar
// B-650 yang diseragamkan B-668 (Fase 31).
describe('PenandaDataTerakhir (B-668)', () => {
  it('menampilkan kalimat standar data terakhir sebagai status', () => {
    render(<PenandaDataTerakhir />);
    const el = screen.getByRole('status');
    expect(el).toHaveTextContent(/data terakhir yang berhasil dimuat/);
    expect(el).toHaveTextContent(/bukan keadaan terukur saat ini/);
  });

  it('pesan khusus menggantikan kalimat bawaan', () => {
    render(<PenandaDataTerakhir pesan="Label pada kartu adalah data terakhir." />);
    expect(screen.getByRole('status')).toHaveTextContent('Label pada kartu adalah data terakhir.');
  });
});
