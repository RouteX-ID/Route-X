import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Layers } from 'lucide-react';
import { EmptyState } from './EmptyState';

describe('EmptyState (Fase 3 P5)', () => {
  it('merender judul, deskripsi, dan aksi yang bisa diklik', () => {
    const onKlik = vi.fn();
    render(
      <EmptyState
        icon={<Layers className="w-5 h-5" />}
        title="Belum Ada Data"
        description="Deskripsi keadaan kosong."
        action={<button onClick={onKlik}>Tambah Pertama</button>}
      />,
    );
    expect(screen.getByText('Belum Ada Data')).toBeInTheDocument();
    expect(screen.getByText('Deskripsi keadaan kosong.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Pertama' }));
    expect(onKlik).toHaveBeenCalledTimes(1);
  });

  it('tetap utuh tanpa deskripsi dan aksi', () => {
    render(<EmptyState icon={<Layers className="w-5 h-5" />} title="Kosong Saja" />);
    expect(screen.getByText('Kosong Saja')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('badan memakai padding standar panel, tanpa penimpaan py-6 (B-1838)', () => {
    render(
      <EmptyState
        icon={<Layers className="w-5 h-5" />}
        title="Belum Ada Data"
        description="Deskripsi keadaan kosong."
      />,
    );
    const badan = screen.getByText('Belum Ada Data').parentElement;
    expect(badan).not.toBeNull();
    const kelas = (badan?.className ?? '').split(/\s+/);
    // Padding badan mengikuti bawaan Card p-3 sm:p-5 sepenuhnya
    // (12px ponsel / 20px desktop di semua sisi) — bukan lagi
    // py-6 sm:py-6 (24px). Disposisi Neon ronde 1 PR #84: kunci
    // p-3/sm:p-5 yang sebenarnya menentukan padding vertikal.
    expect(kelas).toContain('p-3');
    expect(kelas).toContain('sm:p-5');
    expect(kelas).not.toContain('py-6');
    expect(kelas).not.toContain('sm:py-6');
  });
});
