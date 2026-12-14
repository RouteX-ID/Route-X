import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { PricingDrawer } from './components/providers/PricingDrawer';
import type { Price, Provider, ProviderModel, ReferencePrice } from './types';

// Putaran Bersih UI/UX #26 — MR-3 Bahasa PricingDrawer (B-1224, B-1229).
// Spec pengunci ditulis MERAH-DULU di atas basis c4047bdf (main).
// Harness sama dengan harness PricingDrawer pada
// uiux25-bahasa-sisa.spec.tsx (B-1221): mock focus-trap-react,
// ToastContext, dan api/client (pricingHistory/pricingReference/setPrice).
// Setiap butir punya ASERSI NEGATIF EKSPLISIT atas ketiadaan string lama
// (pelajaran C-01..C-03) plus asersi positif kehadiran string baru,
// di sumber DAN di render komponen asli.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

vi.mock('focus-trap-react', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

const mockHistory = vi.fn();
const mockReference = vi.fn();
const mockSetPrice = vi.fn();
vi.mock('./api/client', () => ({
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
      pricingHistory: (...args: unknown[]) => mockHistory(...args),
      pricingReference: (...args: unknown[]) => mockReference(...args),
      setPrice: (...args: unknown[]) => mockSetPrice(...args),
    },
  },
}));

const MAPPING_UJI: ProviderModel = {
  id: 'pm-1',
  model_id: 'model-uuid-1',
  provider_id: 'prov-1',
  upstream_model_name: 'llama-3-70b',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
} as unknown as ProviderModel;

const PROVIDER_UJI: Provider = {
  id: 'prov-1',
  name: 'groq-utama',
  display_name: 'Groq Utama',
  kind: 'openai_compatible',
  base_url: 'https://api.groq.com',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
} as unknown as Provider;

// Acuan katalog TIDAK tersedia, dengan nilai enum mentah yang pada kode
// lama dirender mentah di kalimat prosa (B-1224).
const ACUAN_TAK_TERSEDIA = {
  available: false,
  provider_kind: 'openai_compatible',
  upstream_model: 'model-acuan-uji-1',
  input_per_1m_usd: null,
  output_per_1m_usd: null,
  cached_input_per_1m_usd: null,
} as unknown as ReferencePrice;

beforeEach(() => {
  vi.clearAllMocks();
  mockHistory.mockResolvedValue({ items: [] });
  mockReference.mockResolvedValue(ACUAN_TAK_TERSEDIA);
  mockSetPrice.mockResolvedValue({} as Price);
});

async function renderDrawerSampaiAcuanTampil() {
  const hasil = render(
    <PricingDrawer mapping={MAPPING_UJI} provider={PROVIDER_UJI} onClose={vi.fn()} />,
  );
  // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
  // jadi teks drawer dibaca dari body, bukan wadah render.
  await waitFor(() =>
    expect(document.body.textContent).toContain(
      'Katalog acuan tidak punya harga yang bisa dipertanggungjawabkan untuk',
    ),
  );
  return hasil;
}

// ---------------------------------------------------------------- B-1224
describe('B-1224: kalimat acuan tak tersedia tak lagi memuat provider_kind mentah', () => {
  it('sumber: interpolasi ${acuan.provider_kind} hilang dari PricingDrawer', () => {
    const src = baca('components/providers/PricingDrawer.tsx');
    expect(src).not.toContain('${acuan.provider_kind}');
    expect(src).not.toContain('acuan.provider_kind');
    expect(src).toContain('${acuan.upstream_model}');
  });

  it('render cabang acuan tak tersedia: enum mentah tidak tampil, nama model tetap tampil utuh di kalimat', async () => {
    await renderDrawerSampaiAcuanTampil();
    // Asersi negatif eksplisit: nilai enum mentah tidak boleh muncul
    // di mana pun pada render ini (kalimat acuan maupun subtitel).
    expect(document.body.textContent).not.toContain('openai_compatible');
    expect(screen.queryByText(/openai_compatible/)).not.toBeInTheDocument();
    // Asersi positif: kalimat tetap masuk akal dan menyebut nama model saja.
    expect(document.body.textContent).toContain(
      'Katalog acuan tidak punya harga yang bisa dipertanggungjawabkan untuk model-acuan-uji-1. Gateway tidak mengarang angka pengganti — isi harga secara manual di bawah.',
    );
  });
});

// ---------------------------------------------------------------- B-1229
describe('B-1229: parenthetical Inggris "(unpriced)" dan "(reference)" dihapus', () => {
  it('sumber: sapuan PricingDrawer — (unpriced) = 0 dan (reference) = 0', () => {
    const src = baca('components/providers/PricingDrawer.tsx');
    expect(src.split('(unpriced)').length - 1).toBe(0);
    expect(src.split('(reference)').length - 1).toBe(0);
    expect(src).not.toContain('(unpriced)');
    expect(src).not.toContain('(reference)');
    // Asersi positif sumber: padanan Indonesianya tetap ada.
    expect(src).toContain("t('penyedia.tanpaBiaya')");
    expect(src).toContain("t('penyedia.hargaAcuan')");
  });

  it('render: "tanpa biaya" tampil tanpa (unpriced); judul "Harga acuan" tampil tanpa (reference)', async () => {
    await renderDrawerSampaiAcuanTampil();
    expect(document.body.textContent).not.toContain('(unpriced)');
    expect(document.body.textContent).not.toContain('(reference)');
    expect(screen.queryByText(/\(unpriced\)/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\(reference\)/)).not.toBeInTheDocument();
    // Asersi positif: frasa Indonesia tampil.
    expect(screen.getByText('tanpa biaya')).toBeInTheDocument();
    expect(document.body.textContent).toContain('tanpa biaya');
    // Judul seksi persis "Harga acuan" (konsisten dengan aria-label seksinya).
    expect(screen.getByText('Harga acuan')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Harga acuan' }),
    ).toBeInTheDocument();
  });
});
