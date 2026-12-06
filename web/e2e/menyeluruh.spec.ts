import { test, expect } from '@playwright/test';

// Uji menyeluruh Route-X: kunjungi SELURUH halaman lewat hash, pastikan
// judul Header + konten utama tampil dan tidak ada error boundary.
// Sesi pengguna kedua tersimpan dari auth.setup.ts (hemat limiter login).
// Prasyarat env: BASE_URL, E2E_EMAIL, E2E_PASSWORD. Model kewenangan
// produk dua tingkat (B-102): pengguna kedua ini NON-admin — halaman SPA
// tetap terbuka untuknya, tetapi API data /api/admin/* menolaknya (403).
// Test ini hanya memastikan halaman TERBUKA dan memuat judul + penanda
// statis; alur tulis diuji terpisah di aksi-tulis.spec.ts.

const HALAMAN: Array<{ hash: string; judul: string; penanda: string; urlAkhir?: string }> = [
  { hash: '#/', judul: 'Dasbor', penanda: 'Dasbor' },
  { hash: '#/requests', judul: 'Permintaan', penanda: 'Telusuri riwayat permintaan' },
  { hash: '#/observability', judul: 'Observabilitas', penanda: 'Pantau telemetri gateway' },
  { hash: '#/upstreams/providers', judul: 'Penyedia', penanda: 'Kelola penyedia AI upstream' },
  { hash: '#/upstreams/models', judul: 'Penyedia', penanda: 'Kelola penyedia AI upstream' },
  { hash: '#/access/users', judul: 'Pengguna', penanda: 'Tambah Pengguna' },
  { hash: '#/upstreams/egress', judul: 'Pool Egress', penanda: 'Kelola pool proxy keluar' },
  { hash: '#/gateway/routing', judul: 'Perutean & Failover', penanda: 'Atur aturan pemilihan penyedia per model' },
  { hash: '#/cli-integrations', judul: 'Integrasi CLI', penanda: 'Pindai perkakas CLI koding' },
  { hash: '#/client', judul: 'Client', penanda: 'Kelola kunci API untuk perangkat & aplikasi yang terhubung ke gateway, beserta cakupan model, batas, dan paket penyiapannya.' },
  { hash: '#/gateway/rate-limits', judul: 'Anggaran & Batas Laju', penanda: 'Batas Laju Trafik' },
  { hash: '#/gateway/budgets', judul: 'Anggaran & Batas Laju', penanda: 'Batas Anggaran & Kendali Biaya' },
  { hash: '#/gateway/breakers', judul: 'Perutean & Failover', penanda: 'Perutean & Failover' },
  { hash: '#/access/api-keys', judul: 'Client', penanda: 'Kelola kunci API untuk perangkat & aplikasi yang terhubung ke gateway, beserta cakupan model, batas, dan paket penyiapannya.', urlAkhir: '#/client' },
  { hash: '#/system/settings', judul: 'Pengaturan', penanda: 'Pengaturan gateway: domain dan HTTPS' },
  { hash: '#/system/diagnostics', judul: 'Observabilitas', penanda: 'Kesehatan Sistem' },
  { hash: '#/webhooks', judul: 'Webhook', penanda: 'Kelola endpoint webhook' },
  { hash: '#/system/audit-logs', judul: 'Log Audit', penanda: 'Jejak aksi administratif' },
];

test.describe('semua halaman viewer', () => {
  test.use({ storageState: './e2e/.auth-viewer.json' });
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
  });

  for (const h of HALAMAN) {
    test(`halaman ${h.judul} (${h.hash}) terbuka dan memuat`, async ({ page }) => {
      // beforeEach memastikan sesi di dashboard lalu pindah hash.
      await page.goto('/' + h.hash);
      // Judul Header (h1) + penanda konten utama keduanya harus tampil.
      await expect(
        page.getByRole('heading', { name: h.judul, level: 1 }),
      ).toBeVisible({ timeout: 20000 });
      await expect(page.getByText(h.penanda).first()).toBeVisible({
        timeout: 20000,
      });
      // Ronde 3 PR #61: pengalihan rute lama turut terkunci di level
      // E2E — hash akhir harus kanonik, bukan hash lama.
      if (h.urlAkhir) {
        await expect(page).toHaveURL(new RegExp(`${h.urlAkhir}$`));
      }
      // Tidak ada error boundary maupun halaman kosong.
      await expect(page.getByText(/terjadi kesalahan|something went wrong/i)).toHaveCount(0);
    });
  }

  test('rute tak dikenal jatuh ke dashboard, bukan blank', async ({ page }) => {
    await page.goto('/#/rute-tidak-ada-xyz');
    await expect(
      page.getByRole('heading', { name: 'Dasbor', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
  });
});
