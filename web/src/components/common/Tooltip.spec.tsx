import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Tooltip } from './Tooltip';

// B-829 dulu mengunci gelembung tooltip dapat disingkirkan dengan
// Escape (WCAG 1.4.13 dismissable). B-1522 (keputusan Arpay 18 Nov
// 2026) MEMBALIK perilaku itu: fitur Escape dihilangkan dari seluruh
// aplikasi (satu-satunya pengecualian: Select menutup dropdown/sheet-nya sendiri, B-1775),
// pendengar Escape Tooltip dibuang — gelembung kini hanya
// hilang lewat mouse-leave/blur, dan Escape tidak berpengaruh apa pun
// (sekaligus tidak pernah ditelan: tooltip tidak memasang pendengar
// keyboard sama sekali).
describe('Tooltip (B-1522, membalik B-829)', () => {
  function renderTooltip() {
    return render(
      <Tooltip content="Petunjuk uji" delay={0}>
        <button type="button">Sasaran</button>
      </Tooltip>,
    );
  }

  it('gelembung tampil saat hover dan TETAP tampil sesudah Escape ditekan', async () => {
    renderTooltip();
    const sasaran = screen.getByRole('button', { name: 'Sasaran' });
    fireEvent.mouseEnter(sasaran.parentElement!);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {});
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    // Jalur hilang yang tersisa tetap bekerja: mouse-leave.
    fireEvent.mouseLeave(sasaran.parentElement!);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('Escape tidak ditelan tooltip — pendengar window lain tetap menerimanya', async () => {
    renderTooltip();
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Sasaran' }).parentElement!);
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    let diterima = 0;
    const pendengarLain = (e: KeyboardEvent) => {
      if (e.key === 'Escape') diterima += 1;
    };
    window.addEventListener('keydown', pendengarLain);
    fireEvent.keyDown(window, { key: 'Escape' });
    window.removeEventListener('keydown', pendengarLain);
    expect(diterima).toBe(1);
    // Dan gelembung tidak ikut hilang oleh Escape itu.
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('tanpa gelembung tampil, Escape tidak berpengaruh apa pun', async () => {
    renderTooltip();
    fireEvent.keyDown(window, { key: 'Escape' });
    await act(async () => {});
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
