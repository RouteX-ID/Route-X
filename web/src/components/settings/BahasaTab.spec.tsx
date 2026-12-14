import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { BahasaTab } from './BahasaTab';
import { BahasaProvider, useBahasa } from '../../lib/bahasa/BahasaProvider';
import { aturBahasaAktif } from '../../lib/bahasa/inti';

// PR-I1: saklar bahasa tab kelima Pengaturan — ganti ke English
// mengubah teks kerangka seketika, tersimpan, dan lang dokumen ikut.
const SaksiKerangka = () => {
  const { t } = useBahasa();
  return <span>{t('navigasi.dasbor')}</span>;
};

afterEach(() => {
  act(() => aturBahasaAktif('id'));
  localStorage.removeItem('routex_bahasa');
});

describe('saklar bahasa Pengaturan (PR-I1)', () => {
  it('bawaan Indonesia; pilih English mengubah teks + persist + lang', () => {
    render(
      <BahasaProvider>
        <BahasaTab />
        <SaksiKerangka />
      </BahasaProvider>,
    );
    expect(screen.getByText('Bahasa Antarmuka')).toBeTruthy();
    expect(screen.getByText('Dasbor')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Bahasa'));
    fireEvent.click(screen.getByRole('option', { name: /English/ }));

    expect(screen.getByText('Interface Language')).toBeTruthy();
    expect(screen.getByText('Dashboard')).toBeTruthy();
    expect(localStorage.getItem('routex_bahasa')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
