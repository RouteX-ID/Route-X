import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { Sidebar } from './Sidebar';

// B-1434 (sisi klien): sesudah perbaikan backend, payload /login & /me
// SELALU memuat display_name — string kosong untuk pengguna tanpa nama
// tampilan. Sidebar memanggil .charAt(0) padanya; string kosong aman,
// yang dulu melempar adalah kunci yang ABSEN (undefined). Spec ini
// mengunci bentuk wire yang baru: display_name "" merender footer
// pengguna (termasuk tombol Keluar) tanpa melempar.

const mockLogout = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

describe('B-1434 Sidebar — user dengan display_name string kosong (bentuk backend sesudah perbaikan)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('kontrol positif: user DENGAN display_name merender footer pengguna', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['Admin'] },
      logout: mockLogout,
    });
    render(
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={false} setIsMobileOpen={vi.fn()} />
    );
    await act(async () => {});
    expect(screen.getByText('Architect Bob')).toBeInTheDocument();
  });

  it('user dengan display_name "" tetap merender footer tanpa melempar', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u2', display_name: '', email: 'tanpanama@routex.io' },
      principal: { roles: ['Admin'] },
      logout: mockLogout,
    });
    render(
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={false} setIsMobileOpen={vi.fn()} />
    );
    await act(async () => {});
    // Footer pengguna (tombol keluar) harus tetap tampil.
    expect(screen.getByRole('button', { name: /keluar dari akun/i })).toBeInTheDocument();
  });
});
