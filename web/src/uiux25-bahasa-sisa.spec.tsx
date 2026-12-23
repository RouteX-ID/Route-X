import { kamusId } from './lib/bahasa/kamus-id';
import { kamusEn } from './lib/bahasa/kamus-en';
import { aturBahasaAktif } from './lib/bahasa/inti';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CreateEgressDrawer } from './components/egress/CreateEgressDrawer';
import { EditEgressDrawer } from './components/egress/EditEgressDrawer';
import { CredentialsTab } from './components/providers/CredentialsTab';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import { RateLimitCard } from './components/budgets/RateLimitCard';
import { CreateRateLimitDrawer } from './components/budgets/CreateRateLimitDrawer';
import { CircuitBreakersPanel } from './components/health/CircuitBreakersPanel';
import { PricingDrawer } from './components/providers/PricingDrawer';
import type { api as ApiClient } from './api/client';
import type {
  APIKey,
  EgressPool,
  Model,
  OAuthSession,
  Price,
  Provider,
  ProviderModel,
  RateLimit,
  ReferencePrice,
  RequestLog,
} from './types';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #25 — MR-4 Bahasa sisa (B-1215, B-1217..B-1221).
// Spec pengunci ditulis MERAH-DULU di atas basis bf5f7892 (main).
// Setiap butir punya ASERSI NEGATIF EKSPLISIT atas ketiadaan string lama
// (pelajaran C-01..C-03) plus asersi kehadiran string baru, di sumber
// DAN — bila teksnya tampil langsung — di render komponen asli.
//
// KEPUTUSAN B-1221: parenthetical jenis provider di subtitel
// PricingDrawer DIHAPUS, bukan diganti label terjemahan. Tidak ada
// pemetaan kind→label kanonis yang bisa dipakai ulang di web/src:
// label 'OpenAI' / 'Kompatibel OpenAI' / 'Mesin Kustom' hanya hidup
// sebagai opsi inline di FieldRegistrasiProvider.tsx:211-215, dan
// mengekstrak pemetaan bersama akan menyentuh berkas di luar cakupan
// MR ini; menduplikasi pemetaan itu secara lokal di PricingDrawer
// justru menciptakan dua sumber kebenaran yang bisa menyimpang diam-diam.
// Subtitel baru: `Pemetaan ke ${nama}. Harga dalam USD per 1M token.`

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('./test/mock-bersama');
  return { FocusTrap: Passthrough, default: Passthrough };
});

const mockToastSuccess = vi.fn();
vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess })) };
});

const mockHistory = vi.fn();
const mockReference = vi.fn();
const mockSetPrice = vi.fn();
const mockEgressCreate = vi.fn();
const mockEgressUpdate = vi.fn();
vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      egress: {
        create: (...args: unknown[]) => mockEgressCreate(...args),
        update: (...args: unknown[]) => mockEgressUpdate(...args),
      },
      models: {
        pricingHistory: (...args: unknown[]) => mockHistory(...args),
        pricingReference: (...args: unknown[]) => mockReference(...args),
        setPrice: (...args: unknown[]) => mockSetPrice(...args),
      },
    },
  };
});

afterEach(() => {
  // Uji label protokol bahasa Inggris (B-1762) tidak boleh bocor ke
  // uji lain: bahasa aktif singleton dikembalikan ke Indonesia.
  act(() => aturBahasaAktif('id'));
  localStorage.removeItem('routex_bahasa');
});

beforeEach(() => {
  vi.clearAllMocks();
  mockHistory.mockResolvedValue({ items: [] });
  mockReference.mockResolvedValue({ available: false } as ReferencePrice);
  mockSetPrice.mockResolvedValue({} as Price);
});

// ---------------------------------------------------------------- B-1215
describe('B-1215: deskripsi opsi protokol egress berbahasa Indonesia', () => {
  it('CreateEgressDrawer: tidak ada lagi deskripsi Inggris; deskripsi baru tampil', () => {
    const src = baca('components/egress/CreateEgressDrawer.tsx');
    expect(src).not.toContain('raw socket');
    expect(src).not.toContain('stealth transport');
    expect(src).not.toContain('http proxy forwarder');
    expect(src).toContain('egress.socks5Deskripsi'); expect(kamusId['egress.socks5Deskripsi']).toContain('Protokol soket mentah tcp/udp dengan transpor siluman');
    expect(src).toContain('egress.httpDeskripsi'); expect(kamusId['egress.httpDeskripsi']).toContain('Penerus proksi http standar');
    // Label opsi (B-1762): nama protokol dipertahankan, kata
    // "Proxy"/"Proksi" mengikuti bahasa aktif lewat kunci kamus —
    // bukan literal; hasil render id/en dikunci uji render di bawah.
    expect(src).toContain("t('egress.labelProtokol', { protokol: 'SOCKS5' })");
    expect(src).toContain("t('egress.labelProtokol', { protokol: 'HTTP' })");
    expect(src).toContain("t('egress.labelProtokol', { protokol: 'HTTPS' })");
    expect(src).not.toContain("'SOCKS5 Proksi'");
    expect(src).not.toContain("'HTTP Proksi'");
    expect(src).not.toContain("'HTTPS Proksi'");
    expect(kamusId['egress.labelProtokol']).toBe('{protokol} Proksi');
    expect(kamusEn['egress.labelProtokol']).toBe('{protokol} Proxy');
  });

  it('EditEgressDrawer: tidak ada lagi deskripsi Inggris; deskripsi baru tampil', () => {
    const src = baca('components/egress/EditEgressDrawer.tsx');
    expect(src).not.toContain('raw socket');
    expect(src).not.toContain('stealth transport');
    expect(src).not.toContain('http proxy forwarder');
    expect(src).toContain('egress.socks5Deskripsi'); expect(kamusId['egress.socks5Deskripsi']).toContain('Protokol soket mentah tcp/udp dengan transpor siluman');
    expect(src).toContain('egress.httpDeskripsi'); expect(kamusId['egress.httpDeskripsi']).toContain('Penerus proksi http standar');
    // Label opsi mengikuti bahasa aktif (B-1762) — sama seperti
    // drawer buat; hasil render id/en dikunci uji render di bawah.
    expect(src).toContain("t('egress.labelProtokol', { protokol: 'SOCKS5' })");
    expect(src).toContain("t('egress.labelProtokol', { protokol: 'HTTP' })");
    expect(src).toContain("t('egress.labelProtokol', { protokol: 'HTTPS' })");
    expect(src).not.toContain("'SOCKS5 Proksi'");
    expect(src).not.toContain("'HTTP Proksi'");
    expect(src).not.toContain("'HTTPS Proksi'");
  });

  it('CreateEgressDrawer merender deskripsi baru saat pemilih protokol dibuka', () => {
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    // Nama aksesibel pemicu Select adalah labelnya ("Protokol Proksi"),
    // bukan nilai terpilih — label terasosiasi via htmlFor.
    fireEvent.click(screen.getByRole('button', { name: 'Protokol Proksi' }));
    // Ketiga label opsi berbahasa Indonesia (B-1762).
    expect(screen.getByRole('option', { name: /SOCKS5 Proksi/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTP Proksi/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTPS Proksi/ })).toBeInTheDocument();
    expect(
      screen.getByText('Protokol soket mentah tcp/udp dengan transpor siluman'),
    ).toBeInTheDocument();
    expect(screen.getByText('Penerus proksi http standar')).toBeInTheDocument();
    expect(screen.queryByText(/raw socket/)).not.toBeInTheDocument();
    expect(screen.queryByText(/stealth transport/)).not.toBeInTheDocument();
    expect(screen.queryByText(/http proxy forwarder/)).not.toBeInTheDocument();
  });

  it('EditEgressDrawer merender deskripsi baru saat pemilih protokol dibuka', () => {
    const pool = {
      id: 'pool-1',
      name: 'Pool Uji',
      description: '',
      kind: 'socks5',
      enabled: true,
      weight: 100,
      region: 'auto',
      created_at: '2026-01-01T00:00:00Z',
    } as unknown as EgressPool;
    render(<EditEgressDrawer pool={pool} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Protokol Proksi' }));
    // Ketiga label opsi berbahasa Indonesia (B-1762).
    expect(screen.getByRole('option', { name: /SOCKS5 Proksi/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTP Proksi/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTPS Proksi/ })).toBeInTheDocument();
    expect(
      screen.getByText('Protokol soket mentah tcp/udp dengan transpor siluman'),
    ).toBeInTheDocument();
    expect(screen.getByText('Penerus proksi http standar')).toBeInTheDocument();
  });

  it('CreateEgressDrawer bahasa Inggris: ketiga label opsi "Proxy", bukan "Proksi" (B-1762)', () => {
    act(() => aturBahasaAktif('en'));
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Proxy Protocol' }));
    expect(screen.getByRole('option', { name: /SOCKS5 Proxy/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTP Proxy/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTPS Proxy/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Proksi/ })).not.toBeInTheDocument();
  });

  it('EditEgressDrawer bahasa Inggris: ketiga label opsi "Proxy", bukan "Proksi" (B-1762)', () => {
    const pool = {
      id: 'pool-1',
      name: 'Pool Uji',
      description: '',
      kind: 'socks5',
      enabled: true,
      weight: 100,
      region: 'auto',
      created_at: '2026-01-01T00:00:00Z',
    } as unknown as EgressPool;
    act(() => aturBahasaAktif('en'));
    render(<EditEgressDrawer pool={pool} isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Proxy Protocol' }));
    expect(screen.getByRole('option', { name: /SOCKS5 Proxy/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTP Proxy/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /HTTPS Proxy/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Proksi/ })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- B-1217
const PROVIDER_ANTIGRAVITY = {
  id: 'prov-ag',
  name: 'antigravity',
  display_name: 'Antigravity',
  kind: 'google',
  base_url: 'https://daily-cloudcode-pa.googleapis.com',
  enabled: true,
  credential_strategy: 'round_robin',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const SESI_OAUTH = {
  id: 'sesi-1',
  provider_id: 'prov-ag',
  credential_id: 'cred-1',
  account_email: 'akun@example.com',
  client_id: 'client-uji',
  redirect_uri: 'https://example.com/callback',
  scopes: [],
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as OAuthSession;

const apiStub = {
  credentials: { setEgressPool: vi.fn(async () => ({})) },
  providers: {
    setCredentialStrategy: vi.fn(async () => ({})),
    refreshOAuth: vi.fn(async () => ({})),
    oauthSessionQuota: vi.fn(async () => ({})),
    toggleOAuthSession: vi.fn(async () => ({})),
    deleteOAuthSession: vi.fn(async () => ({})),
  },
} as unknown as typeof ApiClient;

describe('B-1217: banner dan toast OAuth berbahasa Indonesia', () => {
  it('sumber: judul banner dan toast lama hilang, yang baru tampil', () => {
    // B-1904 R7 tahap 1: banner di anak, toast di induk — gabungan.
    const src = baca('components/providers/CredentialsTab.tsx') + baca('components/providers/FormTambahKredensial.tsx') + baca('components/providers/KartuSesiOAuth.tsx') + baca('components/providers/PoolKredensialStandar.tsx');
    expect(src).not.toContain('OAuth Token Exchange Engine');
    expect(src).not.toContain('OAuth engine!');
    expect(src).toContain("t('penyedia.mesinPertukaranToken')");
    expect(src).toContain("t('penyedia.tokenDiperbaruiPesan')");
  });

  it('banner Antigravity merender judul baru sesudah "Hubungkan Akun Google" diklik', () => {
    render(
      <CredentialsTab
        selectedProvider={PROVIDER_ANTIGRAVITY}
        credentials={[]}
        oauthSessions={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    // B-1727: tombol header tersembunyi saat daftar kosong — buka lewat CTA keadaan kosong.
    fireEvent.click(screen.getByRole('button', { name: 'Hubungkan Akun Google Pertama' }));
    expect(screen.getByText('Mesin Pertukaran Token OAuth')).toBeInTheDocument();
    expect(screen.queryByText('OAuth Token Exchange Engine')).not.toBeInTheDocument();
  });

  it('segarkan sesi OAuth mengirim toast baru, bukan toast "OAuth engine!"', async () => {
    const toastSukses = vi.fn();
    render(
      <CredentialsTab
        selectedProvider={PROVIDER_ANTIGRAVITY}
        credentials={[]}
        oauthSessions={[SESI_OAUTH]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: toastSukses, error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Segarkan token akses OAuth sekarang' }),
    );
    await waitFor(() =>
      expect(toastSukses).toHaveBeenCalledWith(
        'Token akun berhasil diperbarui oleh mesin OAuth!',
        'Token Diperbarui',
      ),
    );
  });
});

// ---------------------------------------------------------------- B-1218
const MOCK_REQUEST: RequestLog = {
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: '2026-09-25T10:00:00Z',
} as unknown as RequestLog;

describe('B-1218: label perintah cURL berbahasa Indonesia', () => {
  it('sumber: label lama hilang, label baru tampil', () => {
    const src = baca('components/requests/RequestInspectorModal.tsx');
    expect(src).not.toContain('Executable Command cURL:');
    expect(src).toContain('permintaan.perintahCurl'); expect(kamusId['permintaan.perintahCurl']).toContain('Perintah cURL:');
  });

  it('tab cURL merender "Perintah cURL:"', () => {
    render(
      <RequestInspectorModal
        isOpen
        onClose={() => {}}
        request={MOCK_REQUEST}
        events={[]}
        payload={null}
        eventsGagal={false}
        error={null}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Cuplikan cURL/ }));
    expect(screen.getByText('Perintah cURL:')).toBeInTheDocument();
    expect(screen.queryByText('Executable Command cURL:')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- B-1219
const LIMIT_UJI: RateLimit = {
  id: 'limit-1',
  scope: 'global',
  scope_id: '',
  requests_per_minute: 100,
  tokens_per_minute: 50000,
  requests_per_second: 10,
  enabled: true,
  created_at: '2026-01-01T00:00:00Z',
} as unknown as RateLimit;

const KUNCI_UJI = [
  {
    id: 'key-uji-1',
    name: 'Kunci Uji',
    masked_key: 'sk-****9999',
    scopes: [],
    allowed_models: [],
    allowed_providers: [],
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as APIKey[];

describe('B-1219: "Guard" menjadi "Pelindung" pada batas laju', () => {
  it('sumber RateLimitCard: "Token Guard" hilang, "Pelindung Token" tampil', () => {
    const src = baca('components/budgets/RateLimitCard.tsx');
    expect(src).not.toContain('Token Guard');
    // PR-I5: label kini kunci kamus; nilai id identik literal lama.
    expect(src).toContain("t('anggaran.pelindungTokenAktif')");
    expect(kamusId['anggaran.pelindungTokenAktif']).toBe('Pelindung Token Aktif');
    expect(src).toContain("t('anggaran.pelindungTokenNonaktif')");
    expect(kamusId['anggaran.pelindungTokenNonaktif']).toBe('Pelindung Token Nonaktif');
  });

  it('sumber CreateRateLimitDrawer: "Spike Guard" hilang, "Pelindung Lonjakan" tampil', () => {
    const src = baca('components/budgets/CreateRateLimitDrawer.tsx');
    expect(src).not.toContain('Spike Guard');
    expect(src).toContain("t('anggaran.pelindungLonjakan')");
    expect(kamusId['anggaran.pelindungLonjakan']).toBe('Pelindung Lonjakan');
  });

  it('RateLimitCard merender "Pelindung Token Aktif" saat aturan aktif', () => {
    render(
      <RateLimitCard
        limit={LIMIT_UJI}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('Pelindung Token Aktif')).toBeInTheDocument();
    expect(screen.queryByText(/Token Guard/)).not.toBeInTheDocument();
  });

  it('RateLimitCard merender "Pelindung Token Nonaktif" saat aturan nonaktif', () => {
    render(
      <RateLimitCard
        limit={{ ...LIMIT_UJI, enabled: false }}
        scopeDisplay={{ label: 'Global', isRaw: false }}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText('Pelindung Token Nonaktif')).toBeInTheDocument();
  });

  it('CreateRateLimitDrawer merender preset "Pelindung Lonjakan"', () => {
    render(
      <CreateRateLimitDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
      />,
    );
    expect(screen.getByText('Pelindung Lonjakan')).toBeInTheDocument();
    expect(screen.queryByText('Spike Guard')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- B-1220
const PROVIDER_CB: Provider = {
  id: 'prov-1',
  name: 'openai-main',
  display_name: 'OpenAI Main',
  kind: 'openai',
  base_url: 'https://api.openai.com/v1',
  enabled: true,
  priority: 1,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 3,
  consecutive_failures: 0,
  last_health_status: 'healthy',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as unknown as Provider;

const MODEL_CB: Model = {
  id: 'model-uuid-1',
  model_id: 'gpt-5',
  display_name: 'GPT-5',
  capabilities: [],
  enabled: true,
} as unknown as Model;

describe('B-1220: judul, aria-label, dan keadaan sehat pemutus sirkuit', () => {
  it('sumber: parenthetical Inggris dan "(Closed)" hilang; yang baru tampil', () => {
    const src = baca('components/health/CircuitBreakersPanel.tsx');
    expect(src).not.toContain('(Circuit Breakers)');
    expect(src).not.toContain('aria-label="Segarkan status circuit breakers"');
    expect(src).not.toContain('Seluruh Sirkuit Provider Normal (Closed)');
    expect(src).toContain('perutean.pemutusSirkuit'); expect(kamusId['perutean.pemutusSirkuit']).toContain('Pemutus Sirkuit');
    expect(src).toContain('perutean.segarkanSirkuitAria'); expect(kamusId['perutean.segarkanSirkuitAria']).toContain('Segarkan status pemutus sirkuit');
    expect(src).toContain('perutean.seluruhSirkuitNormal'); expect(kamusId['perutean.seluruhSirkuitNormal']).toContain('Seluruh Sirkuit Penyedia Normal (Tertutup)');
    // Pengenal kode circuitBreakers BOLEH tetap — di berkas ini pengenal
    // yang dipakai memang `breakers`/`loadBreakers`/`CircuitBreakerStatus`
    // (tidak ada `circuitBreakers` camelCase); asersi negatif di atas
    // hanya mengunci string tampil persis, bukan pengenal kode.
    expect(src).toContain('loadBreakers');
  });

  it('panel sehat merender judul, aria-label, dan keadaan sehat baru', () => {
    render(
      <CircuitBreakersPanel
        breakers={[]}
        providers={[PROVIDER_CB]}
        rules={[]}
        models={[MODEL_CB]}
        isBreakersLoading={false}
        breakersError={null}
        loadBreakers={vi.fn(async () => undefined)}
        handleResetBreaker={vi.fn(async () => undefined)}
      />,
    );
    expect(screen.getByText('Pemutus Sirkuit')).toBeInTheDocument();
    expect(screen.queryByText(/\(Circuit Breakers\)/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Segarkan status pemutus sirkuit' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Seluruh Sirkuit Penyedia Normal (Tertutup)'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\(Closed\)/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- B-1221
const MAPPING_UJI: ProviderModel = {
  id: 'pm-1',
  model_id: 'model-uuid-1',
  provider_id: 'prov-1',
  upstream_model_name: 'llama-3-70b',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
} as unknown as ProviderModel;

const PROVIDER_KIND_MENTAH: Provider = {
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

describe('B-1221: subtitel PricingDrawer tak lagi memuat nilai enum kind mentah', () => {
  it('sumber: parenthetical (${provider.kind}) hilang; subtitel tanpa jenis tampil', () => {
    const src = baca('components/providers/PricingDrawer.tsx');
    expect(src).not.toContain('(${provider.kind})');
    expect(src).toContain(
      "t('penyedia.subjudulPemetaan'",
    );
  });

  it('subtitel drawer untuk kind openai_compatible tak memuat enum mentah', async () => {
    render(
      <PricingDrawer mapping={MAPPING_UJI} provider={PROVIDER_KIND_MENTAH} onClose={vi.fn()} />,
    );
    expect(
      await screen.findByText('Pemetaan ke Groq Utama. Harga dalam USD per 1M token.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/openai_compatible/)).not.toBeInTheDocument();
  });
});
