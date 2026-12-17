import { test, expect, type Page, type Route } from '@playwright/test';

// QA01 (audit Astra B-1950): kasus interaksi peramban asli yang dulu
// hanya terdeteksi suite Playwright mingguan — Enter pada tombol
// tutup palet (UI01), pembatalan navigasi menyisakan tujuan CLI
// (UI02), pindai ulang formulir bersih (CL01), dan klik lintas kartu
// Terapkan (CL02). CI perubahan biasa menjalankannya di Chromium
// lewat job e2e-singkat (.github/workflows/ci.yml) untuk perubahan
// shell/komponen bersama/API web; suite mingguan tetap penuh.
// Fixture CLI terkendali lewat intersepsi rute: tidak ada berkas host
// yang ditulis dan tidak ada konfigurasi nyata yang diubah.
test.use({ storageState: './e2e/.auth-admin.json' });

test.beforeEach(async ({}, testInfo) => {
  // Jalur singkat memang Chromium saja; proyek lain di suite mingguan
  // melewati berkas ini (perilaku fokus/event yang diuji di sini
  // adalah kontrak Chromium jalur PR, bukan matriks peramban).
  test.skip(
    testInfo.project.name !== 'chromium',
    'QA01 jalur singkat Chromium saja (B-1950)',
  );
});

interface ToolFixture {
  id: string;
  name: string;
  description: string;
  category: string;
  installed: boolean;
  supported_modes: string[];
  active_mode: string;
  active_target: string;
  env_vars: Record<string, string>;
  export_snippet: string;
  gateway_supported: boolean;
}

function toolFixture(id: string, name: string, target: string): ToolFixture {
  return {
    id,
    name,
    description: `Fixture QA01 untuk ${name}.`,
    category: 'Coding Agent',
    installed: true,
    supported_modes: ['model_only', 'routing', 'combo'],
    active_mode: 'model_only',
    active_target: target,
    env_vars: {},
    export_snippet: '',
    gateway_supported: true,
  };
}

async function pasangFixtureCli(
  page: Page,
  targetGoose: () => string,
): Promise<void> {
  await page.route('**/api/admin/cli/detected', async (route: Route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        tools: [
          toolFixture('goose', 'Goose', targetGoose()),
          toolFixture('aider', 'Aider', 'model-a'),
        ],
        total_detected: 2,
        total_available: 2,
        gateway_url: 'http://127.0.0.1:18080/v1',
        default_env_file: '~/.routex/cli-env.sh',
      }),
    });
  });
}

test('UI01: Enter pada tombol tutup palet menutup tanpa navigasi', async ({
  page,
}) => {
  await page.goto('/#/upstreams/providers');
  await expect(
    page.getByRole('heading', { name: 'Penyedia', level: 1 }),
  ).toBeVisible({ timeout: 20000 });

  await page.keyboard.press('Control+k');
  const inputPalet = page.getByRole('combobox', { name: 'Palet Perintah Cepat' });
  await expect(inputPalet).toBeVisible();
  await expect(inputPalet).toBeFocused();

  // Tab dari input combobox mendarat di tombol tutup (urutan DOM
  // header palet). Enter di sana adalah aktivasi tombol native:
  // palet menutup, hash TIDAK berpindah ke perintah pertama.
  await page.keyboard.press('Tab');
  const tombolTutup = page.getByRole('button', {
    name: 'Tutup palet perintah',
  });
  await expect(tombolTutup).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(inputPalet).toBeHidden();
  expect(new URL(page.url()).hash).toBe('#/upstreams/providers');
});

test('UI02: batal navigasi palet tidak menyisakan tujuan CLI', async ({
  page,
}) => {
  // Tunggu muatan konfigurasi domain selesai dulu: mengisi sebelum
  // respons tiba akan ditimpa nilai termuat dan draf tidak kotor.
  const muatDomain = page.waitForResponse(
    (res) =>
      res.url().includes('/api/admin/system/domain') &&
      res.request().method() === 'GET',
  );
  await page.goto('/#/system/settings');
  await muatDomain;
  const inputDomain = page.locator('#custom-domain');
  await expect(inputDomain).toBeVisible({ timeout: 20000 });
  // Draf kotor: nilai berbeda dari konfigurasi domain termuat.
  await inputDomain.fill('contoh.example.test');
  await expect(inputDomain).toHaveValue('contoh.example.test');

  await page.keyboard.press('Control+k');
  const inputPalet = page.getByRole('combobox', { name: 'Palet Perintah Cepat' });
  await expect(inputPalet).toBeVisible();
  await inputPalet.fill('Goose');
  await page
    .getByRole('option', { name: /Konfigurasi: Goose/ })
    .click();

  // Penjaga perubahan bertanya; operator memilih tetap di sini.
  await page.getByRole('button', { name: 'Tetap di Sini' }).click();
  expect(new URL(page.url()).hash).toBe('#/system/settings');
  const tujuanTersimpan = await page.evaluate(() =>
    sessionStorage.getItem('routex_cli_tujuan'),
  );
  expect(tujuanTersimpan).toBeNull();

  // Kunjungan CLI biasa berikutnya (lewat penjaga yang sama, kini
  // disetujui) tidak boleh tersaring goose dari perintah batal tadi.
  await page.evaluate(() => {
    window.location.hash = '#/cli-integrations';
  });
  await page
    .getByRole('button', { name: 'Buang Perubahan & Pindah' })
    .click();
  const cariCli = page.getByPlaceholder('Cari CLI…');
  await expect(cariCli).toBeVisible({ timeout: 20000 });
  await expect(cariCli).toHaveValue('');
});

test('CL01: pindai ulang formulir bersih mengadopsi model host terbaru', async ({
  page,
}) => {
  let targetHost = 'model-a';
  await pasangFixtureCli(page, () => targetHost);
  const badanConfigure: Array<{ tool_id: string; target: string }> = [];
  await page.route('**/api/admin/cli/configure', async (route: Route) => {
    const badan = route.request().postDataJSON() as {
      tool_id: string;
      target: string;
    };
    badanConfigure.push(badan);
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        tool: toolFixture(badan.tool_id, 'Goose', badan.target),
        message: 'ok',
        export_snippet: '',
      }),
    });
  });

  await page.goto('/#/cli-integrations');
  await expect(page.getByText('(model-a)').first()).toBeVisible({
    timeout: 20000,
  });

  // Host berubah di luar, formulir tidak disentuh (bersih): pindai
  // ulang wajib menampilkan model-b, bukan mempertahankan model-a.
  targetHost = 'model-b';
  await page
    .getByRole('button', { name: /Pindai Ulang/ })
    .first()
    .click();
  await expect(page.getByText('(model-b)')).toBeVisible({
    timeout: 20000,
  });

  // Terapkan kartu pertama (goose, urutan fixture) mengirim model-b.
  await page
    .getByRole('button', { name: 'Terapkan ke CLI' })
    .first()
    .click();
  await expect
    .poll(() => badanConfigure.length, { timeout: 20000 })
    .toBe(1);
  expect(badanConfigure[0]).toEqual(
    expect.objectContaining({ tool_id: 'goose', target: 'model-b' }),
  );
});

test('CL02: klik lintas kartu tidak meloloskan Terapkan ganda per alat', async ({
  page,
}) => {
  await pasangFixtureCli(page, () => 'model-a');
  const badanConfigure: Array<{ tool_id: string; target: string }> = [];
  let lepasTahan: () => void = () => undefined;
  const tahan = new Promise<void>((resolve) => {
    lepasTahan = resolve;
  });
  await page.route('**/api/admin/cli/configure', async (route: Route) => {
    const badan = route.request().postDataJSON() as {
      tool_id: string;
      target: string;
    };
    badanConfigure.push(badan);
    // Tahan semua respons sampai ketiga klik selesai dilakukan.
    await tahan;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        tool: toolFixture(badan.tool_id, badan.tool_id, badan.target),
        message: 'ok',
        export_snippet: '',
      }),
    });
  });

  await page.goto('/#/cli-integrations');
  const tombolTerapkan = page.getByRole('button', {
    name: 'Terapkan ke CLI',
  });
  await expect(tombolTerapkan).toHaveCount(2, { timeout: 20000 });

  // goose, lalu aider, lalu goose lagi sebelum ada respons: paling
  // banyak satu operasi per alat (klik ketiga pada tombol goose yang
  // sedang menerapkan tidak boleh menerbitkan POST kedua). Sesudah
  // klik goose, satu-satunya tombol "Terapkan ke CLI" tersisa adalah
  // aider — klik itu, bukan indeks yang bergeser saat render.
  await tombolTerapkan.nth(0).click();
  await expect(
    page.getByRole('button', { name: /Menerapkan/ }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Terapkan ke CLI' }).click();
  await page
    .getByRole('button', { name: /Menerapkan/ })
    .first()
    .evaluate((el) => (el as HTMLButtonElement).click());

  await expect
    .poll(() => badanConfigure.length, { timeout: 20000 })
    .toBeGreaterThanOrEqual(2);
  // Beri kesempatan POST ketiga yang keliru untuk tiba sebelum
  // vonis: tepat satu per alat, urutan goose lalu aider.
  await page.waitForTimeout(1500);
  expect(badanConfigure.map((b) => b.tool_id)).toEqual(['goose', 'aider']);

  lepasTahan();
  // Sesudah respons lepas kedua tombol kembali dapat digunakan.
  await expect(tombolTerapkan).toHaveCount(2, { timeout: 20000 });
});
