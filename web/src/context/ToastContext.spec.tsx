import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { ToastProvider, useToast } from './ToastContext';

const TestConsumer: React.FC = () => {
  const { toast, confirmModal } = useToast();
  return (
    <div>
      <button onClick={() => toast.success('Operasi berhasil!', 'Sukses')}>Trigger Success</button>
      <button onClick={() => toast.error('Operasi gagal!', 'Gagal')}>Trigger Error</button>
      <button
        onClick={async () => {
          await confirmModal({
            title: 'Konfirmasi Aksi',
            message: 'Yakin ingin melanjutkan?',
          });
        }}
      >
        Trigger Confirm
      </button>
      <button
        onClick={async () => {
          await confirmModal({
            title: 'Hapus Data',
            message: 'Yakin ingin menghapus?',
            danger: true,
          });
        }}
      >
        Trigger Confirm Danger
      </button>
    </div>
  );
};

describe('ToastContext & ToastNotificationCard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    // Menjalankan timer yang tertunda memicu pembaruan state provider
    // (auto-dismiss toast) — wajib dibungkus act() agar tidak memicu
    // peringatan "not wrapped in act(...)" di React 19 (B-093).
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
  });

  it('merender kontainer dengan z-[9999] dan mobile safe-area', () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    const container = screen.getByTestId('toast-container');
    expect(container).toBeInTheDocument();
    expect(container).toHaveClass('z-[9999]');
    // B-849: cadangan ,0px pada env(safe-area-inset-top) — pola yang
    // sama dengan kelima inset-bottom hasil B-845; tanpa cadangan,
    // peramban tanpa dukungan env() tidak menghitung inset atas.
    expect(container?.className).toContain('top-[max(1rem,env(safe-area-inset-top,0px))]');
  });

  it('menampilkan notifikasi toast dengan benar dan auto-dismiss setelah durasi waktu', () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    const triggerBtn = screen.getByText('Trigger Success');
    fireEvent.click(triggerBtn);

    expect(screen.getByText('Operasi berhasil!')).toBeInTheDocument();
    expect(screen.getByText('Sukses')).toBeInTheDocument();

    // Maju 4000ms
    act(() => {
      vi.advanceTimersByTime(4000);
    });

    expect(screen.queryByText('Operasi berhasil!')).not.toBeInTheDocument();
  });

  it('menghentikan (pause) timer countdown saat cursor di-hover dan melanjutkan saat mouse leave', () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText('Trigger Error'));
    const toastEl = screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement;
    expect(toastEl).toBeInTheDocument();

    // Maju 2000ms (separuh durasi)
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();

    // Hover (onMouseEnter)
    fireEvent.mouseEnter(toastEl);

    // Maju 5000ms saat di-hover: toast TIDAK boleh hilang
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();

    // Lepas hover (onMouseLeave)
    fireEvent.mouseLeave(toastEl);

    // Maju sisa waktu ~2000ms: toast sekarang harus hilang
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });

  it('tombol konfirmasi bahaya memakai resep danger Button bersama, bukan rose padat (B-854)', () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText('Trigger Confirm Danger'));
    const tombol = screen.getByRole('button', { name: 'Ya, Lanjutkan' });
    // Resep varian danger pada Button bersama: teks rose-300 di atas
    // latar rose redup (9,37:1 diam, 8,11:1 hover — dihitung dari token
    // di kontras-token.spec.ts). Resep lama bg-rose-600/hover rose-500
    // berteks putih hanya 4,38:1 / 3,62:1.
    expect(tombol).toHaveClass('bg-rose-950/40');
    expect(tombol).toHaveClass('text-rose-300');
    expect(tombol).toHaveClass('hover:bg-rose-900/60');
    expect(tombol).toHaveClass('border-rose-800/60');
    expect(tombol.className).not.toContain('bg-rose-600');
    expect(tombol.className).not.toContain('hover:bg-rose-500');
    expect(tombol).not.toHaveClass('text-white');
  });

  it('tombol konfirmasi non-bahaya tetap memakai resep aksen', () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText('Trigger Confirm'));
    const tombol = screen.getByRole('button', { name: 'Ya, Lanjutkan' });
    expect(tombol).toHaveClass('bg-accent');
    expect(tombol).toHaveClass('hover:bg-accent-hover');
    expect(tombol).toHaveClass('text-white');
  });

  it('menghapus notifikasi saat tombol X diklik', () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText('Trigger Success'));
    expect(screen.getByText('Operasi berhasil!')).toBeInTheDocument();

    const closeBtn = screen.getByRole('button', { name: 'Tutup notifikasi' });
    fireEvent.click(closeBtn);

    expect(screen.queryByText('Operasi berhasil!')).not.toBeInTheDocument();
  });

  it('memastikan objek toast dan value provider stabil (memoized) saat toast ditambahkan', () => {
    let capturedContext1: ReturnType<typeof useToast> | null = null;
    let capturedContext2: ReturnType<typeof useToast> | null = null;

    const ContextProbe: React.FC<{ round: number }> = ({ round }) => {
      const ctx = useToast();
      if (round === 1) capturedContext1 = ctx;
      if (round === 2) capturedContext2 = ctx;
      return (
        <button onClick={() => ctx.toast.success('Pesan')}>Pemicu</button>
      );
    };

    const { rerender } = render(
      <ToastProvider>
        <ContextProbe round={1} />
      </ToastProvider>
    );

    // Memicu penambahan toast (mutasi internal state `toasts`)
    act(() => {
      fireEvent.click(screen.getByText('Pemicu'));
    });

    // Rerender probe untuk menangkap referensi context setelah penambahan toast
    rerender(
      <ToastProvider>
        <ContextProbe round={2} />
      </ToastProvider>
    );

    expect(capturedContext1).not.toBeNull();
    expect(capturedContext2).not.toBeNull();
    // Memastikan referensi context value dan toast tetap identik (memoized)
    expect(capturedContext1).toBe(capturedContext2);
    expect(capturedContext1!.toast).toBe(capturedContext2!.toast);
    expect(capturedContext1!.showToast).toBe(capturedContext2!.showToast);
  });
});

// B-920: sumber jeda toast dihitung sebagai HIMPUAN (hover/fokus) —
// jeda ganda tidak memotong remaining dua kali, lepas satu sumber
// tidak melanjutkan selama sumber lain masih menahan, dan jalankan
// ganda tidak meninggalkan timer yatim.
describe('ToastContext — akuntansi sumber jeda gabungan (B-920)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
  });

  const renderError = () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('Trigger Error'));
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    return screen.getByRole('button', { name: 'Tutup notifikasi' });
  };

  it('hover + fokus: lepas hover tidak melanjutkan selama fokus masih menahan', () => {
    const tombolTutup = renderError();
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.mouseEnter(screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement);
    fireEvent.focus(tombolTutup);
    fireEvent.mouseLeave(screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    fireEvent.blur(tombolTutup);
    act(() => { vi.advanceTimersByTime(2100); });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });

  it('fokus + hover: lepas fokus tidak melanjutkan selama hover masih menahan', () => {
    const tombolTutup = renderError();
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.focus(tombolTutup);
    fireEvent.mouseEnter(screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement);
    fireEvent.blur(tombolTutup);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement);
    act(() => { vi.advanceTimersByTime(2100); });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });

  it('jeda ganda (hover dua kali) memotong remaining hanya sekali', () => {
    renderError();
    const toastEl = screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement;
    act(() => { vi.advanceTimersByTime(2000); });
    fireEvent.mouseEnter(toastEl);
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.mouseEnter(toastEl);
    fireEvent.mouseLeave(toastEl);
    // Sisa yang benar ~2000ms; pemotongan ganda akan menghabiskannya.
    act(() => { vi.advanceTimersByTime(1900); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });

  it('jalankan ganda (leave dua kali) tidak meninggalkan timer yatim yang kebal jeda berikutnya', () => {
    renderError();
    const toastEl = screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement;
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.mouseEnter(toastEl);
    fireEvent.mouseLeave(toastEl);
    fireEvent.mouseLeave(toastEl);
    fireEvent.mouseEnter(toastEl);
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
  });
});

// B-1032 (Putaran Bersih UI/UX #18, L5-K02): penghitung auto-dismiss
// toast hanya dijeda hover/fokus (B-913/B-920) — toast (termasuk
// role="alert") bisa lenyap selagi tab tersembunyi. Kini
// visibilitychange ke hidden ikut menjadi sumber jeda himpunan yang
// sama, dan sisa waktu dilanjutkan saat tab terlihat kembali,
// konsisten dengan gerbang visibilitas poller (B-922).
describe('ToastContext — jeda auto-dismiss saat tab tersembunyi (B-1032)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    aturVisibilitas('visible');
    act(() => {
      vi.runOnlyPendingTimers();
    });
    vi.useRealTimers();
  });

  function aturVisibilitas(state: 'visible' | 'hidden') {
    Object.defineProperty(document, 'visibilityState', {
      value: state,
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }

  const renderError = () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('Trigger Error'));
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
  };

  it('tab tersembunyi menjeda hitung mundur; terlihat kembali melanjutkan sisa waktu', () => {
    renderError();
    act(() => { vi.advanceTimersByTime(2000); });
    aturVisibilitas('hidden');
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    aturVisibilitas('visible');
    // Sisa waktu ~2000ms: belum habis tepat sebelum batasnya.
    act(() => { vi.advanceTimersByTime(1900); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });

  it('toast yang lahir saat tab sudah tersembunyi tidak mulai menghitung sebelum tab terlihat', () => {
    aturVisibilitas('hidden');
    renderError();
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    aturVisibilitas('visible');
    act(() => { vi.advanceTimersByTime(4100); });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });

  it('jeda visibilitas bergabung dengan himpunan hover: lepas hover tidak melanjutkan selama tab masih tersembunyi', () => {
    renderError();
    const toastEl = screen.getByText('Operasi gagal!').closest('[role="alert"]') as HTMLElement;
    act(() => { vi.advanceTimersByTime(1000); });
    fireEvent.mouseEnter(toastEl);
    aturVisibilitas('hidden');
    fireEvent.mouseLeave(toastEl);
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    aturVisibilitas('visible');
    // Sisa waktu ~3000ms sesudah terlihat kembali.
    act(() => { vi.advanceTimersByTime(2900); });
    expect(screen.getByText('Operasi gagal!')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(300); });
    expect(screen.queryByText('Operasi gagal!')).not.toBeInTheDocument();
  });
});
