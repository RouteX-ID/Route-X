import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { GlobalErrorBoundary } from './GlobalErrorBoundary';

// Pengunci regresi (Putaran Bersih #41): jalur fallback salin GlobalErrorBoundary mengabaikan nilai
// balik document.execCommand('copy') lalu tetap menyatakan "Tersalin".
// Bandingkan utils/clipboard.ts pada repo yang sama: hasil false dari
// execCommand DILEMPAR sebagai galat. Bila clipboard API menolak DAN
// execCommand gagal, pengguna diberi umpan-balik sukses bohong.
const Bomb: React.FC = () => {
  throw new Error('Sengaja crash B-1506');
};

describe('B-1506 GlobalErrorBoundary × umpan-balik salin', () => {
  const originalError = console.error;

  beforeEach(() => {
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalError;
    vi.restoreAllMocks();
  });

  it('KONTROL: clipboard API berhasil → "Tersalin" tampil', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
    render(
      <GlobalErrorBoundary>
        <Bomb />
      </GlobalErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Salin detail kesalahan sistem' }));
    await waitFor(() => expect(screen.getByText('Tersalin')).toBeInTheDocument());
  });

  it('clipboard menolak DAN execCommand false → "Tersalin" TIDAK tampil', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('ditolak')) },
      configurable: true,
    });
    document.execCommand = vi.fn(() => false);
    render(
      <GlobalErrorBoundary>
        <Bomb />
      </GlobalErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Salin detail kesalahan sistem' }));
    // Beri jalur async fallback kesempatan berjalan penuh.
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByText('Tersalin')).toBeNull();
  });
});
