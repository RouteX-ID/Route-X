import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EgressPoolCard } from './components/egress/EgressPoolCard';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import { RuleProvidersDrawer } from './components/routing/RuleProvidersDrawer';
import { ToastProvider } from './context/ToastContext';
import type { EgressPool, Provider, RequestLog, RoutingRule } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #19 — Lane 4 (B-1054..B-1062, B-1065):
// spec pengunci ditulis MERAH-DULU di atas basis 21064052.
// Pola sensus sumber mengikuti tombol-sakelar.spec.tsx /
// bahasaStatus18.spec.ts (per blok tombol, bukan sekadar per berkas);
// perilaku dibuktikan dengan render perpustakaan asli.

const blokTombol = (src: string, penanda: string): string[] => {
  const blok: string[] = [];
  let dari = 0;
  for (;;) {
    const i = src.indexOf(penanda, dari);
    if (i < 0) break;
    const awal = src.lastIndexOf('<button', i);
    const akhir = src.indexOf('>', i);
    if (awal >= 0 && akhir > i) blok.push(src.slice(awal, akhir + 1));
    dari = i + penanda.length;
  }
  return blok;
};

describe('B-1054: badge status kunci API lewat helper labelStatus', () => {
  it('APIKeyCard merender badge lewat statusKlien (lib/statusKunci)', () => {
    // Supersesi sadar Konsolidasi Client (6 Des 2026): lencana dua
    // keadaan labelStatusEgress (Aktif/Nonaktif dari enabled)
    // menyembunyikan Kedaluwarsa & Dicabut — tidak jujur. Lencana
    // kini empat keadaan dari helper bersama statusKlien, niat
    // B-1054 (lencana lewat helper, bukan teks mentah) utuh.
    const src = baca('components/apikeys/APIKeyCard.tsx');
    expect(src).toContain('statusKlien(apiKey)');
    expect(src).not.toContain('labelStatusEgress');
  });
});

describe('B-1055: lencana peran lewat labelPeran', () => {
  it('Users tidak lagi merender teks mentah "User" pada lencana peran', () => {
    const src = baca('components/users/TabelPengguna.tsx');
    expect(src).not.toContain('<Shield className="w-3 h-3" /> User');
    expect(src).toContain('labelPeran(');
  });

  it('AuditLogs merender actor_role lewat labelPeran di tabel dan kartu mobile', () => {
    const src = baca('pages/AuditLogs.tsx');
    expect(src).not.toContain('{e.actor_role}');
    expect(src).not.toContain('${e.actor_role}');
    expect(src.split('labelPeran(e.actor_role)').length - 1).toBeGreaterThanOrEqual(2);
  });
});

describe('B-1056: fallback wilayah/jenis egress berbahasa antarmuka', () => {
  it('pool tanpa kind/region tampil PROKSI • —, bukan PROXY • global', () => {
    // Audit tahap 3: region kosong belum terukur ('—'), bukan karangan 'Global'.
    const pool = {
      id: 'p1',
      name: 'Pool Uji',
      kind: '',
      region: '',
      enabled: true,
      weight: 1,
    } as unknown as EgressPool;
    render(
      <EgressPoolCard pool={pool} isTesting={false} onTestProbe={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />,
    );
    expect(screen.getByText(/PROKSI • —/)).toBeInTheDocument();
  });

  it('sumber EgressPoolCard memakai fallback —/PROKSI', () => {
    const src = baca('components/egress/EgressPoolCard.tsx');
    expect(src).toContain("pool.region || '—'");
    expect(src).toContain("pool.kind || t('egress.proksiJenis')"); expect(kamusId['egress.proksiJenis']).toContain('PROKSI');
  });
});

describe('B-1057: label mode/strategi Inggris polos menjadi Bahasa Indonesia', () => {
  const kasus: Array<{ berkas: string; hilang: string[]; tampil: string[]; kamus?: Array<[keyof typeof kamusId, string]> }> = [
    {
      berkas: 'components/routing/CreateRuleDrawer.tsx',
      hilang: ['>Model Only<', 'Failover &amp; Combo Cascade'],
      tampil: ["t('perutean.modeModelSaja')", "t('perutean.modeCombo')"],
    },
    {
      berkas: 'components/routing/EditRuleDrawer.tsx',
      hilang: ['>Model Only<', 'Failover &amp; Combo Cascade'],
      tampil: ["t('perutean.modeModelSaja')", "t('perutean.modeCombo')"],
    },
    {
      berkas: 'components/routing/RuleCard.tsx',
      hilang: ['<span>Priority Failover</span>', 'Direct 1:1 Passthrough', 'Providers\n          </Button>', 'Provider\n          </Button>'],
      tampil: ['{t(LABEL_STRATEGI.priority.label)}', "t('perutean.terusanLangsung')", "{t('perutean.penyedia')}"],
    },
    {
      berkas: 'components/providers/ProviderCard.tsx',
      hilang: ["'Direct Outbound'", "'Priority Failover'"],
      tampil: ["t('penyedia.langsungTanpaProksi')", "t('penyedia.strategiPrioritas')"],
    },
    {
      berkas: 'components/cli/CLIToolCard.tsx',
      hilang: ["routing: 'Smart Routing'", "combo: 'Combo Cascade'", "'Smart Combo Cascade:'"],
      // PR-I5: label kini kunci kamus; nilai id identik literal lama.
      tampil: ["model_only: t('cli.modeModelSaja')", "routing: t('cli.modePeruteanCerdas')", "combo: t('cli.modeCombo')", "t('cli.targetCombo')"],
      kamus: [['cli.modeModelSaja', 'Model Saja'], ['cli.modePeruteanCerdas', 'Perutean Cerdas'], ['cli.modeCombo', 'Failover & Kaskade Combo'], ['cli.targetCombo', 'Target Failover & Kaskade Combo Cerdas:']],
    },
    {
      berkas: 'components/providers/ModelsTab.tsx',
      hilang: ["'Local'", "'Local Host'"],
      tampil: ["return t('penyedia.merekLokal')"], // B-1901 badge konteks dihapus
    },
    {
      // Refaktor UI/UX Des 2026: SystemTelemetrySection dilebur ke panel
      // Runtime Kesehatan Sistem.
      berkas: 'components/health/PanelRuntime.tsx',
      hilang: ['Direct Routing'],
      tampil: ["t('dasbor.peruteanLangsung')"],
    },
  ];

  for (const { berkas, hilang, tampil, kamus } of kasus) {
    it(`${berkas}: label Inggris hilang, padanan Indonesia tampil`, () => {
      const src = baca(berkas);
      for (const s of hilang) expect(src, `${berkas} :: ${s}`).not.toContain(s);
      for (const s of tampil) expect(src, `${berkas} :: ${s}`).toContain(s);
      for (const [kunci, literal] of kamus ?? []) expect(kamusId[kunci]).toBe(literal);
    });
  }
});

describe('B-1058: bawaan terprogram modal buat provider berbahasa Indonesia', () => {
  it('CreateProviderModal bersih dari bawaan Inggris jalur manual', () => {
    // B-1904 R7 tahap 3+4: Penjaga membaca induk,
    // FieldRegistrasiProvider, dan useSubmitProviderBaru.
    const src = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx') + baca('lib/useSubmitProviderBaru.ts');
    expect(src).not.toContain("'Primary Key'");
    expect(src).not.toContain("'Custom Provider'");
    expect(src).not.toContain("'Custom Engine'");
    expect(src).not.toContain('proprietary');
    // PR-I3 ronde Blacksmith #2: label bawaan kini deskriptor
    // kunci null-state, bukan t() string jadi.
    expect(src).toContain("{ kunci: 'penyedia.kunciUtama' }");
    expect(src).toContain("t('penyedia.penyediaKustom')");
    expect(src).toContain("t('penyedia.mesinKustom')");
    expect(src).toContain("t('penyedia.kompatibelOpenai')");
  });
});

describe('B-1059: tombol uji webhook berlabel "Uji"', () => {
  it('Webhooks tidak lagi merender tombol teks "Test"', () => {
    const src = baca('pages/Webhooks.tsx');
    expect(src).not.toMatch(/>\s*Test\s*<\/Button>/);
    // PR-I5: label tombol kini kunci kamus; nilai id identik 'Uji'.
    expect(src).toMatch(/>\s*\{t\('webhook\.uji'\)\}\s*<\/Button>/);
    expect(kamusId['webhook.uji']).toBe('Uji');
  });
});

describe('B-1060: 16 tombol mata membawa aria-pressed yang mengikuti keadaan', () => {
  const situs: Array<{ berkas: string; penanda: string[] }> = [
    { berkas: 'components/apikeys/APIKeyCard.tsx', penanda: ['setIsRevealed(!isRevealed)'] },
    { berkas: 'components/cli/CLIApiKeyToolbar.tsx', penanda: ['setShowGlobalKey(!showGlobalKey)'] },
    { berkas: 'components/cli/CLIToolCard.tsx', penanda: ['setShowKey(!showKey)'] },
    {
      berkas: 'components/egress/CloudProvisionDrawer.tsx',
      penanda: ['setShowCfToken(!showCfToken)', 'setShowDenoToken(!showDenoToken)'],
    },
    { berkas: 'components/egress/CreateEgressDrawer.tsx', penanda: ['setShowProxyUrl(!showProxyUrl)'] },
    { berkas: 'components/egress/EditEgressDrawer.tsx', penanda: ['setShowProxyUrl(!showProxyUrl)'] },
    { berkas: 'components/providers/FormTambahKredensial.tsx', penanda: ['setShowNewKeySecret(!showNewKeySecret)'] },
    // B-1904 R7 tahap 1: tombol mata pindah ke TabAutentikasiProvider.tsx.
    { berkas: 'components/providers/TabAutentikasiProvider.tsx', penanda: ['setShowApiKey(!showApiKey)'] },
    {
      berkas: 'pages/ChangePassword.tsx',
      penanda: [
        'setShowCurrentPassword(!showCurrentPassword)',
        'setShowNewPassword(!showNewPassword)',
        'setShowConfirmPassword(!showConfirmPassword)',
      ],
    },
    { berkas: 'pages/Login.tsx', penanda: ['setShowPassword(!showPassword)'] },
    // B-1904 R7 tahap 2: tombol mata drawer form pindah berkas.
    { berkas: 'components/webhooks/DrawerFormWebhook.tsx', penanda: ['setShowSecret(!showSecret)'] },
    // B-1904 R7 Users tahap 2-3: tombol mata Buat+Kelola pindah
    // ke anak; kedua situs tetap terkunci, masing-masing di berkasnya.
    { berkas: 'components/users/DrawerBuatPengguna.tsx', penanda: ['setShowNewUserPassword(!showNewUserPassword)'] },
    { berkas: 'components/users/DrawerDetailPengguna.tsx', penanda: ['setShowResetPassword(!showResetPassword)'] },
  ];

  for (const { berkas, penanda } of situs) {
    it(`${berkas}: setiap tombol mata membawa aria-pressed={...}`, () => {
      const src = baca(berkas);
      for (const p of penanda) {
        const blok = blokTombol(src, p);
        expect(blok.length, `${berkas} :: ${p}`).toBeGreaterThan(0);
        for (const b of blok) expect(b, `${berkas} :: ${p}`).toContain('aria-pressed={');
      }
    });
  }
});

describe('B-1061: hamburger Header mengumumkan drawer navigasi', () => {
  it('tombol hamburger membawa aria-expanded dan aria-controls ke drawer', () => {
    const header = baca('components/layout/Header.tsx');
    const blok = blokTombol(header, 'onOpenMobileMenu');
    expect(blok.length).toBeGreaterThan(0);
    expect(blok[0]).toContain('aria-expanded={');
    expect(blok[0]).toContain('aria-controls="drawer-navigasi-mobile"');
  });

  it('Sidebar memberi id drawer-navigasi-mobile pada <aside>', () => {
    expect(baca('components/layout/Sidebar.tsx')).toContain('id="drawer-navigasi-mobile"');
  });
});

describe('B-1062: label LiveRequestsFeed jujur — klik menavigasi, bukan menginspeksi', () => {
  const buatRequest = (overrides: Partial<RequestLog>): RequestLog => ({
    id: 'req-1',
    request_id: 'req-1',
    model_id: 'gpt-5',
    requested_model: 'gpt-5',
    status_code: 200,
    duration_ms: 120,
    prompt_tokens: 10,
    completion_tokens: 5,
    total_tokens: 15,
    cost_usd: '0.001',
    client_ip: '127.0.0.1',
    is_stream: false,
    created_at: new Date().toISOString(),
    ...overrides,
  });

  it('aria-label dan title baris menyatakan navigasi ke halaman Permintaan', () => {
    render(<LiveRequestsFeed recentRequests={[buatRequest({})]} onNavigate={vi.fn()} />);
    const baris = screen.getByRole('button', { name: /Buka permintaan gpt-5, status \d+, durasi .*di halaman Permintaan/ });
    expect(baris).toHaveAttribute('title', 'Buka halaman Permintaan');
    expect(screen.queryByRole('button', { name: /Inspeksi permintaan/ })).toBeNull();
  });

  it('klik baris tetap menavigasi ke /requests', () => {
    const onNavigate = vi.fn();
    render(<LiveRequestsFeed recentRequests={[buatRequest({})]} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('button', { name: /Buka permintaan gpt-5, status \d+, durasi .*di halaman Permintaan/ }));
    expect(onNavigate).toHaveBeenCalledWith('/requests');
  });
});

describe('B-1065: klik nama penyedia di RuleProvidersDrawer mengalihkan checkbox', () => {
  const buatProvider = (id: string, display_name: string): Provider => ({
    id,
    name: display_name.toLowerCase(),
    display_name,
    kind: 'openai',
    base_url: 'https://api.example.com/v1',
    enabled: true,
    priority: 0,
    weight: 1,
    timeout_ms: 1000,
    max_retries: 0,
    consecutive_failures: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const RULE: RoutingRule = {
    id: 'rule-1',
    name: 'Aturan Uji',
    priority: 1,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 3,
    backoff_ms: 0,
    failure_threshold: 3,
    open_duration_ms: 0,
    half_open_probes: 1,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    providers: [],
  };

  it('klik pada teks nama penyedia mencentang dan membatalkan checkbox-nya', () => {
    render(
      <ToastProvider>
        <RuleProvidersDrawer
          isOpen
          onClose={vi.fn()}
          rule={RULE}
          models={[]}
          providers={[buatProvider('prov-1', 'OpenAI'), buatProvider('prov-2', 'Anthropic')]}
          onReconcile={vi.fn()}
        />
      </ToastProvider>,
    );
    const kotak = screen.getByRole('checkbox', { name: 'Pilih penyedia Anthropic' });
    expect(kotak).not.toBeChecked();
    fireEvent.click(screen.getByText('Anthropic'));
    expect(kotak).toBeChecked();
    fireEvent.click(screen.getByText('Anthropic'));
    expect(kotak).not.toBeChecked();
  });
});
