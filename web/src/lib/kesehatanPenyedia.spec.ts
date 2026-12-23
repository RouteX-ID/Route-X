import { describe, it, expect } from 'vitest';
import {
  catatPerubahanKonfigurasiKesehatan,
  catatSidikKesehatanAwal,
  catatPengukuranKesehatan,
  catatPerubahanDefinisiPool,
  catatDependensiPoolPenyedia,
  catatSnapshotKesehatanServer,
  bersihkanRegistriKesehatanSesi,
  usePengukuranKesehatan,
  generasiKesehatan,
  latensiKesehatanEfektif,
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

// Blacksmith Homebody-z ronde 16 temuan 2-4.
describe('kesehatanPenyedia — overlay + dependensi pool (ronde 16)', () => {
  it('snapshot server sesudah overlay menang atomik; GET pra-probe tidak', () => {
    const overlay = new Map([
      [
        'prov-r16-overlay',
        {
          status: 'healthy' as const,
          latencyMs: 10,
          waktuCatat: Date.parse('2026-12-23T10:01:00.000Z'),
          waktuServerAwal: '2026-12-23T10:00:00.000Z',
        },
      ],
    ]);
    const dasar = {
      id: 'prov-r16-overlay',
      enabled: true,
      last_health_status: 'unhealthy' as const,
      last_latency_ms: 99,
    };
    expect(
      statusKesehatanEfektif(
        { ...dasar, last_health_at: '2026-12-23T10:00:00.000Z' },
        new Set(),
        overlay,
      ),
    ).toBe('healthy');
    expect(
      latensiKesehatanEfektif(
        { ...dasar, last_health_at: '2026-12-23T10:00:00.000Z' },
        overlay,
      ),
    ).toBe(10);
    expect(
      statusKesehatanEfektif(
        { ...dasar, last_health_at: '2026-12-23T10:02:00.000Z' },
        new Set(),
        overlay,
      ),
    ).toBe('unhealthy');
    expect(
      latensiKesehatanEfektif(
        { ...dasar, last_health_at: '2026-12-23T10:02:00.000Z' },
        overlay,
      ),
    ).toBe(99);
  });

  it('edit pool sebelum dependensi diketahui diterapkan sekali saat terbaca', () => {
    const sesi = 'sesi-r16-pool';
    catatIdentitasSesi(sesi);
    act(() => {
      catatPerubahanDefinisiPool(sesi, 'pool-r16');
    });
    const g0 = generasiKesehatan(sesi, 'prov-r16-pool');
    act(() => {
      catatDependensiPoolPenyedia(sesi, 'prov-r16-pool', ['pool-r16']);
    });
    expect(generasiKesehatan(sesi, 'prov-r16-pool')).toBe(g0 + 1);
    act(() => {
      catatDependensiPoolPenyedia(sesi, 'prov-r16-pool', ['pool-r16']);
    });
    expect(generasiKesehatan(sesi, 'prov-r16-pool')).toBe(g0 + 1);
    catatIdentitasSesi(null);
  });
});

// Blacksmith ronde 17 temuan 4-8.
describe('kesehatanPenyedia — snapshot server + reset (ronde 17)', () => {
  it('snapshot worker lebih baru menang atas overlay manual probe lama', () => {
    const sesi = 'sesi-r17-snapshot';
    catatIdentitasSesi(sesi);
    act(() => {
      catatSnapshotKesehatanServer(sesi, {
        id: 'prov-r17', last_health_status: 'unhealthy',
        last_health_at: '2026-12-23T10:00:03.000Z', last_latency_ms: 99,
      });
      catatPengukuranKesehatan(sesi, 'prov-r17', {
        status: 'healthy', latencyMs: 10,
        waktuServerAwal: '2026-12-23T10:00:00.000Z',
        waktuCatat: Date.parse('2026-12-23T10:00:05.000Z'),
      });
    });
    const { result } = renderHook(() => usePengukuranKesehatan());
    expect(result.current.get('prov-r17')?.status).toBe('unhealthy');
    expect(result.current.get('prov-r17')?.latencyMs).toBe(99);
    catatIdentitasSesi(null);
  });
  it('sidik snapshot lebih tua tidak memundurkan URL', () => {
    const sesi = 'sesi-r17-sidik';
    catatSidikKesehatanAwal(sesi, 'prov-r17-sidik', { base_url: 'https://a.example.com' }, '2026-12-23T10:00:00.000Z');
    catatSidikKesehatanAwal(sesi, 'prov-r17-sidik', { base_url: 'https://b.example.com' }, '2026-12-23T10:01:00.000Z');
    const g = generasiKesehatan(sesi, 'prov-r17-sidik');
    catatSidikKesehatanAwal(sesi, 'prov-r17-sidik', { base_url: 'https://a.example.com' }, '2026-12-23T10:00:00.000Z');
    expect(generasiKesehatan(sesi, 'prov-r17-sidik')).toBe(g);
  });
  it('pool utama tidak invalidasi dua kali; assignment entitas berubah invalidasi', () => {
    const sesi = 'sesi-r17-pool';
    catatPerubahanDefinisiPool(sesi, 'pool-r17');
    catatSidikKesehatanAwal(sesi, 'prov-r17-pool', { egress_pool_id: 'pool-r17' });
    const g = generasiKesehatan(sesi, 'prov-r17-pool');
    catatDependensiPoolPenyedia(sesi, 'prov-r17-pool', ['pool-r17'], {
      pemetaanEntitas: { 'cred:c1': 'pool-r17' },
    });
    expect(generasiKesehatan(sesi, 'prov-r17-pool')).toBe(g);
    catatDependensiPoolPenyedia(sesi, 'prov-r17-pool', [], {
      pemetaanEntitas: { 'cred:c1': null },
    });
    expect(generasiKesehatan(sesi, 'prov-r17-pool')).toBe(g + 1);
  });
  it('reset membersihkan overlay + memajukan generasi', () => {
    const sesi = 'sesi-r17-reset';
    catatIdentitasSesi(sesi);
    act(() => {
      catatPengukuranKesehatan(sesi, 'prov-r17-reset', { status: 'healthy', latencyMs: 10 });
    });
    const g = generasiKesehatan(sesi, 'prov-r17-reset');
    act(() => bersihkanRegistriKesehatanSesi(sesi));
    const { result } = renderHook(() => usePengukuranKesehatan());
    expect(result.current.has('prov-r17-reset')).toBe(false);
    expect(generasiKesehatan(sesi, 'prov-r17-reset')).toBeGreaterThan(g);
    catatIdentitasSesi(null);
  });
});
