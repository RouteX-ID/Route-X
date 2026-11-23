import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Providers } from './Providers';
import { ToastProvider } from '../context/ToastContext';
import type { Provider } from '../types';

// Putaran Bersih UI/UX #17 — MR-1, B-982: tooltip "Uji kesehatan
// provider sekarang" di header Drawer provider (Providers.tsx:723,
// position="bottom", tanpa hideOnMobile) terpotong di tepi kiri
// viewport 375px (tepi kiri gelembung ≈ −37 s.d. −60px; panel Drawer
// overflow-hidden memotong awal teks). Mengikuti keluarga B-874/B-825,
// gelembung disembunyikan di layar kecil (hideOnMobile).

const buatProvider = (id: string, nama: string): Provider => ({
  id,
  name: nama,
  display_name: nama,
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

const PROV_A = buatProvider('prov-a', 'Provider Alpha');

const mockListAll = vi.fn(async () => ({ items: [PROV_A] as Provider[] }));
const mockCredentialsList = vi.fn();
const mockModelsList = vi.fn();
const mockOAuthSessions = vi.fn(async (_id: string) => ({ items: [] as unknown[] }));

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    providers: {
      listAll: () => mockListAll(),
      listOAuthSessions: (id: string) => mockOAuthSessions(id),
      models: (id: string) => mockModelsList(id),
    },
    egress: {
      list: async () => ({ items: [] }),
    },
    credentials: {
      list: (id: string) => mockCredentialsList(id),
    },
  },
}));

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Providers />
      </ToastProvider>
    </QueryClientProvider>,
  );
};

describe('UIUX17 — tooltip uji kesehatan provider di Drawer disembunyikan di layar kecil (B-982)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockOAuthSessions.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [] });
  });

  it('B-982: gelembung "Uji kesehatan provider sekarang" ber-max-sm:hidden (hideOnMobile, keluarga B-874)', async () => {
    renderHalaman();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun provider Provider Alpha',
      }),
    );
    const tombolUji = await screen.findByRole('button', {
      name: 'Periksa status kesehatan provider',
    });
    fireEvent.mouseEnter(tombolUji.parentElement!);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Uji kesehatan provider sekarang');
    expect(tooltip.className).toContain('max-sm:hidden');
  });
});
