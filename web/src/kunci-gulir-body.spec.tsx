import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { Sidebar } from './components/layout/Sidebar';
import { bacaSumber as baca } from './test/mock-bersama';

// B-929: kunci gulir body saat overlay terbuka. Drawer & Modal mengunci
// lewat penghitung bersama di window (__routexBodyLockCount) agar
// lapisan bertumpuk tidak saling melepas kunci; Sidebar navigasi mobile
// adalah satu-satunya overlay layar-penuh yang dulu tidak mengunci sama
// sekali — halaman di belakang ikut bergulir di ponsel. Spec ini adalah
// spec pertama untuk kelas kunci ini.

const mockLogout = vi.fn();
const mockUseAuth = vi.fn();

vi.mock('./context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

describe('kunci gulir body — Sidebar mobile ikut penghitung bersama (B-929)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-admin', display_name: 'Architect Bob', email: 'bob@routex.io' },
      principal: { roles: ['SuperAdmin'] },
      logout: mockLogout,
    });
    document.body.style.overflow = '';
    window.__routexBodyLockCount = 0;
    window.__routexBodyLockPrevOverflow = undefined;
  });

  afterEach(() => {
    document.body.style.overflow = '';
    window.__routexBodyLockCount = 0;
    window.__routexBodyLockPrevOverflow = undefined;
  });

  it('sidebar terbuka mengunci body; tertutup melepasnya kembali', async () => {
    const { rerender, unmount } = render(
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={true} setIsMobileOpen={vi.fn()} />,
    );
    await act(async () => {});

    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);

    rerender(
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={false} setIsMobileOpen={vi.fn()} />,
    );
    await act(async () => {});

    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);

    unmount();
  });

  it('sidebar terlepas saat masih terbuka tetap melepas kunci (cleanup unmount)', async () => {
    const { unmount } = render(
      <Sidebar currentPath="/" onNavigate={vi.fn()} isMobileOpen={true} setIsMobileOpen={vi.fn()} />,
    );
    await act(async () => {});
    expect(document.body.style.overflow).toBe('hidden');

    unmount();

    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('kelas kunci: Drawer, Modal, dan Sidebar memakai penghitung bersama yang sama', () => {
    const modul = baca('lib/kunciBody.ts');
    expect(modul).toContain('__routexBodyLockCount');
    for (const rel of [
      'components/common/Drawer.tsx',
      'components/common/Modal.tsx',
      'components/layout/Sidebar.tsx',
    ]) {
      const src = baca(rel);
      // B-1904 R2: definisi penghitung tinggal di lib/kunciBody;
      // tiap permukaan wajib mengimpor pasangan acquire/release
      // dari modul bersama itu (bukan salinan lokal).
      expect(src, rel).toContain("from '../../lib/kunciBody'");
      expect(src, rel).toContain('__acquireBodyLock');
      expect(src, rel).toContain('__releaseBodyLock');
      expect(src, rel).not.toContain('function __acquireBodyLock');
    }
  });
});
