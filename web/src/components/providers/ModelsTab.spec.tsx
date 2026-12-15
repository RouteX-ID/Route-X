import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ModelsTab } from './ModelsTab';
import type { Provider, ProviderModel } from '../../types';

// B-850 — wadah gulir daftar model adalah satu-satunya pemakai `vh`
// statis di produksi (`sm:max-h-[40vh]`), sementara rezim ponselnya
// sendiri sudah `45dvh` dan 14 token tinggi lain memakai dvh. Pada
// peramban mobile dengan chrome dinamis, vh statis meleset dari
// tinggi viewport yang terlihat. Spec ini mengunci ejaan dvh pada
// kedua rezim.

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

describe('ModelsTab — wadah gulir memakai dvh di kedua rezim (B-850)', () => {
  it('kontainer daftar model ber-max-h dvh (ponsel 45dvh, sm 40dvh), tanpa vh statis', () => {
    const { container } = render(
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
      />
    );

    expect(screen.getByText('claude-sonnet-5')).toBeInTheDocument();
    const wadah = container.querySelector('.overflow-y-auto');
    if (!wadah) throw new Error('wadah gulir daftar model tidak ditemukan');
    expect(wadah.className).toContain('max-h-[45dvh]');
    expect(wadah.className).toContain('sm:max-h-[40dvh]');
    expect(wadah.className).not.toContain('sm:max-h-[40vh]');
  });
});

// B-968 (Putaran #16): hasil uji model tiba ASINKRON — wadahnya wajib
// live region sopan (role="status" + aria-live="polite", pola
// DashboardHero/BackupTab/EgressProbeFeedback) agar hasil terumumkan
// ke teknologi bantu, bukan div polos.
describe('ModelsTab — live region hasil uji model (B-968)', () => {
  const propsDasar = {
    models: [MODEL],
    selectedProvider: PROVIDER,
    syncingId: null,
    testingModelId: null,
    handleSyncModels: vi.fn(),
    handleTestModel: vi.fn(),
    handleDeleteModel: vi.fn(),
    onOpenAddModelModal: vi.fn(),
    copyWithFeedback: vi.fn(),
  };

  it('hasil uji yang tiba sesudah render awal muncul di dalam role=status aria-live=polite', () => {
    const { rerender } = render(<ModelsTab {...propsDasar} modelTestResults={{}} />);
    // B-1003 (Putaran #17): pengumum jumlah hasil pencarian kini
    // selalu hadir sebagai role=status tersendiri — yang dibuktikan
    // di sini adalah belum ada region HASIL UJI sebelum hasil tiba.
    const regionUji = () =>
      screen
        .getAllByRole('status')
        .find((el) => /Uji ok|Uji gagal/.test(el.textContent ?? ''));
    expect(regionUji()).toBeUndefined();

    // Hasil asinkron tiba: komponen dirender ulang dengan hasil uji.
    rerender(
      <ModelsTab
        {...propsDasar}
        modelTestResults={{
          'pm-1': { ok: true, latency_ms: 123, timestamp: '10:00:00' },
        }}
      />,
    );

    const region = regionUji();
    expect(region).toBeDefined();
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region?.textContent).toMatch(/Uji ok/);
    expect(region?.textContent).toMatch(/123 ms/);
  });

  it('hasil uji gagal juga berada di live region yang sama', () => {
    render(
      <ModelsTab
        {...propsDasar}
        modelTestResults={{
          'pm-1': { ok: false, latency_ms: 0, timestamp: '10:00:01' },
        }}
      />,
    );
    const region = screen
      .getAllByRole('status')
      .find((el) => /Uji gagal/.test(el.textContent ?? ''));
    expect(region).toBeDefined();
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region?.textContent).toMatch(/Uji gagal/);
  });
});

// B-1003 (Putaran Bersih UI/UX #17, Lane 5 K-03): pencarian model
// wajib mengumumkan jumlah hasil lewat pengumum sr-only
// role="status" + aria-live="polite" (pola B-970 di Requests).
describe('ModelsTab — pengumum live hasil pencarian model (B-1003)', () => {
  const propsPencarian = {
    models: [MODEL],
    selectedProvider: PROVIDER,
    syncingId: null,
    testingModelId: null,
    modelTestResults: {},
    handleSyncModels: vi.fn(),
    handleTestModel: vi.fn(),
    handleDeleteModel: vi.fn(),
    onOpenAddModelModal: vi.fn(),
    copyWithFeedback: vi.fn(),
  };

  it('pengumum menyebut jumlah model tampil dan berubah mengikuti pencarian', async () => {
    const { fireEvent } = await import('@testing-library/react');
    render(<ModelsTab {...propsPencarian} />);

    const pengumum = screen.getByText('1 model ditampilkan.');
    expect(pengumum).toHaveAttribute('role', 'status');
    expect(pengumum).toHaveAttribute('aria-live', 'polite');
    expect(pengumum).toHaveClass('sr-only');

    fireEvent.change(screen.getByLabelText('Cari model upstream'), {
      target: { value: 'tidak-ada' },
    });
    expect(screen.getByText('0 model ditampilkan.')).toBeInTheDocument();
    expect(screen.getByText('Tidak ada model yang cocok dengan kata kunci.')).toBeInTheDocument();
  });
});

// B-1790 (sapuan backlog): input cari model tanpa min-h hanya 30px —
// norma input-ringkas pemakai lain adalah min-h 34px.
describe('ModelsTab — input cari memenuhi lantai 34px (B-1790)', () => {
  it('input "Cari model upstream" memakai min-h-[44px] (B-1759)', () => {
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
      />
    );
    expect(screen.getByLabelText('Cari model upstream')).toHaveClass('min-h-[44px]');
  });

  it('ikon Search terpusat vertikal (Neon R1 #63)', () => {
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
      />
    );
    const ikon = screen
      .getByLabelText('Cari model upstream')
      .parentElement?.querySelector('svg');
    expect(ikon).not.toBeNull();
    const kelas = ikon!.getAttribute('class') ?? '';
    expect(kelas).toContain('top-1/2');
    expect(kelas).toContain('-translate-y-1/2');
    expect(kelas).not.toContain('top-2');
  });
});
