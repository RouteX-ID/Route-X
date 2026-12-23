import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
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
        update: async () => ({}),
        delete: (id: string) => mockDelete(id),
        forceResetPassword: async () => ({}),
        revokeSessions: (id: string) => mockRevoke(id),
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
    // Tahap 5 Sistem: Hapus tinggal di drawer Kelola.
    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);
    expect(
      await screen.findByRole('button', { name: 'Hapus pengguna terkunci-w23@routex.internal' }),
    ).not.toBeDisabled();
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
    // Tahap 5 Sistem: Hapus tinggal di drawer Kelola. Drawer dibuka
    // selagi daftar segar, lalu Buka Kunci dari drawer itu sendiri
    // membuat daftarnya basi — Hapus wajib ikut terkunci.
    await muatHalaman();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);
    const drawer = within(await screen.findByRole('dialog'));
    mockList.mockRejectedValue(new Error('daftar pengguna 502'));
    fireEvent.click(await drawer.findByRole('button', { name: 'Buka Kunci' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Buka Kunci' }));
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    const hapus = drawer.getByRole('button', {
      name: 'Hapus pengguna terkunci-w23@routex.internal',
    });
    expect(hapus).toBeDisabled();
    fireEvent.click(hapus);
    expect(screen.queryByRole('button', { name: 'Ya, Hapus' })).not.toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('daftar basi → Kelola terkunci, drawer tidak terbuka, Cabut Sesi tak terjangkau', async () => {
    // PR-8 ronde 3 (Blacksmith) supersesi sadar: dulu drawer
    // Kelola masih bisa dibuka dari daftar basi dan hanya
    // handler Cabut Sesi yang menolak; kini pembukanya sendiri
    // terkunci (openDetail menyalin nama basi ke isian rename),
    // jadi permukaan tulis drawer tak terjangkau sama sekali.
    await jadikanDaftarBasi();
    const kelola = screen.getAllByRole('button', { name: 'Kelola' });
    expect(kelola.length).toBe(2);
    kelola.forEach((b) => expect(b).toBeDisabled());
    kelola.forEach((b) => fireEvent.click(b));
    expect(screen.queryByText('Kelola Pengguna')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cabut Sesi/ })).not.toBeInTheDocument();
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

// B-1864: tombol mata "Lihat kata sandi" panel Setel Ulang Kata Sandi
// Paksa di drawer Kelola disamakan ke pola keluarga B-1833 — 44px di
// ponsel, kembali h-7 w-7 di desktop (sm:min-h-0 sm:min-w-0 sm:h-7
// sm:w-7); posisi right-2 + padding visual ikon p-1.5 dipertahankan.
// jsdom tidak menghitung gaya Tailwind, jadi bukti berupa kelas yang
// dirender (preseden B-1704, B-819, B-1833).
describe('UsersPage — tombol mata Setel Ulang 44px di ponsel (B-1864)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA_WAJIB_GANTI] });
  });

  it('tombol "Lihat kata sandi" punya lantai 44px di ponsel, 28px di desktop', async () => {
    renderHalaman();
    expect(
      (await screen.findAllByText('wajib-ganti@routex.internal')).length,
    ).toBeGreaterThan(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Kelola' })[0]);
    expect(await screen.findByText('Setel Ulang Kata Sandi Paksa *')).toBeInTheDocument();

    const tombol = screen.getByRole('button', { name: 'Lihat kata sandi' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    expect(kelas).toContain('sm:min-h-0');
    expect(kelas).toContain('sm:min-w-0');
    expect(kelas).toContain('sm:h-7');
    expect(kelas).toContain('sm:w-7');
    // Tidak ada lagi ukuran 28px tanpa prefiks (keadaan lama).
    expect(kelas).not.toContain('min-h-[28px]');
    expect(kelas).not.toContain('min-w-[28px]');
    // Posisi + padding visual ikon dipertahankan.
    expect(kelas).toContain('right-2');
    expect(kelas).toContain('p-1.5');
    expect(kelas).toContain('top-1/2');
    expect(kelas).toContain('-translate-y-1/2');
    // Ronde 1 Neon PR #83: kursor penunjuk + ikon tersembunyi dari
    // pembaca layar, samakan dengan tombol mata Tambah Pengguna.
    expect(kelas).toContain('cursor-pointer');
    expect(tombol.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    // Ronde 1 Neon PR #83: input Sandi baru ber-padding kanan pr-14
    // ponsel / pr-10 desktop agar teks tak masuk bawah hitbox tombol
    // mata (44px + right-2 = 52px ≤ 56px); desktop 28px + right-2
    // = 36px ≤ pr-10 (40px).
    const inputSandi = screen.getByPlaceholderText('Sandi baru') as HTMLInputElement;
    const kelasInput = inputSandi.className.split(/\s+/);
    expect(kelasInput).toContain('pr-14');
    expect(kelasInput).toContain('sm:pr-10');
    expect(kelasInput).not.toContain('pr-10');
  });
});
