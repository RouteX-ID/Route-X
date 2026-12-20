import { test, expect, type ConsoleMessage } from '@playwright/test';

// Lebar persis 390/320px + kesalahan konsol (celah QA sesudah zip
// kedua Astra): proyek mobile yang ada adalah Pixel 7 (412px,
// Chromium) dan iPhone 14 (390px, WebKit suite mingguan) — lebar
// 390 di Chromium dan 320 di mesin mana pun belum pernah teramati,
// dan tidak ada spec yang mendengarkan console/pageerror sama
// sekali. Berkas ini menutup keduanya di jalur singkat CI
// (job e2e-singkat, Chromium saja — pola qa01-interaksi.spec.ts);
// suite mingguan penuh melewatinya lewat skip proyek di bawah.
//
// Sesi viewer dari auth.setup.ts, sama seperti
// mobile-responsif.spec.ts: pengguna kedua NON-admin (B-102),
// halaman SPA terbuka untuknya tetapi API data /api/admin/*
// menolaknya 403. Penolakan itu memang diharapkan dan dicatat
// eksplisit di GALAT_DIHARAPKAN beserta alasannya — bukan
// allowlist diam-diam: galat yang cocok pola itu tetap dihitung
// dan dilampirkan sebagai anotasi test, dan galat lain apa pun
// (termasuk semua pageerror) menggagalkan test dengan isi
// galatnya disebut di pesan gagal.

// Refaktor UI/UX Des 2026: rute kanonis peta navigasi baru
// (lib/navigasi.ts) + dua alamat lama yang kini dialihkan.
const HALAMAN: Array<{ hash: string; judul: string }> = [
  { hash: '#/', judul: 'Dasbor' },
  { hash: '#/requests', judul: 'Permintaan' },
  { hash: '#/analytics', judul: 'Analitik' },
  { hash: '#/gateway/providers', judul: 'Penyedia' },
  { hash: '#/gateway/models', judul: 'Model & Harga' },
  { hash: '#/system/users', judul: 'Pengguna' },
  { hash: '#/access/budgets', judul: 'Anggaran & Batas Laju' },
  { hash: '#/access/keys', judul: 'Kunci API' },
  { hash: '#/access/cli', judul: 'Integrasi CLI' },
  { hash: '#/client', judul: 'Kunci API' },
  { hash: '#/system/settings', judul: 'Pengaturan' },
  { hash: '#/system/health', judul: 'Kesehatan Sistem' },
  { hash: '#/system/diagnostics', judul: 'Kesehatan Sistem' },
];

interface GalatKonsol {
  sumber: 'console' | 'pageerror';
  teks: string;
  lokasi: string;
}

// Galat konsol yang memang diharapkan dari sesi viewer non-admin.
// Setiap entri wajib menyebut alasannya; entri baru hanya boleh
// ditambah sesudah galatnya terbukti muncul di CI dan sebabnya
// dipahami — bukan untuk menghijaukan test yang belum dibaca.
const GALAT_DIHARAPKAN: Array<{
  pola: RegExp;
  lokasi?: RegExp;
  alasan: string;
}> = [
  {
    // Log jaringan bawaan Chromium untuk fetch yang ditolak:
    // viewer non-admin (B-102) ditolak 403 oleh seluruh API data
    // /api/admin/* (RequirePermission), dan UI menampilkan
    // keadaan galat izin yang jujur. Hanya 403 di /api/admin/
    // yang diharapkan — status lain atau URL lain tetap gagal.
    pola: /Failed to load resource:.*\b403\b/,
    lokasi: /\/api\/admin\//,
    alasan: 'viewer non-admin ditolak 403 API data (B-102)',
  },
  {
    // Settings.tsx memuat status backup saat mount dan mencatat
    // kegagalannya ke console.error (B-412) di samping keadaan
    // galat yang tampil di UI; untuk viewer kegagalan itu adalah
    // 403 yang sama seperti di atas.
    pola: /(Gagal memuat status backup:|Failed to load the backup status:)/,
    alasan: 'status backup Settings ditolak 403 untuk viewer (B-102/B-412)',
  },
];

function galatDiharapkan(g: GalatKonsol): string | null {
  // pageerror tidak pernah diharapkan: pengecualian tak tertangkap
  // adalah cacat, apa pun bunyinya.
  if (g.sumber !== 'console') return null;
  for (const d of GALAT_DIHARAPKAN) {
    if (d.pola.test(g.teks) && (!d.lokasi || d.lokasi.test(g.lokasi))) {
      return d.alasan;
    }
  }
  return null;
}

test.beforeEach(async ({}, testInfo) => {
  // Jalur singkat memang Chromium saja; proyek lain di suite
  // mingguan melewati berkas ini (lebar persis diuji di Chromium,
  // matriks peramban tetap urusan mobile-responsif.spec.ts).
  test.skip(
    testInfo.project.name !== 'chromium',
    'lebar-konsol jalur singkat Chromium saja',
  );
});

const LEBAR: Array<{ nama: string; viewport: { width: number; height: number } }> = [
  { nama: '390x844', viewport: { width: 390, height: 844 } },
  { nama: '320x700', viewport: { width: 320, height: 700 } },
];

for (const lebar of LEBAR) {
  test.describe(`lebar ${lebar.nama}: tanpa overflow, konsol bersih`, () => {
    test.use({
      viewport: lebar.viewport,
      storageState: './e2e/.auth-viewer.json',
    });

    for (const h of HALAMAN) {
      test(`lebar ${lebar.nama} ${h.judul} (${h.hash}) muat, konsol bersih`, async ({
        page,
      }, testInfo) => {
        // Pendengar dipasang SEBELUM goto supaya galat saat boot
        // aplikasi dan muatan data pertama ikut tertangkap, bukan
        // hanya galat sesudah halaman tampil.
        const galat: GalatKonsol[] = [];
        page.on('console', (m: ConsoleMessage) => {
          if (m.type() === 'error') {
            galat.push({
              sumber: 'console',
              teks: m.text(),
              lokasi: m.location().url,
            });
          }
        });
        page.on('pageerror', (e: Error) => {
          galat.push({ sumber: 'pageerror', teks: e.message, lokasi: '' });
        });

        await page.goto('/' + h.hash);
        // Lebar yang diminta benar-benar yang dipakai: test.use
        // viewport yang tertimpa deskriptor perangkat proyek akan
        // membuat seluruh asersi lebar di bawah berbohong.
        expect(page.viewportSize()?.width).toBe(lebar.viewport.width);
        await expect(
          page.getByRole('heading', { name: h.judul, level: 1 }),
        ).toBeVisible({ timeout: 20000 });
        // Beri muatan data asinkron kesempatan selesai (atau gagal)
        // sebelum mengukur tata letak dan memvonis konsol: judul
        // adalah shell, isi halaman tiba sesudahnya. Batas 3 detik
        // karena Dasbor mem-poll berkala — networkidle yang tak
        // kunjung tiba bukan kegagalan, hanya akhir jendela amatan.
        await page
          .waitForLoadState('networkidle', { timeout: 3000 })
          .catch(() => undefined);

        // Tidak boleh ada scroll horizontal di lebar persis ini
        // (pola mobile-responsif.spec.ts).
        const lebarBocor = await page.evaluate(() => {
          const doc = document.documentElement;
          return doc.scrollWidth - doc.clientWidth;
        });
        expect(
          lebarBocor,
          `overflow horizontal ${lebarBocor}px di ${h.hash} lebar ${lebar.nama}`,
        ).toBeLessThanOrEqual(1);
        await expect(
          page.getByText(/terjadi kesalahan|something went wrong/i),
        ).toHaveCount(0);
        // Tombol tidak boleh terpotong viewport (kanan tombol harus
        // di dalam lebar layar; pola mobile-responsif.spec.ts).
        const tombolBocor = await page.evaluate(() => {
          const bocor: string[] = [];
          const btns = [...document.querySelectorAll('button')].filter(
            (b) => b.offsetParent !== null,
          );
          for (const b of btns) {
            const r = b.getBoundingClientRect();
            if (r.right > window.innerWidth + 1) {
              bocor.push(
                `${b.textContent?.trim().slice(0, 30)}@${Math.round(r.right)}`,
              );
            }
          }
          return bocor;
        });
        expect(
          tombolBocor,
          `tombol terpotong di ${h.hash} lebar ${lebar.nama}: ${tombolBocor.join(', ')}`,
        ).toEqual([]);

        // Konsol bersih di luar galat yang memang diharapkan;
        // yang diharapkan tetap dicatat sebagai anotasi supaya
        // tidak hilang diam-diam dari laporan.
        const takDiharapkan: string[] = [];
        const diharapkan: string[] = [];
        for (const g of galat) {
          const alasan = galatDiharapkan(g);
          const baris = `[${g.sumber}] ${g.teks}${g.lokasi ? ` (${g.lokasi})` : ''}`;
          if (alasan) {
            diharapkan.push(`${baris} — diharapkan: ${alasan}`);
          } else {
            takDiharapkan.push(baris);
          }
        }
        if (diharapkan.length > 0) {
          testInfo.annotations.push({
            type: 'galat-diharapkan',
            description: diharapkan.join('\n'),
          });
        }
        expect(
          takDiharapkan,
          `galat konsol tak diharapkan di ${h.hash} lebar ${lebar.nama}:\n${takDiharapkan.join('\n')}`,
        ).toEqual([]);
      });
    }
  });
}
