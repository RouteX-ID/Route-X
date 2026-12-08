import { QueryClient } from '@tanstack/react-query';

// FE-16 (issue #49): QueryClient adalah singleton modul, bukan lagi
// dibuat lokal di main.tsx. AuthContext perlu membersihkan SELURUH
// cache query saat sesi berakhir (logout manual maupun kematian sesi
// 401) — cache staleTime 5 menit yang bertahan lintas sesi menyajikan
// data akun/sesi sebelumnya ke sesi berikutnya. AuthProvider tidak
// dapat memakai useQueryClient() karena ia juga dirender di luar
// QueryClientProvider pada sebagian uji; singleton ini adalah
// instance yang sama yang diberikan main.tsx ke QueryClientProvider,
// jadi clear() di sini membersihkan cache yang benar-benar dipakai UI.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000,
    },
  },
});
