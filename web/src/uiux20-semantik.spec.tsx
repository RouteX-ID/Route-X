import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuditLogs } from './pages/AuditLogs';
import { RuleCard } from './components/routing/RuleCard';
import { getRuleMode } from './components/routing/types';
import { ToastProvider } from './context/ToastContext';
import type { AuditLogEntry, Model, Provider, RoutingRule } from './types';
import { kamusId } from './lib/bahasa/kamus-id';

// Putaran Bersih UI/UX #20 — Semantik residu (B-1073, B-1083):
// spec pengunci ditulis MERAH-DULU di atas basis 31899c16.
// B-1073: drawer detail AuditLogs merender actor_role mentah
// ('User'), sementara tabel + kartu mobile di berkas yang sama sudah
// memakai labelPeran (B-1055). B-1083: badge mode RuleCard memakai
// label Inggris dari getRuleMode ('MODEL ONLY' / 'COMBO PIPELINE' /
// 'ROUTING'), sementara pemilih mode drawer sudah Indonesia (B-1057).

const baca = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');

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

const MODEL_GPT5 = buatModel('m-gpt5', 'gpt-5', 'GPT-5');
const MODEL_GEMINI = buatModel('m-gemini', 'gemini-2.5-flash', 'Gemini 2.5 Flash');

const buatAturan = (overrides: Partial<RoutingRule>): RoutingRule => ({
  id: 'r-uji',
  name: 'aturan-uji',
  priority: 50,
  match_model_id: MODEL_GPT5.id,
  match_capabilities: [],
  strategy: 'priority',
  max_attempts: 3,
  backoff_ms: 200,
  failure_threshold: 5,
  open_duration_ms: 30000,
  half_open_probes: 2,
  enabled: true,
  created_at: '',
  updated_at: '',
  providers: [],
  ...overrides,
});

const renderKartu = (rule: RoutingRule) =>
  render(
    <RuleCard
      rule={rule}
      models={[MODEL_GPT5, MODEL_GEMINI]}
      providers={[] as Provider[]}
      onEdit={vi.fn()}
      onConfigureProviders={vi.fn()}
      onToggle={vi.fn()}
      onDelete={vi.fn()}
    />,
  );

describe('B-1073: drawer detail AuditLogs memakai labelPeran', () => {
  it('sumber: drawer detail memakai labelPeran(selected.actor_role), bukan mentah', () => {
    const src = baca('pages/AuditLogs.tsx');
    expect(src).toContain('labelPeran(selected.actor_role)');
    expect(src).not.toContain('${selected.actor_role}');
    // Ketiga permukaan di berkas yang sama kini lewat helper:
    // tabel (e.), kartu mobile (e.), drawer detail (selected.).
    expect(src.split('labelPeran(e.actor_role)').length - 1).toBeGreaterThanOrEqual(2);
  });

});


// Mock api client KHUSUS untuk describe render AuditLogs di bawah:
// entri ber-actor_role 'User' — peran yang label mentah dan label
// helpernya BERBEDA ('User' vs 'Pengguna'), tidak seperti 'Admin'.
const ENTRI_USER: AuditLogEntry = {
  id: 42,
  occurred_at: '2026-11-04T01:15:00Z',
  actor_user_id: '0d6f2f3a-1111-4222-8333-444455556666',
  actor_email: 'admin@routex.local',
  actor_role: 'User',
  action: 'provider.create',
  resource_type: 'provider',
  resource_id: 'prov-1',
  ip: '127.0.0.1',
  user_agent: 'Mozilla/5.0',
  request_id: 'req-abc',
  metadata: { name: 'openai-main' },
};

const mockAuditLogs20 = vi.fn(
  async (_params?: Record<string, string | number | boolean | undefined | null>) => ({
    items: [ENTRI_USER] as AuditLogEntry[],
    next_cursor: undefined as string | undefined,
  }),
);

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
    system: {
      auditLogs: (params?: Record<string, string | number | boolean | undefined | null>) =>
        mockAuditLogs20(params),
    },
  },
}));

describe('B-1073: drawer detail AuditLogs (render)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuditLogs20.mockResolvedValue({ items: [ENTRI_USER], next_cursor: undefined });
  });

  it('drawer detail menampilkan "Pengguna", dan tidak ada " · User" mentah di halaman', async () => {
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    const tombol = await screen.findAllByRole('button', {
      name: 'Lihat detail catatan audit provider.create',
    });
    fireEvent.click(tombol[0]);
    expect(await screen.findByText('Detail Catatan Audit')).toBeInTheDocument();
    // " · Pengguna" tampil DUA kali: kartu mobile + drawer detail
    // (tabel memakai span terpisah tanpa awalan " · ").
    expect(screen.getAllByText(/· Pengguna/).length).toBe(2);
    expect(screen.queryAllByText(/· User/).length).toBe(0);
  });
});

describe('B-1083: badge mode RuleCard berbahasa Indonesia (B-1057)', () => {
  const modelSaja = buatAturan({ max_attempts: 1, description: undefined, pipeline: null });
  const combo = buatAturan({
    description: 'Combo Prioritas: GPT-5 -> Gemini 2.5 Flash',
    max_attempts: 1,
    pipeline: { strategy: 'priority', attempts: 1, models: ['gpt-5', 'gemini-2.5-flash'] },
    virtual_alias: 'murah-cerdas',
  });
  const routing = buatAturan({ max_attempts: 3, description: undefined, pipeline: null });

  it('sumber: getRuleMode tidak lagi mengembalikan label Inggris', () => {
    const src = baca('components/routing/types.ts');
    expect(src).not.toContain("'MODEL ONLY'");
    expect(src).not.toContain("'COMBO PIPELINE'");
    expect(src).not.toContain("'ROUTING'");
    expect(src).toContain('perutean.modeModelSaja'); expect(kamusId['perutean.modeModelSaja']).toContain('Model Saja');
    expect(src).toContain('perutean.modeCombo'); expect(kamusId['perutean.modeCombo']).toContain('Failover & Kaskade Combo');
    expect(src).toContain('perutean.modePeruteanCerdas'); expect(kamusId['perutean.modePeruteanCerdas']).toContain('Perutean Cerdas');
  });

  it('getRuleMode: model_only → "Model Saja"', () => {
    const info = getRuleMode(modelSaja, [MODEL_GPT5, MODEL_GEMINI]);
    expect(info.mode).toBe('model_only');
    expect(info.label).toBe('Model Saja');
  });

  it('getRuleMode: combo_routing → "Failover & Kaskade Combo"', () => {
    const info = getRuleMode(combo, [MODEL_GPT5, MODEL_GEMINI]);
    expect(info.mode).toBe('combo_routing');
    expect(info.label).toBe('Failover & Kaskade Combo');
  });

  it('getRuleMode: routing → "Perutean Cerdas"', () => {
    const info = getRuleMode(routing, [MODEL_GPT5, MODEL_GEMINI]);
    expect(info.mode).toBe('routing');
    expect(info.label).toBe('Perutean Cerdas');
  });

  it('badge kartu aturan merender label Indonesia per mode', () => {
    renderKartu(modelSaja);
    expect(screen.getByText('Model Saja')).toBeInTheDocument();
    expect(screen.queryByText('MODEL ONLY')).toBeNull();
  });

  it('badge kartu combo merender "Failover & Kaskade Combo"', () => {
    renderKartu(combo);
    expect(screen.getByText('Failover & Kaskade Combo')).toBeInTheDocument();
    expect(screen.queryByText('COMBO PIPELINE')).toBeNull();
  });

  it('badge kartu routing merender "Perutean Cerdas"', () => {
    renderKartu(routing);
    expect(screen.getByText('Perutean Cerdas')).toBeInTheDocument();
    expect(screen.queryByText('ROUTING')).toBeNull();
  });

  it('detail getRuleMode TIDAK dirender ke pengguna (hanya data — tidak diterjemahkan)', () => {
    // B-1083: satu-satunya konsumen .label adalah Badge RuleCard;
    // .detail tidak dipakai permukaan mana pun (EditRuleDrawer hanya
    // memakai .mode). Bila suatu saat detail dirender, kunci ini
    // memaksa keputusan terjemahan eksplisit saat itu.
    expect(baca('components/routing/RuleCard.tsx')).not.toContain('ruleMode.detail');
    expect(baca('components/routing/EditRuleDrawer.tsx')).not.toContain('detected.detail');
  });
});
