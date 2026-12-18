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
  // halaman lain + chunk Dashboard (rute awal) secara dinamis; Dashboard
  // mengimpor dep statis dan subchunk grafik secara dinamis (backtick,
  // seperti hasil build Vite asli); CSS merujuk font. Chunk malas halaman
  // lain BUKAN bootstrap, tetapi chunk rute awal beserta penutup impornya
  // wajib ikut precache (PWA02 zip kedua: tanpa itu muat luring pertama
  // berhenti di kerangka Suspense halaman awal).
  function capFixture(tanpaDashboard = false): string {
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
        'import{x}from"./vendor-bbb.js";const m=["assets/malas-ddd.js","assets/Dashboard-ggg.js"];' +
          'import("./malas-ddd.js");import(`./Dashboard-ggg.js`);console.log(x,m);',
      );
      writeFileSync(join(akar, 'dist', 'assets', 'vendor-bbb.js'), 'export const x=1;');
      writeFileSync(join(akar, 'dist', 'assets', 'malas-ddd.js'), 'export const y=2;');
      if (!tanpaDashboard) {
        writeFileSync(
          join(akar, 'dist', 'assets', 'Dashboard-ggg.js'),
          'import{d}from"./dep-dasbor-hhh.js";import(`./grafik-iii.js`);console.log(d);',
        );
        writeFileSync(join(akar, 'dist', 'assets', 'dep-dasbor-hhh.js'), 'export const d=3;');
        writeFileSync(join(akar, 'dist', 'assets', 'grafik-iii.js'), 'export const g=4;');
      }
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

  it('PWA02: install mem-precache aset bootstrap + chunk rute awal, bukan chunk malas halaman lain', async () => {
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
        // Rute awal: chunk Dashboard, dep statisnya, dan subchunk malas
        // di dalamnya (grafik) — ketiganya dibutuhkan halaman pertama.
        '/assets/Dashboard-ggg.js',
        '/assets/dep-dasbor-hhh.js',
        '/assets/grafik-iii.js',
      ]),
    );
    expect(precache).not.toContain('/assets/malas-ddd.js');
    // Font .woff cadangan peramban lama tidak di-precache.
    expect(precache).not.toContain('/assets/font-fff.woff');
  });

  it('PWA02: cap gagal keras bila chunk rute awal Dashboard tidak ada di dist', () => {
    // Tanpa chunk rute awal yang dapat dikenali, build berhenti daripada
    // mengirim precache yang diam-diam berhenti di kerangka saat luring.
    let galat: unknown = null;
    try {
      capFixture(true);
    } catch (e) {
      galat = e;
    }
    expect(galat).not.toBeNull();
    const stderr = String((galat as { stderr?: unknown })?.stderr ?? '');
    expect(stderr).toContain('Dashboard');
  });

  it('PWA02: placeholder pra-React dwibahasa berpetunjuk kondisional tanpa menyatakan luring', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('Memuat Konsol Route-X');
    // Petunjuk pemulihan terbaca sebelum React/bootstrap jalan, tetapi
    // dirumuskan kondisional: jaringan lambat tidak boleh dinyatakan
    // luring hanya karena placeholder masih tampil.
    expect(html).toContain('Bila tampilan ini tidak berubah, periksa koneksi internet Anda lalu muat ulang halaman.');
    // Sisa PWA02 (batch sesudah zip kedua): sebelum React mount belum ada
    // mekanisme bahasa, jadi pengguna EN ikut melihat placeholder
    // Indonesia. Baris EN statis tepat di bawah padanan ID-nya — judul
    // muat, petunjuk pemulihan, dan noscript — tanpa skrip inline
    // (CSP produksi script-src 'self') dan tanpa aset baru.
    const judulEn = 'Loading the Route-X Console…';
    const petunjukEn = 'If this screen does not change, check your internet connection and reload the page.';
    const noscriptEn = 'JavaScript must be enabled to use the Route-X Console.';
    expect(html).toContain(judulEn);
    expect(html).toContain(petunjukEn);
    expect(html).toContain(noscriptEn);
    // Urutan dwibahasa: tiap baris EN di bawah padanan ID-nya.
    expect(html.indexOf('Memuat Konsol Route-X')).toBeLessThan(html.indexOf(judulEn));
    expect(html.indexOf(judulEn)).toBeLessThan(
      html.indexOf('Bila tampilan ini tidak berubah, periksa koneksi internet Anda lalu muat ulang halaman.'),
    );
    expect(
      html.indexOf('Bila tampilan ini tidak berubah, periksa koneksi internet Anda lalu muat ulang halaman.'),
    ).toBeLessThan(html.indexOf(petunjukEn));
    expect(html.indexOf('JavaScript perlu diaktifkan untuk memakai Konsol Route-X.')).toBeLessThan(
      html.indexOf(noscriptEn),
    );
    // Petunjuk EN tetap kondisional ("If …"), tidak menyatakan luring
    // sebagai fakta.
    expect(html).not.toContain('You are offline');
    // Tanpa skrip inline: satu-satunya <script> adalah modul bootstrap
    // eksternal bawaan Vite.
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
  });

  it('PWA01: activate hanya menghapus cache lama milik Route-X, cache asing utuh', async () => {
    const { terhapus } = await jalankanSw(capFixture());
    expect(terhapus).toEqual(['routex-static-lama']);
  });
});
