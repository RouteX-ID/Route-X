import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from './App';

// B-837: spec pengunci TINGKAT APP untuk kebijakan penjaga Command
// Palette (B-809, divonis B-832 dan diterima-terdokumentasi): Ctrl/⌘+K
// TIDAK membuka palet di atas lapisan overlay lain (Drawer/Modal),
// karena palet adalah lapisan teratas — membukanya di atas lapisan
// lain mencuri konteks lapisan bawah (di era Escape: satu tekanan
// menutup dua lapisan sekaligus; fitur Escape sendiri dibuang oleh
// B-1522, penjaga tumpukannya tetap). Sebelum spec ini, kebijakan
// itu hanya hidup di kode penjaga App (adaLapisanTerbuka) tanpa satu
// pun test tingkat App; regresi diam-diam mungkin terjadi bila
// penjaga disentuh.
//
// Yang dirender adalah App SUNGGUHAN (Shell + Header + Sidebar +
// CommandPalette asli ber-FocusTrap asli, tanpa mock focus-trap);
// yang di-mock hanya sesi auth (pola Sidebar.spec), penghitung CLI,
// status gateway, dan ISI halaman Dashboard — diganti rintisan yang
// memasang Drawer/Modal asli agar lapisan tumpukan overlay-nya nyata.
// Perilaku halaman Dashboard sendiri dicakup spec halamannya.

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    principal: {
      user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'Admin Uji' },
      roles: ['Administrator'],
    },
    user: {
      id: 'usr-1',
      email: 'admin@routex.local',
      display_name: 'Admin Uji',
      must_change_password: false,
    },
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

vi.mock('./pages/Dashboard', async () => {
  const ReactMod = await import('react');
  const { Drawer } = await import('./components/common/Drawer');
  const { Modal } = await import('./components/common/Modal');
  const Dashboard: React.FC = () => {
    const [drawerTerbuka, setDrawerTerbuka] = ReactMod.useState(false);
    const [modalTerbuka, setModalTerbuka] = ReactMod.useState(false);
    return (
      <div>
        <button type="button" onClick={() => setDrawerTerbuka(true)}>
          Buka Drawer Uji
        </button>
        <button type="button" onClick={() => setModalTerbuka(true)}>
          Buka Modal Uji
        </button>
        <Drawer isOpen={drawerTerbuka} onClose={() => setDrawerTerbuka(false)} title="Drawer Uji">
          <p>Isi drawer uji</p>
        </Drawer>
        <Modal isOpen={modalTerbuka} onClose={() => setModalTerbuka(false)} title="Modal Uji">
          <p>Isi modal uji</p>
        </Modal>
      </div>
    );
  };
  return { Dashboard };
});

// B-866: skip-link + <main id="main">. Pengguna keyboard sebelumnya
// wajib melewati 13 item navigasi Sidebar pada setiap halaman karena
// tidak ada jalur pintas ke konten dan <main> tidak bisa ditargetkan.
describe('App — skip-link dan target main (B-866)', () => {
  it('skip-link ada sebagai tautan pertama, tersembunyi sampai fokus, dan <main> ber-id "main"', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Buka Drawer Uji' });

    const tautan = screen.getByRole('link', { name: 'Lewati ke konten utama' });
    expect(tautan).toBeInTheDocument();
    expect(tautan.className).toContain('sr-only');
    expect(tautan.className).toContain('focus:not-sr-only');

    const utama = screen.getByRole('main');
    expect(utama.id).toBe('main');
    expect(utama.getAttribute('tabindex')).toBe('-1');
  });

  it('klik skip-link memindahkan fokus ke <main> TANPA mengubah rute hash', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Buka Drawer Uji' });

    const hashSebelum = window.location.hash;
    fireEvent.click(screen.getByRole('link', { name: 'Lewati ke konten utama' }));

    expect(document.activeElement).toBe(screen.getByRole('main'));
    // Router berbasis hash: href="#main" dicegat — rute tidak boleh
    // berubah menjadi halaman tak dikenal bernama "main".
    expect(window.location.hash).toBe(hashSebelum);
    expect(window.location.hash).not.toBe('#main');
  });
});

const tekanCtrlK = () => {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
};

const paletTerbuka = () =>
  screen.queryByRole('dialog', { name: 'Palette Perintah Cepat' });

describe('App — penjaga Command Palette (B-837, kebijakan B-809/B-832)', () => {
  it('Ctrl+K membuka palet saat tidak ada lapisan overlay terbuka, dan menutupnya lagi', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Buka Drawer Uji' });
    expect(paletTerbuka()).toBeNull();

    tekanCtrlK();
    expect(await screen.findByRole('dialog', { name: 'Palette Perintah Cepat' })).toBeInTheDocument();

    // Ctrl+K kedua adalah sakelar tutup (perilaku lama yang dipertahankan).
    tekanCtrlK();
    expect(paletTerbuka()).toBeNull();
  });

  it('Ctrl+K TIDAK membuka palet saat Drawer terbuka; membuka lagi sesudah drawer ditutup', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Buka Drawer Uji' }));
    expect(await screen.findByRole('dialog', { name: 'Drawer Uji' })).toBeInTheDocument();

    tekanCtrlK();
    expect(paletTerbuka()).toBeNull();
    // Jalur tombol Header memakai penjaga yang sama.
    fireEvent.click(screen.getByRole('button', { name: 'Buka Palette Perintah Cepat (Ctrl+K atau ⌘K)' }));
    expect(paletTerbuka()).toBeNull();
    // Drawer tidak ikut tertutup/terganggu oleh percobaan itu.
    expect(screen.getByRole('dialog', { name: 'Drawer Uji' })).toBeInTheDocument();

    // Tutup lewat tombol X drawer (jalur Escape dibuang oleh B-1522).
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    expect(screen.queryByRole('dialog', { name: 'Drawer Uji' })).toBeNull();

    tekanCtrlK();
    expect(await screen.findByRole('dialog', { name: 'Palette Perintah Cepat' })).toBeInTheDocument();
    tekanCtrlK();
    expect(paletTerbuka()).toBeNull();
  });

  it('Ctrl+K TIDAK membuka palet saat Modal terbuka; membuka lagi sesudah modal ditutup', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Buka Modal Uji' }));
    expect(await screen.findByText('Isi modal uji')).toBeInTheDocument();

    tekanCtrlK();
    expect(paletTerbuka()).toBeNull();

    // Tutup lewat tombol X modal (jalur Escape dibuang oleh B-1522).
    fireEvent.click(screen.getByRole('button', { name: 'Tutup modal' }));
    expect(screen.queryByText('Isi modal uji')).toBeNull();

    tekanCtrlK();
    expect(await screen.findByRole('dialog', { name: 'Palette Perintah Cepat' })).toBeInTheDocument();
    tekanCtrlK();
    expect(paletTerbuka()).toBeNull();
  });
});

// B-867: document.title per rute. Sebelumnya judul dokumen tidak
// pernah diperbarui di src — 15 rute berbagi judul statis index.html
// yang sama, sehingga tab peramban/riwayat/pengumuman pembaca layar
// tidak membedakan halaman. Judul kini berasal dari sumber kanonis
// yang sama dengan <h1> Header (judulUntukPath di App.tsx).
describe('App — judul dokumen per rute (B-867)', () => {
  it('document.title mengikuti rute aktif dan berubah saat navigasi hash', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Buka Drawer Uji' });
    expect(document.title).toBe('Dasbor — Route-X');

    window.location.hash = '#/settings';
    fireEvent(window, new Event('hashchange'));

    await waitFor(() => expect(document.title).toBe('Pengaturan — Route-X'));

    // Kembalikan rute agar tidak membocorkan keadaan ke test lain.
    window.location.hash = '#/';
    fireEvent(window, new Event('hashchange'));
    await waitFor(() => expect(document.title).toBe('Dasbor — Route-X'));
  });
});
