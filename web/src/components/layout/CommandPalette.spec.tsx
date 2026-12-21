import { describe, it, expect, vi, afterEach } from 'vitest';
import { aturBahasaAktif, t } from '../../lib/bahasa/inti';
import { SEMUA_ITEM } from '../../lib/navigasi';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CommandPalette } from './CommandPalette';
import { Drawer } from '../common/Drawer';

// B-489: palet perintah disamakan dengan registri CLI hidup —
// entri tool yang sudah dicabut registri (Antigravity CLI, Cursor,
// Continue.dev) tidak lagi ditawarkan, dan memilih tool benar-
// benar memanggil onSelectCLI (dulu App tidak pernah
// meneruskannya, jadi keenam entri CLI mati di tempat).

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock() };
});

vi.mock('../../lib/cliCount', () => ({
  muatJumlahToolCli: async () => 11,
}));

describe('CommandPalette — entri CLI sesuai registri hidup (B-489)', () => {
  it('tidak menawarkan tool yang dicabut registri', () => {
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />
    );
    expect(screen.queryByText(/Antigravity CLI/)).toBeNull();
    expect(screen.queryByText(/Cursor/)).toBeNull();
    expect(screen.queryByText(/Continue\.dev/)).toBeNull();
  });

  it('menawarkan kesebelas tool hidup dan memilihnya memanggil onSelectCLI + navigasi', () => {
    const onNavigate = vi.fn();
    const onSelectCLI = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        isOpen={true}
        onClose={onClose}
        onNavigate={onNavigate}
        onSelectCLI={onSelectCLI}
      />
    );
    for (const nama of [
      'Claude Code',
      'OpenCode',
      'GitHub Copilot CLI',
      'Goose',
      'Aider',
      'Qwen Code',
      'Crush',
      'Hermes Agent',
      'Grok Build',
      'Cline CLI',
      'Codex CLI',
    ]) {
      expect(screen.getByText(`Konfigurasi: ${nama}`)).toBeInTheDocument();
    }
    fireEvent.click(screen.getByText('Konfigurasi: Codex CLI'));
    // UI02 (audit Astra): tujuan CLI adalah bagian dari niat
    // navigasi — onSelectCLI TIDAK berjalan sebelum penjaga
    // perubahan di App menyetujui perpindahan; ia diserahkan
    // sebagai callback yang App jalankan sesudah persetujuan.
    // Refaktor UI/UX Des 2026: rute kanonis Integrasi CLI kini /access/cli.
    expect(onNavigate).toHaveBeenCalledWith('/access/cli', expect.any(Function));
    expect(onSelectCLI).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    const sesudahDisetujui = onNavigate.mock.calls[0][1] as () => void;
    sesudahDisetujui();
    expect(onSelectCLI).toHaveBeenCalledTimes(1);
    expect(onSelectCLI).toHaveBeenCalledWith('codex');
  });

  // Refaktor UI/UX Des 2026: halaman Client bernama "Kunci API" di
  // grup Akses, rute kanonis /access/keys.
  it('B-1748 (render): entri Kunci API tampil dan memilihnya menavigasi ke /access/keys', () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        isOpen={true}
        onClose={onClose}
        onNavigate={onNavigate}
        onSelectCLI={vi.fn()}
      />
    );
    fireEvent.click(
      // Konsolidasi Client (6 Des 2026): subjudul entri Client kini
      // memuat frasa "kunci API" karena entri nav-apikeys dilebur.
      screen.getByText('Kunci API, perangkat terhubung, & paket penyiapan'),
    );
    expect(onNavigate).toHaveBeenCalledWith('/access/keys');
    expect(onClose).toHaveBeenCalled();
  });
});

// B-970 (Putaran #16): hasil pencarian wajib terumumkan — wadah
// hasil membawa live region sopan (role="status" + aria-live="polite"
// pada pengumum jumlah hasil, pola permukaan sehat aplikasi) yang
// menyatakan jumlah hasil dan keadaan kosong, bukan listbox diam.
describe('CommandPalette — live region hasil pencarian (B-970)', () => {
  it('pengumum live menyatakan jumlah hasil saat palet dibuka', () => {
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />
    );
    const listbox = document.getElementById('command-palette-results');
    expect(listbox).not.toBeNull();
    const pengumum = screen.getByRole('status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
    expect(pengumum.textContent).toMatch(/\d+ hasil/);
  });

  it('pengumum live menyatakan keadaan kosong sesudah kata kunci tanpa cocok', () => {
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />
    );
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'zzz-tidak-ada-yang-cocok-zzz' },
    });
    expect(screen.getByText(/Tidak ada perintah atau perkakas yang cocok/)).toBeInTheDocument();
    const pengumum = screen.getByRole('status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
    expect(pengumum.textContent).toMatch(/Tidak ada|0 hasil/);
  });
});

// B-809/B-822 dulu mengunci perilaku Escape palet dengan FocusTrap
// ASLI (spec ini memang tidak me-mock focus-trap-react). B-1522
// (keputusan Arpay 18 Nov 2026) menghilangkan fitur Escape dari
// seluruh aplikasi — yang dikunci kini adalah Escape TIDAK menutup
// palet (dan tidak menutup lapisan di bawahnya), tetap dengan trap
// asli. Palet tetap terdaftar di tumpukan overlay bersama untuk
// penjaga buka-palet di App.
describe('CommandPalette — Escape dibuang (B-1522; dulu B-809/B-822)', () => {
  it('B-1522: Escape TIDAK menutup palet (FocusTrap asli terpasang)', () => {
    const onClose = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={onClose} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />
    );
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('B-1522: Escape dengan palet di atas Drawer tidak menutup palet maupun drawer', () => {
    const onCloseDrawer = vi.fn();
    const onClosePalet = vi.fn();
    render(
      <>
        <Drawer isOpen onClose={onCloseDrawer} title="Drawer Bawah">
          <p>Isi drawer</p>
        </Drawer>
        <CommandPalette
          isOpen={true}
          onClose={onClosePalet}
          onNavigate={vi.fn()}
          onSelectCLI={vi.fn()}
        />
      </>
    );
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(onClosePalet).not.toHaveBeenCalled();
    expect(onCloseDrawer).not.toHaveBeenCalled();
  });
});

// B-973 (Putaran #17, L4-K13): combobox CommandPalette tanpa
// aria-activedescendant — fokus tetap di input selama navigasi panah,
// opsi tanpa id, sehingga pembaca layar tidak mendengar opsi mana yang
// disorot; live region B-970 hanya mengumumkan jumlah hasil. Perbaikan
// mengikuti pola Select desktop: id per opsi + aria-activedescendant
// pada input (pola live region B-970 sendiri berasal dari
// DashboardHero/BackupTab/EgressProbeFeedback, bukan dari Select).
describe('CommandPalette — aria-activedescendant combobox (B-973)', () => {
  function bukaPalet() {
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />,
    );
    return screen.getByRole('combobox');
  }

  it('B-973: combobox membawa aria-activedescendant ke opsi pertama yang disorot', () => {
    const combobox = bukaPalet();
    const aktif = combobox.getAttribute('aria-activedescendant');
    expect(aktif).not.toBeNull();
    expect(aktif).toBe('command-palette-opt-0');
    const opsi = document.getElementById(aktif!);
    expect(opsi).not.toBeNull();
    expect(opsi!.getAttribute('role')).toBe('option');
    expect(opsi!.getAttribute('aria-selected')).toBe('true');
  });

  it('B-973: ArrowDown memindah activedescendant ke opsi berikutnya', () => {
    const combobox = bukaPalet();
    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    const aktif = combobox.getAttribute('aria-activedescendant');
    expect(aktif).toBe('command-palette-opt-1');
    expect(document.getElementById(aktif!)!.getAttribute('aria-selected')).toBe('true');
  });

  it('B-973: tanpa hasil, combobox tanpa aria-activedescendant', () => {
    const combobox = bukaPalet();
    fireEvent.change(combobox, { target: { value: 'zzz-tidak-ada-yang-cocok-zzz' } });
    expect(screen.getByText(/Tidak ada perintah atau perkakas yang cocok/)).toBeInTheDocument();
    expect(combobox.getAttribute('aria-activedescendant')).toBeNull();
  });
});

// B-1673: tombol tutup X terlihat (jalan keluar sentuh sejak
// Escape dihapus B-1522) memanggil onClose.
describe('CommandPalette — tombol tutup X (B-1673)', () => {
  it('klik "Tutup palet perintah" memanggil onClose', () => {
    const onClose = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={onClose} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Tutup palet perintah' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// UI01 (audit Astra): listener window lama menangani Enter/panah
// tanpa membedakan asal event — Enter pada tombol "Tutup palet
// perintah" (fokus sesudah Tab dari input) malah menjalankan
// perintah pertama dan meninggalkan halaman. Penanganan keyboard
// kini hanya pada input combobox; tombol menangani Enter/Space
// secara native (aktivasi klik peramban).
describe('CommandPalette — Enter/panah hanya dari input combobox (UI01)', () => {
  it('UI01: Enter pada tombol Tutup tidak menjalankan perintah pertama', () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={onClose} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    const tutup = screen.getByRole('button', { name: 'Tutup palet perintah' });
    tutup.focus();
    expect(document.activeElement).toBe(tutup);
    // keyDown Enter pada tombol tidak boleh dicegat palet
    // (fireEvent mengembalikan false bila preventDefault dipanggil)
    // dan tidak boleh menavigasi; aktivasi native tombol adalah
    // klik yang memanggil onClose.
    expect(fireEvent.keyDown(tutup, { key: 'Enter' })).toBe(true);
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(tutup);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('UI01: Space pada tombol Tutup tidak menjalankan perintah pertama', () => {
    const onNavigate = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    const tutup = screen.getByRole('button', { name: 'Tutup palet perintah' });
    tutup.focus();
    expect(fireEvent.keyDown(tutup, { key: ' ' })).toBe(true);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('UI01: ArrowDown pada tombol Tutup tidak memindah sorotan combobox', () => {
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />
    );
    const combobox = screen.getByRole('combobox');
    expect(combobox.getAttribute('aria-activedescendant')).toBe('command-palette-opt-0');
    const tutup = screen.getByRole('button', { name: 'Tutup palet perintah' });
    tutup.focus();
    fireEvent.keyDown(tutup, { key: 'ArrowDown' });
    expect(combobox.getAttribute('aria-activedescendant')).toBe('command-palette-opt-0');
  });

  it('UI01: Enter pada opsi terfokus tidak menjalankan opsi tersorot lain', () => {
    const onNavigate = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    // Sorotan awal = opsi 0 (Dasbor); fokus papan ketik pada opsi
    // Permintaan lalu Enter harus mengaktifkan opsi ITU secara
    // native (klik), bukan perintah tersorot.
    const opsiPermintaan = document.getElementById('command-palette-opt-1')!;
    opsiPermintaan.focus();
    expect(fireEvent.keyDown(opsiPermintaan, { key: 'Enter' })).toBe(true);
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(opsiPermintaan);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('/requests');
  });

  it('UI01: Enter pada input memilih hasil aktif tepat sekali', () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={onClose} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('/');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('UI01: Enter saat komposisi IME pada input tidak memilih hasil', () => {
    const onNavigate = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter', isComposing: true });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('UI01: event Enter yang sudah ditangani (defaultPrevented) diabaikan', () => {
    const onNavigate = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    event.preventDefault();
    fireEvent(screen.getByRole('combobox'), event);
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

// UI01 balapan fokus (e2e qa01 di lingkungan lambat): palet dulu
// memasang timer fokus 50ms ke input DI SAMPING fokus awal
// FocusTrap. Pengguna yang Tab ke tombol Tutup sebelum timer itu
// meletus kehilangan fokus kembali ke input, sehingga Enter
// berikutnya mendarat di input dan menjalankan perintah tersorot
// pertama (Dasbor) alih-alih menutup. Fokus awal wajib tunggal
// (FocusTrap) — sesudah input terfokus dan pengguna berpindah,
// tidak ada timer tertunda yang boleh merebut fokus.
describe('CommandPalette — balapan fokus awal vs Tab ke Tutup (UI01)', () => {
  function bukaLaluPindahKeTutup() {
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={onClose} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    const combobox = screen.getByRole('combobox');
    // Fokus awal FocusTrap (delayInitialFocus satu tick).
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(document.activeElement).toBe(combobox);
    // Tab dari input mendarat di tombol Tutup.
    const tutup = screen.getByRole('button', { name: 'Tutup palet perintah' });
    tutup.focus();
    expect(document.activeElement).toBe(tutup);
    // Waktu berjalan melewati jendela timer fokus lama (50ms):
    // fokus TIDAK boleh direbut kembali ke input.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(document.activeElement).toBe(tutup);
    return { tutup, onNavigate, onClose };
  }

  it('UI01: Enter pada Tutup sesudah jendela timer hanya menutup, tidak menavigasi', () => {
    vi.useFakeTimers();
    try {
      const { tutup, onNavigate, onClose } = bukaLaluPindahKeTutup();
      expect(fireEvent.keyDown(tutup, { key: 'Enter' })).toBe(true);
      expect(onNavigate).not.toHaveBeenCalled();
      fireEvent.click(tutup);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('UI01: Space pada Tutup sesudah jendela timer hanya menutup, tidak menavigasi', () => {
    vi.useFakeTimers();
    try {
      const { tutup, onNavigate, onClose } = bukaLaluPindahKeTutup();
      expect(fireEvent.keyDown(tutup, { key: ' ' })).toBe(true);
      expect(onNavigate).not.toHaveBeenCalled();
      fireEvent.click(tutup);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onNavigate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

// UI05 (audit e175746): perintah "Atur Domain Kustom & HTTPS"
// membawa identitas subtab Domain lewat onAturDomain (aksi yang
// App jalankan sesudah persetujuan penjaga), bukan navigasi polos
// ke rute Pengaturan yang sudah aktif.
describe('CommandPalette — perintah domain membawa identitas subtab (UI05)', () => {
  it('memilih Atur Domain memanggil onAturDomain, bukan onNavigate polos', () => {
    const onNavigate = vi.fn();
    const onAturDomain = vi.fn();
    const onClose = vi.fn();
    render(
      <CommandPalette
        isOpen={true}
        onClose={onClose}
        onNavigate={onNavigate}
        onSelectCLI={vi.fn()}
        onAturDomain={onAturDomain}
      />
    );
    fireEvent.click(screen.getByText('Atur Domain Kustom & HTTPS'));
    expect(onAturDomain).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// D14-sinonim (studi zip kedua): sinonim statis dua bahasa per perintah
// ikut dicocokkan filter — kueri bahasa lawan menemukan perintah yang
// sama dalam mode id dan en, tanpa persistensi dan tanpa efek sebelum
// perintah dipilih.
describe('CommandPalette — sinonim dua bahasa (D14)', () => {
  afterEach(() => aturBahasaAktif('id'));

  const cari = (kueri: string) => {
    const onNavigate = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={onNavigate} onSelectCLI={vi.fn()} />
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: kueri } });
    return onNavigate;
  };

  it.each([
    ['budget', 'Anggaran & Batas Laju'],
    ['provider', 'Penyedia'],
    // Refaktor UI/UX Des 2026: "model" kini menemukan halaman
    // Model & Harga sendiri; Client bernama "Kunci API".
    ['model', 'Model & Harga'],
    ['api key', 'Kunci API'],
    ['requests', 'Permintaan'],
    ['errors', 'Permintaan'],
    ['settings', 'Pengaturan'],
    ['dashboard', 'Dasbor'],
  ])('mode id: kueri en "%s" menemukan "%s"', (kueri, judul) => {
    const onNavigate = cari(kueri);
    expect(screen.getByText(judul)).toBeInTheDocument();
    // Mencari tidak menjalankan efek apa pun sebelum perintah dipilih.
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it.each([
    ['anggaran', 'Budgets & Rate Limits'],
    ['penyedia', 'Providers'],
    ['kunci', 'API Keys'],
    ['permintaan', 'Requests'],
    ['galat', 'Requests'],
    ['pengaturan', 'Settings'],
    ['dasbor', 'Dashboard'],
  ])('mode en: kueri id "%s" menemukan "%s"', (kueri, judul) => {
    aturBahasaAktif('en');
    const onNavigate = cari(kueri);
    expect(screen.getByText(judul)).toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

// Refaktor UI/UX Des 2026: entri navigasi palet diturunkan dari peta
// navigasi tunggal (lib/navigasi) dan dikelompokkan per grup bilah sisi;
// entri ganda "Kesehatan Sistem" (dulu membuka Observabilitas) hilang.
describe('CommandPalette — peta navigasi tunggal (Refaktor UI/UX Des 2026)', () => {
  it('kelompok hasil = grup bilah sisi, lalu Aksi Cepat dan Perkakas CLI', () => {
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={vi.fn()} onSelectCLI={vi.fn()} />,
    );
    const grup = screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'));
    expect(grup).toEqual(['Pantau', 'Gateway', 'Akses', 'Sistem', 'Aksi Cepat', 'Perkakas CLI']);
  });

  it('setiap item peta navigasi tampil tepat sekali dan menavigasi ke path kanonisnya', () => {
    const onNavigate = vi.fn();
    render(
      <CommandPalette isOpen={true} onClose={vi.fn()} onNavigate={onNavigate} onSelectCLI={vi.fn()} />,
    );
    for (const item of SEMUA_ITEM) {
      const judul = t(item.label);
      const opsi = screen.getAllByRole('option').filter((o) => o.textContent?.startsWith(judul));
      expect(opsi, judul).toHaveLength(1);
    }
    fireEvent.click(screen.getByText('Kesehatan Sistem'));
    expect(onNavigate).toHaveBeenCalledWith('/system/health');
  });
});
