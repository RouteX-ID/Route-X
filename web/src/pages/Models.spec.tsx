import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Models } from './Models';
import { ToastProvider } from '../context/ToastContext';
import type { Model, Price, Provider, ProviderModel } from '../types';

// Refaktor UI/UX Des 2026 — halaman katalog Model & Harga (baru).
// Spec mengunci: tabel dirakit dari pemetaan per penyedia + nama
// kanonis (api.models.listAll); harga efektif dari riwayat harga
// (predikat yang sama dengan PricingDrawer); "—" jujur untuk harga
// yang belum ada (BUKAN $0), keadaan gagal yang berbeda dari "tanpa
// harga"; saringan penyedia/kata/tanpa-harga; dan klik baris membuka
// PricingDrawer yang sama dengan laci Penyedia.

const buatPenyedia = (id: string, nama: string, enabled = true): Provider => ({
  id,
  name: id,
  display_name: nama,
  kind: 'openai',
  base_url: `https://${id}.test/v1`,
  enabled,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '',
  updated_at: '',
});

const buatModel = (id: string, model_id: string, display_name: string): Model => ({
  id,
  model_id,
  display_name,
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
});

const buatPemetaan = (id: string, provider_id: string, model_id: string, upstream: string, enabled = true): ProviderModel => ({
  id,
  provider_id,
  model_id,
  upstream_model_name: upstream,
  enabled,
  created_at: '',
});

const buatHarga = (id: string, input: string, output: string, cached?: string | null): Price => ({
  id: `price-${id}`,
  provider_model_id: id,
  input_per_1m_usd: input,
  output_per_1m_usd: output,
  cached_input_per_1m_usd: cached ?? null,
  currency: 'USD',
  effective_from: '2026-01-01T00:00:00Z',
  effective_to: null,
  source: 'manual',
  created_at: '2026-01-01T00:00:00Z',
});

const OPENAI = buatPenyedia('prov-openai', 'OpenAI Utama');
const ANTHROPIC = buatPenyedia('prov-anthropic', 'Anthropic Cadangan');

const GPT = buatModel('m-gpt', 'gpt-5', 'GPT-5');
const CLAUDE = buatModel('m-claude', 'claude-sonnet', 'Claude Sonnet');

const PEMETAAN: Record<string, ProviderModel[]> = {
  'prov-openai': [buatPemetaan('map-gpt', 'prov-openai', 'm-gpt', 'gpt-5-2026-01')],
  'prov-anthropic': [buatPemetaan('map-claude', 'prov-anthropic', 'm-claude', 'claude-sonnet-4-5')],
};

const RIWAYAT: Record<string, Price[]> = {
  'map-gpt': [buatHarga('map-gpt', '2.5', '10', '1.25')],
  'map-claude': [],
};

const mockProvidersListAll = vi.fn();
const mockProviderModels = vi.fn();
const mockModelsListAll = vi.fn();
const mockPricingHistory = vi.fn();
const mockPricingReference = vi.fn();
const mockAddModel = vi.fn(async (_provId: string, _nama: string) => ({}));
const mockSetPrice = vi.fn(async (_id: string, _data: unknown) => ({}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      providers: {
        listAll: () => mockProvidersListAll(),
        models: (id: string) => mockProviderModels(id),
        addModel: (id: string, nama: string) => mockAddModel(id, nama),
      },
      models: {
        listAll: () => mockModelsListAll(),
        pricingHistory: (id: string) => mockPricingHistory(id),
        pricingReference: (id: string) => mockPricingReference(id),
        setPrice: (id: string, data: unknown) => mockSetPrice(id, data),
        pricingReferenceCatalog: vi.fn(async () => ({ items: [], note: '' })),
      },
    },
  };
});

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const onNavigate = vi.fn();

const renderHalaman = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <Models onNavigate={onNavigate} />
      </ToastProvider>
    </QueryClientProvider>,
  );

const tabel = () => screen.getByTestId('katalog-model-tabel');

describe('Models — katalog Model & Harga (Refaktor UI/UX Des 2026)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockProvidersListAll.mockResolvedValue({ items: [OPENAI, ANTHROPIC] });
    mockProviderModels.mockImplementation(async (id: string) => ({ items: PEMETAAN[id] ?? [] }));
    mockModelsListAll.mockResolvedValue({ items: [GPT, CLAUDE] });
    mockPricingHistory.mockImplementation(async (id: string) => ({ items: RIWAYAT[id] ?? [] }));
    mockPricingReference.mockResolvedValue({ available: false, provider_kind: 'openai', upstream_model: 'x' });
    mockAddModel.mockResolvedValue({});
    mockSetPrice.mockResolvedValue({});
  });

  it('merakit satu baris per pemetaan: nama kanonis, penyedia, ID upstream, harga efektif', async () => {
    renderHalaman();
    const t = await screen.findByTestId('katalog-model-tabel');
    expect(within(t).getByText('GPT-5')).toBeInTheDocument();
    expect(within(t).getByText('Claude Sonnet')).toBeInTheDocument();
    expect(within(t).getByText('OpenAI Utama')).toBeInTheDocument();
    expect(within(t).getByText('Anthropic Cadangan')).toBeInTheDocument();
    // ID upstream mono redup.
    const upstream = within(t).getByText('gpt-5-2026-01');
    expect(upstream.className).toContain('font-mono');
    expect(upstream.className).toContain('text-text-muted');
    // Harga efektif per 1M token, presisi utuh tanpa nol karangan.
    const baris = within(t).getByTestId('baris-model-map-gpt');
    await waitFor(() => expect(within(baris).getByText('$2.5')).toBeInTheDocument());
    expect(within(baris).getByText('$10')).toBeInTheDocument();
    expect(within(baris).getByText('$1.25')).toBeInTheDocument();
    expect(within(baris).getByText('Aktif')).toBeInTheDocument();
    // Satu permintaan pemetaan per penyedia, satu riwayat per pemetaan.
    expect(mockProviderModels).toHaveBeenCalledTimes(2);
    expect(mockPricingHistory).toHaveBeenCalledWith('map-gpt');
    expect(mockPricingHistory).toHaveBeenCalledWith('map-claude');
  });

  it('harga yang belum ada tampil "—" jujur, BUKAN $0', async () => {
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    const baris = within(tabel()).getByTestId('baris-model-map-claude');
    await waitFor(() => expect(within(baris).getAllByText('—')).toHaveLength(3));
    expect(within(baris).queryByText(/\$0/)).toBeNull();
    expect(within(baris).getAllByText('—')[0]).toHaveAttribute(
      'title',
      'Belum ada harga efektif — permintaan model ini tercatat tanpa biaya.',
    );
  });

  it('cache kosong pada harga efektif tampil "ikuti input", bukan 0', async () => {
    RIWAYAT['map-claude'] = [buatHarga('map-claude', '3', '15', null)];
    try {
      renderHalaman();
      await screen.findByTestId('katalog-model-tabel');
      const baris = within(tabel()).getByTestId('baris-model-map-claude');
      await waitFor(() => expect(within(baris).getByText('$3')).toBeInTheDocument());
      expect(within(baris).getByText('ikuti input')).toBeInTheDocument();
      expect(within(baris).queryByText('$0')).toBeNull();
    } finally {
      RIWAYAT['map-claude'] = [];
    }
  });

  it('riwayat harga gagal → "gagal dimuat", tidak diklaim tanpa harga dan tidak ikut saringan "Tanpa harga"', async () => {
    mockPricingHistory.mockImplementation(async (id: string) => {
      if (id === 'map-gpt') throw new Error('riwayat tak terjangkau');
      return { items: [] };
    });
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    const baris = within(tabel()).getByTestId('baris-model-map-gpt');
    const galat = await within(baris).findByText('gagal dimuat');
    expect(galat).toHaveAttribute('title', 'Harga belum dapat dimuat: riwayat tak terjangkau');

    fireEvent.click(screen.getByRole('button', { name: 'Tanpa harga' }));
    expect(within(tabel()).queryByTestId('baris-model-map-gpt')).toBeNull();
    expect(within(tabel()).getByTestId('baris-model-map-claude')).toBeInTheDocument();
    expect(screen.getByText('Harga 1 model gagal dimuat dan tidak ikut disaring.')).toBeInTheDocument();
  });

  it('saringan "Tanpa harga" hanya menyisakan pemetaan terukur tanpa harga, dengan hitungannya', async () => {
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    await waitFor(() => expect(within(tabel()).getByText('$2.5')).toBeInTheDocument());
    const tombol = screen.getByRole('button', { name: /Tanpa harga/ });
    expect(tombol).toHaveTextContent('1');
    expect(tombol).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(tombol);
    expect(tombol).toHaveAttribute('aria-pressed', 'true');
    expect(within(tabel()).queryByText('GPT-5')).toBeNull();
    expect(within(tabel()).getByText('Claude Sonnet')).toBeInTheDocument();
  });

  it('saringan penyedia (Select) dan kata kunci menyaring baris', async () => {
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');

    fireEvent.click(screen.getByRole('button', { name: /Saring menurut penyedia/ }));
    fireEvent.click(screen.getByRole('option', { name: /Anthropic Cadangan/ }));
    expect(within(tabel()).queryByText('GPT-5')).toBeNull();
    expect(within(tabel()).getByText('Claude Sonnet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Saring menurut penyedia/ }));
    fireEvent.click(screen.getByRole('option', { name: /Semua penyedia/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Cari model' }), { target: { value: '2026-01' } });
    expect(within(tabel()).getByText('GPT-5')).toBeInTheDocument();
    expect(within(tabel()).queryByText('Claude Sonnet')).toBeNull();

    fireEvent.change(screen.getByRole('textbox', { name: 'Cari model' }), { target: { value: 'tidak-ada-yang-cocok' } });
    expect(screen.getByText('Tidak ada model yang cocok')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hapus saringan' }));
    expect(within(tabel()).getByText('GPT-5')).toBeInTheDocument();
  });

  it('klik baris membuka PricingDrawer pemetaan itu (komponen yang sama dengan laci Penyedia)', async () => {
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    fireEvent.click(within(tabel()).getByRole('button', { name: 'Atur harga GPT-5 di OpenAI Utama' }));
    expect(await screen.findByRole('heading', { name: /Harga — gpt-5-2026-01/ })).toBeInTheDocument();
    expect(screen.getByText('Pemetaan ke OpenAI Utama. Harga dalam USD per 1M token.')).toBeInTheDocument();
    await waitFor(() => expect(mockPricingReference).toHaveBeenCalledWith('map-gpt'));
  });

  it('pemetaan satu penyedia gagal → alert menamai penyedia itu, baris penyedia lain tetap tampil', async () => {
    mockProviderModels.mockImplementation(async (id: string) => {
      if (id === 'prov-anthropic') throw new Error('500');
      return { items: PEMETAAN[id] ?? [] };
    });
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    expect(screen.getByRole('alert')).toHaveTextContent('Model dari Anthropic Cadangan belum dapat dimuat');
    expect(within(tabel()).getByText('GPT-5')).toBeInTheDocument();
    expect(within(tabel()).queryByText('Claude Sonnet')).toBeNull();
  });

  it('pemetaan & penyedia nonaktif tampil berstatus netral, bukan "Aktif"', async () => {
    mockProvidersListAll.mockResolvedValue({ items: [OPENAI, { ...ANTHROPIC, enabled: false }] });
    mockProviderModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-openai' ? [buatPemetaan('map-gpt', 'prov-openai', 'm-gpt', 'gpt-5-2026-01', false)] : PEMETAAN[id],
    }));
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    expect(within(within(tabel()).getByTestId('baris-model-map-gpt')).getByText('Pemetaan nonaktif')).toBeInTheDocument();
    expect(within(within(tabel()).getByTestId('baris-model-map-claude')).getByText('Penyedia nonaktif')).toBeInTheDocument();
  });

  it('tanpa penyedia → keadaan kosong mengarah ke halaman Penyedia; tanpa aksi Tambah Model', async () => {
    mockProvidersListAll.mockResolvedValue({ items: [] });
    renderHalaman();
    expect(await screen.findByText('Belum ada penyedia')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tambah Model' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Buka Penyedia' }));
    expect(onNavigate).toHaveBeenCalledWith('/gateway/providers');
  });

  it('daftar penyedia gagal → QueryError, bukan klaim katalog kosong', async () => {
    mockProvidersListAll.mockRejectedValue(new Error('penyedia tak terjangkau'));
    renderHalaman();
    expect(await screen.findByText('penyedia tak terjangkau')).toBeInTheDocument();
    expect(screen.queryByText('Belum ada model')).toBeNull();
    expect(screen.queryByText('Belum ada penyedia')).toBeNull();
  });

  it('"Tambah Model" sekunder membuka modal dengan pemilih penyedia', async () => {
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    const tombol = screen.getByRole('button', { name: 'Tambah Model' });
    expect(tombol.className).not.toContain('bg-accent');
    fireEvent.click(tombol);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Penyedia')).toBeInTheDocument();
    expect(within(dialog).getByText('Pilih penyedia')).toBeInTheDocument();
  });

  it('tambah model dari katalog hanya menyegarkan kanonis + pemetaan penyedia tujuan; pemetaan + harga penyedia lain tidak dibatalkan (Blacksmith ronde 3 temuan 5)', async () => {
    let ditambah = false;
    const pemetaanBaru = buatPemetaan('map-baru', 'prov-openai', 'm-baru', 'model-baru-upstream');
    mockProviderModels.mockImplementation(async (id: string) => ({
      items:
        id === 'prov-openai' && ditambah
          ? [...PEMETAAN[id], pemetaanBaru]
          : (PEMETAAN[id] ?? []),
    }));
    mockModelsListAll.mockImplementation(async () => ({
      items: ditambah
        ? [GPT, CLAUDE, buatModel('m-baru', 'model-baru', 'Model Baru')]
        : [GPT, CLAUDE],
    }));
    mockAddModel.mockImplementation(async () => {
      ditambah = true;
      return {};
    });
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    await waitFor(() => expect(within(tabel()).getByText('$2.5')).toBeInTheDocument());

    const hitung = (mock: typeof mockProviderModels, id: string) =>
      mock.mock.calls.filter((c) => c[0] === id).length;
    const awal = {
      kanonis: mockModelsListAll.mock.calls.length,
      pemetaanA: hitung(mockProviderModels, 'prov-openai'),
      pemetaanB: hitung(mockProviderModels, 'prov-anthropic'),
      hargaB: hitung(mockPricingHistory, 'map-claude'),
    };

    fireEvent.click(screen.getByRole('button', { name: 'Tambah Model' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Penyedia/ }));
    fireEvent.click(await screen.findByRole('option', { name: /OpenAI Utama/ }));
    fireEvent.change(within(dialog).getByLabelText(/ID Model/), {
      target: { value: 'model-baru-upstream' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Simpan Model/ }));

    expect(mockAddModel).toHaveBeenCalledWith('prov-openai', 'model-baru-upstream');
    // Baris model baru tampil dari penyegaran terarah.
    expect(await screen.findByTestId('baris-model-map-baru')).toBeInTheDocument();
    expect(within(tabel()).getByText('Model Baru')).toBeInTheDocument();
    // Hanya kanonis + pemetaan A yang disegarkan;
    // pemetaan + harga B tidak dimuat ulang/dibatalkan.
    expect(mockModelsListAll.mock.calls.length).toBeGreaterThan(awal.kanonis);
    expect(hitung(mockProviderModels, 'prov-openai')).toBeGreaterThan(awal.pemetaanA);
    expect(hitung(mockProviderModels, 'prov-anthropic')).toBe(awal.pemetaanB);
    expect(hitung(mockPricingHistory, 'map-claude')).toBe(awal.hargaB);
  });

  it('kanonis refetch gagal (data lama + isError): nama/status tidak diklaim dari cache basi, ID upstream tampil + peringatan (sapuan ronde 3)', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <Models onNavigate={onNavigate} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findByTestId('katalog-model-tabel');
    expect(within(tabel()).getByText('GPT-5')).toBeInTheDocument();

    mockModelsListAll.mockRejectedValue(new Error('kanonis tak terjangkau'));
    await queryClient.invalidateQueries({
      queryKey: ['katalogModel', 'kanonik'],
    });
    expect(
      await screen.findByText(/Nama model kanonis belum dapat dimuat/),
    ).toBeInTheDocument();
    // Baris pemetaan terverifikasi tetap tampil dengan ID
    // upstream; nama kanonis lama tidak diklaim.
    expect(within(tabel()).getByTestId('baris-model-map-gpt')).toBeInTheDocument();
    expect(within(tabel()).queryByText('GPT-5')).toBeNull();
    expect(
      within(within(tabel()).getByTestId('baris-model-map-gpt')).getAllByText(
        'gpt-5-2026-01',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('pasang harga dari katalog menyegarkan sel harga baris itu (satu jalur invalidasi drawer, sapuan ronde 3 temuan 5)', async () => {
    let hargaBaru = false;
    mockPricingHistory.mockImplementation(async (id: string) => ({
      items:
        id === 'map-gpt' && hargaBaru
          ? [buatHarga('map-gpt', '4', '12', '2')]
          : (RIWAYAT[id] ?? []),
    }));
    mockSetPrice.mockImplementation(async () => {
      hargaBaru = true;
      return {};
    });
    renderHalaman();
    await screen.findByTestId('katalog-model-tabel');
    await waitFor(() => expect(within(tabel()).getByText('$2.5')).toBeInTheDocument());
    fireEvent.click(
      within(tabel()).getByRole('button', {
        name: 'Atur harga GPT-5 di OpenAI Utama',
      }),
    );
    expect(
      await screen.findByRole('heading', { name: /Harga — gpt-5-2026-01/ }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Input \(USD/), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByLabelText(/Output \(USD/), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pasang harga' }));
    expect(mockSetPrice).toHaveBeenCalledWith(
      'map-gpt',
      expect.objectContaining({
        input_per_1m_usd: '4',
        output_per_1m_usd: '12',
      }),
    );
    const baris = within(tabel()).getByTestId('baris-model-map-gpt');
    await waitFor(() => expect(within(baris).getByText('$4')).toBeInTheDocument());
    expect(within(baris).getByText('$12')).toBeInTheDocument();
  });
});
