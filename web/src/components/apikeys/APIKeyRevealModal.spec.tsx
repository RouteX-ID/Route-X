import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { APIKeyRevealModal } from './APIKeyRevealModal';
import { ToastProvider } from '../../context/ToastContext';

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../utils/clipboard', () => ({
  copyTextToClipboard: vi.fn(async () => {}),
}));

// B-921: salin ulang dalam <2 dtk mereset hitung mundur umpan-balik
// (clear-before-set), bukan dibiarkan dihapus timer pertama.
describe('APIKeyRevealModal — timer salin clear-before-set (B-921)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('salin kedua sebelum 2 dtk mempertahankan centang penuh 2 dtk dari salin terakhir', async () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <APIKeyRevealModal rawKey="sk-live-uji-123" onClose={vi.fn()} />
      </ToastProvider>,
    );
    const tombol = screen.getByRole('button', { name: 'Salin kunci API' });
    fireEvent.click(tombol);
    await act(async () => {});
    expect(tombol.querySelector('svg.lucide-check')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1500); });
    fireEvent.click(tombol);
    await act(async () => {});
    act(() => { vi.advanceTimersByTime(1500); });
    expect(tombol.querySelector('svg.lucide-check')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(600); });
    expect(tombol.querySelector('svg.lucide-check')).toBeNull();
  });
});
