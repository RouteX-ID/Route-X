import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDaftarkanPemeriksaKotor } from './useDaftarkanPemeriksaKotor';
import { adaPerubahanBelumTersimpan } from './penjagaNavigasi';

// Spec pengunci B-1234 (Putaran Bersih UI/UX #27): hook registrasi
// penjaga navigasi global. Permukaan yang aktif dan kotor tertahan
// oleh registri; permukaan tidak aktif, bersih, atau sudah
// ter-unmount TIDAK menahan navigasi apa pun (asersi negatif
// eksplisit untuk keadaan tidak-terdaftar).

describe('useDaftarkanPemeriksaKotor (B-1234)', () => {
  it('tidak aktif → tidak terdaftar walau kotor', () => {
    const { unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: false, kotor: true } },
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
  });

  it('aktif + bersih → tidak menahan', () => {
    const { unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: false } },
    );
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
  });

  it('aktif + kotor → menahan; berubah bersih → lepas; kotor lagi → menahan', () => {
    const { rerender, unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: true } },
    );
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender({ aktif: true, kotor: false });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    rerender({ aktif: true, kotor: true });
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    unmount();
  });

  it('aktif gugur (permukaan tutup) saat kotor → pendaftaran dilepas', () => {
    const { rerender, unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: true } },
    );
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    rerender({ aktif: false, kotor: true });
    expect(adaPerubahanBelumTersimpan()).toBe(false);
    unmount();
  });

  it('unmount saat kotor → pendaftaran dilepas', () => {
    const { unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: true } },
    );
    expect(adaPerubahanBelumTersimpan()).toBe(true);
    unmount();
    expect(adaPerubahanBelumTersimpan()).toBe(false);
  });
});
