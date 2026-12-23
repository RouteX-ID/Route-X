import { describe, it, expect } from 'vitest';
import {
  daftarPoolTerakhirDiterima,
  terimaDaftarPool,
  urutanPermintaanPoolBerikutnya,
} from './daftarPool';
import type { EgressPool } from '../types';

const pool = (id: string) => ({ id }) as EgressPool;

// Blacksmith ronde 20 temuan 8.
describe('daftarPool — pembaca bersama berurutan monotonik', () => {
  it('urutan selalu naik dan hasil basi ditolak', () => {
    const u1 = urutanPermintaanPoolBerikutnya();
    const u2 = urutanPermintaanPoolBerikutnya();
    expect(u2).toBeGreaterThan(u1);
    expect(terimaDaftarPool(u2, [pool('pool-b')])).toBe(true);
    // Bacaan yang dimulai lebih lama tiba belakangan:
    // ditolak, daftar diterima terakhir tidak berubah.
    expect(terimaDaftarPool(u1, [pool('pool-a'), pool('pool-b')])).toBe(false);
    expect(daftarPoolTerakhirDiterima()?.items.map((p) => p.id)).toEqual([
      'pool-b',
    ]);
    const u3 = urutanPermintaanPoolBerikutnya();
    expect(terimaDaftarPool(u3, [pool('pool-a')])).toBe(true);
    expect(daftarPoolTerakhirDiterima()?.urutan).toBe(u3);
  });
});
