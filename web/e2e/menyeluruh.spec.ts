import { test, expect } from '@playwright/test';

// Uji menyeluruh Route-X: kunjungi SELURUH halaman lewat hash, pastikan
// judul Header + konten utama tampil dan tidak ada error boundary.
// Sesi pengguna kedua tersimpan dari auth.setup.ts (hemat limiter login).
// Prasyarat env: BASE_URL, E2E_EMAIL, E2E_PASSWORD. Model kewenangan
// produk dua tingkat (B-102): pengguna kedua ini NON-admin — halaman SPA
// tetap terbuka untuknya, tetapi API data /api/admin/* menolaknya (403).
// Test ini hanya memastikan halaman TERBUKA dan memuat judul + penanda
// statis; alur tulis diuji terpisah di aksi-tulis.spec.ts.

// Refaktor UI/UX Des 2026: satu entri per menu pada peta navigasi
// baru (Pantau / Gateway / Akses / Sistem, lib/navigasi.ts), lalu
// alamat lama yang kini DIALIHKAN ke rute kanonis — judul dan hash
// akhir keduanya dikunci (urlAkhir).
const HALAMAN: Array<{ hash: string; judul: string; penanda: string; urlAkhir?: string }> = [
  { hash: '#/', judul: 'Dasbor', penanda: 'Dasbor' },
  { hash: '#/requests', judul: 'Permintaan', penanda: 'Telusuri riwayat permintaan' },
  { hash: '#/analytics', judul: 'Analitik', penanda: 'Pantau telemetri gateway' },
  { hash: '#/gateway/providers', judul: 'Penyedia', penanda: 'Kelola penyedia AI upstream' },
  { hash: '#/gateway/models', judul: 'Model & Harga', penanda: 'Semua model dari setiap penyedia' },
  { hash: '#/gateway/routing', judul: 'Perutean', penanda: 'Atur aturan pemilihan penyedia per model' },
  { hash: '#/gateway/egress', judul: 'Pool Egress', penanda: 'Kelola pool proxy keluar' },
  { hash: '#/access/keys', judul: 'Kunci API', penanda: 'Kelola kunci API untuk perangkat & aplikasi yang terhubung ke gateway, beserta cakupan model, batas, dan paket penyiapannya.' },
  { hash: '#/access/cli', judul: 'Integrasi CLI', penanda: 'Pindai perkakas CLI koding' },
  { hash: '#/access/budgets', judul: 'Anggaran & Batas Laju', penanda: 'Batas Anggaran & Kendali Biaya' },
  { hash: '#/access/budgets?tab=limits', judul: 'Anggaran & Batas Laju', penanda: 'Batas Laju Trafik' },
  { hash: '#/system/health', judul: 'Kesehatan Sistem', penanda: 'Kesehatan gateway dalam satu halaman' },
  { hash: '#/system/webhooks', judul: 'Webhook', penanda: 'Kelola endpoint webhook' },
  { hash: '#/system/audit-logs', judul: 'Log Audit', penanda: 'Jejak aksi administratif' },
  { hash: '#/system/users', judul: 'Pengguna', penanda: 'Tambah Pengguna' },
  { hash: '#/system/settings', judul: 'Pengaturan', penanda: 'Pengaturan gateway: domain dan HTTPS' },
  // Alamat lama → rute kanonis (bookmark lama tetap hidup).
  { hash: '#/observability', judul: 'Analitik', penanda: 'Pantau telemetri gateway', urlAkhir: '#/analytics' },
  { hash: '#/upstreams/providers', judul: 'Penyedia', penanda: 'Kelola penyedia AI upstream', urlAkhir: '#/gateway/providers' },
  { hash: '#/upstreams/models', judul: 'Model & Harga', penanda: 'Semua model dari setiap penyedia', urlAkhir: '#/gateway/models' },
  { hash: '#/client', judul: 'Kunci API', penanda: 'Kelola kunci API untuk perangkat & aplikasi yang terhubung ke gateway, beserta cakupan model, batas, dan paket penyiapannya.', urlAkhir: '#/access/keys' },
  { hash: '#/access/api-keys', judul: 'Kunci API', penanda: 'Kelola kunci API untuk perangkat & aplikasi yang terhubung ke gateway, beserta cakupan model, batas, dan paket penyiapannya.', urlAkhir: '#/access/keys' },
  { hash: '#/cli-integrations', judul: 'Integrasi CLI', penanda: 'Pindai perkakas CLI koding', urlAkhir: '#/access/cli' },
  { hash: '#/gateway/rate-limits', judul: 'Anggaran & Batas Laju', penanda: 'Batas Laju Trafik', urlAkhir: '#/access/budgets\\?tab=limits' },
  { hash: '#/gateway/breakers', judul: 'Kesehatan Sistem', penanda: 'Pemutus Sirkuit', urlAkhir: '#/system/health' },
  { hash: '#/system/diagnostics', judul: 'Kesehatan Sistem', penanda: 'Kesehatan gateway dalam satu halaman', urlAkhir: '#/system/health' },
  { hash: '#/access/users', judul: 'Pengguna', penanda: 'Tambah Pengguna', urlAkhir: '#/system/users' },
  { hash: '#/webhooks', judul: 'Webhook', penanda: 'Kelola endpoint webhook', urlAkhir: '#/system/webhooks' },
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

  // Rute asing merender halaman "tidak ditemukan" berjudul jujur
  // (navigasi.tidakDitemukanJudul) beserta jalan kembali ke Dasbor —
  // bukan layar kosong, dan bukan Dasbor yang menyamar di alamat asing.
  test('rute tak dikenal menampilkan halaman tidak ditemukan, bukan blank', async ({ page }) => {
    await page.goto('/#/rute-tidak-ada-xyz');
    await expect(
      page.getByRole('heading', { name: 'Halaman tidak ditemukan', level: 1 }),
    ).toBeVisible({ timeout: 20000 });
  });
});
