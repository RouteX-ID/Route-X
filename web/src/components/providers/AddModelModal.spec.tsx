import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AddModelModal } from './AddModelModal';
import { queryClient } from '../../lib/queryClient';
import type { Provider } from '../../types';
import type { api as ApiClient } from '../../api/client';

// Spec komponen pemakai Modal: focus-trap-react di-mock seperti spec
// modal pemakai lainnya.
vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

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

// PR-F1 — FE-22 (issue #49): tambah model manual wajib menginvalidasi
// daftar model global ['models'] (dikonsumsi halaman Kunci API,
// staleTime 5 menit) lewat singleton queryClient.
describe('AddModelModal — invalidasi [models] pasca tambah (FE-22, PR-F1)', () => {
  it('tambah model sukses → query [models] terinvalidasi', async () => {
    queryClient.clear();
    queryClient.setQueryData(['models'], [{ id: 'model-lama' }]);
    expect(queryClient.getQueryState(['models'])?.isInvalidated).toBe(false);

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
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-baru-f1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));

    await waitFor(() => expect(addModel).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(queryClient.getQueryState(['models'])?.isInvalidated).toBe(true),
    );
  });
});
