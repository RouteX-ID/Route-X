import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RequestFilterBar, ID_REGION_HASIL_PERMINTAAN } from './RequestFilterBar';

// B-840 (lanjutan pola GalatField B-812): span galat muat provider kini
// ber-id dan <select> provider merujuknya lewat aria-describedby, agar
// pembaca layar menghubungkan galat muat ke kontrolnya.

const propsDasar = {
  activeTab: 'all' as const,
  onTabChange: vi.fn(),
  search: '',
  onSearchChange: vi.fn(),
  onProviderFilterChange: vi.fn(),
  providers: [],
};

describe('RequestFilterBar — asosiasi galat muat provider (B-840)', () => {
  it('span galat ber-id dan dirujuk select provider', () => {
    render(<RequestFilterBar {...propsDasar} providersError="jaringan putus" />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Daftar penyedia gagal dimuat');
    expect(alert.id).not.toBe('');
    const select = screen.getByLabelText('Filter berdasarkan penyedia upstream');
    expect(select).toHaveAttribute('aria-describedby', alert.id);
  });

  it('tanpa galat muat, select tidak merujuk apa pun', () => {
    render(<RequestFilterBar {...propsDasar} providersError={null} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Filter berdasarkan penyedia upstream')).not.toHaveAttribute(
      'aria-describedby',
    );
  });
});

describe('RequestFilterBar — placeholder pencarian (B-856)', () => {
  it('input pencarian memakai placeholder:text-text-muted penuh tanpa pecahan opasitas', () => {
    render(<RequestFilterBar {...propsDasar} />);
    const input = screen.getByPlaceholderText('Cari permintaan…');
    // Basis pra-B-856 memakai /60 = 2,69:1; standar 27 field lain
    // adalah muted penuh = 4,85:1 (dikunci di kontras-token.spec.ts).
    expect(input.className).toContain('placeholder:text-text-muted');
    expect(input.className).not.toContain('placeholder:text-text-muted/');
  });
});

describe('RequestFilterBar — pola sakelar filter (B-876)', () => {
  it('grup tombol sakelar: aria-pressed mengikuti tab aktif, aria-controls ke region hasil, tanpa semantik tab', () => {
    const { rerender } = render(<RequestFilterBar {...propsDasar} />);
    // Wadah: grup bernama, bukan tablist.
    expect(screen.getByRole('group', { name: 'Filter status permintaan' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();

    const semua = screen.getByRole('button', { name: 'Filter Semua Permintaan' });
    const sukses = screen.getByRole('button', { name: 'Filter Sukses' });
    const error = screen.getByRole('button', { name: 'Filter Galat' });
    expect(semua).toHaveAttribute('aria-pressed', 'true');
    expect(sukses).toHaveAttribute('aria-pressed', 'false');
    expect(error).toHaveAttribute('aria-pressed', 'false');
    for (const tombol of [semua, sukses, error]) {
      expect(tombol).toHaveAttribute('aria-controls', ID_REGION_HASIL_PERMINTAAN);
      expect(tombol).not.toHaveAttribute('aria-selected');
    }

    rerender(<RequestFilterBar {...propsDasar} activeTab="errors" />);
    expect(screen.getByRole('button', { name: 'Filter Galat' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Filter Semua Permintaan' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('klik tombol filter tetap memanggil onTabChange', () => {
    const onTabChange = vi.fn();
    render(<RequestFilterBar {...propsDasar} onTabChange={onTabChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter Sukses' }));
    expect(onTabChange).toHaveBeenCalledWith('success');
  });
});

describe('RequestFilterBar — tombol X meneruskan kata kunci eksplisit (FE-34)', () => {
  it('klik X memanggil onSearchChange(\'\') dan onSearchSubmit(\'\')', () => {
    const onSearchChange = vi.fn();
    const onSearchSubmit = vi.fn();
    render(
      <RequestFilterBar
        {...propsDasar}
        search="gpt"
        onSearchChange={onSearchChange}
        onSearchSubmit={onSearchSubmit}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hapus kata kunci pencarian' }));
    expect(onSearchChange).toHaveBeenCalledWith('');
    // FE-34: argumen '' eksplisit — pemuatan ulang tidak boleh membaca
    // state lama dari closure (stale keyword).
    expect(onSearchSubmit).toHaveBeenCalledWith('');
  });

  it('Enter memanggil onSearchSubmit tanpa argumen (memakai state semasa)', () => {
    const onSearchSubmit = vi.fn();
    render(<RequestFilterBar {...propsDasar} search="gpt" onSearchSubmit={onSearchSubmit} />);
    fireEvent.keyDown(screen.getByPlaceholderText('Cari permintaan…'), { key: 'Enter' });
    expect(onSearchSubmit).toHaveBeenCalledWith();
  });

  it('target sentuh tombol X memenuhi lantai 28px permukaan data padat (standar baris 12 kelas c)', () => {
    render(<RequestFilterBar {...propsDasar} search="gpt" onSearchChange={vi.fn()} />);
    const tombol = screen.getByRole('button', { name: 'Hapus kata kunci pencarian' });
    expect(tombol.className).toContain('min-w-[28px]');
    expect(tombol.className).toContain('min-h-[28px]');
  });
});
