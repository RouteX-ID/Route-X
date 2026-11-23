import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// Putaran Bersih UI/UX #19 — MR-4:
// - B-1049 (Lane 3 K-08): drawer Kelola Users — Reset Sandi & Cabut
//   Sesi tanpa keadaan pending apa pun (kontras Simpan Nama/Peran di
//   drawer yang sama yang berpenjaga penuh). Spec mengunci pending +
//   disabled + lapis 1: selama aksi berjalan tombol nonaktif dan
//   klik kedua tidak membuka konfirmasi / tidak memanggil API lagi.
// - B-1053 (Lane 3 K-12): drawer Kelola tanpa penjaga perubahan
//   belum tersimpan — menutup drawer sesudah mengedit nama /
//   mengetik sandi sementara membuang edit senyap. Spec mengunci:
//   tutup saat kotor memicu konfirmasi buang; menolak konfirmasi
//   menjaga drawer tetap terbuka; menyetujui menutupnya.
// Perpustakaan asli (ToastProvider & FocusTrap nyata, tanpa mock
// FocusTrap). MERAH di basis 21064052, HIJAU sesudah perbaikan.

const PENGGUNA: User = {
  id: 'user-1',
  email: 'operator@routex.internal',
  display_name: 'Operator Uji',
  status: 'active',
  must_change_password: false,
  is_admin: false,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  roles: ['User'],
};

const mockList = vi.fn(async () => ({ items: [PENGGUNA] as User[] }));
const mockGet = vi.fn(async () => ({ roles: ['User'], permissions: [] as string[] }));
const mockForceReset = vi.fn();
const mockRevoke = vi.fn();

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
      get: (...a: unknown[]) => mockGet(...(a as [])),
      create: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
      forceResetPassword: (...a: unknown[]) => mockForceReset(...a),
      revokeSessions: (...a: unknown[]) => mockRevoke(...a),
      unlock: vi.fn(async () => ({})),
    },
  },
}));

const SANDI_SAH = 'KucingTerbang42!';

const renderDanBukaKelola = async () => {
  render(
    <ToastProvider>
      <UsersPage />
    </ToastProvider>,
  );
  const tombolKelola = await screen.findAllByRole('button', { name: /^Kelola$/ });
  fireEvent.click(tombolKelola[0]);
  // Drawer terbuka penuh sesudah detail termuat.
  await screen.findByRole('button', { name: /^Cabut Sesi$/ });
};

function tundaPadaFn(fn: typeof mockForceReset) {
  let resolve!: (v: Record<string, unknown>) => void;
  const promise = new Promise<Record<string, unknown>>((r) => {
    resolve = r;
  });
  fn.mockImplementation(() => promise);
  return { resolve };
}

describe('UsersPage — pending Reset Sandi & Cabut Sesi (B-1049)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
    mockForceReset.mockResolvedValue({});
    mockRevoke.mockResolvedValue({ status: 'revoked', count: 2 });
  });

  it('setel ulang berjalan: tombol Setel Ulang nonaktif + loading, klik kedua tidak memanggil API lagi', async () => {
    const { resolve } = tundaPadaFn(mockForceReset);
    await renderDanBukaKelola();

    fireEvent.change(screen.getByLabelText('Kata sandi sementara'), {
      target: { value: SANDI_SAH },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Setel Ulang$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Setel Ulang' }));

    await waitFor(() => {
      expect(mockForceReset).toHaveBeenCalledTimes(1);
    });
    const tombolReset = screen.getByRole('button', { name: /^Setel Ulang$/ });
    expect(tombolReset).toBeDisabled();
    fireEvent.click(tombolReset);
    expect(mockForceReset).toHaveBeenCalledTimes(1);
    // Konfirmasi kedua tidak boleh terbuka lagi.
    expect(screen.queryByRole('button', { name: 'Ya, Setel Ulang' })).toBeNull();

    await act(async () => {
      resolve({});
    });
  });

  it('cabut sesi berjalan: tombol Cabut Sesi nonaktif + loading, klik kedua tidak memanggil API lagi', async () => {
    const { resolve } = tundaPadaFn(mockRevoke);
    await renderDanBukaKelola();

    fireEvent.click(screen.getByRole('button', { name: /^Cabut Sesi$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Cabut' }));

    await waitFor(() => {
      expect(mockRevoke).toHaveBeenCalledTimes(1);
    });
    const tombolCabut = screen.getByRole('button', { name: /^Cabut Sesi$/ });
    expect(tombolCabut).toBeDisabled();
    fireEvent.click(tombolCabut);
    expect(mockRevoke).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Ya, Cabut' })).toBeNull();

    await act(async () => {
      resolve({ status: 'revoked', count: 2 });
    });
  });
});

describe('UsersPage — penjaga perubahan drawer Kelola (B-1053)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
  });

  it('nama diubah lalu Tutup: konfirmasi buang tampil; menolaknya menjaga drawer terbuka', async () => {
    await renderDanBukaKelola();

    fireEvent.change(screen.getByLabelText('Nama tampilan baru'), {
      target: { value: 'Nama Berubah' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));

    const tombolBuang = await screen.findByRole('button', { name: 'Ya, Buang Perubahan' });
    expect(screen.getByRole('button', { name: /^Cabut Sesi$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tetap di Sini' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Ya, Buang Perubahan' })).toBeNull();
    });
    expect(screen.getByRole('button', { name: /^Cabut Sesi$/ })).toBeInTheDocument();
    expect(tombolBuang).not.toBeInTheDocument();
  });

  it('sandi sementara diketik lalu Tutup & buang disetujui: drawer tertutup', async () => {
    await renderDanBukaKelola();

    fireEvent.change(screen.getByLabelText('Kata sandi sementara'), {
      target: { value: SANDI_SAH },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Buang Perubahan' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Cabut Sesi$/ })).toBeNull();
    });
  });

  it('tanpa perubahan: Tutup langsung menutup tanpa konfirmasi', async () => {
    await renderDanBukaKelola();

    fireEvent.click(screen.getByRole('button', { name: /^Tutup$/ }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Cabut Sesi$/ })).toBeNull();
    });
    expect(screen.queryByRole('button', { name: 'Ya, Buang Perubahan' })).toBeNull();
  });
});
