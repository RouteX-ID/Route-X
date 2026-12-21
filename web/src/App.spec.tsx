import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from './App';
import { daftarkanPemeriksaKotor } from './lib/penjagaNavigasi';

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
  screen.queryByRole('dialog', { name: 'Palet Perintah Cepat' });

describe('App — penjaga Command Palette (B-837, kebijakan B-809/B-832)', () => {
  it('Ctrl+K membuka palet saat tidak ada lapisan overlay terbuka, dan menutupnya lagi', async () => {
    render(<App />);
    await screen.findByRole('button', { name: 'Buka Drawer Uji' });
    expect(paletTerbuka()).toBeNull();

    tekanCtrlK();
    expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();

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
    fireEvent.click(screen.getByRole('button', { name: 'Buka Palet Perintah Cepat (Ctrl+K atau ⌘K)' }));
    expect(paletTerbuka()).toBeNull();
    // Drawer tidak ikut tertutup/terganggu oleh percobaan itu.
    expect(screen.getByRole('dialog', { name: 'Drawer Uji' })).toBeInTheDocument();

    // Tutup lewat tombol X drawer (jalur Escape dibuang oleh B-1522).
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    expect(screen.queryByRole('dialog', { name: 'Drawer Uji' })).toBeNull();

    tekanCtrlK();
    expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();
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
    expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();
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

// UI02 (audit Astra): memilih "Konfigurasi: Goose" di palet dulu
// langsung menulis tujuan CLI ke sessionStorage SEBELUM penjaga
// perubahan menyetujui navigasi — membatalkan dialog ("Tetap di
// Sini") menyisakan tujuan itu, dan kunjungan CLI biasa berikutnya
// tersaring ke goose. Tujuan kini bagian dari niat navigasi: efek
// pemilihan hanya berjalan dalam callback sesudah persetujuan.
describe('App — tujuan CLI palet menunggu persetujuan penjaga (UI02)', () => {
  it('UI02: batal tidak menyisakan tujuan; setuju menjalankannya sekali; rute CLI aktif tetap memilih', async () => {
    sessionStorage.removeItem('routex_cli_tujuan');
    window.location.hash = '#/';
    let jumlahEfekTujuan = 0;
    const hitungEfek = () => {
      jumlahEfekTujuan += 1;
    };
    window.addEventListener('routex:cli-tujuan', hitungEfek);
    // Draf kotor sintetis (registri yang sama dengan yang dipakai
    // Settings) agar penjaga navigasi benar-benar bertanya.
    const lepasPemeriksa = daftarkanPemeriksaKotor(() => true);
    try {
      render(<App />);
      await screen.findByRole('button', { name: 'Buka Drawer Uji' });

      // --- Batal: tujuan tidak boleh tersimpan sebelum/sesudahnya.
      tekanCtrlK();
      expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();
      fireEvent.click(screen.getByText('Konfigurasi: Goose'));
      const tombolBatal = await screen.findByRole('button', { name: 'Tetap di Sini' });
      // Selagi dialog konfirmasi tampil pun tujuan belum boleh ada.
      expect(sessionStorage.getItem('routex_cli_tujuan')).toBeNull();
      expect(jumlahEfekTujuan).toBe(0);
      fireEvent.click(tombolBatal);
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Tetap di Sini' })).toBeNull(),
      );
      expect(window.location.hash).toBe('#/');
      expect(sessionStorage.getItem('routex_cli_tujuan')).toBeNull();
      expect(jumlahEfekTujuan).toBe(0);

      // --- Setuju: efek pemilihan berjalan tepat sekali dan
      // tujuan dikonsumsi halaman CLI (tidak tersisa).
      tekanCtrlK();
      expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();
      fireEvent.click(screen.getByText('Konfigurasi: Goose'));
      fireEvent.click(await screen.findByRole('button', { name: 'Buang Perubahan & Pindah' }));
      // Refaktor UI/UX Des 2026: rute kanonis Integrasi CLI kini /access/cli.
      await waitFor(() => expect(window.location.hash).toBe('#/access/cli'));
      expect(jumlahEfekTujuan).toBe(1);
      await waitFor(() =>
        expect(sessionStorage.getItem('routex_cli_tujuan')).toBeNull(),
      );

      // --- Rute CLI sudah aktif: memilih alat lain dari palet
      // adalah navigasi ke path yang sama (penjaga dilewati,
      // B-1231) dan efeknya tetap berjalan tepat sekali.
      tekanCtrlK();
      expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();
      fireEvent.click(screen.getByText('Konfigurasi: Aider'));
      await waitFor(() => expect(jumlahEfekTujuan).toBe(2));
      expect(screen.queryByRole('button', { name: 'Tetap di Sini' })).toBeNull();
      await waitFor(() =>
        expect(sessionStorage.getItem('routex_cli_tujuan')).toBeNull(),
      );
    } finally {
      lepasPemeriksa();
      window.removeEventListener('routex:cli-tujuan', hitungEfek);
      sessionStorage.removeItem('routex_cli_tujuan');
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });
});

// UI04 (audit Astra): alias #/providers merender Penyedia dengan
// judul yang sama, tetapi penanda aktif menu mencocokkan path
// mentah sehingga aria-current hilang di Sidebar dan MobileNav.
// Refaktor UI/UX Des 2026: alamat lama kini DIALIHKAN (replaceState)
// ke alamat kanonis dari lib/navigasi — kueri asal dipertahankan —
// jadi penanda aktif, judul, dan bilah alamat selalu satu.
describe('App — penanda menu aktif untuk alias rute (UI04)', () => {
  it('UI04: alias Penyedia (dengan kueri) menandai Penyedia aktif di kedua menu', async () => {
    window.location.hash = '#/providers?tab=uji';
    try {
      render(<App />);
      const tombolPenyedia = await screen.findAllByRole('button', { name: 'Penyedia' });
      expect(tombolPenyedia.length).toBeGreaterThanOrEqual(2);
      for (const tombol of tombolPenyedia) {
        expect(tombol).toHaveAttribute('aria-current', 'page');
      }
      await waitFor(() => expect(window.location.hash).toBe('#/gateway/providers?tab=uji'));
    } finally {
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });

  it('UI04: alias /upstreams/routing menandai Perutean aktif', async () => {
    window.location.hash = '#/upstreams/routing';
    try {
      render(<App />);
      const tombol = await screen.findAllByRole('button', { name: 'Perutean' });
      expect(tombol.length).toBeGreaterThanOrEqual(1);
      for (const t of tombol) {
        expect(t).toHaveAttribute('aria-current', 'page');
      }
      await waitFor(() => expect(window.location.hash).toBe('#/gateway/routing'));
    } finally {
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });

  it('UI04: alias Pengaturan menandai Pengaturan aktif; rute asing tidak menandai apa pun', async () => {
    window.location.hash = '#/settings';
    try {
      render(<App />);
      const tombolPengaturan = await screen.findAllByRole('button', { name: 'Pengaturan' });
      expect(tombolPengaturan.length).toBeGreaterThanOrEqual(1);
      for (const tombol of tombolPengaturan) {
        expect(tombol).toHaveAttribute('aria-current', 'page');
      }
      window.location.hash = '#/tidak-ada-ui04';
      fireEvent(window, new Event('hashchange'));
      await waitFor(() => {
        expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
      });
    } finally {
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });
});

// UI02 celah alias (zip kedua): CLI sudah terbuka via alias
// #/integrations, memilih alat dari palet menavigasi ke path
// kanonis — tujuan tidak boleh dikonsumsi instans lama lalu
// hilang saat halaman ter-remount (key=currentPath).
describe('App — tujuan CLI dari alias (UI02 zip kedua)', () => {
  it('UI02: dari #/integrations memilih Goose → pencarian goose bertahan sesudah navigasi kanonis', async () => {
    sessionStorage.removeItem('routex_cli_tujuan');
    window.location.hash = '#/integrations';
    try {
      render(<App />);
      const cari = (await screen.findByPlaceholderText(/Cari CLI…/)) as HTMLInputElement;
      expect(cari.value).toBe('');
      tekanCtrlK();
      expect(await screen.findByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeInTheDocument();
      fireEvent.click(screen.getByText('Konfigurasi: Goose'));
      await waitFor(() => expect(window.location.hash).toBe('#/access/cli'));
      await waitFor(() => {
        const input = screen.getByPlaceholderText(/Cari CLI…/) as HTMLInputElement;
        expect(input.value).toBe('goose');
      });
    } finally {
      sessionStorage.removeItem('routex_cli_tujuan');
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });
});

// UI11 (audit Astra): alamat tidak dikenal diam-diam menampilkan
// Dasbor dengan judul Dasbor — bookmark usang tampak valid.
describe('App — halaman tidak ditemukan (UI11)', () => {
  it('UI11: rute asing (dengan kueri) menampilkan tidak-ditemukan, bukan Dasbor; tombol Dasbor memulihkan', async () => {
    window.location.hash = '#/tidak-ada?x=1';
    try {
      render(<App />);
      expect(await screen.findByText('Halaman tidak ditemukan')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Buka Drawer Uji' })).toBeNull();
      await waitFor(() => expect(document.title).toBe('Halaman tidak ditemukan — Route-X'));
      // Hash tidak diubah saat render.
      expect(window.location.hash).toBe('#/tidak-ada?x=1');
      const tombolDasbor = screen.getAllByRole('button', { name: 'Dasbor' });
      fireEvent.click(tombolDasbor[tombolDasbor.length - 1]);
      await waitFor(() => expect(window.location.hash).toBe('#/'));
      expect(await screen.findByRole('button', { name: 'Buka Drawer Uji' })).toBeInTheDocument();
    } finally {
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });
});

// Refaktor UI/UX Des 2026: SEMUA alamat lama dialihkan (replaceState,
// tanpa entri riwayat) ke alamat kanonis peta navigasi; judul halaman
// mengikuti tujuan. Bookmark lama tetap hidup.
describe('App — pengalihan alamat lama (Refaktor UI/UX Des 2026)', () => {
  it.each([
    ['#/client', '#/access/keys', 'Kunci API'],
    ['#/observability', '#/analytics', 'Analitik'],
    ['#/gateway/rate-limits', '#/access/budgets?tab=limits', 'Anggaran & Batas Laju'],
    ['#/gateway/breakers', '#/system/health', 'Kesehatan Sistem'],
    ['#/upstreams/models', '#/gateway/models', 'Model & Harga'],
    ['#/access/users', '#/system/users', 'Pengguna'],
  ])('%s → %s', async (lama, kanonis, judul) => {
    const panjangRiwayat = window.history.length;
    window.location.hash = lama;
    try {
      render(<App />);
      await waitFor(() => expect(window.location.hash).toBe(kanonis));
      await waitFor(() => expect(document.title).toBe(`${judul} — Route-X`));
      expect(window.history.length).toBe(panjangRiwayat + 1);
    } finally {
      window.location.hash = '#/';
      fireEvent(window, new Event('hashchange'));
    }
  });
});
