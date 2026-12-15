import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ModelsTab } from './ModelsTab';
import type { Provider, ProviderModel } from '../../types';

// Putaran Bersih UI/UX #17 — MR-1, B-983: tooltip "Tambah model
// manual" di ModelsTab.tsx:118 (position="top", tanpa hideOnMobile)
// meluber melewati tepi kanan viewport 375px (tepi kanan ≥386px;
// panel Drawer overflow-hidden memotong ekor "manual"). Mengikuti
// keluarga B-874/B-825, gelembung disembunyikan di layar kecil
// (hideOnMobile).

// B-986 (Putaran Bersih UI/UX #17, L3-K03): tombol "Tarik Model
// Upstream" pada keadaan-kosong tanpa penjaga pending, sementara
// tombol sinkronisasi header kolom yang sama ber-disabled=
// {syncingId === id}. Spec ini menyamakan penjaganya: selama
// sinkronisasi berjalan tombol keadaan-kosong nonaktif dan klik
// ulang tidak memanggil handler kedua; sesudah selesai tombol
// aktif kembali.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: vi.fn() })) };
});

vi.mock('../../api/client', () => ({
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
    models: {
      pricingHistory: vi.fn().mockResolvedValue({ items: [] }),
      pricingReference: vi.fn().mockResolvedValue(null),
      setPrice: vi.fn(),
    },
  },
}));

const MODEL: ProviderModel = {
  id: 'pm-1',
  model_id: 'model-uuid-1',
  provider_id: 'prov-1',
  upstream_model_name: 'claude-sonnet-5',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
};

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'anthropic-utama',
  display_name: 'Anthropic Utama',
  kind: 'anthropic',
  base_url: 'https://api.anthropic.com',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
};

describe('UIUX17 — tooltip tambah model manual disembunyikan di layar kecil (B-983)', () => {
  it('B-983: gelembung "Tambah model manual" ber-max-sm:hidden (hideOnMobile, keluarga B-874)', async () => {
    render(
      <ModelsTab
        models={[MODEL]}
        selectedProvider={PROVIDER}
        syncingId={null}
        testingModelId={null}
        modelTestResults={{}}
        handleSyncModels={vi.fn()}
        handleTestModel={vi.fn()}
        handleDeleteModel={vi.fn()}
        onOpenAddModelModal={vi.fn()}
        copyWithFeedback={vi.fn()}
      />,
    );
    const tombolTambah = screen.getByRole('button', { name: 'Tambah model manual' });
    fireEvent.mouseEnter(tombolTambah.parentElement!);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Tambah model manual');
    expect(tooltip.className).toContain('max-sm:hidden');
  });
});

describe('ModelsTab — penjaga pending tombol Tarik Model Upstream keadaan-kosong (B-986)', () => {
  it('saat syncingId menunjuk provider ini: tombol keadaan-kosong nonaktif seperti tombol header', () => {
    render(
      <ModelsTab
        models={[]}
        selectedProvider={PROVIDER}
        syncingId="prov-1"
        testingModelId={null}
        modelTestResults={{}}
        handleSyncModels={vi.fn()}
        handleTestModel={vi.fn()}
        handleDeleteModel={vi.fn()}
        onOpenAddModelModal={vi.fn()}
        copyWithFeedback={vi.fn()}
      />,
    );

    const tombolKosong = screen.getByRole('button', { name: 'Tarik Model Upstream' });
    expect(tombolKosong).toBeDisabled();
    const tombolHeader = screen.getByRole('button', { name: 'Tarik daftar model dari upstream' });
    expect(tombolHeader).toBeDisabled();
  });

  it('klik saat tidak sinkron → satu panggilan; klik ulang saat syncingId terpasang → tanpa panggilan kedua', () => {
    const mockSync = vi.fn();
    const { rerender } = render(
      <ModelsTab
        models={[]}
        selectedProvider={PROVIDER}
        syncingId={null}
        testingModelId={null}
        modelTestResults={{}}
        handleSyncModels={mockSync}
        handleTestModel={vi.fn()}
        handleDeleteModel={vi.fn()}
        onOpenAddModelModal={vi.fn()}
        copyWithFeedback={vi.fn()}
      />,
    );

    const tombol = screen.getByRole('button', { name: 'Tarik Model Upstream' });
    expect(tombol).not.toBeDisabled();
    fireEvent.click(tombol);
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync).toHaveBeenCalledWith(PROVIDER);
    // Induk (Providers) menandai provider ini sedang disinkronkan.
    rerender(
      <ModelsTab
        models={[]}
        selectedProvider={PROVIDER}
        syncingId="prov-1"
        testingModelId={null}
        modelTestResults={{}}
        handleSyncModels={mockSync}
        handleTestModel={vi.fn()}
        handleDeleteModel={vi.fn()}
        onOpenAddModelModal={vi.fn()}
        copyWithFeedback={vi.fn()}
      />,
    );
    expect(tombol).toBeDisabled();
    fireEvent.click(tombol);
    expect(mockSync).toHaveBeenCalledTimes(1);
  });
});
