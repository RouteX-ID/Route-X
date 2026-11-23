import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChangePassword } from './ChangePassword';

// B-1021 (Putaran Bersih UI/UX #18, Lane 3 K-03): field Kata Sandi Saat
// Ini adalah satu-satunya dari tiga field yang tidak pernah terasosiasi
// ke galatnya — tanpa aria-invalid/aria-describedby sama sekali, dan
// tipe target galat ('baru'|'konfirmasi'|null) tidak punya tempat untuk
// galat server yang justru menyangkut field itu (sandi saat ini
// salah/kosong). Spec ini MERAH di basis dan HIJAU sesudah tipe target
// diperluas dengan 'saat-ini' + asosiasi field-nya. Pola asosiasi
// mengikuti pola halaman ini sendiri (B-812): banner ber-id
// 'galat-ganti-sandi' dirujuk aria-describedby field sasaran.

const mockChangePassword = vi.fn();
const mockRefresh = vi.fn(async () => {});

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
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        changePassword: (...args: unknown[]) => mockChangePassword(...args),
      },
    },
    ApiError: MockApiError,
  };
});

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ refresh: mockRefresh, logout: vi.fn() }),
}));

const isiSah = () => {
  fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
    target: { value: 'KucingTerbang42!' },
  });
  fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
    target: { value: 'KucingTerbang42!' },
  });
};

describe('ChangePassword — asosiasi galat field Kata Sandi Saat Ini (B-1021)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefresh.mockResolvedValue(undefined);
  });

  it('sandi saat ini kosong: API tidak terpanggil dan field saat-ini terasosiasi ke galatnya', async () => {
    mockChangePassword.mockResolvedValue(undefined);
    render(<ChangePassword />);
    isiSah();
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').id).toBe('galat-ganti-sandi');
    });
    expect(mockChangePassword).not.toHaveBeenCalled();
    const saatIni = screen.getByLabelText(/^Kata Sandi Saat Ini/);
    expect(saatIni.getAttribute('aria-invalid')).toBe('true');
    expect(saatIni.getAttribute('aria-describedby')).toBe('galat-ganti-sandi');
  });

  it('server menolak (sandi saat ini salah): field saat-ini terasosiasi, dua field lain tidak', async () => {
    const { ApiError } = await import('../api/client');
    mockChangePassword.mockRejectedValue(
      new ApiError(400, 'invalid_current_password', 'Kata sandi saat ini salah.'),
    );
    render(<ChangePassword />);
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
      target: { value: 'sandi-lama-salah' },
    });
    isiSah();
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Kata sandi saat ini salah.');
    });
    const saatIni = screen.getByLabelText(/^Kata Sandi Saat Ini/);
    expect(saatIni.getAttribute('aria-invalid')).toBe('true');
    expect(saatIni.getAttribute('aria-describedby')).toBe('galat-ganti-sandi');
    const baru = screen.getByLabelText(/^Kata Sandi Baru/);
    expect(baru.getAttribute('aria-invalid')).toBeNull();
    expect(baru.getAttribute('aria-describedby')).toBe('syarat-sandi-baru');
    const konfirmasi = screen.getByLabelText(/Ulangi Kata Sandi Baru/);
    expect(konfirmasi.getAttribute('aria-invalid')).toBeNull();
    expect(konfirmasi.getAttribute('aria-describedby')).toBeNull();
  });
});
