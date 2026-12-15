import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Drawer } from './components/common/Drawer';
import { Modal } from './components/common/Modal';
import { Select } from './components/common/Select';
import { CommandPalette } from './components/layout/CommandPalette';
import { bacaSumber as baca } from './test/mock-bersama';

// B-934: komposisi kunci gulir body. Select sheet mobile dan
// CommandPalette dulu menulis body.style.overflow secara PRIVAT
// (simpan/pulihkan sendiri) di luar penghitung bersama
// __routexBodyLockCount milik Drawer/Modal/Sidebar (B-929). Menutup
// lapisan berpenghitung lebih dulu (non-LIFO) memulihkan overflow
// walau sheet/palet masih terbuka, dan restore privat tanpa syarat
// sesudahnya dapat meninggalkan body terkunci permanen. Spec ini
// (adaptasi spec gores Lane 2 Putaran #16) mengunci penyatuan kedua
// permukaan itu ke penghitung bersama. Saudara: kunci-gulir-body.spec.tsx.

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: async () => 11,
}));

const OPSI = [
  { value: 'a', label: 'Opsi A' },
  { value: 'b', label: 'Opsi B' },
  { value: 'c', label: 'Opsi C' },
];

function aturLebar(lebar: number) {
  Object.defineProperty(window, 'innerWidth', { value: lebar, configurable: true, writable: true });
}

function triggerSelect(): HTMLElement {
  const t = screen.getByText('Pilih Jalur').closest('button');
  expect(t).not.toBeNull();
  return t!;
}

beforeEach(() => {
  document.body.style.overflow = '';
  window.__routexBodyLockCount = 0;
  window.__routexBodyLockPrevOverflow = undefined;
  aturLebar(375);
});
afterEach(() => {
  document.body.style.overflow = '';
  window.__routexBodyLockCount = 0;
  window.__routexBodyLockPrevOverflow = undefined;
  aturLebar(1024);
});

describe('kunci gulir body — enumerasi kunci per permukaan (B-934)', () => {
  it('Modal terbuka mengunci (penghitung bersama), tertutup melepas', () => {
    const { rerender } = render(<Modal isOpen onClose={vi.fn()} title="M">isi</Modal>);
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    rerender(<Modal isOpen={false} onClose={vi.fn()} title="M">isi</Modal>);
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('CommandPalette terbuka mengunci LEWAT penghitung bersama, tertutup melepas', () => {
    const { rerender } = render(<CommandPalette isOpen onClose={vi.fn()} onNavigate={vi.fn()} />);
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    rerender(<CommandPalette isOpen={false} onClose={vi.fn()} onNavigate={vi.fn()} />);
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('Select sheet mobile terbuka mengunci LEWAT penghitung bersama, tertutup melepas', () => {
    render(<Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />);
    fireEvent.click(triggerSelect());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('Select sheet terlepas saat masih terbuka tetap melepas kunci (cleanup unmount)', () => {
    const { unmount } = render(<Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />);
    fireEvent.click(triggerSelect());
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    unmount();
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('Select dropdown DESKTOP tidak mengunci body (populer non-modal)', () => {
    aturLebar(1280);
    render(<Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />);
    fireEvent.click(triggerSelect());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('kelas kunci: Select dan CommandPalette memakai penghitung bersama yang sama', () => {
    const modul = baca('lib/kunciBody.ts');
    expect(modul).toContain('__routexBodyLockCount');
    for (const rel of [
      'components/common/Select.tsx',
      'components/layout/CommandPalette.tsx',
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

describe('kunci gulir body — komposisi tumpukan (B-934)', () => {
  it('LIFO Drawer + sheet Select: tutup sheet dulu — body tetap terkunci oleh drawer, lalu lepas bersih', () => {
    const { rerender } = render(
      <>
        <Drawer isOpen onClose={vi.fn()} title="D">isi</Drawer>
        <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />
      </>,
    );
    fireEvent.click(triggerSelect());
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' })); // tutup sheet
    expect(document.body.style.overflow).toBe('hidden'); // drawer masih terbuka
    expect(window.__routexBodyLockCount).toBe(1);
    rerender(<Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />);
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('NON-LIFO Drawer + sheet Select: drawer ditutup saat sheet masih terbuka', () => {
    const { rerender } = render(
      <>
        <Drawer isOpen onClose={vi.fn()} title="D">isi</Drawer>
        <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />
      </>,
    );
    fireEvent.click(triggerSelect());
    expect(screen.getByRole('dialog', { name: 'Jalur' })).toBeInTheDocument();
    // Drawer ditutup lebih dulu (sheet masih terbuka) — pohon stabil,
    // Select TIDAK remount (isOpen sheet-nya dipertahankan):
    rerender(
      <>
        <Drawer isOpen={false} onClose={vi.fn()} title="D">isi</Drawer>
        <Select options={OPSI} value="" onChange={vi.fn()} placeholder="Pilih Jalur" label="Jalur" />
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Jalur' })).toBeInTheDocument();
    // Sheet masih terbuka => body SEHARUSNYA masih terkunci:
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    // Tutup sheet => body SEHARUSNYA lepas bersih (tanpa kunci permanen):
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });

  it('NON-LIFO Drawer + CommandPalette: drawer ditutup saat palet masih terbuka', () => {
    const { rerender } = render(
      <>
        <Drawer isOpen onClose={vi.fn()} title="D">isi</Drawer>
        <CommandPalette isOpen onClose={vi.fn()} onNavigate={vi.fn()} />
      </>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(2);
    rerender(
      <>
        <Drawer isOpen={false} onClose={vi.fn()} title="D">isi</Drawer>
        <CommandPalette isOpen onClose={vi.fn()} onNavigate={vi.fn()} />
      </>,
    );
    // Palet masih terbuka => body SEHARUSNYA masih terkunci:
    expect(document.body.style.overflow).toBe('hidden');
    expect(window.__routexBodyLockCount).toBe(1);
    rerender(
      <>
        <Drawer isOpen={false} onClose={vi.fn()} title="D">isi</Drawer>
        <CommandPalette isOpen={false} onClose={vi.fn()} onNavigate={vi.fn()} />
      </>,
    );
    // Semua tertutup => body SEHARUSNYA lepas bersih:
    expect(document.body.style.overflow).toBe('');
    expect(window.__routexBodyLockCount).toBe(0);
  });
});
