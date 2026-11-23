import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// B-1020 (Putaran Bersih UI/UX #18, Lane 3 K-02): form buat pengguna —
// Email & Nama Tampilan bertanda wajib tetapi tanpa validasi klien dan
// tanpa galat inline (hanya kata sandi yang diperiksa per-field).
// Spec ini MERAH di basis (submit kosong memanggil api.users.create
// tanpa satu pun role="alert" untuk email/nama) dan HIJAU sesudah
// validasi per-field + GalatField disamakan dengan field sandi.

const mockCreate = vi.fn(async () => ({}));
const mockList = vi.fn(async () => ({ items: [] as User[] }));

vi.mock('focus-trap-react', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return { FocusTrap: Passthrough, default: Passthrough };
});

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
      get: vi.fn(async () => ({ roles: [], permissions: [] })),
      create: (...args: unknown[]) => mockCreate(...(args as [])),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => ({})),
      forceResetPassword: vi.fn(async () => ({})),
      revokeSessions: vi.fn(async () => ({ status: 'revoked', count: 0 })),
      unlock: vi.fn(async () => ({})),
    },
  },
}));

const SANDI_SAH = 'KucingTerbang42!';

const renderDanBukaForm = async () => {
  render(
    <ToastProvider>
      <UsersPage />
    </ToastProvider>,
  );
  const tombol = await screen.findByRole('button', { name: /Tambah Pengguna/ });
  fireEvent.click(tombol);
  return {
    email: document.getElementById('new-user-email') as HTMLInputElement,
    nama: document.getElementById('new-user-name') as HTMLInputElement,
    sandi: document.getElementById('new-user-password') as HTMLInputElement,
  };
};

describe('UsersPage — validasi Email & Nama form buat pengguna (B-1020)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [] });
    mockCreate.mockResolvedValue({});
  });

  it('email & nama kosong (sandi sah): API tidak terpanggil, kedua field bergalat inline terasosiasi', async () => {
    const { email, nama, sandi } = await renderDanBukaForm();
    fireEvent.change(sandi, { target: { value: SANDI_SAH } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pengguna/ }));

    expect(mockCreate).not.toHaveBeenCalled();
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-describedby')).toBe('new-user-email-galat');
    expect(nama.getAttribute('aria-invalid')).toBe('true');
    expect(nama.getAttribute('aria-describedby')).toBe('new-user-name-galat');
    const galatEmail = document.getElementById('new-user-email-galat');
    const galatNama = document.getElementById('new-user-name-galat');
    expect(galatEmail?.getAttribute('role')).toBe('alert');
    expect(galatEmail?.textContent).toContain('wajib diisi');
    expect(galatNama?.getAttribute('role')).toBe('alert');
    expect(galatNama?.textContent).toContain('wajib diisi');
  });

  it('format email rusak: galat format inline di field email saja, API tidak terpanggil', async () => {
    const { email, nama, sandi } = await renderDanBukaForm();
    fireEvent.change(email, { target: { value: 'bukan-email' } });
    fireEvent.change(nama, { target: { value: 'Pengguna Baru' } });
    fireEvent.change(sandi, { target: { value: SANDI_SAH } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pengguna/ }));

    expect(mockCreate).not.toHaveBeenCalled();
    expect(document.getElementById('new-user-email-galat')?.textContent).toContain('tidak valid');
    expect(nama.getAttribute('aria-invalid')).toBeNull();
    expect(document.getElementById('new-user-name-galat')).toBeNull();
  });

  it('semua field sah: API terpanggil tepat sekali dengan email/nama ter-trim', async () => {
    const { email, nama, sandi } = await renderDanBukaForm();
    fireEvent.change(email, { target: { value: '  baru@routex.internal ' } });
    fireEvent.change(nama, { target: { value: ' Pengguna Baru ' } });
    fireEvent.change(sandi, { target: { value: SANDI_SAH } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Pengguna/ }));

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'baru@routex.internal', name: 'Pengguna Baru' }),
    );
  });
});
