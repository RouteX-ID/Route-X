import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CommandPalette } from './CommandPalette';
import { Drawer } from '../common/Drawer';

// B-489: palet perintah disamakan dengan registri CLI hidup —
// entri tool yang sudah dicabut registri (Antigravity CLI, Cursor,
// Continue.dev) tidak lagi ditawarkan, dan memilih tool benar-
// benar memanggil onSelectCLI (dulu App tidak pernah
// meneruskannya, jadi keenam entri CLI mati di tempat).

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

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
    expect(onNavigate).toHaveBeenCalledWith('/cli-integrations');
    expect(onSelectCLI).toHaveBeenCalledWith('codex');
    expect(onClose).toHaveBeenCalled();
  });

  it('B-1748 (render): entri Client tampil dan memilihnya menavigasi ke /client', () => {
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
    expect(onNavigate).toHaveBeenCalledWith('/client');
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
