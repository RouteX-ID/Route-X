import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChangePassword } from './ChangePassword';
import { aturBahasaAktif } from '../lib/bahasa/inti';
import {
  labelAksiAnggaran,
  labelAksiAudit,
  labelStatusPengguna,
  labelStatusPengiriman,
  labelSumberDayaAudit,
} from '../lib/labelStatus';
import { labelKategoriCli } from '../components/cli/types';
import { kodeGalatPassword, validasiPassword } from '../utils/password';
import { validasiDomain } from '../utils/domain';

// PR-I5: satu uji render en untuk permukaan halaman I5 (pola
// PR-I2/I3/I4) — bukan duplikasi suite id. Nilai id identik
// kata-per-kata dijaga suite lama + paritas.spec.

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    refresh: vi.fn(),
    logout: vi.fn(),
    principal: null,
    user: null,
    isLoading: false,
    login: vi.fn(),
  }),
}));

vi.mock('../api/client', () => {
  class MockApiError extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
      public param?: string,
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return {
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: { auth: { changePassword: vi.fn() } },
    ApiError: MockApiError,
  };
});

afterEach(() => aturBahasaAktif('id'));

describe('i18n PR-I5: ChangePassword berbahasa Inggris', () => {
  it('judul, label, daftar periksa, dan tombol Inggris', () => {
    aturBahasaAktif('en');
    render(<ChangePassword />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Update Password' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Personal AI gateway')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The initial password must be changed before the console can be used.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('At least 12 characters')).toBeInTheDocument();
    expect(
      screen.getByText('Not a common, easily guessed password'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save New Password' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Perbarui Kata Sandi|Simpan Kata Sandi/)).not.toBeInTheDocument();
  });

  it('daftar periksa "bukan sandi umum" tetap benar dalam en (kode galat, bukan substring)', () => {
    aturBahasaAktif('en');
    render(<ChangePassword />);
    // Label ulangi 'Repeat New Password *' ikut cocok regex longgar;
    // jangkar penuh membedakan keduanya.
    const inputBaru = screen.getByLabelText(/^New Password \*$/);
    // Sandi umum yang memenuhi panjang: butir bukan-umum belum terpenuhi.
    fireEvent.change(inputBaru, { target: { value: 'Password1234' } });
    const butirUmum = screen
      .getByText('Not a common, easily guessed password')
      .closest('li');
    expect(butirUmum?.textContent).toContain('(not yet met)');
    // Sandi sah: butir yang sama terpenuhi.
    fireEvent.change(inputBaru, { target: { value: 'KucingTerbang42!' } });
    expect(butirUmum?.textContent).toContain('(met)');
    expect(butirUmum?.textContent).not.toContain('(not yet met)');
  });
});

describe('i18n PR-I5: residu label & validasi berbahasa Inggris', () => {
  it('label status/anggaran/audit + kategori CLI Inggris, nilai tak dikenal mentah', () => {
    aturBahasaAktif('en');
    expect(labelStatusPengguna('active')).toBe('Active');
    expect(labelStatusPengguna('locked')).toBe('Locked');
    expect(labelStatusPengiriman('delivering')).toBe('Sending');
    expect(labelStatusPengiriman('abandoned')).toBe('Abandoned');
    expect(labelAksiAnggaran('block')).toBe('Block Requests');
    expect(labelAksiAudit('auth.login_failed')).toBe('Sign-In Failed');
    expect(labelSumberDayaAudit('database_backup')).toBe('Database Backup');
    expect(labelKategoriCli('Coding Agent')).toBe('Coding Agent');
    expect(labelKategoriCli('Local LLM')).toBe('Local LLM');
    expect(labelStatusPengguna('suspended')).toBe('suspended');
    expect(labelKategoriCli('Kategori Lain')).toBe('Kategori Lain');
  });

  it('pesan validasi kata sandi & domain Inggris; kode galat stabil dua bahasa', () => {
    aturBahasaAktif('en');
    expect(validasiPassword('Abc123!xyz')).toBe(
      'Password must be at least 12 characters.',
    );
    expect(validasiPassword('Password1234')).toContain('common, easily guessed');
    expect(kodeGalatPassword('Password1234')).toBe('umum');
    expect(validasiDomain('')).toBe('Domain is required.');
    expect(validasiDomain('api_contoh.com')).toContain('invalid characters');
    aturBahasaAktif('id');
    expect(kodeGalatPassword('Password1234')).toBe('umum');
    expect(validasiPassword('Abc123!xyz')).toBe('Kata sandi minimal 12 karakter.');
  });
});
