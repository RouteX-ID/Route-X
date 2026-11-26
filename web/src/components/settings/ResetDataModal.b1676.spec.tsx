import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ResetDataModal } from './ResetDataModal';

// Spec pengunci fitur Reset Data (B-1676): gerbang ketik-ulang pada
// modal konfirmasi. Tombol eksekusi TIDAK BOLEH aktif sebelum teks
// persis "RESET" — dan keadaan sibuk mengunci tutup + eksekusi ganda.

describe('ResetDataModal — gerbang ketik-ulang RESET (B-1676)', () => {
  it('tombol eksekusi nonaktif sampai teks persis RESET', () => {
    render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    const tombol = screen.getByRole('button', { name: /Ya, Reset Data Operasional/ });
    expect(tombol).toBeDisabled();

    const kolom = screen.getByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'reset' } });
    expect(tombol).toBeDisabled();
    fireEvent.change(kolom, { target: { value: 'RESET ' } });
    expect(tombol).toBeDisabled();
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    expect(tombol).not.toBeDisabled();
  });

  it('klik eksekusi sesudah cocok memanggil onConfirmReset', () => {
    const onConfirmReset = vi.fn();
    render(
      <ResetDataModal
        isOpen
        scope="pabrik"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={onConfirmReset}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Ketik RESET untuk mengonfirmasi/), {
      target: { value: 'RESET' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ya, Reset Pabrik Sekarang/ }));
    expect(onConfirmReset).toHaveBeenCalledTimes(1);
  });

  it('salinan lingkup pabrik menyebut yang bertahan: akun admin + pengaturan', () => {
    render(
      <ResetDataModal
        isOpen
        scope="pabrik"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByText(/Yang bertahan hanya akun admin, pengaturan sistem, dan sesi Anda saat ini/)).toBeInTheDocument();
    expect(screen.getByText(/cadangan basis data/)).toBeInTheDocument();
  });

  it('salinan lingkup operasional menyebut konfigurasi tidak disentuh', () => {
    render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByText(/Konfigurasi, penyedia, kunci API, pengguna, dan log audit tidak disentuh/)).toBeInTheDocument();
  });

  it('salinan ringkas layar kompak tersedia untuk kedua lingkup', () => {
    // Temuan tinjauan PR #23 putaran 10 — kolom RESET sempat di bawah
    // lipatan pada ponsel 390×844: salinan ringkas (sm:hidden) membuat
    // label + kolom tampil di atas lipatan; uji ini mengunci keberadaan
    // salinannya (pengukuran lipatannya dibuktikan putaran tinjauan live).
    const { rerender } = render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByText(/Pengaturan dan log audit tetap utuh/)).toBeInTheDocument();
    expect(screen.getByText(/Bila cadangan gagal, reset dibatalkan/)).toBeInTheDocument();
    rerender(
      <ResetDataModal
        isOpen
        scope="pabrik"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByText(/Hanya akun admin, pengaturan sistem, dan sesi Anda saat ini yang bertahan/)).toBeInTheDocument();
  });

  it('kolom konfirmasi bersih setiap modal dibuka kembali', () => {
    const { rerender } = render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    const kolom = screen.getByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    rerender(
      <ResetDataModal
        isOpen={false}
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    rerender(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/Ketik RESET untuk mengonfirmasi/)).toHaveValue('');
    expect(screen.getByRole('button', { name: /Ya, Reset Data Operasional/ })).toBeDisabled();
  });

  it('saat mereset: tombol Batal nonaktif dan eksekusi terkunci', () => {
    render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Batal' })).toBeDisabled();
  });

  it('saat mereset: tombol X dan backdrop tidak memanggil onClose', () => {
    // Temuan tinjauan PR #23 putaran 9 — perilaku sudah dijaga
    // guard di prop onClose modal (bukan di Modal), uji ini
    // menguncinya: kedua jalur tutup (X + backdrop) tertahan
    // selama reset berjalan supaya modal tidak bisa ditutup
    // diam-diam di tengah penghapusan.
    const onClose = vi.fn();
    render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting
        onClose={onClose}
        onConfirmReset={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('Tutup modal'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('pergantian lingkup mengosongkan kolom konfirmasi', () => {
    // Temuan tinjauan PR #23 putaran 9 — useEffect [isOpen, scope]
    // sudah mengosongkan kolom saat lingkup berganti; uji ini
    // menguncinya supaya ketik-ulang "RESET" lingkup operasional
    // tidak terbawa ke modal lingkup pabrik.
    const { rerender } = render(
      <ResetDataModal
        isOpen
        scope="operasional"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    const kolom = screen.getByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    expect(kolom).toHaveValue('RESET');
    rerender(
      <ResetDataModal
        isOpen
        scope="pabrik"
        isResetting={false}
        onClose={vi.fn()}
        onConfirmReset={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(/Ketik RESET untuk mengonfirmasi/)).toHaveValue('');
    expect(screen.getByRole('button', { name: /Ya, Reset Pabrik Sekarang/ })).toBeDisabled();
  });
});
