import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AddModelModal } from './AddModelModal';
import type { Provider } from '../../types';
import type { api as ApiClient } from '../../api/client';

// Spec komponen pemakai Modal: focus-trap-react di-mock seperti spec
// modal pemakai lainnya.
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

const PROVIDER = {
  id: 'prov-uji',
  name: 'uji-provider',
  display_name: 'Provider Uji',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

// B-949 (Putaran Bersih UI/UX #16): nama model wajib wajib tampil
// sebagai galat inline GalatField terasosiasi ke field-nya (pola
// B-812) — bukan toast saja. Pesan persis pesan toast lama; petunjuk
// statis add-model-id-hint tetap dirujuk bersama galat.
describe('AddModelModal — galat inline nama model (B-949)', () => {
  it('nama model kosong → galat terhubung ke add-model-id', async () => {
    const addModel = vi.fn(async () => ({}));
    render(
      <AddModelModal
        isOpen={true}
        onClose={vi.fn()}
        selectedProvider={PROVIDER}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn() }}
        api={{ providers: { addModel } } as unknown as typeof ApiClient}
      />,
    );
    const field = screen.getByLabelText(/ID Model/);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    const galat = await screen.findByText('Nama model wajib diisi');
    expect(galat.id).toBe('add-model-id-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby')).toContain('add-model-id-galat');
    expect(field.getAttribute('aria-describedby')).toContain('add-model-id-hint');
    expect(addModel).not.toHaveBeenCalled();
  });
});

// PR-F1 — Tinjauan UI ronde 1 Neon: input ID Model adalah kontrol
// formulir dan wajib berlantai tinggi formulir standar tata letak
// (≥44px ponsel / ≥38px desktop), sejajar tombol footer modal.
describe('AddModelModal — lantai tinggi input formulir (PR-F1)', () => {
  it('input ID Model memakai min-h-[44px] sm:min-h-[38px]', () => {
    render(
      <AddModelModal
        isOpen={true}
        onClose={vi.fn()}
        selectedProvider={PROVIDER}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn() }}
        api={{ providers: { addModel: vi.fn(async () => ({})) } } as unknown as typeof ApiClient}
      />,
    );
    const field = screen.getByLabelText(/ID Model/);
    expect(field.className).toContain('min-h-[44px]');
    expect(field.className).toContain('sm:min-h-[38px]');
  });
});

// Ronde 6 temuan 2+6: sesi modal baru bisa disimpan
// selagi simpan lama berjalan; target yang DELETE-nya
// berjalan ditolak di pemilik mutasi.
describe('AddModelModal — indikator sesi baru + penjaga DELETE (ronde 6)', () => {
  it('B bisa disimpan selagi A tertahan; penyelesaian A tidak mematikan B', async () => {
    const { act } = await import('@testing-library/react');
    const penahan: Array<(v: Record<string, never>) => void> = [];
    const addModel = vi.fn(
      () => new Promise<Record<string, never>>((res) => { penahan.push(res); }),
    );
    const props = {
      onClose: vi.fn(),
      loadProviderDetails: vi.fn(async () => {}),
      toast: { success: vi.fn(), error: vi.fn() },
      api: { providers: { addModel } } as unknown as typeof ApiClient,
    };
    const provB = { ...PROVIDER, id: 'prov-b' } as unknown as Provider;
    const { rerender } = render(
      <AddModelModal isOpen selectedProvider={PROVIDER} {...props} />,
    );
    fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'model-a' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    expect(addModel).toHaveBeenCalledTimes(1);

    rerender(<AddModelModal isOpen={false} selectedProvider={PROVIDER} {...props} />);
    rerender(<AddModelModal isOpen selectedProvider={provB} {...props} />);
    fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'model-b' } });
    const tombolB = screen.getByRole('button', { name: /Simpan Model/ });
    expect(tombolB).not.toBeDisabled();
    fireEvent.click(tombolB);
    expect(addModel).toHaveBeenCalledTimes(2);
    expect(addModel).toHaveBeenLastCalledWith('prov-b', 'model-b');

    await act(async () => { penahan[0]({}); });
    // Indikator B masih berjalan (tombol ber-loading/nonaktif
    // atau aria-busy) — draf B tidak terhapus penyelesaian A.
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('model-b');
    await act(async () => { penahan[1]({}); });
  });

  it('penyedia tujuan sedang dihapus: nol POST, tombol nonaktif', async () => {
    const { kunciPendingOperasi, usePendingOperasiModul } =
      await import('../../lib/pendingOperasiModul');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { renderHook, act } = await import('@testing-library/react');
    const { result } = renderHook(() => usePendingOperasiModul());
    const kunci = kunciPendingOperasi(
      'hapusPenyedia', identitasSesiKini(), PROVIDER.id,
    );
    act(() => { result.current.mulai(kunci); });
    try {
      const addModel = vi.fn(async () => ({}));
      render(
        <AddModelModal
          isOpen
          onClose={vi.fn()}
          selectedProvider={PROVIDER}
          loadProviderDetails={vi.fn(async () => {})}
          toast={{ success: vi.fn(), error: vi.fn() }}
          api={{ providers: { addModel } } as unknown as typeof ApiClient}
        />,
      );
      fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'model-x' } });
      expect(screen.getByRole('button', { name: /Simpan Model/ })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
      expect(addModel).not.toHaveBeenCalled();
    } finally {
      act(() => { result.current.selesai(kunci); });
    }
  });
});

// Blacksmith PR h-black01#1 ronde 7 temuan 6+7.
describe('AddModelModal — dedup POST identik + draf beku (ronde 7)', () => {
  it('A tertahan: draf beku; buka lagi A identik ditolak, B bisa, selesai A tidak mematikan B', async () => {
    const { act } = await import('@testing-library/react');
    const penahan: Array<(v: Record<string, never>) => void> = [];
    const addModel = vi.fn(
      () => new Promise<Record<string, never>>((res) => { penahan.push(res); }),
    );
    const props = {
      onClose: vi.fn(),
      loadProviderDetails: vi.fn(async () => {}),
      toast: { success: vi.fn(), error: vi.fn() },
      api: { providers: { addModel } } as unknown as typeof ApiClient,
    };
    const { rerender } = render(
      <AddModelModal isOpen selectedProvider={PROVIDER} {...props} />,
    );
    fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'model-a' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    expect(addModel).toHaveBeenCalledTimes(1);
    // Temuan 7: draf sesi ini beku selama POST berjalan.
    expect(screen.getByLabelText(/ID Model/)).toBeDisabled();

    // Batal + buka lagi: indikator sesi baru reset,
    // tetapi POST identik A tetap didedup registry.
    rerender(<AddModelModal isOpen={false} selectedProvider={PROVIDER} {...props} />);
    rerender(<AddModelModal isOpen selectedProvider={PROVIDER} {...props} />);
    fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'model-a' } });
    const tombolA2 = screen.getByRole('button', { name: /Simpan Model/ });
    expect(tombolA2).toBeDisabled();
    fireEvent.click(tombolA2);
    expect(addModel).toHaveBeenCalledTimes(1);

    // Nama lain tetap bisa disimpan.
    fireEvent.change(screen.getByLabelText(/ID Model/), { target: { value: 'model-b' } });
    const tombolB = screen.getByRole('button', { name: /Simpan Model/ });
    expect(tombolB).not.toBeDisabled();
    fireEvent.click(tombolB);
    expect(addModel).toHaveBeenCalledTimes(2);
    expect(addModel).toHaveBeenLastCalledWith(PROVIDER.id, 'model-b');

    await act(async () => { penahan[0]({}); });
    // Indikator B masih berjalan sesudah A selesai.
    expect(screen.getByRole('button', { name: /Simpan Model/ })).toBeDisabled();
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('model-b');
    await act(async () => { penahan[1]({}); });
  });
});
