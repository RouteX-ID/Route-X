import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

// B-1879: tab contoh kode adalah tab sejati — aria-selected +
// pasangan aria-controls ↔ role=tabpanel/aria-labelledby terkunci
// (sebelumnya spec ini nol asersi tab).
describe('QuickStartGuide — tablist contoh kode (B-1879)', () => {
  it('tab aktif terhubung ke tabpanel; klik memindahkan pasangan', () => {
    render(<ToastProvider><QuickStartGuide onNavigate={vi.fn()} collapsed={false} onToggleCollapse={vi.fn()} /></ToastProvider>);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.length).toBeGreaterThan(1);
    const aktif = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
    expect(aktif).toBeDefined();
    expect(aktif).toHaveAttribute('aria-controls', 'quickstart-tabpanel');
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'quickstart-tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', aktif!.id);
    const lain = tabs.find((t) => t !== aktif)!;
    fireEvent.click(lain);
    expect(lain).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', lain.id);
  });
});
