import { describe, it, expect } from 'vitest';
import {
  catatPerubahanKonfigurasiKesehatan,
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
