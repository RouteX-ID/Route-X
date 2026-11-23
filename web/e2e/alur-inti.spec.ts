import { test, expect } from '@playwright/test';

// Alur 1 menguji login itu sendiri (tanpa sesi tersimpan).
// Alur 2-3 memakai sesi viewer tersimpan supaya hemat limiter login
// (20/IP/15 mnt): auth.setup.ts login tepat 1 kali lalu simpan storage.
test.describe('login', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  // Alur 1: login menolak kredensial salah dan menerima kredensial benar.
  // Prasyarat env: BASE_URL, E2E_EMAIL, E2E_PASSWORD (user staging khusus e2e).
  test('login menolak password salah lalu menerima password benar', async ({
    page,
  }, testInfo) => {
    // Hanya di chromium (B-1533): perilaku form login tidak bergantung
    // mesin browser, dan 2 POST login per proyek adalah pengeluaran
    // limiter terbesar suite (20/IP/15 mnt dihitung untuk semua
    // percobaan). Proyek lain tetap menjalankan seluruh alur berbasis
    // sesi tersimpan, termasuk rendering mobile (mobile-responsif).
    test.skip(
      testInfo.project.name !== 'chromium',
      'login UI diuji sekali di chromium (hemat limiter login, B-1533)',
    );
    const email = process.env.E2E_EMAIL || '';
    const password = process.env.E2E_PASSWORD || '';
    test.skip(!email || !password, 'E2E_EMAIL/E2E_PASSWORD belum diset');

    // Instrumentasi B-1533: catat status + bodi tiap respons login yang
    // gagal pada alur UI ini. Percobaan password salah memang mengharap
    // 401; yang dicari adalah penolakan pada percobaan password BENAR
    // (429 limiter akan terbaca persis di sini).
    page.on('response', async (resp) => {
      if (resp.url().includes('/api/auth/login') && resp.status() >= 400) {
        let bodi = '';
        try {
          bodi = (await resp.text()).slice(0, 300);
        } catch {
          /* bodi tidak terbaca — status saja cukup */
        }
        console.log(
          `[B-1533] respons login UI gagal status=${resp.status()} bodi=${bodi}`,
        );
      }
    });

    await page.goto('/');
    await page.getByLabel('Alamat Email').fill(email);
    await page.getByLabel('Kata Sandi').fill('salah-salah-salah');
    await page.getByRole('button', { name: 'Masuk ke Konsol' }).click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 15000 });

    await page.getByLabel('Kata Sandi').fill(password);
    await page.getByRole('button', { name: 'Masuk ke Konsol' }).click();
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });

    // Higiene sesi (B-1526): login ini membuat sesi baru — cabut lagi
    // di akhir test. Produk membatasi 10 sesi aktif per pengguna dan
    // mencabut yang tertua saat terlampaui; tanpa logout, sesi setup
    // (yang tertua) tergusur di tengah lari lintas proyek.
    const me = await page.request.get('/api/auth/me');
    const tokenCSRF = ((await me.json()).csrf_token ?? '') as string;
    await page.request.post('/api/auth/logout', {
      headers: {
        Origin: process.env.BASE_URL || 'http://127.0.0.1:18080',
        'X-CSRF-Token': tokenCSRF,
      },
    });
  });
});

test.describe('konsol viewer', () => {
  test.use({ storageState: './e2e/.auth-viewer.json' });
  // Alur 2: dashboard termuat dengan indikator permintaan berjalan.
  test('dashboard menampilkan indikator permintaan berjalan', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
    // Teks hidup DashboardHero adalah "{n} berjalan" (B-1528); string
    // 'in-flight' sudah hanya tersisa di komentar kode produk.
    await expect(
      page.locator('span.inline-flex', { hasText: 'berjalan' }).first(),
    ).toBeVisible();
  });

  // Alur 3: inspector request terbuka dan memuat daftar.
  test('inspector request terbuka dan daftar termuat', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });

    await page.goto('/#/requests');
    await expect(
      page.getByRole('heading', { name: 'Permintaan' }),
    ).toBeVisible({ timeout: 20000 });
    // "Daftar termuat" dibuktikan dari wilayah daftar itu sendiri:
    // h1 di atas adalah judul Header (judulUntukPath) yang tampil
    // bahkan bila wilayah daftar belum selesai dimuat. Wilayah yang
    // selesai dimuat menetap di tepat satu keadaan akhir: kepala
    // tabel, keadaan kosong (B-410 membedakan gagal-muat dari
    // kosong), ATAU — di konsol viewer ini — keadaan 'terbatas'
    // "Akses Ditolak" (B-1540), karena viewer tidak memegang izin
    // apa pun (B-102) sehingga daftarnya memang tidak pernah tampil.
    // Bukti keadaan viewer: snapshot error-context lari penuh
    // Putaran #68 (telemetri "Akses Ditolak", tanpa tabel/kosong).
    // "Akses Ditolak" muncul dua kali di halaman viewer (lencana
    // peran + status telemetri) — cabang ketiga mengambil yang
    // pertama agar tidak melanggar mode ketat Playwright.
    await expect(
      page
        .getByText('Status & ID Permintaan')
        .or(page.getByText('Tidak ada catatan permintaan'))
        .or(page.getByText('Akses Ditolak').first()),
    ).toBeVisible({ timeout: 20000 });
  });
});
