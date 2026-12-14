import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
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

// PR-8 ronde 6 (Blacksmith P2): loadAll multi-halaman tanpa
// generasi — muatan lama yang sudah mengumpulkan halaman 1
// (memuat pengguna yang kemudian terhapus) dan selesai
// TERAKHIR menimpa daftar segar, memunculkan lagi pengguna
// terhapus dengan aksi aktif. Muatan lama di sini benar-benar
// dua halaman: halaman 1 terkumpul, halaman 2 ditahan.
describe('UsersPage — generasi muat loadAll (PR-8 ronde 6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Menyiapkan: muatan awal gagal (tombol Coba Lagi tampil),
  // muatan lama dua halaman dengan halaman 2 ditahan, lalu
  // muatan segar yang dikendalikan pemanggil uji.
  const siapkanMuatanTumpangTindih = (muatanSegar: () => Promise<{ items: User[] }>) => {
    let selesaikanHalaman2!: (v: { items: User[] }) => void;
    let halaman2Diminta = false;
    const muatanLamaDuaHalaman = async () => {
      const halaman1 = { items: [USER1], next_cursor: 'kursor-2' };
      const halaman2 = await new Promise<{ items: User[] }>((r) => {
        halaman2Diminta = true;
        selesaikanHalaman2 = r;
      });
      return { items: [...halaman1.items, ...halaman2.items] };
    };
    mockListAll
      .mockRejectedValueOnce(new Error('daftar pengguna 502'))
      .mockImplementationOnce(muatanLamaDuaHalaman)
      .mockImplementationOnce(muatanSegar);
    return {
      halaman2Diminta: () => halaman2Diminta,
      selesaikanHalaman2: () => selesaikanHalaman2({ items: [USER2] }),
    };
  };

  it('muatan lama dua halaman selesai terakhir → pengguna terhapus tidak muncul lagi', async () => {
    const kendali = siapkanMuatanTumpangTindih(async () => ({ items: [USER2] }));
    renderHalaman();

    // Muatan lama: halaman 1 (USER1) terkumpul, halaman 2 ditahan.
    fireEvent.click(await screen.findByRole('button', { name: 'Coba Lagi' }));
    await vi.waitFor(() => expect(kendali.halaman2Diminta()).toBe(true));

    // Muatan segar (sesudah USER1 terhapus) selesai lebih dulu.
    fireEvent.click(screen.getByRole('button', { name: 'Coba Lagi' }));
    expect((await screen.findAllByText('b1440-dua@routex.internal')).length).toBeGreaterThan(0);
    expect(screen.queryByText('b1440-satu@routex.internal')).toBeNull();

    // Halaman 2 muatan lama akhirnya tiba: hasilnya basi dan
    // wajib dibuang, bukan menimpa daftar segar.
    await act(async () => { kendali.selesaikanHalaman2(); });
    expect(screen.queryByText('b1440-satu@routex.internal')).toBeNull();
    expect(screen.getAllByText('b1440-dua@routex.internal').length).toBeGreaterThan(0);
    screen.getAllByRole('button', { name: 'Kelola' })
      .forEach((b) => expect(b).not.toBeDisabled());
  });

  it('muatan lama selesai selagi muatan segar berjalan → flag loading tidak lepas', async () => {
    let selesaikanSegar!: (v: { items: User[] }) => void;
    const kendali = siapkanMuatanTumpangTindih(
      () => new Promise<{ items: User[] }>((r) => { selesaikanSegar = r; }),
    );
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: 'Coba Lagi' }));
    await vi.waitFor(() => expect(kendali.halaman2Diminta()).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Coba Lagi' }));

    // Muatan lama selesai lebih dulu: hasilnya dibuang DAN
    // keadaan memuat tetap berjalan (skeleton, bukan keadaan
    // gagal/kosong) karena muatan segar belum selesai.
    await act(async () => { kendali.selesaikanHalaman2(); });
    expect(screen.queryByText('b1440-satu@routex.internal')).toBeNull();
    expect(screen.queryByText('Pengguna Belum Dapat Dimuat')).toBeNull();
    expect(screen.queryByText('Belum Ada Pengguna Terdaftar')).toBeNull();

    await act(async () => { selesaikanSegar({ items: [USER2] }); });
    expect((await screen.findAllByText('b1440-dua@routex.internal')).length).toBeGreaterThan(0);
    screen.getAllByRole('button', { name: 'Kelola' })
      .forEach((b) => expect(b).not.toBeDisabled());
  });
});
