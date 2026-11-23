import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';

// Putaran Bersih UI/UX #19 — B-1051 (Lane 3 K-10): handleTestSocket
// hanya berpenjaga lapis 2 (isLoading tombol). Spec mengunci lapis
// 1: klik kedua selama uji socket berjalan tidak menerbitkan fetch
// kandidat kedua. Perpustakaan asli — FocusTrap NYATA (tanpa mock),
// mengikuti larangan mock FocusTrap untuk spec putaran ini.
// MERAH di basis, HIJAU sesudah perbaikan.

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

const toastStub = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};

describe('CreateProviderModal — lapis 1 uji socket (B-1051)', () => {
  it('uji berjalan: klik kedua tidak menerbitkan fetch kedua', async () => {
    let resolve!: (v: { ok: boolean }) => void;
    const promise = new Promise<{ ok: boolean }>((r) => {
      resolve = r;
    });
    const fetchFn = vi.fn(() => promise);
    vi.stubGlobal('fetch', fetchFn);
    try {
      const presetOllama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama');
      render(
        <CreateProviderModal
          isOpen={true}
          onClose={vi.fn()}
          selectedPreset={presetOllama ?? null}
          providers={[]}
          egressPools={[]}
          loadData={vi.fn(async () => undefined)}
          handleOpenDrawer={vi.fn()}
          toast={toastStub}
          api={{} as unknown as typeof ApiClient}
        />,
      );

      const tombol = screen.getByRole('button', { name: 'Uji respons socket server lokal' });
      // Dua klik dalam SATU batch act (klik kedua sebelum render
      // ulang menonaktifkan tombol) — hanya lapis 1 yang menahannya.
      act(() => {
        fireEvent.click(tombol);
        fireEvent.click(tombol);
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
      fireEvent.click(tombol);
      expect(fetchFn).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolve({ ok: true });
      });
      expect(await screen.findByText(/Tersambung \(\d+ ms\)/)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
