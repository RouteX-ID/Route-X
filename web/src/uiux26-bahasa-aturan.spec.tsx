import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import { EditRuleDrawer } from './components/routing/EditRuleDrawer';
import { CircuitBreakersPanel } from './components/routing/CircuitBreakersPanel';
import type { Model, Provider, RoutingRule } from './types';
import { kamusId } from './lib/bahasa/kamus-id';

// Putaran Bersih UI/UX #26 — bahasa drawer aturan + panel sirkuit
// (B-1227, B-1228). Spec pengunci ditulis MERAH-DULU di atas basis
// c4047bdf. Setiap butir punya ASERSI NEGATIF EKSPLISIT atas ketiadaan
// string lama (pelajaran C-01..C-03) plus asersi kehadiran string baru,
// di sumber DAN di render komponen asli. "Pemutus Sirkuit" pada header
// akordion adalah glos terkunci-dipertahankan — asersi positif di bawah
// menjaga agar perbaikan B-1227 tidak menyeretnya.

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

vi.mock('focus-trap-react', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return { FocusTrap: Passthrough, default: Passthrough };
});

vi.mock('./context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    showToast: vi.fn(),
    confirmModal: vi.fn(async () => true),
  }),
}));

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
    routing: {
      create: vi.fn(async () => ({ id: 'rule-uji' })),
      update: vi.fn(async (_id: string) => ({ id: _id })),
    },
  },
}));

// ---------------------------------------------------------------- B-1227
const MODEL_UJI: Model = {
  id: 'm-1',
  model_id: 'gpt-uji',
  display_name: 'GPT Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '',
  updated_at: '',
  providers: [
    {
      provider_id: 'prov-a',
      provider_name: 'Provider A',
      display_name: 'Provider A',
      upstream_model_name: 'gpt-uji-a',
    },
  ],
} as unknown as Model;

const PROVIDER_UJI: Provider = {
  id: 'prov-a',
  name: 'provider-a',
  display_name: 'Provider A',
  kind: 'openai',
  base_url: 'https://a.test',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 10000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '',
  updated_at: '',
} as unknown as Provider;

const RULE_UJI: RoutingRule = {
  id: 'r-1',
  name: 'aturan-uji',
  description: '[model_only] aturan uji',
  priority: 100,
  match_model_id: 'm-1',
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 4,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [{ provider_id: 'prov-a', position: 0, weight: 5 }],
} as unknown as RoutingRule;

const barisHeader = (src: string) =>
  src.split('\n').filter((baris) => baris.includes('Pengaturan Lanjutan ('));

describe('B-1227: header akordion drawer aturan memakai "Coba Lagi"', () => {
  it('sumber CreateRuleDrawer: "(Retry," hilang dari header; "Coba Lagi" + "Pemutus Sirkuit" tampil', () => {
    const src = baca('components/routing/CreateRuleDrawer.tsx');
    expect(src).not.toContain('(Retry,');
    const header = barisHeader(src);
    expect(header.length).toBeGreaterThan(0);
    for (const baris of header) {
      expect(baris).not.toContain('Retry');
    }
    expect(src).toContain('perutean.pengaturanLanjutan'); expect(kamusId['perutean.pengaturanLanjutan']).toContain('Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit)');
    expect(src).toContain('Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit)');
    // Penjaga retensi: glos terkunci tidak ikut diterjemahkan/dihapus.
    expect(src).toContain('Pemutus Sirkuit');
  });

  it('sumber EditRuleDrawer: "(Retry," hilang dari header; "Coba Lagi" + "Pemutus Sirkuit" tampil', () => {
    const src = baca('components/routing/EditRuleDrawer.tsx');
    expect(src).not.toContain('(Retry,');
    const header = barisHeader(src);
    expect(header.length).toBeGreaterThan(0);
    for (const baris of header) {
      expect(baris).not.toContain('Retry');
    }
    expect(src).toContain('perutean.pengaturanLanjutan'); expect(kamusId['perutean.pengaturanLanjutan']).toContain('Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit)');
    expect(src).toContain('Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit)');
    expect(src).toContain('Pemutus Sirkuit');
  });

  it('CreateRuleDrawer merender header "Coba Lagi" dan tetap memuat "Pemutus Sirkuit"', () => {
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={[]}
        providers={[]}
        onSuccess={vi.fn()}
      />,
    );
    const pemicu = screen.getByRole('button', { name: /Pengaturan Lanjutan/ });
    expect(pemicu.textContent).toContain('Coba Lagi');
    expect(pemicu.textContent).toContain('Pemutus Sirkuit');
    expect(pemicu.textContent).not.toContain('(Retry,');
    expect(pemicu.textContent).not.toContain('Retry');
    expect(
      screen.getByText(/Pengaturan Lanjutan \(Coba Lagi, Prioritas & Pemutus Sirkuit\)/),
    ).toBeInTheDocument();
  });

  it('EditRuleDrawer merender header "Coba Lagi" dan tetap memuat "Pemutus Sirkuit"', () => {
    render(
      <EditRuleDrawer
        isOpen={true}
        onClose={vi.fn()}
        rule={RULE_UJI}
        models={[MODEL_UJI]}
        providers={[PROVIDER_UJI]}
        onSuccess={vi.fn()}
      />,
    );
    const pemicu = screen.getByRole('button', { name: /Pengaturan Lanjutan/ });
    expect(pemicu.textContent).toContain('Coba Lagi');
    expect(pemicu.textContent).toContain('Pemutus Sirkuit');
    expect(pemicu.textContent).not.toContain('(Retry,');
    expect(pemicu.textContent).not.toContain('Retry');
    expect(
      screen.getByText(/Pengaturan Lanjutan \(Coba Lagi, Prioritas & Pemutus Sirkuit\)/),
    ).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- B-1228
const propsPanelDasar = {
  breakers: [],
  providers: [],
  rules: [],
  models: [],
  loadBreakers: vi.fn(async () => undefined),
  handleResetBreaker: vi.fn(async () => undefined),
};

describe('B-1228: status panel sirkuit memakai "Status sirkuit"', () => {
  it('sumber: "Status breaker" hilang; kedua kalimat "Status sirkuit" tampil utuh', () => {
    const src = baca('components/routing/CircuitBreakersPanel.tsx');
    expect(src).not.toContain('Status breaker');
    expect(src).toContain('perutean.statusSirkuitDimuat'); expect(kamusId['perutean.statusSirkuitDimuat']).toContain('Status sirkuit sedang dimuat; belum ada keadaan yang bisa dinyatakan.');
    expect(src).toContain('perutean.statusSirkuitGagal'); expect(kamusId['perutean.statusSirkuitGagal']).toContain('Status sirkuit gagal dimuat; keadaan sirkuit belum bisa dinyatakan normal maupun terganggu.');
    // Konsistensi dengan kalimat yang sudah ada di berkas yang sama.
    expect(src).toContain('perutean.memuatStatusSirkuitKecil'); expect(kamusId['perutean.memuatStatusSirkuitKecil']).toContain('Memuat status sirkuit…');
    expect(src).toContain('perutean.statusSirkuitTidakTersediaKecil'); expect(kamusId['perutean.statusSirkuitTidakTersediaKecil']).toContain('Status sirkuit tidak tersedia');
  });

  it('panel keadaan memuat merender "Status sirkuit sedang dimuat"', () => {
    render(
      <CircuitBreakersPanel
        {...propsPanelDasar}
        isBreakersLoading={true}
        breakersError={null}
      />,
    );
    expect(
      screen.getByText('Status sirkuit sedang dimuat; belum ada keadaan yang bisa dinyatakan.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Status breaker/)).not.toBeInTheDocument();
  });

  it('panel keadaan gagal muat merender "Status sirkuit gagal dimuat"', () => {
    render(
      <CircuitBreakersPanel
        {...propsPanelDasar}
        isBreakersLoading={false}
        breakersError="jaringan terputus saat memuat breaker"
      />,
    );
    expect(
      screen.getByText(
        'Status sirkuit gagal dimuat; keadaan sirkuit belum bisa dinyatakan normal maupun terganggu.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Status breaker/)).not.toBeInTheDocument();
  });
});
