import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './Client';
import type { APIKey } from '../types';

// B-1438: respons POST /api/admin/access/api-keys berbentuk
// KeyCreatedResponse BERSARANG ({key:{id,...}, masked, raw_key}).
// Halaman dulu membaca res.id datar — selalu undefined — sehingga
// anggaran pendamping tidak pernah dibuat sementara toast mengklaim
// "Kunci API dan alokasi anggaran berhasil dibuat". Spec ini mengunci:
// (1) bentuk bersarang membuat anggaran untuk id kunci yang benar;
// (2) bila id kunci tidak terbaca dari respons, toast TIDAK BOLEH
// mengklaim anggaran berhasil — harus peringatan.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const mockToastSuccess = vi.fn();
const mockToastWarn = vi.fn();
const mockToastError = vi.fn();
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, warn: mockToastWarn, error: mockToastError })) };
});

const KEY_BARU: APIKey = {
  id: 'key-baru-b1438',
  name: 'Kunci B1438',
  masked_key: 'sk-****9876',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const mockCreate = vi.fn(async (_data: unknown) => ({}) as Record<string, unknown>);
const mockBudgetsCreate = vi.fn(async (_data: Record<string, unknown>) => ({}));
const mockKeysList = vi.fn(async () => ({ items: [] as APIKey[] }));
const mockModelsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockBudgetsList = vi.fn(async () => ({ items: [] as unknown[] }));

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
    cli: { detected: vi.fn(async () => ({ tools: [] })) },
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
    apiKeys: {
      listAll: () => mockKeysList(),
      create: (data: unknown) => mockCreate(data),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => ({})),
      toggle: vi.fn(async () => ({})),
      rotate: vi.fn(async () => ({})),
      remove: vi.fn(async () => ({})),
    },
    models: { listAll: () => mockModelsList() },
    budgets: { list: () => mockBudgetsList(), listAll: () => mockBudgetsList(), create: (data: Record<string, unknown>) => mockBudgetsCreate(data) },
  },
}));

const renderHalaman = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Client />
    </QueryClientProvider>,
  );
};

const buatKunciDenganAnggaran = async () => {
  renderHalaman();
  fireEvent.click(await screen.findByRole('button', { name: /Buat Kunci API/ }));
  fireEvent.change(await screen.findByLabelText(/Nama Kunci Klien/), { target: { value: 'Kunci B1438' } });
  fireEvent.change(screen.getByLabelText(/Batas Anggaran Bulanan/), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: /Hasilkan Kunci API/ }));
};

describe('B-1438 — anggaran pendamping kunci baru', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [] });
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [] });
    mockBudgetsCreate.mockResolvedValue({});
  });

  it('respons BERSARANG backend {key:{id}, raw_key} → anggaran dibuat untuk kunci baru', async () => {
    // Bentuk persis KeyCreatedResponse backend (dto.go) sesudah B-1380.
    mockCreate.mockResolvedValue({ key: KEY_BARU, masked: KEY_BARU.masked_key, raw_key: 'sk-mentah' });
    await buatKunciDenganAnggaran();
    await waitFor(() => expect(mockBudgetsCreate).toHaveBeenCalled());
    expect(mockBudgetsCreate.mock.calls[0][0]).toMatchObject({ scope: 'api_key', scope_id: 'key-baru-b1438' });
    await waitFor(() =>
      expect(mockToastSuccess).toHaveBeenCalledWith(
        expect.stringContaining('alokasi anggaran'),
        expect.anything()
      )
    );
  });

  it('respons tanpa id kunci + anggaran diminta → toast peringatan, BUKAN klaim sukses anggaran', async () => {
    mockCreate.mockResolvedValue({ masked: 'sk-****0000', raw_key: 'sk-mentah' });
    await buatKunciDenganAnggaran();
    await waitFor(() => expect(mockToastWarn).toHaveBeenCalled());
    expect(mockBudgetsCreate).not.toHaveBeenCalled();
    expect(mockToastSuccess).not.toHaveBeenCalledWith(
      expect.stringContaining('alokasi anggaran'),
      expect.anything()
    );
  });
});
