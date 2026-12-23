import { describe, it, expect } from 'vitest';
import {
  daftarPoolTerakhirDiterima,
  tangkapPermintaanPool,
  terimaDaftarPool,
  urutanDaftarPoolTerakhirDiterima,
} from './daftarPool';
import { catatIdentitasSesi } from './identitasSesi';
import type { EgressPool } from '../types';

const pool = (id: string) => ({ id }) as EgressPool;

// Blacksmith ronde 20 temuan 8 + ronde 21 temuan 1/5.
describe('daftarPool — pembaca bersama berurutan + generasi sesi', () => {
  it('urutan selalu naik dan hasil basi ditolak', () => {
    catatIdentitasSesi('sesi-r21-pool-a');
    const t1 = tangkapPermintaanPool();
    const t2 = tangkapPermintaanPool();
    expect(t2.urutan).toBeGreaterThan(t1.urutan);
    expect(terimaDaftarPool(t2, [pool('pool-b')]).diterima).toBe(true);
    const basi = terimaDaftarPool(t1, [pool('pool-a'), pool('pool-b')]);
    expect(basi.diterima).toBe(false);
    expect(basi.sesiBerubah).toBe(false);
    expect(daftarPoolTerakhirDiterima()?.items.map((p) => p.id)).toEqual([
      'pool-b',
    ]);
    const t3 = tangkapPermintaanPool();
    const hasil = terimaDaftarPool(t3, [pool('pool-a')]);
    expect(hasil.diterima).toBe(true);
    expect(hasil.hilangIds).toEqual(['pool-b']);
    expect(daftarPoolTerakhirDiterima()?.urutan).toBe(t3.urutan);
    catatIdentitasSesi(null);
  });

  it('#1 respons sesi lama ditolak; daftar pertama sesi baru mereset watermark', () => {
    catatIdentitasSesi('sesi-r21-pool-lama');
    const tokenLama = tangkapPermintaanPool();
    catatIdentitasSesi('sesi-r21-pool-baru');
    const ditolak = terimaDaftarPool(tokenLama, [pool('pool-alpha')]);
    expect(ditolak).toEqual({
      diterima: false,
      sesiBerubah: true,
      hilangIds: [],
    });
    expect(daftarPoolTerakhirDiterima()).toBeNull();
    expect(urutanDaftarPoolTerakhirDiterima()).toBe(0);
    const tokenBaru = tangkapPermintaanPool();
    const diterima = terimaDaftarPool(tokenBaru, [pool('pool-beta')]);
    expect(diterima.diterima).toBe(true);
    expect(diterima.hilangIds).toEqual([]);
    expect(daftarPoolTerakhirDiterima()?.items.map((p) => p.id)).toEqual([
      'pool-beta',
    ]);
    catatIdentitasSesi(null);
  });
});
