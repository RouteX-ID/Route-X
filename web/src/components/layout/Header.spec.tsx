import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Header } from './Header';
import { aturBahasaAktif } from '../../lib/bahasa/inti';

const mockUseAuth = vi.fn();
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

// Status gateway kini diturunkan dari endpoint overview nyata (B-224);
// mock-nya dikendalikan per test.
const overviewMock = vi.fn();
vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    // Tiruan ApiError klien asli (client.ts) — hook status gateway
    // membedakan 403 izin dari kegagalan jaringan lewat kelas ini
    // (B-1540; pola B-1532).
    ApiError: ApiErrorMock,
    api: {
      system: {
        overview: () => overviewMock(),
      },
    },
  };
});

import { ApiError } from '../../api/client';

describe('Header Component — Glassmorphic SOTA 2026', () => {
  beforeEach(() => {
    overviewMock.mockReset();
    overviewMock.mockResolvedValue({ pid: 1 });
    mockUseAuth.mockReturnValue({
      principal: {
        user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'SuperAdmin' },
        roles: ['Administrator'],
      },
    });
  });

  it('merender title, subtitle breadcrumb, dan telemetry radar online', async () => {
    const handleOpenMobile = vi.fn();
    render(
      <Header
        title="Perutean & Failover"
        subtitle="Gateway Pipeline"
        onOpenMobileMenu={handleOpenMobile}
      />
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Perutean & Failover' })).toBeInTheDocument();
    expect(screen.getByText('Gateway Pipeline')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /status telemetri gateway/i })).toBeInTheDocument();
    // "Gateway Aktif" hanya muncul SESUDAH overview benar-benar
    // menjawab (B-224) — bukan teks statis sejak render pertama.
    expect(await screen.findByText('Gateway Aktif')).toBeInTheDocument();
  });

  it('overview gagal → status "Gateway Tidak Tersedia", bukan online karangan (B-224)', async () => {
    overviewMock.mockRejectedValue(new Error('api tidak terjangkau'));
    render(<Header title="Dashboard" onOpenMobileMenu={vi.fn()} />);
    expect(await screen.findByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    expect(screen.queryByText('Gateway Aktif')).not.toBeInTheDocument();
  });

  it('overview ditolak 403 (non-admin) → "Akses Ditolak", BUKAN "Gateway Tidak Tersedia" (B-1540)', async () => {
    overviewMock.mockRejectedValue(
      new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.')
    );
    render(<Header title="Dashboard" onOpenMobileMenu={vi.fn()} />);
    expect(await screen.findByText('Akses Ditolak')).toBeInTheDocument();
    expect(screen.queryByText('Gateway Tidak Tersedia')).not.toBeInTheDocument();
    expect(screen.queryByText('Gateway Aktif')).not.toBeInTheDocument();
  });

  it('overview gagal 5xx → tetap "Gateway Tidak Tersedia" (B-1540)', async () => {
    overviewMock.mockRejectedValue(new ApiError(503, 'service_unavailable', 'Layanan tidak tersedia.'));
    render(<Header title="Dashboard" onOpenMobileMenu={vi.fn()} />);
    expect(await screen.findByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    expect(screen.queryByText('Akses Ditolak')).not.toBeInTheDocument();
  });

  // D02 (studi zip kedua): aria-label wadah status tidak boleh menimpa
  // nilai status — nama aksesibel wajib memuat nilai aktifnya, empat
  // keadaan, kedua bahasa. Store status tingkat modul (useGatewayStatus)
  // mengunci sedangMemuat pada promise menggantung keadaan memeriksa,
  // jadi tiap kasus memuat modul segar.
  describe('D02: nama aksesibel status memuat nilai status', () => {
    afterEach(() => aturBahasaAktif('id'));

    const kasus = [
      {
        nama: 'memeriksa',
        atur: () => overviewMock.mockReturnValue(new Promise(() => {})),
        id: 'Status Telemetri Gateway: Memeriksa Gateway…',
        en: 'Gateway Telemetry Status: Checking Gateway…',
        tunggu: null,
      },
      {
        nama: 'online',
        atur: () => overviewMock.mockResolvedValue({ pid: 1 }),
        id: 'Status Telemetri Gateway: Gateway Aktif',
        en: 'Gateway Telemetry Status: Gateway Online',
        tunggu: { id: 'Gateway Aktif', en: 'Gateway Online' },
      },
      {
        nama: 'terbatas (403)',
        atur: (KelasGalat: typeof ApiError) =>
          overviewMock.mockRejectedValue(
            new KelasGalat(403, 'insufficient_permissions', 'Ditolak.')
          ),
        id: 'Status Telemetri Gateway: Akses Ditolak',
        en: 'Gateway Telemetry Status: Access Denied',
        tunggu: { id: 'Akses Ditolak', en: 'Access Denied' },
      },
      {
        nama: 'offline',
        atur: () => overviewMock.mockRejectedValue(new Error('api tidak terjangkau')),
        id: 'Status Telemetri Gateway: Gateway Tidak Tersedia',
        en: 'Gateway Telemetry Status: Gateway Unavailable',
        tunggu: { id: 'Gateway Tidak Tersedia', en: 'Gateway Unavailable' },
      },
    ] as const;

    for (const k of kasus) {
      for (const bahasa of ['id', 'en'] as const) {
        it(`${k.nama} (${bahasa})`, async () => {
          vi.resetModules();
          const { Header: HeaderSegar } = await import('./Header');
          const { ApiError: ApiErrorSegar } = await import('../../api/client');
          const { aturBahasaAktif: aturSegar } = await import('../../lib/bahasa/inti');
          aturSegar(bahasa);
          k.atur(ApiErrorSegar);
          render(<HeaderSegar title="Dashboard" onOpenMobileMenu={vi.fn()} />);
          if (k.tunggu) await screen.findByText(k.tunggu[bahasa]);
          expect(screen.getByRole('status', { name: k[bahasa] })).toBeInTheDocument();
          aturSegar('id');
        });
      }
    }
  });

  it('membuka mobile menu saat hamburger ditekan', () => {
    const handleOpenMobile = vi.fn();
    render(
      <Header
        title="Dashboard"
        onOpenMobileMenu={handleOpenMobile}
      />
    );

    const menuBtn = screen.getByLabelText(/buka menu navigasi/i);
    fireEvent.click(menuBtn);
    expect(handleOpenMobile).toHaveBeenCalledTimes(1);
  });

  it('MR-E: tombol hamburger bergerbang md (768px), bukan lg', () => {
    render(
      <Header
        title="Dashboard"
        onOpenMobileMenu={vi.fn()}
      />
    );
    const menuBtn = screen.getByLabelText(/buka menu navigasi/i);
    expect(menuBtn.classList.contains('md:hidden')).toBe(true);
    expect(menuBtn.classList.contains('lg:hidden')).toBe(false);
  });

  it('menampilkan tombol command palette dan memicu callback saat ditekan', () => {
    const handlePalette = vi.fn();
    render(
      <Header
        title="Dashboard"
        onOpenMobileMenu={vi.fn()}
        onOpenCommandPalette={handlePalette}
      />
    );

    const paletteBtn = screen.getByLabelText(/buka palet perintah cepat \(ctrl\+k atau ⌘k\)/i);
    expect(paletteBtn).toBeInTheDocument();
    fireEvent.click(paletteBtn);
    expect(handlePalette).toHaveBeenCalledTimes(1);
  });

  it('B-839: brand "Route-X" tidak membelah kata (shrink-0 + whitespace-nowrap)', () => {
    render(
      <Header
        title="Dashboard"
        onOpenMobileMenu={vi.fn()}
      />
    );
    const brand = screen.getByText('Route-X');
    // Tanda hubung adalah peluang patah baris lunak: tanpa kedua kelas
    // ini flex header ponsel membelah brand menjadi "Route-" / "X".
    expect(brand.classList.contains('whitespace-nowrap')).toBe(true);
    expect(brand.classList.contains('shrink-0')).toBe(true);
  });

  // Refaktor UI/UX Des 2026: pil peran dibuang dari tajuk — peran sudah
  // tampil di baris akun bilah sisi (Sidebar.spec mengunci "SuperAdmin"
  // di sana). Tajuk kini membawa segmen grup peta navigasi.
  it('tidak menggandakan pil peran; segmen pertama remah = grup navigasi', () => {
    const { rerender } = render(
      <Header
        title="Dashboard"
        onOpenMobileMenu={vi.fn()}
      />
    );
    expect(screen.queryByText('Administrator')).toBeNull();
    // Tanpa grup (rute asing) merek tetap tampil.
    expect(screen.getByText('Route-X')).toBeInTheDocument();
    rerender(<Header title="Penyedia" grup="Gateway" onOpenMobileMenu={vi.fn()} />);
    const grup = screen.getByText('Gateway');
    expect(screen.queryByText('Route-X')).toBeNull();
    expect(grup.closest('nav')).toHaveAttribute('aria-label', 'Jalur navigasi');
    expect(grup.classList.contains('whitespace-nowrap')).toBe(true);
    expect(grup.classList.contains('shrink-0')).toBe(true);
  });

  it('B-935: tooltip tombol cari hanya-ponsel disembunyikan di layar kecil (hideOnMobile, keluarga B-874)', async () => {
    render(
      <Header
        title="Dashboard"
        onOpenMobileMenu={vi.fn()}
        onOpenCommandPalette={vi.fn()}
      />
    );
    // Tombol ini ber-kelas sm:hidden — secara konstruksi ia HANYA
    // tampil di ponsel, konteks yang oleh B-874 diwajibkan bebas
    // tooltip hover; gelembungnya pun menjanjikan ⌘K pada perangkat
    // tanpa papan ketik ⌘. Mengikuti pola spec B-874 (Drawer.spec):
    // gelembung tetap muncul saat hover, tetapi ber-max-sm:hidden.
    const tombolCari = screen.getByRole('button', { name: 'Buka Palet Perintah Cepat' });
    fireEvent.mouseEnter(tombolCari.parentElement!);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Cari Cepat (⌘K)');
    expect(tooltip.className).toContain('max-sm:hidden');
  });
});
