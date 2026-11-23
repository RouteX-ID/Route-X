import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// FASE 36 — B-715 (W4-K4, Putaran Bersih #23): sensus mekanis
// gerbang aksi tulis Users atas daftar basi. Fase 35 (B-691)
// hanya membekukan tombol status; Hapus, Buka Kunci, dan aksi
// drawer Kelola (Cabut Sesi dkk. — satu akar) tetap menembak
// dari daftar basi. Fase 36: Buka Kunci NONAKTIF di tombol dan
// ketiga handler menolak di lapis kedua selama sumberBasi.
// (Simpan Peran / Simpan Nama / Setel Ulang Kata Sandi Paksa di
// drawer berpola handler yang sama dan ikut akar ini.)

const PENGGUNA_TERKUNCI: User = {
  id: 'user-w23',
  email: 'terkunci-w23@routex.internal',
  display_name: 'Pengguna W23',
  must_change_password: false,
  is_admin: false,
  permissions: [],
  status: 'locked',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as User;

const mockList = vi.fn();
const mockUnlock = vi.fn(async (_id: string) => PENGGUNA_TERKUNCI as User);
const mockDelete = vi.fn(async (_id: string) => ({}));
const mockRevoke = vi.fn(async (_id: string) => ({ status: 'revoked', count: 0 }));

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
      delete: (id: string) => mockDelete(id),
      forceResetPassword: async () => ({}),
      revokeSessions: (id: string) => mockRevoke(id),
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

async function muatHalaman() {
  renderHalaman();
  expect((await screen.findAllByText('terkunci-w23@routex.internal')).length).toBeGreaterThan(0);
}

// Induksi basi: Buka Kunci berhasil → muat ulang gagal →
// penanda data terakhir tampil, daftar lama tetap ter-render.
async function jadikanDaftarBasi() {
  await muatHalaman();
  mockList.mockRejectedValue(new Error('daftar pengguna 502'));
  const tombol = await screen.findAllByRole('button', { name: /Buka Kunci/ });
  fireEvent.click(tombol[0]);
  const konfirmasi = await screen.findByRole('button', { name: 'Ya, Buka Kunci' });
  fireEvent.click(konfirmasi);
  expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
  expect(mockUnlock).toHaveBeenCalledTimes(1);
}

describe('UsersPage — sensus gerbang aksi tulis atas daftar basi (B-715)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA_TERKUNCI] });
    mockUnlock.mockResolvedValue(PENGGUNA_TERKUNCI);
    mockDelete.mockResolvedValue({});
    mockRevoke.mockResolvedValue({ status: 'revoked', count: 0 });
  });

  it('sumber segar → Buka Kunci dan Hapus aktif', async () => {
    await muatHalaman();
    (await screen.findAllByRole('button', { name: /Buka Kunci/ })).forEach((b) =>
      expect(b).not.toBeDisabled(),
    );
    expect(
      screen.getAllByRole('button', { name: 'Hapus pengguna terkunci-w23@routex.internal' }).length,
    ).toBeGreaterThan(0);
  });

  it('daftar basi → Buka Kunci NONAKTIF dan tidak menulis kedua kali', async () => {
    await jadikanDaftarBasi();
    const tombol = screen.getAllByRole('button', { name: /Buka Kunci/ });
    expect(tombol.length).toBeGreaterThan(0);
    tombol.forEach((b) => expect(b).toBeDisabled());
    fireEvent.click(tombol[0]);
    expect(mockUnlock).toHaveBeenCalledTimes(1);
  });

  it('daftar basi → Hapus ditolak di handler (modal konfirmasi tidak pernah tampil, delete tidak terkirim)', async () => {
    await jadikanDaftarBasi();
    const hapus = screen.getAllByRole('button', {
      name: 'Hapus pengguna terkunci-w23@routex.internal',
    })[0];
    fireEvent.click(hapus);
    expect(screen.queryByRole('button', { name: 'Ya, Hapus' })).not.toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('daftar basi → Cabut Sesi di drawer Kelola ditolak di handler', async () => {
    await jadikanDaftarBasi();
    const kelola = screen.getAllByRole('button', { name: 'Kelola' })[0];
    fireEvent.click(kelola);
    const cabut = await screen.findByRole('button', { name: /Cabut Sesi/ });
    fireEvent.click(cabut);
    expect(screen.queryByRole('button', { name: 'Ya, Cabut' })).not.toBeInTheDocument();
    expect(mockRevoke).not.toHaveBeenCalled();
  });
});

// B-882 + B-888 (Putaran Bersih UI/UX #7): klaster istilah "password"
// yang terlihat pengguna di Users disamakan ke istilah dominan
// "kata sandi" (judul halaman "Kata Sandi Awal" dkk. sudah memakai
// kata sandi), dan header tabel "Role" menjadi "Peran".
const PENGGUNA_WAJIB_GANTI: User = {
  ...PENGGUNA_TERKUNCI,
  id: 'user-wajib',
  email: 'wajib-ganti@routex.internal',
  display_name: 'Pengguna Wajib Ganti',
  must_change_password: true,
  status: 'active',
} as User;

describe('UsersPage — istilah kata sandi & header Peran (B-882, B-888)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA_WAJIB_GANTI] });
  });

  it('header tabel "Peran" dan lencana "Wajib ganti kata sandi" (B-888, B-882)', async () => {
    renderHalaman();
    expect(
      (await screen.findAllByText('wajib-ganti@routex.internal')).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Peran' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Role' })).not.toBeInTheDocument();
    expect((await screen.findAllByText('Wajib ganti kata sandi')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Wajib ganti password')).not.toBeInTheDocument();
  });

  it('alur reset paksa memakai istilah kata sandi di seluruh titik terlihat (B-882)', async () => {
    renderHalaman();
    expect(
      (await screen.findAllByText('wajib-ganti@routex.internal')).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);

    // Label grup + teks bantuan + sakelar mata di seksi reset.
    // B-937: judul kini berasterisk selaras aria-required kontrolnya.
    expect(await screen.findByText('Setel Ulang Kata Sandi Paksa *')).toBeInTheDocument();
    expect(
      screen.getByText(/Mengirim kata sandi baru dan mencabut seluruh sesi/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lihat kata sandi' })).toBeInTheDocument();

    // W11-04 (B-1621): placeholder dipersingkat menjadi 'Sandi baru'
    // (veld sempit 142px @390); aria-label 'Kata sandi sementara'
    // tidak berubah — penyeleksi placeholder mengikuti string baru.
    fireEvent.change(screen.getByPlaceholderText('Sandi baru'), {
      target: { value: 'SandiBaru123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Setel Ulang' }));

    expect(await screen.findByText('Setel Ulang Kata Sandi Paksa?')).toBeInTheDocument();
    expect(
      screen.getByText('Kata sandi wajib-ganti@routex.internal diganti dan seluruh sesinya dicabut.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ya, Setel Ulang' }));

    expect(
      await screen.findByText(
        'Kata sandi disetel ulang, sesi dicabut. Sampaikan kata sandi sementara lewat jalur aman.',
      ),
    ).toBeInTheDocument();

    // Sapuan: tidak ada teks terlihat berbahasa "password" yang tersisa
    // pada halaman + drawer yang ter-render (atribut type="password"
    // bukan teks terlihat dan di luar sapuan ini).
    expect(screen.queryByText(/password/i)).not.toBeInTheDocument();
  });
});
