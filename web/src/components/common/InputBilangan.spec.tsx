import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InputBilangan } from './InputBilangan';

// Audit3 V-FF-02: pola parseInt(...) || bawaan menelan 0 dan teks kosong.
// Komponen ini harus: membiarkan kolom dikosongkan, meneruskan 0 yang sah,
// dan menolak teks tak sah TANPA mengubah nilai induk.
describe('InputBilangan', () => {
  it('meneruskan bilangan bulat sah termasuk 0', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={100} onChange={onChange} min={0} />);
    const input = screen.getByLabelText('Angka');
    fireEvent.change(input, { target: { value: '0' } });
    expect(onChange).toHaveBeenCalledWith(0);
    fireEvent.change(input, { target: { value: '42' } });
    expect(onChange).toHaveBeenCalledWith(42);
  });

  it('kolom boleh dikosongkan; nilai induk tidak berubah dan galat tampil', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={100} onChange={onChange} />);
    const input = screen.getByLabelText('Angka') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('tidak boleh kosong');
  });

  it('menolak desimal dan nilai di luar rentang tanpa meneruskannya', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={3} onChange={onChange} min={1} max={10} />);
    const input = screen.getByLabelText('Angka');
    fireEvent.change(input, { target: { value: '1.5' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('bilangan bulat');
    fireEvent.change(input, { target: { value: '11' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('maksimal 10');
    fireEvent.change(input, { target: { value: '0' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('minimal 1');
  });

  // Ronde 6 PR #56 (temuan baru Neon DELTA): prop tambahan
  // ariaInvalidTambahan/ariaDescribedByTambahan (dipakai ComboBuilder
  // untuk merujuk blok galat formulir) harus dikunci lewat uji
  // render — termasuk penggabungan kedua ID saat galat per-field
  // dan rujukan formulir aktif bersamaan, serta bertahannya
  // aria-invalid + rujukan formulir sesudah galat per-field bersih.
  it('Ronde 6 PR #56: prop tambahan aria menggabung dengan galat per-field', () => {
    const onChange = vi.fn();
    render(
      <InputBilangan
        id="angka-uji"
        ariaLabel="Angka"
        value={100}
        onChange={onChange}
        ariaInvalidTambahan
        ariaDescribedByTambahan="form-galat"
      />,
    );
    const input = screen.getByLabelText('Angka');
    // 1. Awal (tanpa galat per-field): rujukan formulir saja.
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('form-galat');
    // 2. Teks tak sah: kedua ID digabung dipisahkan spasi.
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByRole('alert').id).toBe('angka-uji-galat');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('angka-uji-galat form-galat');
    // 3. Diperbaiki ke bilangan sah: galat per-field bersih,
    // rujukan formulir + aria-invalid tetap bertahan.
    fireEvent.change(input, { target: { value: '7' } });
    expect(onChange).toHaveBeenCalledWith(7);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('form-galat');
  });

  // B-812: galat terhubung ke field-nya — input ber-aria-invalid dan
  // aria-describedby menunjuk id pesan galat persis selama galat tampil;
  // keduanya bersih sesudah teks sah.
  it('B-812: galat terhubung ke input lewat aria-describedby + aria-invalid', () => {
    const onChange = vi.fn();
    render(<InputBilangan id="angka-uji" ariaLabel="Angka" value={100} onChange={onChange} />);
    const input = screen.getByLabelText('Angka');
    expect(input.getAttribute('aria-invalid')).toBe('false');
    expect(input.getAttribute('aria-describedby')).toBeNull();
    fireEvent.change(input, { target: { value: '' } });
    const pesan = screen.getByRole('alert');
    expect(pesan.id).toBe('angka-uji-galat');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('angka-uji-galat');
    fireEvent.change(input, { target: { value: '7' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  // B-812: tanpa prop id, id dibangkitkan per instans dan kabelnya tetap utuh.
  it('B-812: tanpa prop id, id bangkitan tetap menghubungkan galat ke input', () => {
    render(<InputBilangan ariaLabel="Angka" value={100} onChange={vi.fn()} />);
    const input = screen.getByLabelText('Angka');
    fireEvent.change(input, { target: { value: 'x' } });
    const pesan = screen.getByRole('alert');
    expect(input.id).not.toBe('');
    expect(pesan.id).toBe(`${input.id}-galat`);
    expect(input.getAttribute('aria-describedby')).toBe(pesan.id);
  });

  // FE-21 (issue #49): saluran validitas onValidityChange — induk
  // (drawer aturan) menahan submit selama kolom tak sah; tanpa
  // laporan ini submit menyimpan nilai lama diam-diam.
  it('FE-21: onValidityChange melaporkan sah → tak sah → sah mengikuti teks', () => {
    const onValidityChange = vi.fn();
    render(
      <InputBilangan
        ariaLabel="Angka"
        value={3}
        onChange={vi.fn()}
        min={1}
        max={10}
        onValidityChange={onValidityChange}
      />,
    );
    expect(onValidityChange).toHaveBeenLastCalledWith(true);
    const input = screen.getByLabelText('Angka');
    fireEvent.change(input, { target: { value: '' } });
    expect(onValidityChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(input, { target: { value: '99' } });
    expect(onValidityChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(input, { target: { value: '5' } });
    expect(onValidityChange).toHaveBeenLastCalledWith(true);
  });

  it('FE-21: saat komponen dilepas, validitas dilaporkan sah kembali', () => {
    const onValidityChange = vi.fn();
    const { unmount } = render(
      <InputBilangan
        ariaLabel="Angka"
        value={3}
        onChange={vi.fn()}
        onValidityChange={onValidityChange}
      />,
    );
    fireEvent.change(screen.getByLabelText('Angka'), { target: { value: '' } });
    expect(onValidityChange).toHaveBeenLastCalledWith(false);
    unmount();
    expect(onValidityChange).toHaveBeenLastCalledWith(true);
  });

  it('FE-21: tanpa onValidityChange perilaku lama tidak berubah (kompatibel mundur)', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={3} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Angka'), { target: { value: '' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('tidak boleh kosong');
  });

  it('mengikuti perubahan nilai eksternal dari induk', () => {
    const onChange = vi.fn();
    const { rerender } = render(<InputBilangan ariaLabel="Angka" value={5} onChange={onChange} />);
    rerender(<InputBilangan ariaLabel="Angka" value={9} onChange={onChange} />);
    expect((screen.getByLabelText('Angka') as HTMLInputElement).value).toBe('9');
  });

  // B-1843: type="number" native hidup di dalam komponen bersama ini —
  // browser membersihkan teks 'e'/'.'/'12e3' menjadi '' (galat yang
  // tampil salah: "tidak boleh kosong") dan menampilkan spinner.
  // Kini type="text" + inputMode="numeric": teks literal sampai ke
  // validasi dan pesan galatnya jujur; papan tombol angka ponsel tetap.
  it('B-1843: input memakai type text + inputMode numeric, bukan type number native', () => {
    render(<InputBilangan ariaLabel="Angka" value={100} onChange={vi.fn()} />);
    const input = screen.getByLabelText('Angka');
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('inputmode', 'numeric');
  });

  it('B-1843: ketikan eksponen/desimal/huruf ditolak dengan pesan bilangan-bulat yang jujur', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={100} onChange={onChange} min={1} max={1440} />);
    const input = screen.getByLabelText('Angka');
    for (const teks of ['12e3', '1.5', 'x']) {
      fireEvent.change(input, { target: { value: teks } });
      expect(onChange).not.toHaveBeenCalled();
      // Bukan "tidak boleh kosong" — kolom terisi, yang salah isinya.
      expect(screen.getByRole('alert')).toHaveTextContent('bilangan bulat yang sah');
    }
    fireEvent.change(input, { target: { value: '90' } });
    expect(onChange).toHaveBeenCalledWith(90);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('B-1843: rentang tetap ditegakkan pemeriksaan JS walau atribut min/max native dicabut', () => {
    const onChange = vi.fn();
    render(<InputBilangan ariaLabel="Angka" value={100} onChange={onChange} min={1} max={1440} />);
    const input = screen.getByLabelText('Angka');
    expect(input.getAttribute('min')).toBeNull();
    expect(input.getAttribute('max')).toBeNull();
    fireEvent.change(input, { target: { value: '2000' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Nilai maksimal 1440.');
  });
});
