import { describe, it, expect } from 'vitest';
import {
  catatPerubahanKonfigurasiKesehatan,
  catatSidikKesehatanAwal,
  catatPengukuranKesehatan,
  catatPerubahanDefinisiPool,
  generasiKesehatan,
  statusKesehatanEfektif,
  usePenandaKesehatanBelumTerverifikasi,
} from './kesehatanPenyedia';
import { act, renderHook } from '@testing-library/react';
import { catatIdentitasSesi } from './identitasSesi';
import { umumkanKonfigurasiAktif } from './penerimaKonfigurasiPenyedia';

// Blacksmith Homebody-z ronde 14 temuan 3+4: generasi +
// penanda kesehatan tingkat modul; mutasi terkonfirmasi
// tanpa penerima halaman aktif tetap menandai unknown,
// nama tampilan saja tidak.
describe('kesehatanPenyedia — registri modul (ronde 14)', () => {
  it('perubahan URL terkonfirmasi tanpa penerima: generasi naik + unknown', () => {
    catatIdentitasSesi('sesi-r14-kesehatan');
    catatSidikKesehatanAwal('sesi-r14-kesehatan', 'prov-r14-a', {
      base_url: 'https://lama.example.com/v1',
    });
    const sebelum = generasiKesehatan('sesi-r14-kesehatan', 'prov-r14-a');
    umumkanKonfigurasiAktif('sesi-r14-kesehatan', 'prov-r14-a', {
      base_url: 'https://baru.example.com/v1',
    });
    expect(generasiKesehatan('sesi-r14-kesehatan', 'prov-r14-a')).toBe(sebelum + 1);
    const { result } = renderHook(() => usePenandaKesehatanBelumTerverifikasi());
    expect(result.current.has('prov-r14-a')).toBe(true);
    expect(
      statusKesehatanEfektif(
        { id: 'prov-r14-a', enabled: true, last_health_status: 'healthy' },
        result.current,
      ),
    ).toBe('unknown');
    catatIdentitasSesi(null);
  });

  it('nama tampilan saja tidak menandai; catat perubahan langsung menandai', () => {
    catatIdentitasSesi('sesi-r14-kesehatan');
    umumkanKonfigurasiAktif('sesi-r14-kesehatan', 'prov-r14-b', {
      display_name: 'Nama Baru',
    });
    const { result } = renderHook(() => usePenandaKesehatanBelumTerverifikasi());
    expect(result.current.has('prov-r14-b')).toBe(false);
    act(() => {
      catatPerubahanKonfigurasiKesehatan('sesi-r14-kesehatan', 'prov-r14-b');
    });
    expect(result.current.has('prov-r14-b')).toBe(true);
    catatIdentitasSesi(null);
  });
});

// Blacksmith ronde 15 temuan 1, 4, 5.
describe('kesehatanPenyedia — sidik, overlay, pool (ronde 15)', () => {
  it('payload lengkap nilai sama tidak menandai; Direct terdeteksi', () => {
    catatIdentitasSesi('sesi-r15');
    catatSidikKesehatanAwal('sesi-r15', 'prov-r15-a', {
      base_url: 'https://api.example.com/v1', egress_pool_id: 'pool-a',
    });
    const g0 = generasiKesehatan('sesi-r15', 'prov-r15-a');
    umumkanKonfigurasiAktif('sesi-r15', 'prov-r15-a', {
      display_name: 'Nama Saja', base_url: 'https://api.example.com/v1',
    });
    expect(generasiKesehatan('sesi-r15', 'prov-r15-a')).toBe(g0);
    umumkanKonfigurasiAktif('sesi-r15', 'prov-r15-a', {
      egress_pool_id: undefined,
    });
    expect(generasiKesehatan('sesi-r15', 'prov-r15-a')).toBe(g0 + 1);
    catatIdentitasSesi(null);
  });

  it('overlay pengukuran + edit definisi pool menginvalidasi', () => {
    catatIdentitasSesi('sesi-r15');
    catatSidikKesehatanAwal('sesi-r15', 'prov-r15-b', {
      egress_pool_id: 'pool-r15',
    });
    act(() => {
      catatPengukuranKesehatan('sesi-r15', 'prov-r15-b', {
        status: 'unhealthy', latencyMs: 99,
      });
    });
    const { result } = renderHook(() => usePenandaKesehatanBelumTerverifikasi());
    expect(result.current.has('prov-r15-b')).toBe(false);
    act(() => {
      catatPerubahanDefinisiPool('sesi-r15', 'pool-r15');
    });
    expect(result.current.has('prov-r15-b')).toBe(true);
    catatIdentitasSesi(null);
  });
});
