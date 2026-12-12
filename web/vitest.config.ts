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
    coverage: {
      include: ['src/lib/**', 'src/utils/**'],
    },
    testTimeout: 15000,
  },
});
