import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Konfigurasi terpisah dari vite.config.ts agar build produksi tidak membawa
// dependensi test. Environment happy-dom dipakai testing-library di tes komponen
// (RoutingRules dan modul hasil pecahannya); tes pustaka murni tidak
// bergantung padanya.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'happy-dom',
    globals: true,
    // B-1869: pin zona waktu suite ke UTC. Formatter produk merender
    // waktu lokal pengguna (benar di peramban), tetapi asersi tes atas
    // string waktu terformat (mis. S-01 "25 Sep 2026, 10.00") hanya
    // deterministik di satu zona — tanpa pin ini suite merah palsu di
    // mesin bukan UTC (terbukti Asia/Makassar merender 18.00).
    env: { TZ: 'UTC' },
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // QA02 (audit Astra B-1951): penyebut cakupan adalah SELURUH src
    // (halaman, komponen, klien API ikut), bukan hanya lib + utils —
    // angka agregat lama bukan cakupan dashboard. Pengecualian hanya
    // spek/tes, fixture + setup (src/test), tipe murni, dan kamus
    // bahasa (tabel data terjemahan, dipisahkan dari cabang kritis
    // formulir/transport). all: true memasukkan berkas yang tidak
    // pernah dimuat tes ke penyebut. Belum ada ambang (threshold):
    // bandingkan dulu cakupan cabang jalur gagal dari laporan
    // json-summary sebelum menetapkan gerbang angka.
    coverage: {
      provider: 'v8',
      all: true,
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.spec.{ts,tsx}',
        'src/**/*.test.{ts,tsx}',
        'src/test/**',
        'src/types/**',
        'src/**/*.d.ts',
        'src/lib/bahasa/kamus-*.ts',
      ],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: './coverage',
    },
    testTimeout: 15000,
  },
});
