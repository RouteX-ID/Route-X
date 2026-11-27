import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { Model, Provider, RoutingRule } from '../types';

// FASE 33 — B-679 (PB20-05, Putaran Bersih #20): residu B-674.
// Banner halaman sudah sadar-keadaan per sumber sejak Fase 32,
// tetapi banner di dalam ketiga drawer (Create/Edit/
// RuleProviders) tetap berbunyi "pilihan di bawah belum
// terukur, bukan daftar kosong" pada SEMUA cabang — termasuk
// cabang refetch, padahal pilihan lama bernama terender di
// drawer yang sama. Spec ini mengunci banner drawer yang
// sadar-keadaan per sumber: cabang basi menyebut "memakai data
// terakhir yang berhasil dimuat"; rumusan "belum terukur" hanya
// untuk daftar yang benar-benar belum pernah termuat (kosong).
//
// SENSUS per sumber data halaman RoutingRules (lengkap):
// halaman ini memuat lewat 4 sumber — rules, breakers, models,
// providers — dan tiap sumber punya permukaan turunan sendiri.
// Peta penguncinya:
//   rules     → banner/QueryError + PenandaDataTerakhir grid
//               (RoutingRules.fase31.spec) + keadaan kosong
//               (RoutingRules.spec)
//   breakers  → penanda panel + gerbang Reset per sumber
//               (CircuitBreakersPanel.fase32.spec, B-673)
//   models    → banner halaman + penanda RuleCard
//               (RoutingRules.fase32.spec, B-674) + banner
//               drawer (spec ini, B-679)
//   providers → banner halaman + penanda RuleCard (fase32) +
//               chip & konfigurasi efektif panel (fase32) +
//               nama grid panel (CircuitBreakersPanel.fase33.
//               spec, B-680) + banner drawer (spec ini, B-679)
// Spec ini menutup sel sensus yang tersisa: banner ketiga
// drawer × sumber models/providers, pada kedua cabang keadaan.

vi.mock('focus-trap-react', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    showToast: vi.fn(),
    confirmModal: vi.fn(async () => true),
  }),
}));

const MODEL: Model = {
  id: 'model-uuid-1',
  model_id: 'zeta-1',
  display_name: 'ZetaModel W33',
  capabilities: [],
  enabled: true,
} as unknown as Model;

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'zeta-main',
  display_name: 'ZetaCloud W33',
  kind: 'openai',
  base_url: 'https://example.invalid/v1',
  enabled: true,
} as unknown as Provider;

const RULE: RoutingRule = {
  id: 'r-b679',
  name: 'aturan-b679',
  description: '',
  priority: 10,
  match_model_id: 'model-uuid-1',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 1,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  providers: [{ provider_id: 'prov-1', weight: 1 }],
  created_at: '',
  updated_at: '',
} as unknown as RoutingRule;

const mockRulesListAll = vi.fn();
const mockModelsListAll = vi.fn();
const mockProvidersListAll = vi.fn();
const mockToggle = vi.fn();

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
    routing: {
      list: () => mockRulesListAll(),
      listAll: () => mockRulesListAll(),
      create: vi.fn(async () => ({ id: 'r-baru' })),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => undefined),
      toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
      setProviders: vi.fn(async () => ({})),
    },
    models: {
      list: () => mockModelsListAll(),
      listAll: () => mockModelsListAll(),
      addAlias: vi.fn(async () => ({})),
    },
    providers: {
      list: () => mockProvidersListAll(),
      listAll: () => mockProvidersListAll(),
    },
    breakers: {
      list: vi.fn(async () => ({ items: [] })),
      reset: vi.fn(async () => undefined),
    },
  },
}));

// Pemicu refetch: toggle aturan memanggil loadRules ulang di
// halaman; mock sumber yang dituju dibuat gagal mulai titik ini.
async function refetchDengan(gagal: 'models' | 'providers') {
  if (gagal === 'models') mockModelsListAll.mockRejectedValue(new Error('daftar model 503 w33'));
  else mockProvidersListAll.mockRejectedValue(new Error('daftar penyedia 503 w33'));
  fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));
  expect(
    await screen.findByText(/memakai data terakhir yang berhasil dimuat/),
  ).toBeInTheDocument();
}

describe('RoutingRules — banner drawer sadar-keadaan per sumber (B-679)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRulesListAll.mockResolvedValue({ items: [RULE] });
    mockModelsListAll.mockResolvedValue({ items: [MODEL] });
    mockProvidersListAll.mockResolvedValue({ items: [PROVIDER] });
    mockToggle.mockResolvedValue({});
  });

  it('drawer Buat, cabang basi (provider): banner menyebut data terakhir, BUKAN "belum terukur"', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-b679')).toBeInTheDocument();

    await refetchDengan('providers');
    fireEvent.click(screen.getByRole('button', { name: /Tambah Aturan/ }));

    expect(
      await screen.findByText(/pilihan di bawah memakai data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/pilihan di bawah belum terukur, bukan daftar kosong/),
    ).not.toBeInTheDocument();
  });

  it('drawer Buat, cabang kosong (provider gagal sejak muat pertama): banner tetap "belum terukur, bukan daftar kosong"', async () => {
    mockProvidersListAll.mockRejectedValue(new Error('daftar penyedia 503 w33'));
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-b679')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tambah Aturan/ }));

    expect(
      await screen.findByText(/pilihan di bawah belum terukur, bukan daftar kosong/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/pilihan di bawah memakai data terakhir/),
    ).not.toBeInTheDocument();
  });

  it('drawer Ubah, cabang basi (model): banner menyebut data terakhir', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-b679')).toBeInTheDocument();

    await refetchDengan('models');
    fireEvent.click(screen.getByRole('button', { name: 'Ubah aturan aturan-b679' }));

    expect(
      await screen.findByText(/pilihan di bawah memakai data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/pilihan di bawah belum terukur, bukan daftar kosong/),
    ).not.toBeInTheDocument();
  });

  it('drawer Penyedia, cabang basi (provider): banner data terakhir, nama lama tampil, Simpan tetap digerbang', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-b679')).toBeInTheDocument();

    await refetchDengan('providers');
    fireEvent.click(screen.getByRole('button', { name: 'Kelola penyedia untuk aturan aturan-b679' }));

    expect(
      await screen.findByText(/pilihan di bawah memakai data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
    // Nama lama tampil dua kali: di kartu aturan DAN sebagai
    // pilihan bernama di dalam drawer yang terbuka.
    expect(screen.getAllByText('ZetaCloud W33').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: /Simpan Provider/ })).toBeDisabled();
  });

  it('campuran basi (model) + kosong (provider) dalam satu refetch: banner drawer memuat kedua rumusan per sumber', async () => {
    render(<RoutingRules />);
    expect(await screen.findByText('aturan-b679')).toBeInTheDocument();

    // Cabang campuran dibangun dari keadaan: (1) refetch sukses
    // dengan providers=[] mengosongkan daftar penyedia secara
    // sah; (2) refetch berikutnya kedua sumber gagal — model
    // BASI (daftar lamanya ada), provider KOSONG (daftarnya
    // memang kosong saat gagal).
    mockProvidersListAll.mockResolvedValue({ items: [] });
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));
    await vi.waitFor(() => expect(mockProvidersListAll).toHaveBeenCalledTimes(2));

    mockModelsListAll.mockRejectedValue(new Error('daftar model 503 w33'));
    mockProvidersListAll.mockRejectedValue(new Error('daftar penyedia 503 w33'));
    fireEvent.click(screen.getByRole('switch', { name: 'Nonaktifkan aturan' }));
    expect(
      await screen.findByText(/daftar terkait belum terukur, bukan kosong/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tambah Aturan/ }));
    expect(
      await screen.findByText(/pilihan di bawah memakai data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/pilihan di bawah belum terukur, bukan daftar kosong/),
    ).toBeInTheDocument();
  });
});
