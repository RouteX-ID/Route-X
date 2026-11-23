import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Modal } from './Modal';

// B-807: reproduksi Esc pada Modal dengan FocusTrap ASLI.
//
// Spec ini SENGAJA tidak me-mock focus-trap-react (berbeda dari spec
// modal lama): perilaku Escape hanya dapat diputuskan dengan
// FocusTrap asli terpasang, karena trap ikut bermain lewat penangkap
// document-nya. Dengan trap ter-mock, jalur itu tidak pernah
// terlatih. B-1522 (keputusan Arpay 18 Nov 2026) menghilangkan fitur
// Escape dari seluruh aplikasi — yang dikunci kini adalah Escape
// TIDAK menutup modal, tetap dengan trap asli.

function renderModal(onClose: () => void) {
  return render(
    <Modal isOpen onClose={onClose} title="Hubungkan Provider">
      <p>Isi modal</p>
    </Modal>,
  );
}

describe('Modal (B-807)', () => {
  it('B-1522: Escape TIDAK menutup modal (FocusTrap asli terpasang)', () => {
    const onClose = vi.fn();
    renderModal(onClose);
    const tombolTutup = screen.getByRole('button', { name: 'Tutup modal' });
    fireEvent.keyDown(tombolTutup, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('tombol X tetap menutup modal', () => {
    const onClose = vi.fn();
    renderModal(onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup modal' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('klik latar tetap menutup modal', () => {
    const onClose = vi.fn();
    renderModal(onClose);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('B-1522: Escape tidak menutup modal mana pun pada tumpukan', () => {
    const onCloseBawah = vi.fn();
    const onCloseAtas = vi.fn();
    render(
      <>
        <Modal isOpen onClose={onCloseBawah} title="Modal Bawah">
          <p>Bawah</p>
        </Modal>
        <Modal isOpen onClose={onCloseAtas} title="Modal Atas">
          <p>Atas</p>
        </Modal>
      </>,
    );
    const tombolTutup = screen.getAllByRole('button', { name: 'Tutup modal' });
    fireEvent.keyDown(tombolTutup[tombolTutup.length - 1], { key: 'Escape' });
    expect(onCloseAtas).not.toHaveBeenCalled();
    expect(onCloseBawah).not.toHaveBeenCalled();
  });

  // B-818/B-825 lama mengunci teks & penyembunyian tooltip tombol X
  // ("Tutup (Esc)"). B-1522 membuang tooltip itu seluruhnya (dan prop
  // closeTooltip yang hanya memakainya), jadi yang dikunci kini:
  // hover tombol X tidak memunculkan gelembung apa pun.
  it('B-1522: tombol X tanpa tooltip — hover tidak memunculkan gelembung', async () => {
    renderModal(vi.fn());
    const tombolTutup = screen.getByRole('button', { name: 'Tutup modal' });
    fireEvent.mouseEnter(tombolTutup);
    fireEvent.mouseEnter(tombolTutup.parentElement!);
    // Beri kesempatan timer tunda tooltip lama (150ms) berjalan —
    // pada pohon lama gelembung pasti sudah muncul dalam rentang ini.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('B-823: header modal berlatar padat bg-bg-surface-1 tanpa modifier opasitas', () => {
    renderModal(vi.fn());
    const panel = screen.getByRole('dialog').firstElementChild;
    const headerEl = panel!.firstElementChild;
    expect(headerEl).not.toBeNull();
    expect(headerEl!.classList.contains('bg-bg-surface-1')).toBe(true);
    expect(headerEl!.className).not.toMatch(/bg-bg-surface-1\//);
  });

  it('B-825: judul modal membawa truncate agar tidak mendesak tombol tutup', () => {
    renderModal(vi.fn());
    const judul = screen.getByRole('heading', { name: 'Hubungkan Provider' });
    expect(judul.classList.contains('truncate')).toBe(true);
  });

  it('B-824: padding safe-area footer modal berbentuk max(), bukan calc() penjumlahan', () => {
    render(
      <Modal isOpen onClose={vi.fn()} title="Hubungkan Provider" footer={<button type="button">Simpan</button>}>
        <p>Isi modal</p>
      </Modal>,
    );
    const panel = screen.getByRole('dialog').firstElementChild;
    const footerEl = panel!.lastElementChild;
    expect(footerEl).not.toBeNull();
    expect(footerEl!.className).toContain(
      'max-sm:[padding-bottom:max(0.875rem,env(safe-area-inset-bottom,0px))]',
    );
    expect(footerEl!.className).not.toContain('calc(0.875rem+env(safe-area-inset-bottom');
  });

});
