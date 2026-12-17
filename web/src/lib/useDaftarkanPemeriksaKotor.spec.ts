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

// UI03 (audit e175746): draf kotor juga harus terlindungi saat
// KELUAR DOKUMEN (muat ulang/tutup tab), bukan hanya navigasi
// internal — listener beforeunload terpasang HANYA selama ada
// permukaan aktif yang kotor, dan dilepas begitu bersih/tutup/
// unmount. Tanpa penyimpanan persisten apa pun.
describe('useDaftarkanPemeriksaKotor — beforeunload UI03', () => {
  const tembakBeforeUnload = (): Event => {
    const peristiwa = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(peristiwa);
    return peristiwa;
  };

  it('bersih → tidak dicegat; kotor → dicegat; bersih lagi → lepas', () => {
    const { rerender, unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: false } },
    );
    expect(tembakBeforeUnload().defaultPrevented).toBe(false);
    rerender({ aktif: true, kotor: true });
    const peristiwaKotor = tembakBeforeUnload();
    expect(peristiwaKotor.defaultPrevented).toBe(true);
    expect((peristiwaKotor as BeforeUnloadEvent).returnValue).toBe('');
    rerender({ aktif: true, kotor: false });
    expect(tembakBeforeUnload().defaultPrevented).toBe(false);
    unmount();
  });

  it('tidak aktif walau kotor → tidak dicegat; aktif kotor lalu tutup → lepas', () => {
    const { rerender, unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: false, kotor: true } },
    );
    expect(tembakBeforeUnload().defaultPrevented).toBe(false);
    rerender({ aktif: true, kotor: true });
    expect(tembakBeforeUnload().defaultPrevented).toBe(true);
    rerender({ aktif: false, kotor: true });
    expect(tembakBeforeUnload().defaultPrevented).toBe(false);
    unmount();
  });

  it('unmount saat kotor → tidak lagi dicegat', () => {
    const { unmount } = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: true } },
    );
    expect(tembakBeforeUnload().defaultPrevented).toBe(true);
    unmount();
    expect(tembakBeforeUnload().defaultPrevented).toBe(false);
  });

  it('dua permukaan kotor: satu bersih, yang lain tetap mencegat', () => {
    const pertama = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: true } },
    );
    const kedua = renderHook(
      ({ aktif, kotor }: { aktif: boolean; kotor: boolean }) =>
        useDaftarkanPemeriksaKotor(aktif, kotor),
      { initialProps: { aktif: true, kotor: true } },
    );
    expect(tembakBeforeUnload().defaultPrevented).toBe(true);
    pertama.rerender({ aktif: true, kotor: false });
    expect(tembakBeforeUnload().defaultPrevented).toBe(true);
    kedua.unmount();
    expect(tembakBeforeUnload().defaultPrevented).toBe(false);
    pertama.unmount();
  });
});
