import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';

// B-1540: indikator status gateway di footer Sidebar diturunkan dari
// useGatewayStatus (overview nyata). Untuk non-admin overview selalu
// menolak 403 (B-102) padahal gateway hidup — indikator wajib
// menampilkan keadaan izin ("Akses Ditolak"), BUKAN "Gateway Tidak
// Tersedia". Kegagalan jaringan/5xx tetap "Gateway Tidak Tersedia"
// dan jawaban 200 tetap "Gateway Aktif".
//
// Refaktor UI/UX Des 2026: indikator status dibuang dari footer Sidebar
// — Header adalah SATU-SATUNYA tempat status gateway di kerangka (dulu
// keduanya menampilkan fakta yang sama berdampingan). Keempat kasus
// B-1540 di bawah kini dikunci pada kerangka Sidebar + Header yang
// dirender bersama: status tampil tepat sekali (di Header), dengan
// pembedaan 403/offline/5xx/200 yang sama.

const mockLogout = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

const overviewMock = vi.fn();
vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    // Tiruan ApiError klien asli (client.ts) — pola B-1532.
    ApiError: ApiErrorMock,
    api: {
      system: {
        overview: () => overviewMock(),
      },
    },
  };
});

import { ApiError } from '../../api/client';

function renderSidebar() {
  return render(
    <>
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={false} setIsMobileOpen={vi.fn()} />
      <Header title="Dasbor" onOpenMobileMenu={vi.fn()} />
    </>,
  );
}

// Teks status tampil tepat sekali dan berada di dalam Header (bukan di
// bilah sisi).
function statusDiHeaderSaja(teks: string) {
  const semua = screen.getAllByText(teks);
  expect(semua).toHaveLength(1);
  expect(semua[0].closest('header')).not.toBeNull();
  expect(screen.getByLabelText('Bilah Sisi Navigasi').textContent).not.toContain(teks);
}

describe('B-1540 Sidebar — status gateway membedakan 403 izin dari offline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    overviewMock.mockReset();
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-2', display_name: 'Pengguna Biasa', email: 'user@routex.local' },
      principal: { roles: ['User'] },
      logout: mockLogout,
    });
  });

  it('overview ditolak 403 → "Akses Ditolak", BUKAN "Gateway Tidak Tersedia"', async () => {
    overviewMock.mockRejectedValue(
      new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.')
    );
    renderSidebar();
    expect(await screen.findByText('Akses Ditolak')).toBeInTheDocument();
    statusDiHeaderSaja('Akses Ditolak');
    statusDiHeaderSaja('Terbatas');
    expect(screen.queryByText('Gateway Tidak Tersedia')).not.toBeInTheDocument();
    expect(screen.queryByText('Gateway Aktif')).not.toBeInTheDocument();
  });

  it('overview gagal jaringan → tetap "Gateway Tidak Tersedia"', async () => {
    overviewMock.mockRejectedValue(new Error('api tidak terjangkau'));
    renderSidebar();
    expect(await screen.findByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    statusDiHeaderSaja('Gateway Tidak Tersedia');
    expect(screen.queryByText('Akses Ditolak')).not.toBeInTheDocument();
  });

  it('overview gagal 5xx → tetap "Gateway Tidak Tersedia"', async () => {
    overviewMock.mockRejectedValue(new ApiError(503, 'service_unavailable', 'Layanan tidak tersedia.'));
    renderSidebar();
    expect(await screen.findByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    statusDiHeaderSaja('Gateway Tidak Tersedia');
    expect(screen.queryByText('Akses Ditolak')).not.toBeInTheDocument();
  });

  it('overview menjawab → "Gateway Aktif"', async () => {
    overviewMock.mockResolvedValue({ pid: 1 });
    renderSidebar();
    await act(async () => {});
    expect(await screen.findByText('Gateway Aktif')).toBeInTheDocument();
    statusDiHeaderSaja('Gateway Aktif');
    expect(screen.queryByText('Akses Ditolak')).not.toBeInTheDocument();
  });
});
