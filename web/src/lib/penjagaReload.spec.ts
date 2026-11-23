import { describe, it, expect, beforeEach } from 'vitest';
import { bolehReloadChunk, JENDELA_RELOAD_MS, KUNCI_RELOAD_PRELOAD } from './penjagaReload';

// B-1517 O-2 (Putaran Bersih Logika #42, pekerja W2): handler
// `vite:preloadError` di main.tsx dulu me-reload halaman TANPA
// penjaga — bila chunk tetap gagal sesudah deploy (aset lama hilang
// permanen, CDN menyajikan index basi), halaman berputar muat-ulang
// tanpa henti. Penjaga ini meniru kontrak PageErrorBoundary yang
// sudah terbukti: satu reload otomatis per jendela 10 detik per
// kunci, ditandai di sessionStorage (penanda gugur bersama tab).
describe('penjagaReload — bolehReloadChunk (B-1517 O-2)', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('reload pertama diizinkan dan penandanya tercatat di sessionStorage', () => {
    expect(bolehReloadChunk(1_000_000)).toBe(true);
    expect(sessionStorage.getItem(KUNCI_RELOAD_PRELOAD)).toBe('1000000');
  });

  it('reload kedua di dalam jendela 10 detik DITAHAN (putaran reload terputus)', () => {
    expect(bolehReloadChunk(1_000_000)).toBe(true);
    expect(bolehReloadChunk(1_000_000 + 1)).toBe(false);
    expect(bolehReloadChunk(1_000_000 + JENDELA_RELOAD_MS - 1)).toBe(false);
    // Penanda tidak digeser oleh percobaan yang ditahan — jendela
    // dihitung dari reload yang BENAR-BENAR terjadi.
    expect(sessionStorage.getItem(KUNCI_RELOAD_PRELOAD)).toBe('1000000');
  });

  it('tepat di batas jendela masih ditahan; satu milidetik sesudahnya diizinkan', () => {
    expect(bolehReloadChunk(1_000_000)).toBe(true);
    expect(bolehReloadChunk(1_000_000 + JENDELA_RELOAD_MS)).toBe(false);
    expect(bolehReloadChunk(1_000_000 + JENDELA_RELOAD_MS + 1)).toBe(true);
    expect(sessionStorage.getItem(KUNCI_RELOAD_PRELOAD)).toBe(
      String(1_000_000 + JENDELA_RELOAD_MS + 1),
    );
  });

  it('kunci berbeda berjalan independen (satu permukaan tidak menahan permukaan lain)', () => {
    expect(bolehReloadChunk(1_000_000, 'kunci-a')).toBe(true);
    expect(bolehReloadChunk(1_000_100, 'kunci-b')).toBe(true);
    expect(bolehReloadChunk(1_000_200, 'kunci-a')).toBe(false);
    expect(bolehReloadChunk(1_000_200, 'kunci-b')).toBe(false);
  });

  it('penanda rusak (bukan angka) diperlakukan sebagai belum pernah reload, lalu diperbarui', () => {
    sessionStorage.setItem(KUNCI_RELOAD_PRELOAD, 'bukan-angka');
    expect(bolehReloadChunk(2_000_000)).toBe(true);
    expect(sessionStorage.getItem(KUNCI_RELOAD_PRELOAD)).toBe('2000000');
  });
});
