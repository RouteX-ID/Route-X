import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';

// Tahap 5 Sistem: strip KPI Pengguna dan drawer Kelola sebagai rumah
// tunggal aksi ubah status dan hapus.

const buat = (id: string, x: Partial<User>): User => ({
  id,
  email: `${id}@contoh.test`,
  display_name: `Akun ${id}`,
  status: 'active',
  must_change_password: false,
  is_admin: false,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...x,
});

const mockList = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      users: {
        list: () => mockList(),
        listAll: () => mockList(),
        get: async () => ({ roles: [], permissions: [] }),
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

const selKpi = (label: string) => {
  const strip = screen.getByTestId('ringkasan-pengguna');
  return within(strip).getByText(label).parentElement as HTMLElement;
};

describe('Pengguna — strip KPI dan drawer Kelola (tahap 5)', () => {
  beforeEach(() => {
    mockList.mockReset();
  });

  it('KPI dihitung dari daftar yang sama dengan tabel', async () => {
    mockList.mockResolvedValue({
      items: [
        buat('a', { is_admin: true }),
        buat('b', { status: 'disabled' }),
        buat('c', { locked_until: new Date(Date.now() + 600_000).toISOString() }),
      ],
    });
    renderHalaman();
    await screen.findAllByText('a@contoh.test');
    expect(selKpi('Total akun')).toHaveTextContent('3');
    expect(selKpi('Admin')).toHaveTextContent('1');
    expect(selKpi('Nonaktif')).toHaveTextContent('1');
    expect(selKpi('Terkunci')).toHaveTextContent('1');
  });

  it('daftar gagal dimuat: KPI "—", bukan 0', async () => {
    mockList.mockRejectedValue(new Error('daftar pengguna 502'));
    renderHalaman();
    await screen.findAllByText(/daftar pengguna 502/);
    expect(selKpi('Total akun')).toHaveTextContent('—');
    expect(selKpi('Terkunci')).toHaveTextContent('—');
  });

  it('drawer Kelola menyebut nama akun, keadaan terkunci, dan memuat aksi status serta hapus', async () => {
    mockList.mockResolvedValue({
      items: [buat('c', { locked_until: new Date(Date.now() + 600_000).toISOString() })],
    });
    renderHalaman();
    await screen.findAllByText('c@contoh.test');
    expect(screen.queryByRole('button', { name: /Nonaktifkan|Hapus pengguna/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Kelola/ })[0]);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('Akun c')).toBeInTheDocument();
    expect(within(drawer).getByText('Terkunci sementara (gagal masuk)')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Buka Kunci/ })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Nonaktifkan/ })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: /Hapus pengguna/ })).toBeInTheDocument();
  });
});
