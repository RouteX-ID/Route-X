import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

// Regresi audit3 grup 14 (B-059): berkas PWA di public/ adalah kontrak
// yang dilanggar diam-diam sebelumnya — favicon.ico & robots.txt tidak
// ada sama sekali (keduanya 404), dan sw.js tidak punya handler navigasi
// maupun versi cache per build. Tes ini membaca berkas sumbernya
// langsung supaya ketiadaan/perubahan regresif tertangkap di CI.
// cwd saat vitest berjalan adalah direktori web/.
const publik = (nama: string) => join(process.cwd(), 'public', nama);

describe('aset PWA di web/public', () => {
  it('favicon.ico ada dan berformat ICO', () => {
    const path = publik('favicon.ico');
    expect(existsSync(path)).toBe(true);
    const buf = readFileSync(path);
    expect(buf.length).toBeGreaterThan(100);
    // Magic ICO: reserved 0x0000 + type 0x0001.
    expect([...buf.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
  });

  it('robots.txt ada dan melarang pengindeksan (konsol admin privat)', () => {
    const isi = readFileSync(publik('robots.txt'), 'utf8');
    expect(isi).toContain('User-agent: *');
    expect(isi).toContain('Disallow: /');
  });

  it('sw.js membawa token versi build, precache shell, dan handler navigasi', () => {
    const sw = readFileSync(publik('sw.js'), 'utf8');
    // Nama cache WAJIB memuat token yang diganti postbuild dengan sidik
    // isi dist/ — tanpa itu generasi aset menumpuk di satu cache abadi.
    expect(sw).toContain('__ROUTEX_VERSI_SW__');
    // Precache app shell saat install + fallback navigasi offline.
    expect(sw).toContain('addAll');
    expect(sw).toContain("request.mode === 'navigate'");
    // Activate membersihkan cache generasi lain.
    expect(sw).toContain('caches.delete');
  });
});

// Audit Astra 17 Des 2026 PWA01+PWA02: (1) activate menghapus cache
// aplikasi LAIN pada origin yang sama karena filter-nya "semua nama
// selain versi aktif"; (2) precache install hanya shell dokumen +
// manifest + ikon, jadi muat ulang luring pertama berhenti di kerangka
// "Memuat" karena aset bootstrap (entry JS, impor statisnya, CSS, font
// dari CSS) yang diunduh sebelum SW mengendalikan halaman tidak ikut
// ter-cache. Uji di bawah menjalankan cap-versi-sw.mjs ASLI atas fixture
// dist minimal, lalu mengeksekusi sw.js hasil cap di vm dengan mock
// CacheStorage — perilaku install/activate-nya yang diasersi, bukan
// sekadar teks sumbernya.
describe('service worker hasil cap postbuild (PWA01+PWA02)', () => {
  // Bangun fixture dist: index.html merujuk entry JS + CSS + modulepreload
  // vendor; entry mengimpor vendor secara statis dan memuat chunk malas
  // secara dinamis; CSS merujuk font. Chunk malas BUKAN bootstrap.
  function capFixture(): string {
    const akar = mkdtempSync(join(tmpdir(), 'routex-pwa-'));
    try {
      mkdirSync(join(akar, 'scripts'));
      mkdirSync(join(akar, 'dist', 'assets'), { recursive: true });
      copyFileSync(join(process.cwd(), 'scripts', 'cap-versi-sw.mjs'), join(akar, 'scripts', 'cap-versi-sw.mjs'));
      copyFileSync(publik('sw.js'), join(akar, 'dist', 'sw.js'));
      writeFileSync(
        join(akar, 'dist', 'index.html'),
        '<script type="module" crossorigin src="/assets/index-aaa.js"></script>' +
          '<link rel="modulepreload" crossorigin href="/assets/vendor-bbb.js">' +
          '<link rel="stylesheet" crossorigin href="/assets/index-ccc.css">',
      );
      writeFileSync(
        join(akar, 'dist', 'assets', 'index-aaa.js'),
        'import{x}from"./vendor-bbb.js";const m=["assets/malas-ddd.js"];import("./malas-ddd.js");console.log(x,m);',
      );
      writeFileSync(join(akar, 'dist', 'assets', 'vendor-bbb.js'), 'export const x=1;');
      writeFileSync(join(akar, 'dist', 'assets', 'malas-ddd.js'), 'export const y=2;');
      writeFileSync(
        join(akar, 'dist', 'assets', 'index-ccc.css'),
        '@font-face{src:url(/assets/font-eee.woff2) format("woff2"),url(/assets/font-fff.woff) format("woff")}',
      );
      writeFileSync(join(akar, 'dist', 'assets', 'font-eee.woff2'), 'font');
      writeFileSync(join(akar, 'dist', 'assets', 'font-fff.woff'), 'font');
      execFileSync(process.execPath, [join(akar, 'scripts', 'cap-versi-sw.mjs')], { encoding: 'utf8' });
      return readFileSync(join(akar, 'dist', 'sw.js'), 'utf8');
    } finally {
      rmSync(akar, { recursive: true, force: true });
    }
  }

  // Eksekusi sw.js dengan mock self/caches; kembalikan daftar precache
  // install dan nama cache yang dihapus activate dari keadaan awal berisi
  // cache asing, cache Route-X lama, dan cache versi aktif.
  async function jalankanSw(sw: string): Promise<{ precache: string[]; terhapus: string[] }> {
    const penangan = new Map<string, (event: unknown) => void>();
    let precache: string[] = [];
    const terhapus: string[] = [];
    const versi = /PREFIKS_CACHE \+ '([0-9a-f]+)'/.exec(sw)?.[1] ?? '';
    const namaAktif = versi === '' ? '' : `routex-static-${versi}`;
    expect(namaAktif).not.toBe('');
    const caches = {
      open: async () => ({
        addAll: async (daftar: string[]) => {
          precache = daftar;
        },
        match: async () => undefined,
        put: async () => undefined,
      }),
      keys: async () => ['contoh-lain', 'routex-static-lama', namaAktif],
      delete: async (nama: string) => {
        terhapus.push(nama);
        return true;
      },
    };
    const self = {
      addEventListener: (jenis: string, fn: (event: unknown) => void) => penangan.set(jenis, fn),
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
      location: { origin: 'https://contoh.test' },
    };
    runInNewContext(sw, { self, caches, URL, console });
    for (const jenis of ['install', 'activate']) {
      let janji: Promise<unknown> = Promise.resolve();
      penangan.get(jenis)?.({
        waitUntil: (p: Promise<unknown>) => {
          janji = p;
        },
      });
      await janji;
    }
    return { precache, terhapus };
  }

  it('PWA02: install mem-precache aset bootstrap build (entry, impor, CSS, font), bukan chunk malas', async () => {
    const { precache } = await jalankanSw(capFixture());
    expect(precache).toEqual(
      expect.arrayContaining([
        '/',
        '/manifest.webmanifest',
        '/icons/icon-192.png',
        '/assets/index-aaa.js',
        '/assets/vendor-bbb.js',
        '/assets/index-ccc.css',
        '/assets/font-eee.woff2',
      ]),
    );
    expect(precache).not.toContain('/assets/malas-ddd.js');
    // Font .woff cadangan peramban lama tidak di-precache.
    expect(precache).not.toContain('/assets/font-fff.woff');
  });

  it('PWA01: activate hanya menghapus cache lama milik Route-X, cache asing utuh', async () => {
    const { terhapus } = await jalankanSw(capFixture());
    expect(terhapus).toEqual(['routex-static-lama']);
  });
});
