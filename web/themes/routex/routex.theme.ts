// Tema routex: turunan neutral dengan pemetaan token awal ke kunci
// Calm Console (Sprint 0f). `astryx experimental theme editor`
// menulis berkas ini sekali dan tidak mengubahnya lagi; pengaturan
// editor hidup di routex.settings.json — perubahan di sini menang
// atas pengaturan itu.
//
// Tema ini GELAP SAJA by design: produk Route-X tidak menawarkan
// mode terang (kunci Calm Console), jadi slot terang dan gelap pada
// setiap pasangan token sengaja diisi nilai yang sama persis dari
// palet sampel yang disetujui pemilik repo (lihat
// tailwind.config.js garis lama untuk asal setiap nilai).
import {defineTheme} from '@astryxdesign/core/theme';
import {routexSettings} from './routex.settings';

export const routexTheme = defineTheme({
  extends: routexSettings,
  name: 'routex',
  // Tipografi lewat konfigurasi tema (bukan hanya token biasa):
  // aturan tema dasar untuk layar sentuh <1024px menulis ulang
  // keluarga fonta dan mengalahkan token biasa, jadi tanpa blok
  // ini ponsel akan jatuh ke fonta bawaan neutral. Compiler tema
  // yang menunjukkannya — blok ini membuat Noto Sans/JetBrains
  // Mono berlaku di semua lebar layar.
  typography: {
    body: {family: 'Noto Sans', fallbacks: 'system-ui, sans-serif'},
    heading: {family: 'Noto Sans', fallbacks: 'system-ui, sans-serif'},
    code: {family: 'JetBrains Mono', fallbacks: 'ui-monospace, monospace'},
  },
  tokens: {
    // Permukaan (bg-base / bg-surface / surface-1 / sidebar / drawer)
    '--color-background-body': ['#181818', '#181818'],
    '--color-background-surface': ['#1C1C1C', '#1C1C1C'],
    '--color-background-card': ['#1F1F1F', '#1F1F1F'],
    '--color-background-muted': ['#161616', '#161616'],
    '--color-background-popover': ['#1B1B1B', '#1B1B1B'],
    // Teks (text-primary / text-secondary / aksen teks)
    '--color-text-primary': ['#ECECEC', '#ECECEC'],
    '--color-text-secondary': ['#B9B9B9', '#B9B9B9'],
    '--color-text-accent': ['#5BACE6', '#5BACE6'],
    '--color-text-success': ['#3ECF8E', '#3ECF8E'],
    '--color-text-error': ['#F26D6D', '#F26D6D'],
    '--color-text-warning': ['#F5B84C', '#F5B84C'],
    '--color-text-info': ['#5BACE6', '#5BACE6'],
    // Batas (border / border-hover)
    '--color-border': ['#2A2A2A', '#2A2A2A'],
    '--color-border-emphasized': ['#3A3A3A', '#3A3A3A'],
    // Aksen + status (accent DEFAULT; pastel status Calm Console)
    '--color-accent': ['#0070E0', '#0070E0'],
    '--color-on-accent': ['#FFFFFF', '#FFFFFF'],
    '--color-success': ['#3ECF8E', '#3ECF8E'],
    '--color-error': ['#F26D6D', '#F26D6D'],
    '--color-warning': ['#F5B84C', '#F5B84C'],
    '--color-info': ['#5BACE6', '#5BACE6'],
    '--color-on-success': ['#181818', '#181818'],
    '--color-on-error': ['#181818', '#181818'],
    '--color-on-warning': ['#181818', '#181818'],
    '--color-on-info': ['#181818', '#181818'],
    // Tipografi diatur lewat blok typography di atas (token
    // --font-family-* biasa kalah dari aturan layar sentuh tema
    // dasar, jadi sengaja tidak diisi di sini).
    // Radius wadah mengikuti standar tata letak: panel 12px.
    // Token non-warna memakai satu nilai (pasangan [terang, gelap]
    // hanya sah untuk warna — divalidasi compiler tema).
    '--radius-container': '12px',
  },
});
