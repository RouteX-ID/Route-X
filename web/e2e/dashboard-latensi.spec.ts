import { test, expect, request as pwRequest } from '@playwright/test';

// Repro bug produksi: dashboard crash React #31 saat grafik Latensi ada data.
// Akar: AreaChart dataKey='latency' membaca objek DistributionDTO.
//
// Deterministik: traffic sampel dibuat sendiri via API di beforeAll
// (pola sisa-kritis: sesi admin storageState — nol login, key RPM
// besar, prompt unik + cache-buster, hapus key di finally), jadi tak
// peduli urutan eksekusi.

const ASAL = process.env.BASE_URL || 'http://127.0.0.1:18080';

let ctx: any;
let H: Record<string, string>;

test.beforeAll(async () => {
  // Nol login tambahan: pakai sesi admin dari auth.setup (proyek setup
  // adalah dependency, jadi file sudah ada). Login API langsung di sini
  // menjebol limiter 20/IP/15 mnt pada proyek ketiga + retry.
  ctx = await pwRequest.newContext({ baseURL: ASAL, storageState: 'e2e/.auth-admin.json' });
  const me = await ctx.get('/api/auth/me');
  expect(me.ok()).toBeTruthy();
  H = { Origin: ASAL, 'X-CSRF-Token': (await me.json()).csrf_token as string };

  // 3 sampel chat unik agar series Latensi berisi data.
  const buatKey = await ctx.post('/api/admin/access/api-keys', {
    headers: H,
    data: { name: 'e2e-latensi-key-' + Date.now(), rate_limit_rpm: 6000 },
  });
  expect(buatKey.ok()).toBeTruthy();
  const badan = await buatKey.json();
  const keyId = badan.key?.id ?? badan.id;
  const mentah = badan.raw_key ?? badan.key?.raw_key ?? '';
  expect(mentah).toBeTruthy();
  try {
    for (let i = 0; i < 3; i++) {
      const chat = await ctx.post('/v1/chat/completions', {
        headers: { Authorization: `Bearer ${mentah}` },
        data: {
          model: 'gpt-5',
          messages: [{ role: 'user', content: `latensi-probe-${Date.now()}-${i}` }],
        },
      });
      expect(chat.ok()).toBeTruthy();
    }
  } finally {
    if (keyId) {
      await ctx.delete(`/api/admin/access/api-keys/${keyId}`, {
        headers: H,
      });
    }
  }
});

test.afterAll(async () => {
  await ctx?.dispose();
});

// Berjalan sebagai ADMIN, bukan viewer (B-1529): sejak model kewenangan
// dua tingkat (B-102), seluruh endpoint data dashboard
// (/api/admin/observability/* dkk.) menolak non-admin dengan 403,
// sehingga sebagai viewer grafik tidak pernah ter-render dan test
// regresi crash #31 ini buta. Bug yang dijaga test ini adalah crash
// grafik SAAT ADA DATA — datanya hanya terlihat oleh admin.
test.use({ storageState: 'e2e/.auth-admin.json' });

test('dashboard: pil Latensi tampil tanpa crash saat ada sampel', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/');
  await expect(page.getByText('Volume & Dinamika Lalu Lintas')).toBeVisible({ timeout: 20000 });
  // Pil metrik discoping ke grupnya: label 'Permintaan' juga dipakai
  // tombol navigasi sidebar (tabrakan strict-mode bila tak discoping).
  const grupPil = page.getByRole('group', { name: /Pilih jenis metrik/ });
  // Klik pil Latensi — dulu crash error #31.
  await grupPil.getByRole('button', { name: 'Latensi', exact: true }).click();
  await page.waitForTimeout(3000);
  // Arahkan kursor ke tengah grafik agar Tooltip recharts tampil:
  // crash #31 terjadi saat Tooltip merender nilai objek DistributionDTO.
  const chart = page.locator('.recharts-wrapper').first();
  await expect(chart).toBeVisible({ timeout: 10000 });
  const box = await chart.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await page.waitForTimeout(1500);
  }
  // Kembali ke Permintaan + Token juga aman. (Label pil hidup di
  // TrafficChart.tsx adalah 'Permintaan' — 'Req' adalah teks basi
  // suite, satu keluarga B-1528, baru terlihat sesudah B-1529 beres.)
  await grupPil.getByRole('button', { name: 'Permintaan', exact: true }).click();
  await page.waitForTimeout(1500);
  await grupPil.getByRole('button', { name: 'Token', exact: true }).click();
  await page.waitForTimeout(1500);
  const crash = errors.filter((m) => m.includes('Minified React error') || m.includes('Objects are not valid'));
  expect(crash).toEqual([]);
  await expect(page.getByText('Volume & Dinamika Lalu Lintas')).toBeVisible();
});
