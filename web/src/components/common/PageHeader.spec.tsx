import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PageHeader } from './PageHeader';

// W4-B01/B02 — satu nama & satu judul: Header (App) adalah satu-satunya
// pemilik judul halaman (<h1>). PageHeader diturunkan menjadi baris
// aksi/deskripsi TANPA elemen heading dan tanpa merender judulnya.
describe('PageHeader — baris aksi/deskripsi tanpa heading (W4-B01/B02)', () => {
  it('merender deskripsi dan aksi, tanpa elemen heading apa pun', () => {
    render(
      <PageHeader
        description="Deskripsi faktual halaman ini."
        actions={<button type="button">Aksi Halaman</button>}
      />
    );

    expect(screen.getByText('Deskripsi faktual halaman ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aksi Halaman' })).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('tetap merender aksi bila deskripsi kosong', () => {
    render(<PageHeader actions={<button type="button">Hanya Aksi</button>} />);
    expect(screen.getByRole('button', { name: 'Hanya Aksi' })).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('tidak merender apa pun bila deskripsi dan aksi sama-sama kosong', () => {
    const { container } = render(<PageHeader />);
    expect(container).toBeEmptyDOMElement();
  });
});
