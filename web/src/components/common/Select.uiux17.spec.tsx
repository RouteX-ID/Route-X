import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Select } from './Select';

// B-972 (Putaran Bersih UI/UX #17, L3-K05; vonis Sensus #17):
// span galat primitif Select tanpa role="alert", padahal pola
// kanonis GalatField merender <p role="alert"> — galat
// diumumkan SAAT MUNCUL. aria-describedby pada Select hanya
// mengumumkan saat field menerima fokus, sedangkan galat muncul
// saat submit ketika fokus berada di tombol kirim. Spec ini
// mengunci: galat Select dirender sebagai alert (peran alert,
// terasosiasi lewat aria-describedby seperti sebelumnya).

const OPSI = [
  { value: 'a', label: 'Opsi A' },
  { value: 'b', label: 'Opsi B' },
  { value: 'c', label: 'Opsi C' },
];

describe('Select — galat diumumkan sebagai alert (B-972)', () => {
  it('span galat ber-role="alert" dan tetap terasosiasi lewat aria-describedby pemicu', () => {
    render(
      <Select
        options={OPSI}
        value=""
        onChange={vi.fn()}
        placeholder="Pilih Jalur"
        label="Jalur"
        id="select-uji"
        error="Pilih jalur dulu"
      />,
    );

    const galat = screen.getByRole('alert');
    expect(galat).toHaveTextContent('Pilih jalur dulu');
    expect(galat).toHaveAttribute('id', 'select-uji-error');
    const pemicu = screen.getByText('Pilih Jalur').closest('button');
    expect(pemicu).not.toBeNull();
    expect(pemicu).toHaveAttribute('aria-invalid', 'true');
    expect(pemicu).toHaveAttribute('aria-describedby', 'select-uji-error');
  });

  it('tanpa galat: tidak ada alert yang dirender', () => {
    render(
      <Select
        options={OPSI}
        value=""
        onChange={vi.fn()}
        placeholder="Pilih Jalur"
        label="Jalur"
        id="select-uji"
      />,
    );

    expect(screen.queryByRole('alert')).toBeNull();
  });
});
