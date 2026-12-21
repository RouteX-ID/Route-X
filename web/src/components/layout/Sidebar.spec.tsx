import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { Sidebar } from './Sidebar';
import { Drawer } from '../common/Drawer';

const mockLogout = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

// B-142: Sidebar memuat jumlah tool CLI lewat efek (muatJumlahToolCli →
// api.cli.detected → fetch nyata). Tanpa mock ini, fetch relatif itu
// berdasar URL happy-dom (http://localhost:3000) dan benar-benar mencoba
// membuka koneksi jaringan — kegagalannya dicetak happy-dom sendiri ke
// stderr sebagai blok `AggregateError: ECONNREFUSED ::1:3000` berlabel
// "unknown test" sesudah berkas selesai. Nilai null adalah jalur sah
// "gagal muat → badge disembunyikan" dari lib/cliCount (lihat
// cliCount.spec.ts untuk perilaku muatnya sendiri). Karena mock ini
// menyelesaikan promise-nya, tiap test mengosongkan antrean promise di
// dalam act(async) sesudah render (pola B-138) agar penyelesaian efek
// badge itu tidak mendarat sebagai pembaruan state di luar act.
vi.mock('../../lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

describe('Sidebar Component — Obsidian Glass SOTA 2026', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
  });

  it('merender branding Route-X, grup menu navigasi, dan user info', async () => {
    const handleNavigate = vi.fn();
    const handleSetMobile = vi.fn();

    render(
      <Sidebar
        currentPath="/"
        onNavigate={handleNavigate}
        isMobileOpen={false}
        setIsMobileOpen={handleSetMobile}
      />
    );
    await act(async () => {});

    expect(screen.getByRole('button', { name: /route-x beranda/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dasbor' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Penyedia' })).toBeInTheDocument();
    expect(screen.getByText('Architect Bob')).toBeInTheDocument();
    expect(screen.getByText('SuperAdmin')).toBeInTheDocument();
  });

  it('menavigasi saat salah satu item menu diklik', async () => {
    const handleNavigate = vi.fn();
    const handleSetMobile = vi.fn();

    render(
      <Sidebar
        currentPath="/"
        onNavigate={handleNavigate}
        isMobileOpen={true}
        setIsMobileOpen={handleSetMobile}
      />
    );
    await act(async () => {});

    const providersBtn = screen.getByRole('button', { name: 'Penyedia' });
    fireEvent.click(providersBtn);

    // Refaktor UI/UX Des 2026: rute kanonis Penyedia kini /gateway/providers.
    expect(handleNavigate).toHaveBeenCalledWith('/gateway/providers');
    expect(handleSetMobile).toHaveBeenCalledWith(false);
  });

  it('menandai item aktif dengan aria-current="page"', async () => {
    render(
      <Sidebar
        currentPath="/gateway/routing"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});

    // Refaktor UI/UX Des 2026: menu bernama "Perutean" (failover adalah
    // isi halaman, bukan nama menu).
    const routingBtn = screen.getByRole('button', { name: 'Perutean' });
    expect(routingBtn).toHaveAttribute('aria-current', 'page');
  });

  // PR-F1 — FE-40 (issue #49): rute ber-query tetap menandai menu
  // induknya aktif (perbandingan memotong '?query').
  it('menandai item aktif pada rute ber-query (?tab=limits)', async () => {
    render(
      <Sidebar
        currentPath="/access/budgets?tab=limits"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});

    const budgetsBtn = screen.getByRole('button', { name: 'Anggaran & Batas Laju' });
    expect(budgetsBtn).toHaveAttribute('aria-current', 'page');
  });

  it('memanggil fungsi logout saat tombol keluar ditekan', async () => {
    render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});

    const logoutBtn = screen.getByRole('button', { name: /keluar dari akun/i });
    fireEvent.click(logoutBtn);
    expect(mockLogout).toHaveBeenCalledTimes(1);
  });

  // B-817 dulu memberi drawer navigasi mobile jalur tutup Escape
  // seperti drawer lain. B-1522 (keputusan Arpay 18 Nov 2026)
  // membuang jalur itu — fitur Escape dihilangkan dari seluruh
  // aplikasi (satu-satunya pengecualian: Select menutup dropdown/sheet-nya sendiri, B-1775); yang
  // dikunci kini adalah Escape TIDAK menutup drawer
  // navigasi (pendaftaran tumpukan overlay-nya tetap berjalan).
  it('B-1522: Escape TIDAK menutup drawer navigasi mobile yang terbuka', async () => {
    const handleSetMobile = vi.fn();
    render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={true}
        setIsMobileOpen={handleSetMobile}
      />
    );
    await act(async () => {});

    fireEvent.keyDown(screen.getByRole('button', { name: 'Dasbor' }), { key: 'Escape' });
    expect(handleSetMobile).not.toHaveBeenCalledWith(false);
    expect(handleSetMobile).not.toHaveBeenCalled();
  });

  it('B-1522: Escape tidak menutup sidebar mobile maupun Drawer di atasnya', async () => {
    const handleSetMobile = vi.fn();
    const onCloseDrawer = vi.fn();
    render(
      <>
        <Sidebar
          currentPath="/"
          onNavigate={vi.fn()}
          isMobileOpen={true}
          setIsMobileOpen={handleSetMobile}
        />
        <Drawer isOpen onClose={onCloseDrawer} title="Drawer Atas">
          <p>Isi drawer</p>
        </Drawer>
      </>
    );
    await act(async () => {});

    const tombolTutup = screen.getByRole('button', { name: 'Tutup panel' });
    fireEvent.keyDown(tombolTutup, { key: 'Escape' });
    expect(onCloseDrawer).not.toHaveBeenCalled();
    expect(handleSetMobile).not.toHaveBeenCalledWith(false);
  });

  // B-828: FocusTrap asli mengurung fokus di dalam drawer navigasi
  // mobile yang terbuka — fokus yang mencoba keluar (fokus dipindah ke
  // elemen di luar <aside>) ditarik kembali ke dalam; dan aktivasi trap
  // memindahkan fokus masuk. Spec ini SENGAJA memakai focus-trap-react
  // asli (tidak di-mock), sama seperti pengunci Drawer/Modal.
  it('B-828: fokus terkurung di dalam sidebar mobile yang terbuka (FocusTrap asli)', async () => {
    render(
      <>
        <button type="button">Di Luar Sidebar</button>
        <Sidebar
          currentPath="/"
          onNavigate={vi.fn()}
          isMobileOpen={true}
          setIsMobileOpen={vi.fn()}
        />
      </>
    );
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    // Aktivasi trap memindahkan fokus ke dalam aside (penanganan fokus
    // focus-trap asinkron — tunggu kondisinya, jangan asumsikan sinkron).
    await waitFor(() => expect(aside.contains(document.activeElement)).toBe(true));

    // Fokus yang melompat keluar ditarik kembali oleh trap.
    const tombolLuar = screen.getByRole('button', { name: 'Di Luar Sidebar' });
    (tombolLuar as HTMLButtonElement).focus();
    await waitFor(() => expect(aside.contains(document.activeElement)).toBe(true));
  });

  it('B-828: sidebar tertutup/desktop tidak mengurung fokus (trap nonaktif)', async () => {
    render(
      <>
        <button type="button">Di Luar Sidebar</button>
        <Sidebar
          currentPath="/"
          onNavigate={vi.fn()}
          isMobileOpen={false}
          setIsMobileOpen={vi.fn()}
        />
      </>
    );
    await act(async () => {});

    const tombolLuar = screen.getByRole('button', { name: 'Di Luar Sidebar' });
    (tombolLuar as HTMLButtonElement).focus();
    await act(async () => {});
    expect(document.activeElement).toBe(tombolLuar);
  });

  // MR-E (Putaran Bersih UI/UX #1): gerbang pergantian kerangka turun
  // dari lg (1024px) ke md (768px) — kelas rezim pada aside, backdrop,
  // tombol tutup, dan tombol ciut harus md:, dan tidak ada lagi kelas
  // rezim lg: pada titik-titik itu. Kepadatan item navigasi tetap lg:
  // (konten, bukan kerangka) dan TIDAK diasertikan berubah di sini.
  it('MR-E: kelas rezim kerangka sidebar memakai md, bukan lg (keadaan tertutup)', async () => {
    render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});

    const aside = screen.getByLabelText('Bilah Sisi Navigasi');
    expect(aside.classList.contains('md:static')).toBe(true);
    expect(aside.classList.contains('md:translate-x-0')).toBe(true);
    expect(aside.classList.contains('lg:static')).toBe(false);
    expect(aside.classList.contains('lg:translate-x-0')).toBe(false);

    const tombolCiut = screen.getByRole('button', { name: 'Ciutkan Bilah Sisi' });
    expect(tombolCiut.classList.contains('md:flex')).toBe(true);
    expect(tombolCiut.classList.contains('lg:flex')).toBe(false);
  });

  it('MR-E: tombol tutup varian mobile bergerbang md, bukan lg (keadaan terbuka)', async () => {
    render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={true}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});

    const tombolTutup = screen.getByRole('button', { name: 'Tutup menu navigasi' });
    expect(tombolTutup.classList.contains('md:hidden')).toBe(true);
    expect(tombolTutup.classList.contains('lg:hidden')).toBe(false);
  });

  it('dapat menciutkan dan memperluas sidebar', async () => {
    render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});

    const collapseBtn = screen.getByLabelText(/ciutkan bilah sisi/i);
    fireEvent.click(collapseBtn);

    // Sekarang tombol berubah jadi perluas bilah sisi
    expect(screen.getByLabelText(/perluas bilah sisi/i)).toBeInTheDocument();
  });
});

describe('Sidebar — footer mobile menghormati safe-area (B-843)', () => {
  it('footer membawa padding bawah max(0.5rem, safe-area) khusus viewport kecil', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
    const { container } = render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />,
    );
    await act(async () => {});

    const footer = container.querySelector(
      'div.border-t.border-border.bg-bg-sidebar.flex.flex-col',
    );
    expect(footer).not.toBeNull();
    expect(footer!.className).toContain(
      'max-md:[padding-bottom:max(0.5rem,env(safe-area-inset-bottom,0px))]',
    );
  });
});

describe('Sidebar — disclosure penciuut (B-859)', () => {
  it('tombol ciut/lebarkan membawa aria-expanded yang mengikuti state', async () => {
    render(
      <Sidebar
        currentPath="/"
        onNavigate={vi.fn()}
        isMobileOpen={false}
        setIsMobileOpen={vi.fn()}
      />
    );
    await act(async () => {});
    const pemicu = screen.getByRole('button', { name: 'Ciutkan Bilah Sisi' });
    expect(pemicu).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(pemicu);
    expect(screen.getByRole('button', { name: 'Perluas Bilah Sisi' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });
});

// Refaktor UI/UX Des 2026: bilah sisi diturunkan dari peta navigasi
// tunggal — empat grup bertugas tunggal (Pantau/Gateway/Akses/Sistem) —
// dan lencana jumlah alat CLI netral (informasi, bukan status/aksi).
describe('Sidebar — peta navigasi tunggal (Refaktor UI/UX Des 2026)', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
  });

  it('grup dan urutan item mengikuti peta navigasi', async () => {
    render(
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={false} setIsMobileOpen={vi.fn()} />,
    );
    await act(async () => {});
    const nav = screen.getByRole('navigation', { name: 'Navigasi Utama' });
    const grup = Array.from(nav.children).map((g) => ({
      judul: g.firstElementChild?.textContent,
      item: Array.from(g.querySelectorAll('button')).map((b) => b.getAttribute('aria-label')),
    }));
    expect(grup).toEqual([
      { judul: 'Pantau', item: ['Dasbor', 'Permintaan', 'Analitik'] },
      { judul: 'Gateway', item: ['Penyedia', 'Model & Harga', 'Perutean', 'Pool Egress'] },
      { judul: 'Akses', item: ['Kunci API', 'Integrasi CLI', 'Anggaran & Batas Laju'] },
      {
        judul: 'Sistem',
        item: ['Kesehatan Sistem', 'Webhook', 'Log Audit', 'Pengguna', 'Pengaturan'],
      },
    ]);
  });

  it('ikon item aktif netral dan footer akun tanpa kartu berbingkai', async () => {
    const { container } = render(
      <Sidebar currentPath="/system/health" onNavigate={vi.fn()} isMobileOpen={false} setIsMobileOpen={vi.fn()} />,
    );
    await act(async () => {});
    const btn = screen.getByRole('button', { name: 'Kesehatan Sistem' });
    expect(btn).toHaveAttribute('aria-current', 'page');
    const ikon = btn.querySelector('svg')!;
    expect(ikon.getAttribute('class')).toContain('text-text-primary');
    expect(ikon.getAttribute('class')).not.toContain('text-accent-text');
    expect(container.querySelector('.bg-bg-surface-1\\/60')).toBeNull();
  });
});
