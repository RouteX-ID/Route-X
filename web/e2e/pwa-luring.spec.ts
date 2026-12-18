import { test, expect } from '@playwright/test';

// Bukti PWA luring profil bersih (tahap 3 batch empat, 18 Des 2026):
// celah QA sesudah zip kedua Astra — service worker + precache
// (PWA01/PWA02) belum pernah dibuktikan di peramban nyata; yang ada
// hanya pembacaan kode sw.js/cap-versi-sw. Berkas ini membuktikannya
// ujung ke ujung di jalur singkat CI (job e2e-singkat, Chromium saja
// — pola lebar-konsol.spec.ts); suite mingguan penuh melewatinya
// lewat skip proyek di bawah.
//
// Profil bersih: konteks Playwright per test TANPA storageState
// (spec lain opt-in .auth-*.json hasil auth.setup.ts) — tidak ada
// cookie/cache/state tersimpan selain yang dibuat test ini sendiri.
// Dibuktikan di awal: layar Masuk tampil sebelum login apa pun.
// Login memakai akun stack goresan E2E_ADMIN_* yang sama dengan
// auth.setup.ts (instance goresan dari pohon ini, tidak pernah
// preview/produksi).
//
// Urutan bukti supaya tidak hampa:
// 1. daring: login sampai Dasbor tampil;
// 2. SW benar-benar mengendalikan halaman (controller non-null,
//    registrasi aktif) DAN precache routex-static-* berisi shell
//    '/' plus minimal satu aset /assets/*.js — bukan sekadar
//    terdaftar;
// 3. jaringan diputus (context.setOffline) dan dibuktikan putus:
//    fetch non-navigasi ke /healthz (tidak pernah masuk cache SW)
//    wajib menolak;
// 4. reload luring: respons navigasi datang dari service worker,
//    root terisi, dan shell aplikasi tampil (Dasbor bila sesi
//    terbaca, atau layar Masuk karena API sesi tak terjangkau
//    luring — keduanya shell dari cache, bukan halaman galat
//    peramban). Tanpa precache yang benar langkah ini berhenti di
//    halaman galat Chromium atau kerangka kosong.

test.beforeEach(async ({}, testInfo) => {
  // Jalur singkat memang Chromium saja; proyek lain di suite
  // mingguan melewati berkas ini (perilaku setOffline + SW di
  // mesin lain bukan cakupan bukti tahap ini).
  test.skip(
    testInfo.project.name !== 'chromium',
    'pwa-luring jalur singkat Chromium saja',
  );
});

test('PWA luring: shell tampil dari precache sesudah reload tanpa jaringan', async ({
  page,
  context,
}) => {
  const email = process.env.E2E_ADMIN_EMAIL || '';
  const password = process.env.E2E_ADMIN_PASSWORD || '';
  test.skip(!email || !password, 'E2E_ADMIN_EMAIL/PASSWORD belum diset');

  // Profil bersih: belum ada sesi tersimpan, layar Masuk yang tampil.
  await page.goto('/');
  await expect(page.getByLabel('Alamat Email')).toBeVisible({
    timeout: 20000,
  });

  // Login stack goresan sampai Dasbor tampil (penanda auth.setup.ts).
  await page.getByLabel('Alamat Email').fill(email);
  await page.getByLabel('Kata Sandi').fill(password);
  await page.getByRole('button', { name: 'Masuk ke Konsol' }).click();
  await expect(
    page.getByRole('heading', { name: 'Dasbor', level: 1 }),
  ).toBeVisible({ timeout: 20000 });

  // SW aktif + mengendalikan halaman + precache terisi. Registrasi
  // hanya pada build production (main.tsx), jadi test ini juga
  // membuktikan biner goresan menyajikan build production.
  await page.waitForFunction(
    async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      if (!reg.active || !navigator.serviceWorker.controller) return false;
      const nama = (await caches.keys()).filter((k) =>
        k.startsWith('routex-static-'),
      );
      if (nama.length !== 1) return false;
      const cache = await caches.open(nama[0]);
      if (!(await cache.match('/'))) return false;
      const kunci = await cache.keys();
      return kunci.some((r) => /\/assets\/.+\.js$/.test(new URL(r.url).pathname));
    },
    undefined,
    { timeout: 30000 },
  );

  // Putus jaringan, lalu buktikan putusnya: /healthz bukan navigasi
  // dan tidak pernah di-cache SW, jadi fetch-nya wajib menolak.
  // Tanpa bukti ini reload "luring" di bawah bisa berbohong.
  await context.setOffline(true);
  const healthzMenolak = await page.evaluate(async () => {
    try {
      await fetch('/healthz', { cache: 'no-store' });
      return false;
    } catch {
      return true;
    }
  });
  expect(
    healthzMenolak,
    'fetch /healthz harus menolak saat luring (bukti jaringan benar putus)',
  ).toBe(true);

  // Reload luring: navigasi network-first gagal ke jaringan, SW
  // menyajikan shell precache; aset /assets/ cache-first.
  const respons = await page.reload({ waitUntil: 'load', timeout: 30000 });
  expect(
    respons?.fromServiceWorker(),
    'respons navigasi luring harus datang dari service worker',
  ).toBe(true);

  // Shell tampil dari cache: root terisi dan penanda aplikasi
  // terlihat. API sesi tak terjangkau luring, jadi cabang jujurnya
  // layar Masuk; Dasbor diterima bila sesi terbaca dari mana pun.
  // Halaman galat peramban (ERR_INTERNET_DISCONNECTED dsb.) tidak
  // memenuhi keduanya.
  await expect
    .poll(
      async () =>
        page.evaluate(
          () => document.getElementById('root')?.childElementCount ?? 0,
        ),
      { timeout: 20000 },
    )
    .toBeGreaterThan(0);
  const penandaShell = page
    .getByRole('heading', { name: 'Dasbor', level: 1 })
    .or(page.getByRole('button', { name: 'Masuk ke Konsol' }));
  await expect(penandaShell.first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/ERR_INTERNET_DISCONNECTED|No internet/i)).toHaveCount(0);

  await context.setOffline(false);
});
