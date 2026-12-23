import { describe, it, expect } from 'vitest';
import {
  catatPerubahanKonfigurasiKesehatan,
  catatSidikKesehatanAwal,
  catatPengukuranKesehatan,
  catatPerubahanDefinisiPool,
  catatDependensiPoolPenyedia,
  catatBaselineEntitasPool,
  catatBaselineKredensial,
  catatBaselineSesiOAuth,
  catatSnapshotKesehatanServer,
  bersihkanRegistriKesehatanSesi,
  catatSidikDefinisiPool,
  urutanDependensiBerikutnya,
  versiDependensiPoolPenyedia,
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

// Blacksmith ronde 18 temuan 5-7, 9.
describe('kesehatanPenyedia — dependensi semantik + sidik pool (ronde 18)', () => {
  it('urutan lama tidak memundurkan dependensi; hapus/nonaktif invalidasi', () => {
    const sesi = 'sesi-r18-dep';
    const u1 = urutanDependensiBerikutnya(sesi, 'prov-r18');
    const u2 = urutanDependensiBerikutnya(sesi, 'prov-r18');
    catatDependensiPoolPenyedia(sesi, 'prov-r18', ['pool-q'], {
      urutan: u2, awalanLengkap: ['cred:'],
      pemetaanEntitas: { 'cred:c1': 'pool-q|1' },
    });
    const g = generasiKesehatan(sesi, 'prov-r18');
    catatDependensiPoolPenyedia(sesi, 'prov-r18', ['pool-p'], {
      urutan: u1, awalanLengkap: ['cred:'],
      pemetaanEntitas: { 'cred:c1': 'pool-p|1' },
    });
    expect(generasiKesehatan(sesi, 'prov-r18')).toBe(g);
    catatDependensiPoolPenyedia(sesi, 'prov-r18', ['pool-q'], {
      awalanLengkap: ['cred:'],
      pemetaanEntitas: { 'cred:c1': 'pool-q|0' },
    });
    expect(generasiKesehatan(sesi, 'prov-r18')).toBe(g + 1);
    catatDependensiPoolPenyedia(sesi, 'prov-r18', [], {
      awalanLengkap: ['cred:'], pemetaanEntitas: {},
    });
    expect(generasiKesehatan(sesi, 'prov-r18')).toBe(g + 2);
  });
  it('sidik definisi pool berubah invalidasi sekali; metadata tidak', () => {
    const sesi = 'sesi-r18-pool';
    catatSidikKesehatanAwal(sesi, 'prov-r18-pool', { egress_pool_id: 'pool-r18' });
    catatSidikDefinisiPool(sesi, [{ id: 'pool-r18', kind: 'socks5', enabled: true, masked_hint: 'a' }]);
    const g = generasiKesehatan(sesi, 'prov-r18-pool');
    catatSidikDefinisiPool(sesi, [{ id: 'pool-r18', kind: 'socks5', enabled: true, masked_hint: 'a' }]);
    expect(generasiKesehatan(sesi, 'prov-r18-pool')).toBe(g);
    catatSidikDefinisiPool(sesi, [{ id: 'pool-r18', kind: 'socks5', enabled: false, masked_hint: 'a' }]);
    expect(generasiKesehatan(sesi, 'prov-r18-pool')).toBe(g + 1);
  });
  it('baseline dependensi Direct tidak mengubah versi probe', () => {
    const sesi = 'sesi-r18-baseline';
    const sebelum = versiDependensiPoolPenyedia(sesi, 'prov-r18-base');
    catatDependensiPoolPenyedia(sesi, 'prov-r18-base', [], {
      awalanLengkap: ['cred:'], pemetaanEntitas: { 'cred:c1': '|1' },
    });
    expect(versiDependensiPoolPenyedia(sesi, 'prov-r18-base')).toBe(sebelum);
  });
});

// Blacksmith ronde 19 temuan 7.
describe('kesehatanPenyedia — baseline per sumber (ronde 19)', () => {
  it('baseline kosong lalu tambah kredensial invalidasi; OAuth pertama baseline', () => {
    const sesi = 'sesi-r19-sumber';
    catatDependensiPoolPenyedia(sesi, 'prov-r19', [], {
      awalanLengkap: ['cred:'], pemetaanEntitas: {},
    });
    const g = generasiKesehatan(sesi, 'prov-r19');
    catatDependensiPoolPenyedia(sesi, 'prov-r19', ['pool-p'], {
      awalanLengkap: ['cred:'],
      pemetaanEntitas: { 'cred:c1': 'pool-p|1' },
    });
    expect(generasiKesehatan(sesi, 'prov-r19')).toBe(g + 1);
    catatDependensiPoolPenyedia(sesi, 'prov-r19', ['pool-p'], {
      parsial: true, awalanLengkap: ['oauth:'],
      pemetaanEntitas: { 'oauth:s1': '|1|cred-1' },
    });
    expect(generasiKesehatan(sesi, 'prov-r19')).toBe(g + 1);
  });
});

// Blacksmith ronde 20 temuan 6, 7, 10, 11.
describe('kesehatanPenyedia — watermark per sumber + penanda + batch (ronde 20)', () => {
  it('#6 sumber basi dilewati, sumber lain tetap diterima; sumber gagal tidak memajukan watermark', () => {
    const sesi = 'sesi-r20-wm';
    catatIdentitasSesi(sesi);
    const uCred1 = urutanDependensiBerikutnya(sesi, 'prov-r20-wm');
    const uOAuth1 = urutanDependensiBerikutnya(sesi, 'prov-r20-wm');
    catatDependensiPoolPenyedia(sesi, 'prov-r20-wm', ['pool-utama'], {
      pemetaanEntitas: { 'cred:k1': 'pool-a|1', 'oauth:s1': 'pool-b|1|c1' },
      awalanLengkap: ['cred:', 'oauth:'],
      urutanPerSumber: { 'cred:': uCred1, 'oauth:': uOAuth1 },
    });
    const g0 = generasiKesehatan(sesi, 'prov-r20-wm');
    // Cred basi (nomor lama) + OAuth segar berubah:
    // hanya OAuth yang diterapkan + menginvalidasi.
    const uOAuth2 = urutanDependensiBerikutnya(sesi, 'prov-r20-wm');
    catatDependensiPoolPenyedia(sesi, 'prov-r20-wm', ['pool-utama'], {
      pemetaanEntitas: { 'cred:k1': 'pool-z|1', 'oauth:s1': 'pool-c|1|c1' },
      awalanLengkap: ['cred:', 'oauth:'],
      urutanPerSumber: { 'cred:': uCred1 - 1, 'oauth:': uOAuth2 },
    });
    expect(generasiKesehatan(sesi, 'prov-r20-wm')).toBe(g0 + 1);
    // Baseline cred masih pool-a: bacaan segar nilai lama
    // tidak menginvalidasi.
    const uCred2 = urutanDependensiBerikutnya(sesi, 'prov-r20-wm');
    catatDependensiPoolPenyedia(sesi, 'prov-r20-wm', ['pool-utama'], {
      pemetaanEntitas: { 'cred:k1': 'pool-a|1' },
      awalanLengkap: ['cred:'],
      urutanPerSumber: { 'cred:': uCred2 },
    });
    expect(generasiKesehatan(sesi, 'prov-r20-wm')).toBe(g0 + 1);
    catatIdentitasSesi(null);
  });

  it('#7 baseline mutasi lokal: Set ikut, GET pra-mutasi ditolak, GET konfirmasi sama tidak invalidasi kedua', () => {
    const sesi = 'sesi-r20-baseline';
    catatIdentitasSesi(sesi);
    const u1 = urutanDependensiBerikutnya(sesi, 'prov-r20-bl');
    catatDependensiPoolPenyedia(sesi, 'prov-r20-bl', ['pool-utama'], {
      pemetaanEntitas: { 'cred:k1': 'pool-a|1' },
      awalanLengkap: ['cred:'],
      urutanPerSumber: { 'cred:': u1 },
    });
    // GET pra-mutasi dialokasikan sebelum toggle lokal.
    const uPra = urutanDependensiBerikutnya(sesi, 'prov-r20-bl');
    catatBaselineEntitasPool(sesi, 'prov-r20-bl', 'cred:k1', 'pool-a|0');
    const g0 = generasiKesehatan(sesi, 'prov-r20-bl');
    // GET pra-mutasi tiba belakangan: ditolak watermark.
    catatDependensiPoolPenyedia(sesi, 'prov-r20-bl', ['pool-utama'], {
      pemetaanEntitas: { 'cred:k1': 'pool-a|1' },
      awalanLengkap: ['cred:'],
      urutanPerSumber: { 'cred:': uPra },
    });
    expect(generasiKesehatan(sesi, 'prov-r20-bl')).toBe(g0);
    // GET konfirmasi pascamutasi nilai sama: bukan perubahan.
    const uKonf = urutanDependensiBerikutnya(sesi, 'prov-r20-bl');
    catatDependensiPoolPenyedia(sesi, 'prov-r20-bl', ['pool-utama'], {
      pemetaanEntitas: { 'cred:k1': 'pool-a|0' },
      awalanLengkap: ['cred:'],
      urutanPerSumber: { 'cred:': uKonf },
    });
    expect(generasiKesehatan(sesi, 'prov-r20-bl')).toBe(g0);
    // Set dependensi ikut baseline: edit pool-a
    // menginvalidasi penyedia ini.
    catatSidikDefinisiPool(
      sesi,
      [{ id: 'pool-a', kind: 'http', enabled: true }],
      false,
    );
    catatPerubahanDefinisiPool(sesi, 'pool-a', 'edit');
    expect(generasiKesehatan(sesi, 'prov-r20-bl')).toBe(g0 + 1);
    catatIdentitasSesi(null);
  });

  it('#10 penanda edit/ambigu + absen invalidasi lagi; delete-confirmed tidak', () => {
    const sesi = 'sesi-r20-penanda';
    catatIdentitasSesi(sesi);
    for (const [prov, pool, jenis] of [
      ['prov-r20-edit', 'pool-edit', 'edit'],
      ['prov-r20-del', 'pool-del', 'delete-confirmed'],
      ['prov-r20-amb', 'pool-amb', 'ambiguous'],
    ] as const) {
      catatDependensiPoolPenyedia(sesi, prov, [pool], {
        pemetaanEntitas: { 'cred:c1': `${pool}|1` },
        awalanLengkap: ['cred:', 'oauth:'],
      });
      catatSidikDefinisiPool(sesi, [{ id: pool, kind: 'http', enabled: true }], false);
      const g0 = generasiKesehatan(sesi, prov);
      catatPerubahanDefinisiPool(sesi, pool, jenis);
      expect(generasiKesehatan(sesi, prov)).toBe(g0 + 1);
      // Daftar lengkap berikutnya: pool absen.
      catatSidikDefinisiPool(sesi, [], true);
      expect(generasiKesehatan(sesi, prov)).toBe(
        jenis === 'delete-confirmed' ? g0 + 1 : g0 + 2,
      );
    }
    catatIdentitasSesi(null);
  });

  it('#11 satu daftar banyak pool berubah: invalidasi + publikasi sekali per penyedia', () => {
    const sesi = 'sesi-r20-batch';
    catatIdentitasSesi(sesi);
    const provs = Array.from({ length: 100 }, (_, i) => `prov-r20-b${i}`);
    for (const prov of provs) {
      catatDependensiPoolPenyedia(sesi, prov, ['pool-b1'], {
        pemetaanEntitas: { 'cred:k1': 'pool-b2|1', 'oauth:s1': 'pool-b3|1|c1' },
        awalanLengkap: ['cred:', 'oauth:'],
      });
    }
    catatSidikDefinisiPool(
      sesi,
      [
        { id: 'pool-b1', kind: 'http', enabled: true },
        { id: 'pool-b2', kind: 'http', enabled: true },
        { id: 'pool-b3', kind: 'http', enabled: true },
      ],
      false,
    );
    let render = 0;
    renderHook(() => {
      render += 1;
      return usePenandaKesehatanBelumTerverifikasi();
    });
    const renderAwal = render;
    const g0 = generasiKesehatan(sesi, provs[0]);
    act(() => {
      catatSidikDefinisiPool(
        sesi,
        [
          { id: 'pool-b1', kind: 'http', enabled: false },
          { id: 'pool-b2', kind: 'http', enabled: false },
          { id: 'pool-b3', kind: 'http', enabled: false },
        ],
        false,
      );
    });
    for (const prov of provs) {
      expect(generasiKesehatan(sesi, prov)).toBe(g0 + 1);
    }
    expect(render).toBe(renderAwal + 1);
    catatIdentitasSesi(null);
  });
});

describe('kesehatanPenyedia — baseline DTO + observasi utama (ronde 21)', () => {
  it('#6 edit DTO baseline: GET cocok dedup, GET beda invalidasi sekali', () => {
    const sesi = 'sesi-r21-dto-pool';
    catatIdentitasSesi(sesi);
    catatDependensiPoolPenyedia(sesi, 'prov-r21-dto', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r21|1' },
      awalanLengkap: ['cred:'],
    });
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21', kind: 'http', enabled: true, masked_hint: 'a' },
    ], false);
    const g0 = generasiKesehatan(sesi, 'prov-r21-dto');
    catatPerubahanDefinisiPool(sesi, 'pool-r21', 'edit', {
      baseline: { kind: 'socks5', enabled: true, masked_hint: 'b' },
    });
    expect(generasiKesehatan(sesi, 'prov-r21-dto')).toBe(g0 + 1);
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21', kind: 'socks5', enabled: true, masked_hint: 'b' },
    ], false);
    expect(generasiKesehatan(sesi, 'prov-r21-dto')).toBe(g0 + 1);
    // Edit kedua lalu perubahan eksternal C sesudahnya.
    catatPerubahanDefinisiPool(sesi, 'pool-r21', 'edit', {
      baseline: { kind: 'socks5', enabled: false, masked_hint: 'b' },
    });
    expect(generasiKesehatan(sesi, 'prov-r21-dto')).toBe(g0 + 2);
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21', kind: 'http', enabled: false, masked_hint: 'b' },
    ], false);
    expect(generasiKesehatan(sesi, 'prov-r21-dto')).toBe(g0 + 3);
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21', kind: 'http', enabled: false, masked_hint: 'b' },
    ], false);
    expect(generasiKesehatan(sesi, 'prov-r21-dto')).toBe(g0 + 3);
    catatIdentitasSesi(null);
  });

  it('#6 ambigu: ekspektasi eksak dedup, kembali lama dedup, beda invalidasi', () => {
    const sesi = 'sesi-r21-amb-pool';
    catatIdentitasSesi(sesi);
    catatDependensiPoolPenyedia(sesi, 'prov-r21-amb', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r21-amb|1' },
      awalanLengkap: ['cred:'],
    });
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21-amb', kind: 'http', enabled: true, masked_hint: 'a' },
    ], false);
    const g0 = generasiKesehatan(sesi, 'prov-r21-amb');
    catatPerubahanDefinisiPool(sesi, 'pool-r21-amb', 'ambiguous', {
      ekspektasi: { kind: 'socks5', enabled: true, masked_hint: 'a' },
    });
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21-amb', kind: 'socks5', enabled: true, masked_hint: 'a' },
    ], false);
    expect(generasiKesehatan(sesi, 'prov-r21-amb')).toBe(g0 + 1);
    catatPerubahanDefinisiPool(sesi, 'pool-r21-amb', 'ambiguous', {
      ekspektasi: { kind: 'http', enabled: true, masked_hint: null },
    });
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-r21-amb', kind: 'http', enabled: true, masked_hint: 'c' },
    ], false);
    expect(generasiKesehatan(sesi, 'prov-r21-amb')).toBe(g0 + 3);
    catatIdentitasSesi(null);
  });

  it('#7 pool utama observasi: ringkasan lama tidak memundurkan Q', () => {
    const sesi = 'sesi-r21-utama';
    catatIdentitasSesi(sesi);
    catatSidikKesehatanAwal(
      sesi,
      'prov-r21-utama',
      { egress_pool_id: 'pool-p' },
      null,
      { versiBaris: 5 },
    );
    umumkanKonfigurasiAktif(sesi, 'prov-r21-utama', {
      egress_pool_id: 'pool-q',
    });
    // Ringkasan lama membawa dependensi P (sumber basi
    // ditolak watermark-nya sendiri di jalur nyata).
    catatDependensiPoolPenyedia(sesi, 'prov-r21-utama', ['pool-p'], {
      pemetaanEntitas: {},
      awalanLengkap: ['cred:', 'oauth:'],
    });
    catatSidikDefinisiPool(sesi, [
      { id: 'pool-p', kind: 'http', enabled: true },
      { id: 'pool-q', kind: 'http', enabled: true },
    ], false);
    const g0 = generasiKesehatan(sesi, 'prov-r21-utama');
    catatPerubahanDefinisiPool(sesi, 'pool-p', 'edit', {
      baseline: { kind: 'http', enabled: false, masked_hint: '' },
    });
    expect(generasiKesehatan(sesi, 'prov-r21-utama')).toBe(g0);
    catatPerubahanDefinisiPool(sesi, 'pool-q', 'edit', {
      baseline: { kind: 'http', enabled: false, masked_hint: '' },
    });
    expect(generasiKesehatan(sesi, 'prov-r21-utama')).toBe(g0 + 1);
    catatIdentitasSesi(null);
  });

  it('#8 ekspektasi DTO: bacaan lengkap pertama cocok senyap, absen invalidasi', () => {
    const sesi = 'sesi-r21-ekspektasi';
    catatIdentitasSesi(sesi);
    catatBaselineKredensial(sesi, 'prov-r21-eks', {
      id: 'c-baru',
      egress_pool_id: 'pool-q',
      enabled: true,
    });
    const g0 = generasiKesehatan(sesi, 'prov-r21-eks');
    catatDependensiPoolPenyedia(sesi, 'prov-r21-eks', [], {
      pemetaanEntitas: {
        'cred:c-lama': 'pool-p|1',
        'cred:c-baru': 'pool-q|1',
      },
      awalanLengkap: ['cred:'],
    });
    expect(generasiKesehatan(sesi, 'prov-r21-eks')).toBe(g0);
    catatBaselineKredensial(sesi, 'prov-r21-eks2', {
      id: 'c-hilang',
      egress_pool_id: 'pool-q',
      enabled: true,
    });
    const g1 = generasiKesehatan(sesi, 'prov-r21-eks2');
    catatDependensiPoolPenyedia(sesi, 'prov-r21-eks2', [], {
      pemetaanEntitas: { 'cred:c-lama': 'pool-p|1' },
      awalanLengkap: ['cred:'],
    });
    expect(generasiKesehatan(sesi, 'prov-r21-eks2')).toBe(g1 + 1);
    catatIdentitasSesi(null);
  });

  it('#8 baseline assignment DTO: GET konfirmasi cocok tanpa bump kedua', () => {
    const sesi = 'sesi-r21-assign';
    catatIdentitasSesi(sesi);
    catatDependensiPoolPenyedia(sesi, 'prov-r21-assign', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-p|1' },
      awalanLengkap: ['cred:'],
    });
    catatBaselineKredensial(sesi, 'prov-r21-assign', {
      id: 'c1',
      egress_pool_id: 'pool-q',
      enabled: true,
    });
    const g0 = generasiKesehatan(sesi, 'prov-r21-assign');
    catatDependensiPoolPenyedia(sesi, 'prov-r21-assign', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-q|1' },
      awalanLengkap: ['cred:'],
    });
    expect(generasiKesehatan(sesi, 'prov-r21-assign')).toBe(g0);
    catatDependensiPoolPenyedia(sesi, 'prov-r21-assign', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r|1' },
      awalanLengkap: ['cred:'],
    });
    expect(generasiKesehatan(sesi, 'prov-r21-assign')).toBe(g0 + 1);
    catatIdentitasSesi(null);
  });

  it('ronde22 #6: edit pool tujuan sebelum assignment, GET identik tanpa bump kedua', () => {
    const sesi = 'sesi-r22-6';
    catatIdentitasSesi(sesi);
    catatPerubahanDefinisiPool(sesi, 'pool-r22-q', 'edit');
    catatDependensiPoolPenyedia(sesi, 'prov-r22-6', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r22-p|1' },
      awalanLengkap: ['cred:'],
    });
    catatBaselineKredensial(sesi, 'prov-r22-6', {
      id: 'c1',
      egress_pool_id: 'pool-r22-q',
      enabled: true,
    });
    const g0 = generasiKesehatan(sesi, 'prov-r22-6');
    catatDependensiPoolPenyedia(sesi, 'prov-r22-6', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r22-q|1' },
      awalanLengkap: ['cred:'],
    });
    expect(generasiKesehatan(sesi, 'prov-r22-6')).toBe(g0);
    catatIdentitasSesi(null);
  });

  it('ronde22 #8: exchange OAuth tidak menimpa enabled kredensial nonaktif', () => {
    const sesi = 'sesi-r22-8';
    catatIdentitasSesi(sesi);
    catatDependensiPoolPenyedia(sesi, 'prov-r22-8', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r22-p|0' },
      awalanLengkap: ['cred:'],
    });
    catatBaselineSesiOAuth(sesi, 'prov-r22-8', {
      id: 's1',
      credential_id: 'c1',
      egress_pool_id: 'pool-r22-q',
      enabled: true,
    });
    const g0 = generasiKesehatan(sesi, 'prov-r22-8');
    catatDependensiPoolPenyedia(sesi, 'prov-r22-8', [], {
      pemetaanEntitas: { 'cred:c1': 'pool-r22-q|0' },
      awalanLengkap: ['cred:'],
    });
    expect(generasiKesehatan(sesi, 'prov-r22-8')).toBe(g0);
    catatIdentitasSesi(null);
  });
});
