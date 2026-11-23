import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// FASE 31 — B-668 (permukaan daftar Users): pembacaan W5
// Putaran #18 — kegagalan daftar dipertahankan di atas baris
// lama tanpa teks yang mengaitkan baris itu sebagai data
// terakhir. Spec ini mengunci penanda standar B-650 kini
// mengaitkannya (pemicu muat ulang: aksi Buka Kunci berhasil
// lalu loadAll gagal — pola probe permukaan manual-state).

const PENGGUNA_TERKUNCI: User = {
  id: 'user-b668',
  email: 'terkunci-b668@routex.internal',
  display_name: 'Pengguna B668',
  must_change_password: false,
  is_admin: false,
  permissions: [],
  status: 'locked',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as User;

const mockList = vi.fn();
const mockUnlock = vi.fn(async (_id: string) => PENGGUNA_TERKUNCI as User);

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    users: {
      list: () => mockList(),
      listAll: () => mockList(),
      get: async () => ({ roles: [], permissions: [] }),
      create: async () => ({}),
      update: async () => ({}),
      delete: async () => ({}),
      forceResetPassword: async () => ({}),
      revokeSessions: async () => ({ status: 'revoked', count: 0 }),
      unlock: (id: string) => mockUnlock(id),
    },
  },
}));

const renderHalaman = () =>
  render(
    <ToastProvider>
      <UsersPage />
    </ToastProvider>,
  );

describe('UsersPage — penanda data terakhir (B-668)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA_TERKUNCI] });
  });

  it('muat ulang gagal sesudah Buka Kunci → baris lama tampil DAN penanda data terakhir muncul', async () => {
    renderHalaman();

    expect((await screen.findAllByText('terkunci-b668@routex.internal')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    // Buka Kunci berhasil → loadAll ulang → muatan ulang gagal.
    mockList.mockRejectedValue(new Error('daftar pengguna 502'));
    const tombol = await screen.findAllByRole('button', { name: /Buka Kunci/ });
    fireEvent.click(tombol[0]);
    const konfirmasi = await screen.findByRole('button', { name: 'Ya, Buka Kunci' });
    fireEvent.click(konfirmasi);

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    expect(screen.getAllByText('terkunci-b668@routex.internal').length).toBeGreaterThan(0);
  });

  it('muat pertama gagal (tanpa data lama) → tanpa penanda data terakhir', async () => {
    mockList.mockRejectedValue(new Error('daftar pengguna 502'));
    renderHalaman();

    expect(await screen.findByText(/daftar pengguna 502/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });
});
