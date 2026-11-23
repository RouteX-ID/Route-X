import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { ToastProvider, useToast } from './ToastContext';

// B-913: toast auto-dismiss (4000ms) dulu hanya dijeda hover
// (onMouseEnter/onMouseLeave). Fokus keyboard/AT yang masuk ke toast
// tidak menjeda hitung mundur, sehingga toast galat dapat lenyap
// sebelum selesai dibaca. Kini onFocus menjeda dan onBlur melanjutkan,
// menyamai pola mouse yang sudah ada.

const FokusConsumer: React.FC = () => {
  const { toast } = useToast();
  return (
    <button onClick={() => toast.error('Operasi gagal!', 'Gagal')}>Trigger Error</button>
  );
};

const renderToast = () => {
  render(
    <ToastProvider>
      <FokusConsumer />
    </ToastProvider>
  );
  fireEvent.click(screen.getByText('Trigger Error'));
  expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
  return screen.getByRole('button', { name: 'Tutup notifikasi' });
};

describe('ToastContext — jeda auto-dismiss saat fokus (B-913)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
  });

  it('fokus masuk ke toast menahan auto-dismiss melewati durasi penuh', () => {
    const tombolTutup = renderToast();

    fireEvent.focus(tombolTutup);
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    // Durasi 4000ms sudah lewat, tetapi fokus menahan timer.
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
  });

  it('fokus keluar melanjutkan hitung mundur dari sisa waktu', () => {
    const tombolTutup = renderToast();

    fireEvent.focus(tombolTutup);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();

    fireEvent.blur(tombolTutup);
    act(() => {
      vi.advanceTimersByTime(4000);
    });

    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });
});
