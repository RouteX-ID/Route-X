import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QuickStartGuide } from './QuickStartGuide';
import { ToastProvider } from '../../context/ToastContext';

// B-1067: QuickStartGuide kini memakai useToast (umpan-balik salin
// bert-toast) — render dibungkus ToastProvider ASLI.
// B-859 (Putaran Bersih UI/UX #5): kedua pohon render pemicu ciut/
// bentang QuickStartGuide adalah pemicu lipat — konvensi proyek
// menuntut aria-expanded terikat state, sejajar pemicu patuh lain
// (InfoBanner dkk.). aria-label kedua pohon sudah berubah mengikuti
// state; atribut expanded-nya yang belum ada.

describe('QuickStartGuide — disclosure pemicu ciut/bentang (B-859)', () => {
  it('pohon ciut: tombol "Buka Panduan" ber-aria-expanded=false', () => {
    render(<ToastProvider><QuickStartGuide onNavigate={vi.fn()} collapsed={true} onToggleCollapse={vi.fn()} /></ToastProvider>);
    expect(screen.getByRole('button', { name: 'Buka Panduan' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('pohon bentang: tombol "Ciutkan Panduan" ber-aria-expanded=true', () => {
    render(<ToastProvider><QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} /></ToastProvider>);
    expect(screen.getByRole('button', { name: 'Ciutkan Panduan' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});
