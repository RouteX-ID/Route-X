import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Audit Astra QA01+QA02 (B-1950/B-1951): (1) CI perubahan biasa
// (pull_request/push) tidak pernah membuka Chromium — Playwright hanya
// manual/mingguan, sehingga regresi fokus/event asli (UI01, UI02,
// CL01, CL02) baru ketahuan belakangan; (2) laporan cakupan Vitest
// hanya meliputi src/lib + src/utils, jadi angka agregatnya bukan
// cakupan dashboard. Tes penjaga ini membaca berkas konfigurasi
// aslinya supaya kedua celah tidak terbuka lagi diam-diam.
// cwd saat vitest berjalan adalah direktori web/.
const bacaWeb = (nama: string) => readFileSync(join(process.cwd(), nama), 'utf8');
const bacaRepo = (nama: string) =>
  readFileSync(join(process.cwd(), '..', nama), 'utf8');

describe('QA01: jalur e2e singkat di CI perubahan biasa', () => {
  const ci = bacaRepo('.github/workflows/ci.yml');
  const e2eMingguan = bacaRepo('.github/workflows/e2e.yml');
  const e2eSh = bacaRepo('.github/ci/e2e.sh');

  it('ci.yml punya job deteksi + e2e-singkat yang hanya jalan untuk perubahan relevan', () => {
    expect(ci).toContain('deteksi:');
    expect(ci).toContain('e2e-singkat:');
    expect(ci).toContain('needs: deteksi');
    expect(ci).toContain("if: needs.deteksi.outputs.relevan == 'true'");
    // Pola relevansi: shell, komponen bersama, API web, halaman CLI,
    // dan perkakas e2e itu sendiri.
    for (const pola of [
      'web/src/App\\.tsx',
      'web/src/components/',
      'web/src/api/',
      'web/src/pages/CLIIntegrations\\.tsx',
      'web/e2e/',
      'web/playwright\\.config\\.ts',
    ]) {
      expect(ci).toContain(pola);
    }
  });

  it('e2e-singkat hanya menjalankan kasus QA01 + lebar-konsol + pwa-luring di Chromium', () => {
    // Perluasan sadar (celah QA sesudah zip kedua): lebar persis
    // 390px di Chromium dan 320px di mesin mana pun, plus
    // pendengar console/pageerror, belum teramati suite mana pun —
    // proyek mobile yang ada Pixel 7 412px dan iPhone 14 390px
    // WebKit mingguan. lebar-konsol.spec.ts menutup celah itu di
    // jalur singkat yang sama; tetap Chromium saja, retries 0,
    // dan suite penuh mingguan tidak berubah. Perluasan berikutnya
    // (tahap 3 batch empat): pwa-luring.spec.ts membuktikan shell
    // PWA tampil dari precache SW sesudah reload tanpa jaringan
    // pada profil bersih — sebelumnya PWA01/PWA02 hanya terbaca
    // dari kode, belum pernah di peramban nyata.
    expect(ci).toContain(
      "E2E_PLAYWRIGHT_ARGS='--project=chromium --retries=0 e2e/qa01-interaksi.spec.ts e2e/lebar-konsol.spec.ts e2e/pwa-luring.spec.ts'",
    );
    // e2e.sh meneruskan argumen itu; tanpa env (mingguan) suite penuh.
    expect(e2eSh).toContain('E2E_PLAYWRIGHT_ARGS');
  });

  it('build biner goresan mematikan penanda VCS (dubious ownership root)', () => {
    const e2eBin = bacaRepo('.github/ci/e2e-bin.sh');
    expect(e2eBin).toContain('-buildvcs=false');
  });

  it('runner tidak chmod biner goresan milik root kontainer', () => {
    // Biner dibuat root di kontainer golang dan sudah +x dari
    // go build; chmod oleh pengguna runner gagal dan menggagalkan
    // langkah build biner (e2e mingguan + e2e-singkat, QA01).
    expect(ci).not.toContain('chmod +x e2e-bin/ai-gateway');
    expect(e2eMingguan).not.toContain('chmod +x e2e-bin/ai-gateway');
  });

  it('suite Playwright penuh mingguan tetap dipertahankan', () => {
    expect(e2eMingguan).toContain('schedule:');
    expect(e2eMingguan).toContain("cron: '0 19 * * 0'");
  });

  it('spesifikasi QA01 memuat kasus UI01, UI02, CL01, CL02', () => {
    const spec = bacaWeb('e2e/qa01-interaksi.spec.ts');
    for (const id of ['UI01', 'UI02', 'CL01', 'CL02']) {
      expect(spec).toContain(id);
    }
  });
});

describe('QA02: cakupan Vitest meliputi seluruh src', () => {
  const vitest = bacaWeb('vitest.config.ts');
  const ci = bacaRepo('.github/workflows/ci.yml');

  it('coverage.include bukan lagi hanya lib + utils', () => {
    expect(vitest).toContain("include: ['src/**/*.{ts,tsx}']");
    expect(vitest).not.toContain("include: ['src/lib/**', 'src/utils/**']");
  });

  it('pengecualian: spek, fixture/test, tipe, dan kamus bahasa', () => {
    for (const pola of [
      "'src/**/*.spec.{ts,tsx}'",
      "'src/**/*.test.{ts,tsx}'",
      "'src/test/**'",
      "'src/types/**'",
      "'src/**/*.d.ts'",
      "'src/lib/bahasa/kamus-*.ts'",
    ]) {
      expect(vitest).toContain(pola);
    }
  });

  it('berkas tak teruji ikut penyebut dan ringkasan terbaca mesin', () => {
    expect(vitest).toContain('all: true');
    expect(vitest).toContain("'json-summary'");
    expect(vitest).toContain("'text-summary'");
  });

  it('job web CI menjalankan cakupan (bukan hanya suite polos)', () => {
    expect(ci).toContain('npx vitest run --coverage');
    expect(ci).toContain('coverage-summary');
  });
});
