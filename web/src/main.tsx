import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/500.css';
import '@fontsource/noto-sans/600.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import { App } from './App';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { GlobalErrorBoundary } from './components/common/GlobalErrorBoundary';
import { bolehReloadChunk } from './lib/penjagaReload';
import './index.css';

// Tangani kegagalan pemuatan chunk dinamis Vite saat versi baru dideploy.
// B-1517 O-2: reload dijaga penjagaReload (satu reload per jendela 10
// detik, pola PageErrorBoundary) — tanpa penjaga, chunk yang tetap
// gagal sesudah deploy membuat halaman berputar muat-ulang tanpa
// henti; dengan penjaga, kegagalan kedua di dalam jendela ditahan
// dan galat aslinya diteruskan ke GlobalErrorBoundary.
window.addEventListener('vite:preloadError', (event) => {
  if (bolehReloadChunk()) {
    console.warn('[Vite] Gagal memuat chunk modul dinamis, memuat ulang halaman...', event);
    window.location.reload();
    event.preventDefault();
  } else {
    console.warn('[Vite] Gagal memuat chunk modul dinamis lagi dalam jendela penjaga; reload ditahan.', event);
  }
});

// Daftarkan service worker PWA hanya pada build production
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[PWA] Gagal mendaftarkan service worker:', err);
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GlobalErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </GlobalErrorBoundary>
  </React.StrictMode>
);
