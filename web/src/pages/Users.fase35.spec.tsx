import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// FASE 35 — B-691d (W5-K2 permukaan d, Putaran Bersih #22):
// halaman Users adalah loader manual — penanda "data
// terakhir" (B-668) menyatakan baris pengguna sebagai data
// basi sesudah muat ulang gagal, tetapi tombol status pada
// baris basi tetap mengeksekusi tulis. Perbaikan = pola
// gerbang aksi per sumber utama × kelas halaman loader-manual
// (B-691): selama loadError ada dan daftar lama tampil, tombol
// status (tabel dan kartu) NONAKTIF dan handler menolak di
// lapis kedua. Pemicu muat ulang gagal memakai Buka Kunci
// (pola probe fase31 halaman ini); yang dibuktikan di sini
// adalah tombol STATUS-nya.

const PENGGUNA_TERKUNCI: User = {
  id: 'user-w22',
  email: 'terkunci-w22@routex.internal',
  display_name: 'Pengguna W22',
  must_change_password: false,
  is_admin: false,
  permissions: [],
  status: 'locked',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as User;

const mockList = vi.fn();
const mockUnlock = vi.fn(async (_id: string) => PENGGUNA_TERKUNCI as User);
const mockUpdate = vi.fn(async (_id: string, _data: unknown) => ({}));
const mockDelete = vi.fn(async (_id: string) => ({}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      users: {
        list: () => mockList(),
        listAll: () => mockList(),
        get: async () => ({ roles: [], permissions: [] }),
        create: async () => ({}),
        update: (id: string, data: unknown) => mockUpdate(id, data),
        delete: (id: string) => mockDelete(id),
        forceResetPassword: async () => ({}),
        revokeSessions: async () => ({ status: 'revoked', count: 0 }),
        unlock: (id: string) => mockUnlock(id),
      },
    },
  };
});

const renderHalaman = () =>
  render(
    <ToastProvider>
      <UsersPage />
    </ToastProvider>,
  );

describe('UsersPage — gerbang tombol status atas sumber utama basi (B-691)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA_TERKUNCI] });
    mockUnlock.mockResolvedValue(PENGGUNA_TERKUNCI);
    mockUpdate.mockResolvedValue({});
  });

  it('muat ulang gagal sesudah Buka Kunci → tombol status baris basi NONAKTIF', async () => {
    renderHalaman();

    expect((await screen.findAllByText('terkunci-w22@routex.internal')).length).toBeGreaterThan(0);

    // Buka Kunci berhasil → loadAll ulang → muatan ulang gagal.
    mockList.mockRejectedValue(new Error('daftar pengguna 502'));
    const tombol = await screen.findAllByRole('button', { name: /Buka Kunci/ });
    fireEvent.click(tombol[0]);
    const konfirmasi = await screen.findByRole('button', { name: 'Ya, Buka Kunci' });
    fireEvent.click(konfirmasi);

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();

    // FE-27 (PR-F7) mengubah tombol status pengguna terkunci:
    // "Aktifkan" tidak lagi dirender untuk status locked (di tabel
    // maupun kartu) — jalur satu-satunya adalah Buka Kunci. Maksud
    // B-691 dipertahankan: tombol aksi baris yang tersisa (Buka
    // Kunci di kedua permukaan) wajib nonaktif saat sumber basi.
    expect(screen.queryByRole('button', { name: 'Aktifkan' })).toBeNull();
    const tombolStatus = screen.getAllByRole('button', { name: 'Buka Kunci' });
    expect(tombolStatus.length).toBeGreaterThan(0);
    tombolStatus.forEach((b) => expect(b).toBeDisabled());
  });

  it('sumber segar → tombol status aktif', async () => {
    renderHalaman();
    expect((await screen.findAllByText('terkunci-w22@routex.internal')).length).toBeGreaterThan(0);
    // Pasangan uji di atas pasca-FE-27: tombol aksinya Buka Kunci.
    const tombolStatus = await screen.findAllByRole('button', { name: 'Buka Kunci' });
    tombolStatus.forEach((b) => expect(b).not.toBeDisabled());
  });
});

// B-925: status kunci akun dinilai ulang terhadap waktu kini —
// kunci sementara yang habis dalam sesi panjang kehilangan tombol
// Buka Kuncinya tanpa render ulang dari luar.
describe('UsersPage — status kunci mengikuti waktu (B-925)', () => {
  it('locked_until lewat: tombol Buka Kunci menghilang setelah waktu berlalu', async () => {
    vi.useFakeTimers();
    try {
      const dasar = new Date('2026-11-12T00:00:00Z').getTime();
      vi.setSystemTime(dasar);
      mockList.mockResolvedValue({
        items: [
          {
            ...PENGGUNA_TERKUNCI,
            status: 'active',
            locked_until: new Date(dasar + 5 * 60_000).toISOString(),
          },
        ],
      });
      renderHalaman();
      await act(async () => {});
      expect(screen.getAllByText('terkunci-w22@routex.internal').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('button', { name: /Buka Kunci/ }).length).toBeGreaterThan(0);
      act(() => { vi.advanceTimersByTime(6 * 60_000); });
      expect(screen.queryByRole('button', { name: /Buka Kunci/ })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

// PR-8 ronde 2 (Blacksmith P2): sesudah ubah status, refresh
// daftar tertunda — baris lama masih tampil tetapi tombol
// status/hapus wajib terkunci (nonaktif + handler menolak).
describe('UsersPage — kunci refresh sesudah ubah status (PR-8 ronde 2)', () => {
  const PENGGUNA_AKTIF: User = {
    ...PENGGUNA_TERKUNCI,
    id: 'user-aktif-r2',
    email: 'aktif-r2@routex.internal',
    status: 'active',
    locked_until: undefined,
  } as User;

  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA_AKTIF] });
    mockUpdate.mockResolvedValue({});
    mockDelete.mockResolvedValue({});
  });

  it('respons daftar tertunda → Nonaktifkan + Hapus nonaktif, klik kedua ditolak', async () => {
    renderHalaman();
    // Tahap 5 Sistem: ubah status dan hapus tinggal di drawer Kelola.
    fireEvent.click((await screen.findAllByRole('button', { name: 'Kelola' }))[0]);
    const tombolNonaktif = await screen.findByRole('button', { name: 'Nonaktifkan' });
    expect(tombolNonaktif).not.toBeDisabled();

    // Refresh sesudah ubah status: daftar tertunda.
    let selesaikan!: (v: { items: User[] }) => void;
    mockList.mockImplementationOnce(
      () => new Promise<{ items: User[] }>((r) => { selesaikan = r; }),
    );
    fireEvent.click(tombolNonaktif);
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Nonaktifkan' }));

    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Nonaktifkan' })).toBeDisabled(),
    );
    expect(screen.getByRole('button', { name: /Hapus pengguna/ })).toBeDisabled();

    // Klik kedua selama refresh tertunda tidak menerbitkan
    // update/hapus atas baris basi.
    fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan' }));
    fireEvent.click(screen.getByRole('button', { name: /Hapus pengguna/ }));
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Ya, Hapus' })).toBeNull();

    // PR-8 ronde 3 (Blacksmith): kedua tombol Kelola (tabel + daftar
    // ponsel) ikut terkunci — openDetail menyalin nama lama ke isian
    // rename sehingga Simpan Nama membatalkan rename.
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    await vi.waitFor(() => expect(screen.queryByText('Kelola Pengguna')).toBeNull());
    const tombolKelola = screen.getAllByRole('button', { name: 'Kelola' });
    expect(tombolKelola.length).toBe(2);
    tombolKelola.forEach((b) => expect(b).toBeDisabled());
    tombolKelola.forEach((b) => fireEvent.click(b));
    expect(screen.queryByText('Kelola Pengguna')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Simpan Nama' })).toBeNull();

    // Refresh selesai → kunci Kelola lepas dan drawer bisa dibuka lagi.
    selesaikan({ items: [PENGGUNA_AKTIF] });
    await vi.waitFor(() =>
      screen.getAllByRole('button', { name: 'Kelola' }).forEach((b) => expect(b).not.toBeDisabled()),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);
    expect(await screen.findByText('Kelola Pengguna')).toBeInTheDocument();
  });
});
