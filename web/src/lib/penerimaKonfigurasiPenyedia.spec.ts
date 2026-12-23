import { describe, it, expect } from 'vitest';
import {
  catatOverlayKonfigurasi,
  proyeksikanPenyediaEfektif,
  lepaskanOverlayPoolHilang,
} from './penerimaKonfigurasiPenyedia';
import type { Provider } from '../types';

const prov = (id: string, display_name: string) =>
  ({ id, name: id, display_name, kind: 'openai', base_url: 'https://a.example.com/v1' }) as Provider;

// Ronde 21 temuan 4: proyeksi efektif sadar versi.
describe('proyeksikanPenyediaEfektif', () => {
  it('field pra-mutasi menempel, pascamutasi tidak, sesi lain tidak', () => {
    const sesi = 'sesi-r21-proyeksi';
    catatOverlayKonfigurasi(sesi, 'prov-r21-p', { display_name: 'Nama B' }, 10);
    const items = [prov('prov-r21-p', 'Nama A')];
    expect(
      proyeksikanPenyediaEfektif(sesi, items, { 'prov-r21-p': 5 }, 5)[0]
        .display_name,
    ).toBe('Nama B');
    expect(
      proyeksikanPenyediaEfektif(sesi, items, { 'prov-r21-p': 11 }, 11)[0]
        .display_name,
    ).toBe('Nama A');
    expect(
      proyeksikanPenyediaEfektif('sesi-lain', items, {}, 5)[0].display_name,
    ).toBe('Nama A');
  });

  it('dua field berversi mutasi berbeda dinilai sendiri', () => {
    const sesi = 'sesi-r21-proyeksi-2';
    catatOverlayKonfigurasi(sesi, 'prov-r21-q', { display_name: 'Nama B' }, 10);
    catatOverlayKonfigurasi(sesi, 'prov-r21-q', { base_url: 'https://b.example.com/v1' }, 20);
    const hasil = proyeksikanPenyediaEfektif(
      sesi,
      [prov('prov-r21-q', 'Nama A')],
      { 'prov-r21-q': 15 },
      15,
    )[0];
    expect(hasil.display_name).toBe('Nama A');
    expect(hasil.base_url).toBe('https://b.example.com/v1');
  });
});

describe('ronde22 #5 overlay pool hilang menjadi Direct', () => {
  it('proyeksi tidak menghidupkan assignment mentah lama', () => {
    const sesi = 'sesi-r22-5';
    catatOverlayKonfigurasi(sesi, 'prov-r22-5', { egress_pool_id: 'pool-p' }, 10);
    expect(lepaskanOverlayPoolHilang(sesi, 'pool-p')).toBe(true);
    const items = [{ ...prov('prov-r22-5', 'A'), egress_pool_id: 'pool-q' }];
    expect(
      proyeksikanPenyediaEfektif(sesi, items, { 'prov-r22-5': 0 }, 0)[0]
        .egress_pool_id,
    ).toBe('');
  });
});
