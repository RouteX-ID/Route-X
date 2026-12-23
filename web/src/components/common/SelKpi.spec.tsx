import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SelKpi } from './SelKpi';

// Temuan tampilan tahap 4 (lebar 320 px): label KPI dan URL Gateway
// terpotong "…" padahal ujungnya bagian yang perlu dibaca.
describe('SelKpi — tidak memotong teks di layar sempit', () => {
  it('label membungkus di ponsel; pemotongan baru berlaku mulai 480px', () => {
    render(<SelKpi label="Tidak dipakai >30 hari" nilai={0} />);
    const kelas = screen.getByText('Tidak dipakai >30 hari').className.split(/\s+/);
    expect(kelas).toContain('min-[480px]:truncate');
    expect(kelas).not.toContain('truncate');
  });

  it('nilai bertanda bungkus tampil penuh; nilai angka biasa tetap satu baris', () => {
    const { rerender } = render(<SelKpi label="URL" nilai={<code>https://gateway.contoh.test/v1</code>} bungkus />);
    const nilai = () => screen.getByText('URL').nextElementSibling as HTMLElement;
    expect(nilai()).toHaveClass('break-all');
    expect(nilai()).not.toHaveClass('truncate');
    rerender(<SelKpi label="URL" nilai={12} />);
    expect(nilai()).toHaveClass('truncate');
  });
});
