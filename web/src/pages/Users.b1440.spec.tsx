import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// B-1440: GET /access/users menerbitkan next_cursor (halaman bawaan
// 50), tetapi halaman Users dulu hanya membaca halaman pertama dan
// membuang kursornya — pengguna ke-51+ tidak terlihat dan tidak ada
// penanda. Perilaku yang dikunci: halaman memuat lewat
// users.listAll (mengikuti kursor sampai habis, pola APIKeys) dan
// menampilkan PeringatanDaftarTerpotong bila penarikan berhenti di
// pengaman fetchAllPages.

const USER1: User = {
  id: 'user-b1440-1',
  email: 'b1440-satu@routex.internal',
  display_name: 'B1440 Satu',
  must_change_password: false,
  is_admin: false,
  status: 'active',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as User;

const USER2: User = {
  ...USER1,
  id: 'user-b1440-2',
  email: 'b1440-dua@routex.internal',
  display_name: 'B1440 Dua',
} as User;

const mockListAll = vi.fn();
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
      listAll: () => mockListAll(),
      list: async () => ({ items: [] }),
      get: async () => ({ roles: [], permissions: [] }),
      create: async () => ({}),
      update: async () => ({}),
      delete: async () => ({}),
      forceResetPassword: async () => ({}),
      revokeSessions: async () => ({ status: 'revoked', count: 0 }),
      unlock: async () => ({}),
    },
  },
}));

const renderHalaman = () =>
  render(
    <ToastProvider>
      <UsersPage />
    </ToastProvider>,
  );

describe('B-1440 — daftar pengguna memuat seluruh halaman', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('kontrol: hasil listAll lengkap → semua pengguna tampil, tanpa peringatan', async () => {
    mockListAll.mockResolvedValue({ items: [USER1, USER2] });
    renderHalaman();
    expect((await screen.findAllByText('b1440-satu@routex.internal')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('b1440-dua@routex.internal')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/tidak lengkap|terpotong/i)).toBeNull();
  });

  it('listAll terpotong di pengaman → peringatan daftar tidak lengkap tampil', async () => {
    mockListAll.mockResolvedValue({ items: [USER1], terpotong: true });
    renderHalaman();
    expect((await screen.findAllByText('b1440-satu@routex.internal')).length).toBeGreaterThan(0);
    expect(await screen.findByText(/tidak lengkap/i)).toBeInTheDocument();
  });
});
