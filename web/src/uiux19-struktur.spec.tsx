import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { App } from './App';
import { Drawer } from './components/common/Drawer';
import { Modal } from './components/common/Modal';
import { GlobalErrorBoundary } from './components/common/GlobalErrorBoundary';
import { PageErrorBoundary } from './components/common/PageErrorBoundary';
import { WidgetErrorBoundary } from './components/common/WidgetErrorBoundary';
import { ToastProvider, useToast } from './context/ToastContext';

// Putaran Bersih UI/UX #19 — MR-2 (struktur & overlay).
// Spec pengunci merah-dulu: ditulis SEBELUM perbaikan, dibuktikan
// MERAH atas basis main 21064052, lalu hijau sesudah perbaikan.
//  A. B-1036: efek pendaftar tumpukan Esc Drawer/Modal bergantung
//     [isOpen, onClose] — render ulang lapisan BAWAH dengan onClose
//     inline beridentitas baru menjalankan keluar→masuk sehingga
//     lapisan bawah menjadi "teratas" dan Esc menutup lapisan yang
//     salah. FocusTrap ASLI (tanpa mock), mereproduksi spec terarah
//     Lane 2 sensus #19 (scratch lane2-tumpukan-rerender).
//     B-1522 (keputusan Arpay 18 Nov 2026) menghilangkan fitur
//     Escape dari seluruh aplikasi: kasus-kasus A kini mengunci
//     bahwa Escape tidak menutup lapisan mana pun — termasuk sesudah
//     render ulang dengan onClose beridentitas baru (handler lama
//     tidak boleh hidup kembali) — sementara bagian kunci body
//     B-1036 tetap dikunci apa adanya.
//  B. B-1037: <main role="status"> (App, layar sesi) dan
//     <main role="alert"> (GlobalErrorBoundary) menimpa peran
//     landmark main — landmark dan live region wajib elemen
//     terpisah. Bonus gabungan: judul dokumen layar galat global.
//  C. B-1038: fallback PageErrorBoundary pra-shell berakar <div>
//     dengan <h3> yatim — wajib berakar <main> + <h1>; di dalam
//     shell ia tetap kartu di dalam <main> shell dengan <h2>.
//  D. B-1039: judul fallback WidgetErrorBoundary selalu <h4> —
//     instans Sidebar/Header mendahului <h1> dokumen; judul
//     fallback bukan heading dokumen.
//  E. B-1040: judul toast <h4> di luar <main> — bukan heading.
//  F. B-1041: <body> index.html min-h-screen → min-h-dvh; splash
//     pra-JS (min-height:100vh) adalah instans batas terpisah dan
//     TIDAK disentuh.

const mockUseAuth = vi.fn();

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => mockUseAuth(),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

const Bomb: React.FC = () => {
  throw new Error('crash uji uiux19');
};

beforeEach(() => {
  vi.clearAllMocks();
  document.title = '';
  document.body.style.overflow = '';
});

describe('UIUX19 — Escape tidak menutup lapisan, stabil terhadap render ulang (B-1036/B-1522)', () => {
  it('B-1522: sesudah Drawer bawah di-render ulang dengan onClose baru, Escape tidak menutup Modal maupun Drawer', () => {
    const tutupDrawerV1 = vi.fn();
    const tutupDrawerV2 = vi.fn();
    const tutupModal = vi.fn();
    const ui = (tutupDrawer: () => void) => (
      <>
        <Drawer isOpen onClose={tutupDrawer} title="Drawer Bawah">
          <p>isi drawer</p>
        </Drawer>
        <Modal isOpen onClose={tutupModal} title="Modal Atas">
          <p>isi modal</p>
        </Modal>
      </>
    );
    const { rerender } = render(ui(tutupDrawerV1));
    rerender(ui(tutupDrawerV2));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tutupModal).not.toHaveBeenCalled();
    expect(tutupDrawerV2).not.toHaveBeenCalled();
    expect(tutupDrawerV1).not.toHaveBeenCalled();
  });

  it('B-1522: sesudah Modal bawah di-render ulang dengan onClose baru, Escape tidak menutup Drawer maupun Modal', () => {
    const tutupModalV1 = vi.fn();
    const tutupModalV2 = vi.fn();
    const tutupDrawer = vi.fn();
    const ui = (tutupModal: () => void) => (
      <>
        <Modal isOpen onClose={tutupModal} title="Modal Bawah">
          <p>isi modal</p>
        </Modal>
        <Drawer isOpen onClose={tutupDrawer} title="Drawer Atas">
          <p>isi drawer</p>
        </Drawer>
      </>
    );
    const { rerender } = render(ui(tutupModalV1));
    rerender(ui(tutupModalV2));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tutupDrawer).not.toHaveBeenCalled();
    expect(tutupModalV2).not.toHaveBeenCalled();
    expect(tutupModalV1).not.toHaveBeenCalled();
  });

  it('B-1522: render ulang lapisan atas tidak menghidupkan handler Escape — onClose terbaru pun tidak terpanggil', () => {
    const tutupDrawer = vi.fn();
    const tutupModalV1 = vi.fn();
    const tutupModalV2 = vi.fn();
    const ui = (tutupModal: () => void) => (
      <>
        <Drawer isOpen onClose={tutupDrawer} title="Drawer Bawah">
          <p>isi drawer</p>
        </Drawer>
        <Modal isOpen onClose={tutupModal} title="Modal Atas">
          <p>isi modal</p>
        </Modal>
      </>
    );
    const { rerender } = render(ui(tutupModalV1));
    rerender(ui(tutupModalV2));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tutupModalV2).not.toHaveBeenCalled();
    expect(tutupModalV1).not.toHaveBeenCalled();
    expect(tutupDrawer).not.toHaveBeenCalled();
  });

  it('B-1522: kontrol — tanpa render ulang, Escape tidak menutup lapisan mana pun', () => {
    const tutupDrawer = vi.fn();
    const tutupModal = vi.fn();
    render(
      <>
        <Drawer isOpen onClose={tutupDrawer} title="Drawer Bawah">
          <p>isi drawer</p>
        </Drawer>
        <Modal isOpen onClose={tutupModal} title="Modal Atas">
          <p>isi modal</p>
        </Modal>
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tutupModal).not.toHaveBeenCalled();
    expect(tutupDrawer).not.toHaveBeenCalled();
  });

  it('B-1036: kunci body tetap terpasang sesudah render ulang dan pulih sesudah semua lapisan lepas', () => {
    const ui = (tutupDrawer: () => void) => (
      <>
        <Drawer isOpen onClose={tutupDrawer} title="Drawer Bawah">
          <p>isi drawer</p>
        </Drawer>
        <Modal isOpen onClose={vi.fn()} title="Modal Atas">
          <p>isi modal</p>
        </Modal>
      </>
    );
    const { rerender, unmount } = render(ui(vi.fn()));
    expect(document.body.style.overflow).toBe('hidden');
    rerender(ui(vi.fn()));
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('UIUX19 — landmark main terpisah dari live region (B-1037)', () => {
  it('B-1037: layar "Memeriksa sesi…" — <main> ditemukan lewat peran main, status adalah wilayah terpisah di dalamnya', () => {
    mockUseAuth.mockReturnValue({ principal: null, user: null, isLoading: true, logout: vi.fn() });
    render(<App />);
    const utama = screen.getByRole('main');
    expect(utama.tagName).toBe('MAIN');
    const status = screen.getByRole('status');
    expect(status.tagName).not.toBe('MAIN');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(utama.contains(status)).toBe(true);
    expect(status.textContent).toContain('Memeriksa sesi…');
  });

  it('B-1037: fallback GlobalErrorBoundary — <main> polos, alert wilayah terpisah di dalamnya, judul dokumen disetel', () => {
    const originalError = console.error;
    console.error = vi.fn();
    try {
      render(
        <GlobalErrorBoundary>
          <Bomb />
        </GlobalErrorBoundary>,
      );
      const utama = screen.getByRole('main');
      expect(utama.tagName).toBe('MAIN');
      const alert = screen.getByRole('alert');
      expect(alert.tagName).not.toBe('MAIN');
      expect(alert.getAttribute('aria-live')).toBe('assertive');
      expect(utama.contains(alert)).toBe(true);
      expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
      expect(document.title).toBe('Terjadi Kesalahan — Route-X');
    } finally {
      console.error = originalError;
    }
  });
});

describe('UIUX19 — fallback PageErrorBoundary pra-shell (B-1038)', () => {
  it('B-1038: pra-shell (Masuk) berakar <main> dengan <h1> dan wilayah alert terpisah', () => {
    const originalError = console.error;
    console.error = vi.fn();
    try {
      const { container } = render(
        <PageErrorBoundary pageName="Masuk">
          <Bomb />
        </PageErrorBoundary>,
      );
      const utama = screen.getByRole('main');
      expect(utama.tagName).toBe('MAIN');
      const alert = screen.getByRole('alert');
      expect(alert.tagName).not.toBe('MAIN');
      expect(utama.contains(alert)).toBe(true);
      expect(
        screen.getByRole('heading', { level: 1, name: 'Gagal Memuat Halaman Masuk' }),
      ).toBeInTheDocument();
      expect(container.querySelectorAll('h3,h4')).toHaveLength(0);
    } finally {
      console.error = originalError;
    }
  });

  it('B-1038: di dalam shell fallback tetap kartu (tanpa <main> baru) dengan judul <h2> di bawah <h1> halaman', () => {
    const originalError = console.error;
    console.error = vi.fn();
    try {
      const { container } = render(
        <PageErrorBoundary pageName="Perutean & Failover">
          <Bomb />
        </PageErrorBoundary>,
      );
      expect(container.querySelector('main')).toBeNull();
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: 'Gagal Memuat Halaman Perutean & Failover' }),
      ).toBeInTheDocument();
    } finally {
      console.error = originalError;
    }
  });
});

describe('UIUX19 — judul fallback widget & toast bukan heading yatim (B-1039/B-1040)', () => {
  it('B-1039: judul fallback WidgetErrorBoundary tampil sebagai teks, bukan heading', () => {
    const originalError = console.error;
    const originalWarn = console.warn;
    console.error = vi.fn();
    console.warn = vi.fn();
    try {
      render(
        <WidgetErrorBoundary title="Navigasi Sidebar">
          <Bomb />
        </WidgetErrorBoundary>,
      );
      expect(screen.getByText('Navigasi Sidebar Gagal Dimuat')).toBeInTheDocument();
      expect(screen.queryByRole('heading')).toBeNull();
      expect(screen.getByRole('alert')).toBeInTheDocument();
    } finally {
      console.error = originalError;
      console.warn = originalWarn;
    }
  });

  it('B-1040: judul toast tampil sebagai teks, bukan heading', () => {
    const Pemicu: React.FC = () => {
      const { toast } = useToast();
      return (
        <button type="button" onClick={() => toast.error('Pesan galat uji', 'Judul Toast Uji')}>
          Picu Toast
        </button>
      );
    };
    render(
      <ToastProvider>
        <Pemicu />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Picu Toast' }));
    expect(screen.getByText('Judul Toast Uji')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('UIUX19 — body index.html memakai dvh (B-1041)', () => {
  it('B-1041: <body> min-h-dvh (bukan min-h-screen); splash pra-JS tidak disentuh', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf-8');
    const barisBody = html.split('\n').find((b) => b.includes('<body'));
    expect(barisBody).toBeDefined();
    expect(barisBody).toContain('min-h-dvh');
    expect(barisBody).not.toContain('min-h-screen');
    // Instans batas terpisah (keputusan sensus #19): placeholder
    // pra-JS tetap 100vh — menguncinya di sini agar tidak ikut
    // berubah diam-diam oleh perbaikan B-1041.
    expect(html).toContain('min-height:100vh');
  });
});
