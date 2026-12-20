import { test, expect, request as pwRequest } from '@playwright/test';

// Uji alur TULIS kritis Route-X lewat UI asli + verifikasi API.
// Semua test memakai sesi tersimpan auth.setup.ts lewat storageState
// (hemat limiter login — nol login segar di berkas ini sejak B-1533).
// Tiap kasus membersihkan datanya agar staging kembali steril.
//
// Pelajaran yang ditanam di sini:
// - page.request membawa cookie sesi TAPI tidak mengirim Origin maupun
//   token CSRF otomatis, padahal middleware CSRF menuntut keduanya.
//   Tanpa headerMutasi, cleanup API gagal 403 diam-diam dan data sisa
//   (mis. satu budget global unik) menggagalkan run berikutnya.
// - strategy routing rule valid: priority/round_robin/weighted/
//   lowest_latency/lowest_cost/capability (CHECK DB 0008). `model_only`
//   adalah mode form UI, bukan strategy DB.
//
// Prasyarat: BASE_URL + berkas sesi auth.setup.ts (.auth-admin.json
// untuk admin, .auth-viewer.json untuk pengguna kedua non-admin pada
// test batas kewenangan B-102).


test.describe('tulis admin via UI', () => {
  test.use({ storageState: './e2e/.auth-admin.json' });
  // Header mutasi untuk page.request: Origin + token CSRF sesi browser.
  async function headerMutasi(page: any): Promise<Record<string, string>> {
    const me = await page.request.get('/api/auth/me');
    const tokenCSRF = ((await me.json()).csrf_token ?? '') as string;
    return {
      Origin: process.env.BASE_URL || 'http://127.0.0.1:18080',
      'X-CSRF-Token': tokenCSRF,
    };
  }

  test('buat API key lewat UI lalu muncul di daftar', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
    const nama = 'e2e-tulis-' + Date.now();
    // Refaktor UI/UX Des 2026: menu "Client" kini "Kunci API" di grup Akses.
    await page.goto('/#/access/keys');
    await expect(
      page.getByRole('heading', { name: 'Kunci API', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Buat Kunci API' }).first().click();
    await page.locator('#api-key-name-drawer').fill(nama);
    await page.getByRole('button', { name: 'Hasilkan Kunci API' }).click();
    // Modal sukses menampilkan kunci mentah sekali: bukti tulis berhasil.
    await expect(page.getByText('Kunci API Berhasil Dibuat')).toBeVisible({
      timeout: 20000,
    });
    // Tutup modal lewat tombol selesai di kakinya (jalur Escape
    // dibuang dari aplikasi oleh B-1522) lalu pastikan nama muncul
    // di daftar.
    await page.getByRole('button', { name: 'Saya Sudah Menyimpan Kunci Ini' }).click();
    await expect(page.getByText(nama).first()).toBeVisible({ timeout: 20000 });

    // Bersihkan lewat sesi browser yang sama: hapus semua key e2e-tulis-*.
    const H = await headerMutasi(page);
    const daftar = await page.request.get('/api/admin/access/api-keys');
    expect(daftar.ok()).toBeTruthy();
    const badan = await daftar.json();
    const items = badan.items ?? badan.data ?? badan;
    for (const k of items as any[]) {
      if (k.name?.startsWith('e2e-tulis-')) {
        await page.request.delete(`/api/admin/access/api-keys/${k.id}`, {
          headers: H,
        });
      }
    }
  });

  test('alokasikan budget lewat UI lalu muncul di daftar', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
    // Backend hanya mengizinkan satu budget per scope global: bersihkan
    // sisa e2e lebih dulu lewat sesi browser yang sama.
    const H = await headerMutasi(page);
    const pra = await page.request.get('/api/admin/gateway/budgets');
    if (pra.ok()) {
      const badanPra = await pra.json();
      const itemsPra = badanPra.items ?? badanPra.data ?? badanPra;
      for (const b of itemsPra as any[]) {
        if (b.name?.startsWith('e2e-budget-')) {
          await page.request.delete(`/api/admin/gateway/budgets/${b.id}`, {
            headers: H,
          });
        }
      }
    }
    const nama = 'e2e-budget-' + Date.now();
    await page.goto('/#/access/budgets');
    await expect(
      page.getByRole('heading', { name: 'Anggaran & Batas Laju', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
    // Refaktor UI/UX Des 2026: CTA primer tab Anggaran = "Buat Anggaran".
    await page.getByRole('button', { name: 'Alokasikan Anggaran' }).first().click();
    // Placeholder hidup di CreateBudgetDrawer.tsx: "Anggaran …" (B-1528).
    await page.getByPlaceholder('Anggaran Bulanan Tim Internal').fill(nama);
    // Batas maksimal USD: InputBilangan (type="text" inputMode numerik,
    // B-1843 — bukan type="number") ber-id budget-batas-usd.
    await page.locator('#budget-batas-usd').fill('25');
    await page.getByRole('button', { name: 'Simpan Anggaran' }).click();
    await expect(page.getByText(nama).first()).toBeVisible({ timeout: 20000 });

    // Bersihkan lewat sesi browser yang sama.
    const daftar = await page.request.get('/api/admin/gateway/budgets');
    expect(daftar.ok()).toBeTruthy();
    const badan = await daftar.json();
    const items = badan.items ?? badan.data ?? badan;
    for (const b of items as any[]) {
      if (b.name?.startsWith('e2e-budget-')) {
        await page.request.delete(`/api/admin/gateway/budgets/${b.id}`, {
          headers: H,
        });
      }
    }
  });

  test('buat user baru lewat UI, verifikasi API, lalu hapus bersih', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
    const H = await headerMutasi(page);
    const cap = Date.now();
    const emailUser = `e2e-user-ui-${cap}@routex.local`;
    let userId = '';
    try {
      // Refaktor UI/UX Des 2026: Pengguna pindah ke grup Sistem.
      await page.goto('/#/system/users');
      await expect(
        page.getByRole('heading', { name: 'Pengguna', level: 1 }),
      ).toBeVisible({ timeout: 20000 });
      await page.getByRole('button', { name: 'Tambah Pengguna' }).first().click();
      await page.locator('input[type="email"]').fill(emailUser);
      await page.locator('input[type="text"]').first().fill('E2E User UI');
      await page.locator('input[type="password"]').fill('KuatUi2026!Xx9#');
      await page.getByRole('button', { name: 'Simpan Pengguna' }).click();
      // Halaman Pengguna merender dua salinan (tabel >=sm dan kartu <sm,
      // Fase 3 P5): yang harus terlihat adalah salinan yang tampil di
      // viewport proyek ini, bukan sekadar salinan pertama di DOM.
      // Refaktor UI/UX Des 2026: tabel padat menaruh email di <span>
      // sel sendiri (kartu ponsel tetap <p>).
      await expect(
        page.locator('p:visible, span:visible', { hasText: emailUser }).first(),
      ).toBeVisible({ timeout: 20000 });
      const daftarUser = await page.request.get('/api/admin/access/users');
      const badanUser = await daftarUser.json();
      userId = ((badanUser.items ?? []) as any[]).find(
        (u) => u.email === emailUser,
      )?.id;
      expect(userId).toBeTruthy();
      // Yang diverifikasi di sini hanya keterbacaan data user baru oleh
      // admin; status kewenangan user baru adalah bawaan non-admin
      // (model dua tingkat B-102, kolom users.is_admin).
      const baca = await page.request.get(
        `/api/admin/access/users/${userId}`,
      );
      expect(baca.ok()).toBeTruthy();
    } finally {
      if (userId) {
        await page.request.delete(`/api/admin/access/users/${userId}`, {
          headers: H,
        });
      }
    }
    const sesudahUser = await page.request.get('/api/admin/access/users');
    expect(await sesudahUser.text()).not.toContain(emailUser);
  });
});

test('routing rule + rate limit via API: buat, baca, hapus', async () => {
  // Nol login segar (B-1533): konteks API memakai sesi admin auth.setup
  // lewat storageState — pola yang sama dengan sisa-kritis. Login segar
  // per proyek di sini menghabiskan kuota limiter login produk
  // (20 per IP per 15 menit, dihitung untuk SEMUA percobaan termasuk
  // yang berhasil dan change-password) dan menembusnya di proyek-proyek
  // akhir lari penuh: proyek mobile ditolak 429 sebelum tesnya mulai.
  // Sesi ini MILIK setup bersama — jangan pernah dilogout dari sini.
  const asal = process.env.BASE_URL || 'http://127.0.0.1:18080';
  const request = await pwRequest.newContext({
    baseURL: asal,
    storageState: './e2e/.auth-admin.json',
  });
  try {
    // CSRF double-submit menuntut Origin + token sesi; ambil dari /me.
    const me = await request.get('/api/auth/me');
    expect(me.ok()).toBeTruthy();
    const tokenCSRF = (await me.json()).csrf_token as string;
    const H = { Origin: asal, 'X-CSRF-Token': tokenCSRF };

    const namaRule = 'e2e-rule-' + Date.now();
    const buatRule = await request.post('/api/admin/gateway/routing-rules', {
      headers: H,
      data: { name: namaRule, strategy: 'priority', priority: 1 },
    });
    expect(buatRule.ok()).toBeTruthy();
    const rule = await buatRule.json();
    const ruleId = rule.id ?? rule.data?.id;
    expect(ruleId).toBeTruthy();

    const buatRL = await request.post('/api/admin/gateway/rate-limits', {
      headers: H,
      data: { scope: 'global', requests_per_minute: 5000 },
    });
    expect(buatRL.ok()).toBeTruthy();
    const rl = await buatRL.json();
    const rlId = rl.id ?? rl.data?.id;
    expect(rlId).toBeTruthy();

    const daftarRule = await request.get('/api/admin/gateway/routing-rules');
    expect(await daftarRule.text()).toContain(namaRule);

    await request.delete(`/api/admin/gateway/routing-rules/${ruleId}`, {
      headers: H,
    });
    await request.delete(`/api/admin/gateway/rate-limits/${rlId}`, {
      headers: H,
    });
    const sesudah = await request.get('/api/admin/gateway/routing-rules');
    expect(await sesudah.text()).not.toContain(namaRule);
  } finally {
    await request.dispose();
  }
});

test('pengguna kedua non-admin ditolak menulis routing-rule (B-102)', async () => {
  // Model kewenangan dua tingkat (B-102; kolom users.is_admin sejak
  // migrasi 0020): pengguna kedua seed adalah non-admin (peran "User",
  // tanpa izin admin), jadi POST routing-rules WAJIB ditolak 403 —
  // perilaku produk yang disengaja. Dibuktikan dari kode produk
  // (loadAuthorization: non-admin tanpa izin; POST routing-rules
  // digerbang RequirePermission routing:write) dan uji API langsung
  // (B-1527). Klaim lama test ini ("pengguna kedua adalah admin
  // penuh") adalah sisa era pra-B-102 dan sudah gugur.
  // Nol login segar (B-1533): sesi viewer auth.setup lewat storageState,
  // alasan yang sama dengan tes routing-rule di atas. Sesi setup bersama
  // tidak dilogout dari sini.
  const asal = process.env.BASE_URL || 'http://127.0.0.1:18080';
  const request = await pwRequest.newContext({
    baseURL: asal,
    storageState: './e2e/.auth-viewer.json',
  });
  const ctxAdmin = await pwRequest.newContext({
    baseURL: asal,
    storageState: './e2e/.auth-admin.json',
  });
  try {
    const meV = await request.get('/api/auth/me');
    expect(meV.ok()).toBeTruthy();
    const badanMe = await meV.json();
    // Prasyarat vonis: akun ini sungguh non-admin.
    expect(badanMe.user?.is_admin).toBe(false);
    const tokenV = badanMe.csrf_token as string;
    const HV = { Origin: asal, 'X-CSRF-Token': tokenV };
    const namaRule = 'e2e-nonadmin-' + Date.now();
    const buat = await request.post('/api/admin/gateway/routing-rules', {
      headers: HV,
      data: { name: namaRule, strategy: 'priority', priority: 1 },
    });
    expect(buat.status()).toBe(403);
    // Rule memang tidak tercipta: periksa sebagai admin lewat konteks
    // storageState setup (tanpa login baru, lihat B-1526).
    const daftar = await ctxAdmin.get('/api/admin/gateway/routing-rules');
    expect(daftar.ok()).toBeTruthy();
    expect(await daftar.text()).not.toContain(namaRule);
  } finally {
    await ctxAdmin.dispose();
    await request.dispose();
  }
});
