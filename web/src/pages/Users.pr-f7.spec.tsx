import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// FE-27 (PR-F7): dua cacat daftar Pengguna.
// (1) handleForceReset tidak menyegarkan daftar sesudah sukses —
//     mutasi lain (status/hapus/buka kunci) memanggil loadAll,
//     force-reset hanya toast, jadi penanda "Wajib ganti kata sandi"
//     hasil reset tidak tampil sampai segarkan manual.
// (2) Tombol "Aktifkan" tampil untuk akun locked di samping "Buka
//     Kunci", padahal SetStatus backend tidak membersihkan
//     locked_until — mengaktifkan akun terkunci adalah aksi semu.
//     "Aktifkan" kini hanya untuk status disabled.

const dasar: Omit<User, 'id' | 'email' | 'status'> = {
  display_name: 'Pengguna Uji',
  must_change_password: false,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const TERKUNCI: User = {
  ...dasar,
  id: 'user-terkunci',
  email: 'terkunci@routex.internal',
  status: 'locked',
  locked_until: null,
};

const NONAKTIF: User = {
  ...dasar,
  id: 'user-nonaktif',
  email: 'nonaktif@routex.internal',
  status: 'disabled',
  locked_until: null,
};

const AKTIF: User = {
  ...dasar,
  id: 'user-aktif',
  email: 'aktif@routex.internal',
  status: 'active',
  locked_until: null,
};

const mockListAll = vi.fn(async () => ({
  items: [TERKUNCI, NONAKTIF, AKTIF] as User[],
  terpotong: false,
}));
const mockGet = vi.fn(async (id: string) => [TERKUNCI, NONAKTIF, AKTIF].find((u) => u.id === id) as User);
const mockForceReset = vi.fn(async (_id: string, _sandi: string) => ({}));

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec).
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
      list: () => mockListAll(),
      listAll: () => mockListAll(),
      get: (id: string) => mockGet(id),
      create: async () => ({}),
      update: async () => ({}),
      delete: async () => ({}),
      forceResetPassword: (id: string, sandi: string) => mockForceReset(id, sandi),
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

const barisPengguna = (email: string) => {
  // Halaman merender tabel desktop + daftar kartu mobile bersamaan di
  // jsdom; baris yang dicari adalah yang berada di dalam <tr> tabel.
  const tr = screen
    .getAllByText(email)
    .map((el) => el.closest('tr'))
    .find((el) => el !== null);
  if (!tr) throw new Error('baris pengguna tidak ditemukan untuk ' + email);
  return within(tr);
};

describe('FE-27 — tombol Aktifkan hanya untuk akun disabled', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [TERKUNCI, NONAKTIF, AKTIF], terpotong: false });
  });

  it('akun locked: Buka Kunci tampil, Aktifkan dan Nonaktifkan tidak', async () => {
    renderHalaman();
    await screen.findAllByText(TERKUNCI.email);
    const baris = barisPengguna(TERKUNCI.email);
    expect(baris.getByRole('button', { name: 'Buka Kunci' })).toBeInTheDocument();
    expect(baris.queryByRole('button', { name: 'Aktifkan' })).toBeNull();
    expect(baris.queryByRole('button', { name: 'Nonaktifkan' })).toBeNull();
    // Kartu mobile (blok sm:hidden) untuk akun terkunci juga tidak
    // boleh menampilkan Aktifkan — total tombol Aktifkan di halaman
    // tepat 2, keduanya milik akun disabled (tabel desktop + kartu
    // mobile). Kode lama menghasilkan 3 (kartu mobile terkunci ikut
    // merender Aktifkan semu).
    expect(screen.getAllByRole('button', { name: 'Aktifkan' })).toHaveLength(2);
  });

  it('akun disabled: Aktifkan tampil; akun active: Nonaktifkan tampil', async () => {
    renderHalaman();
    await screen.findAllByText(NONAKTIF.email);
    const barisNonaktif = barisPengguna(NONAKTIF.email);
    expect(barisNonaktif.getByRole('button', { name: 'Aktifkan' })).toBeInTheDocument();
    const barisAktif = barisPengguna(AKTIF.email);
    expect(barisAktif.getByRole('button', { name: 'Nonaktifkan' })).toBeInTheDocument();
    expect(barisAktif.queryByRole('button', { name: 'Aktifkan' })).toBeNull();
    // Aktifkan akun disabled tampil di dua permukaan: tabel desktop
    // + kartu mobile.
    expect(screen.getAllByRole('button', { name: 'Aktifkan' })).toHaveLength(2);
  });
});

describe('FE-27 — force-reset menyegarkan daftar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [TERKUNCI, NONAKTIF, AKTIF], terpotong: false });
    mockGet.mockImplementation(async (id: string) =>
      [TERKUNCI, NONAKTIF, AKTIF].find((u) => u.id === id) as User,
    );
    mockForceReset.mockResolvedValue({});
  });

  it('sesudah reset sukses, daftar dimuat ulang (listAll dipanggil lagi)', async () => {
    renderHalaman();
    await screen.findAllByText(AKTIF.email);
    expect(mockListAll).toHaveBeenCalledTimes(1);

    fireEvent.click(barisPengguna(AKTIF.email).getByRole('button', { name: 'Kelola' }));

    const inputSandi = await screen.findByLabelText('Kata sandi sementara');
    fireEvent.change(inputSandi, { target: { value: 'SandiBaru123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Setel Ulang' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Setel Ulang' }));

    await waitFor(() => expect(mockForceReset).toHaveBeenCalledWith(AKTIF.id, 'SandiBaru123!'));
    await waitFor(() => expect(mockListAll).toHaveBeenCalledTimes(2));
  });
});
