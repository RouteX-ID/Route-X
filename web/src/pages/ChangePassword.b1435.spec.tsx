import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChangePassword } from './ChangePassword';

// B-1435: backend membedakan kode error ganti-sandi —
// current_password_invalid (403, field saat-ini), weak_password (400,
// field baru), password_unchanged (400, field baru: sandi baru == lama).
// Dulu ChangePassword.tsx mengabaikan err.code dan menandai SEMUA galat
// ApiError ke field 'saat-ini', mengarahkan pengguna memperbaiki field
// yang sudah benar.

const mockRefresh = vi.fn();
const mockLogout = vi.fn();
const mockChangePassword = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    refresh: mockRefresh,
    logout: mockLogout,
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
      public param?: string
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: { auth: { changePassword: (...args: unknown[]) => mockChangePassword(...args) } },
    ApiError: MockApiError,
  };
});

import { ApiError } from '../api/client';

const SANDI_LAMA = 'Kata-Sandi-Lama-2026';
const SANDI_BARU = 'Kata-Sandi-Baru-2026';

async function isiDanKirim() {
  render(<ChangePassword />);
  fireEvent.change(screen.getByLabelText(/Kata Sandi Saat Ini/), { target: { value: SANDI_LAMA } });
  fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), { target: { value: SANDI_BARU } });
  fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), { target: { value: SANDI_BARU } });
  fireEvent.click(screen.getByRole('button', { name: /Simpan Kata Sandi Baru/ }));
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
}

describe('B-1435 ChangePassword — pemetaan kode error backend ke field', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefresh.mockResolvedValue(undefined);
  });

  it('kontrol positif: current_password_invalid menandai field saat-ini', async () => {
    mockChangePassword.mockRejectedValue(new ApiError(403, 'current_password_invalid', 'kata sandi saat ini salah'));
    await isiDanKirim();
    expect(screen.getByLabelText(/Kata Sandi Saat Ini/)).toHaveAttribute('aria-invalid', 'true');
  });

  it('password_unchanged menandai field BARU, bukan field saat-ini', async () => {
    mockChangePassword.mockRejectedValue(
      new ApiError(400, 'password_unchanged', 'kata sandi baru tidak boleh sama dengan kata sandi saat ini')
    );
    await isiDanKirim();
    expect(screen.getByLabelText(/^Kata Sandi Baru/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/Kata Sandi Saat Ini/)).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('weak_password menandai field BARU, bukan field saat-ini', async () => {
    mockChangePassword.mockRejectedValue(new ApiError(400, 'weak_password', 'kata sandi baru terlalu lemah'));
    await isiDanKirim();
    expect(screen.getByLabelText(/^Kata Sandi Baru/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/Kata Sandi Saat Ini/)).not.toHaveAttribute('aria-invalid', 'true');
  });
});
