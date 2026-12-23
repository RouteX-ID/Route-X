import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateBudgetDrawer } from './components/budgets/CreateBudgetDrawer';
import { SettingsTab } from './components/providers/SettingsTab';
import type { SettingsTabProps } from './components/providers/SettingsTab';
import { PricingDrawer } from './components/providers/PricingDrawer';
import { AddModelModal } from './components/providers/AddModelModal';
import { CreateProviderModal } from './components/providers/CreateProviderModal';
import { CredentialsTab } from './components/providers/CredentialsTab';
import { CreateEgressDrawer } from './components/egress/CreateEgressDrawer';
import { CloudProvisionDrawer } from './components/egress/CloudProvisionDrawer';
import { ComboBuilder } from './components/routing/ComboBuilder';
import { RuleProvidersDrawer } from './components/routing/RuleProvidersDrawer';
import { EditRuleDrawer } from './components/routing/EditRuleDrawer';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import type { Model, Provider, ProviderModel, RoutingRule } from './types';
import type { ComboPipeline } from './lib/rulePipeline';

// Putaran Bersih UI/UX #19 — Lane 3 (Formulir inti), spec pengunci MR-3.
// Ditulis DULU di atas basis 21064052 dan dibuktikan MERAH di sana:
// - B-1042: nama anggaran kosong lolos ke onSubmit tanpa galat inline.
// - B-1043: SettingsTab provider mengirim base_url kosong via PUT,
//   tanpa validasi klien dan tanpa galat inline.
// - B-1044: penjaga kirim-ganda LAPIS 1 hilang — dua submit saat
//   panggilan pertama masih berjalan menggandakan panggilan API.
// - B-1048: ComboBuilder mengkoersi attempts kosong menjadi 1 diam-diam.
// Pola probe = pola sensus Lane 3: submit ganda menghitung panggilan
// API/mock; submit kosong tidak memanggil API + galat tampil terasosiasi.

const mockToast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast })) };
});

const mockSetPrice = vi.fn();
const mockPricingHistory = vi.fn(async () => ({ items: [] }));
const mockPricingReference = vi.fn(async () => ({ available: false }));
const mockEgressCreate = vi.fn();
const mockProvisionCf = vi.fn();
const mockProvisionDeno = vi.fn();
const mockRoutingSetProviders = vi.fn();
const mockRoutingUpdate = vi.fn();
const mockRoutingCreate = vi.fn();

vi.mock('./api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    models: {
      pricingHistory: (...a: unknown[]) => mockPricingHistory(...(a as [])),
      pricingReference: (...a: unknown[]) => mockPricingReference(...(a as [])),
      setPrice: (...a: unknown[]) => mockSetPrice(...(a as [])),
    },
    egress: {
      create: (...a: unknown[]) => mockEgressCreate(...(a as [])),
      provisionCloudflare: (...a: unknown[]) => mockProvisionCf(...(a as [])),
      provisionDeno: (...a: unknown[]) => mockProvisionDeno(...(a as [])),
    },
    routing: {
      setProviders: (...a: unknown[]) => mockRoutingSetProviders(...(a as [])),
      update: (...a: unknown[]) => mockRoutingUpdate(...(a as [])),
      create: (...a: unknown[]) => mockRoutingCreate(...(a as [])),
    },
  },
  ApiError: class extends Error {},
}));

function tangguh<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'provider-uji',
  display_name: 'Provider Uji',
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 5000,
  max_retries: 3,
  consecutive_failures: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
} as Provider;

beforeEach(() => {
  vi.clearAllMocks();
  mockPricingHistory.mockResolvedValue({ items: [] } as never);
  mockPricingReference.mockResolvedValue({ available: false } as never);
});

// ---------------------------------------------------------------- B-1042
describe('B-1042 — CreateBudgetDrawer: nama anggaran wajib divalidasi klien', () => {
  it('submit nama kosong: onSubmit TIDAK terpanggil, galat inline terasosiasi ke field nama', async () => {
    const onSubmit = vi.fn(async () => null);
    render(
      <CreateBudgetDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} apiKeys={[]} models={[]} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    const galat = await screen.findByText('Nama anggaran wajib diisi.');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(galat.getAttribute('role')).toBe('alert');
    const input = document.getElementById('budget-nama') as HTMLInputElement;
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', galat.id);
  });

  it('nama hanya spasi juga ditolak di klien', async () => {
    const onSubmit = vi.fn(async () => null);
    render(
      <CreateBudgetDrawer isOpen onClose={vi.fn()} onSubmit={onSubmit} apiKeys={[]} models={[]} />,
    );
    fireEvent.change(document.getElementById('budget-nama') as HTMLInputElement, {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await screen.findByText('Nama anggaran wajib diisi.');
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- B-1043
const propsSettingsTab = (update: unknown): SettingsTabProps =>
  ({
    selectedProvider: PROVIDER,
    isManualProvider: true,
    egressPools: [],
    poolsTerkunci: false,
    handleSelectProxyPreset: vi.fn(async () => {}),
    handleDeleteProvider: vi.fn(async () => {}),
    loadData: vi.fn(async () => {}),
    handleOpenDrawer: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    api: { providers: { update } },
  }) as unknown as SettingsTabProps;

describe('B-1043 — SettingsTab provider: validasi klien + galat inline', () => {
  it('base URL kosong: update TIDAK terpanggil, galat inline role=alert terasosiasi', async () => {
    const update = vi.fn(async () => ({}));
    const { container } = render(<SettingsTab {...propsSettingsTab(update)} />);
    fireEvent.change(document.getElementById('provider-settings-base-url')!, {
      target: { value: '' },
    });
    fireEvent.submit(container.querySelector('form')!);
    const galat = await screen.findByText('URL Dasar endpoint wajib diisi.');
    expect(update).not.toHaveBeenCalled();
    expect(galat.getAttribute('role')).toBe('alert');
    const input = document.getElementById('provider-settings-base-url')!;
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', galat.id);
  });

  it('nama tampilan kosong: update TIDAK terpanggil, galat inline terasosiasi', async () => {
    const update = vi.fn(async () => ({}));
    const { container } = render(<SettingsTab {...propsSettingsTab(update)} />);
    fireEvent.change(document.getElementById('provider-settings-display-name')!, {
      target: { value: '' },
    });
    fireEvent.submit(container.querySelector('form')!);
    const galat = await screen.findByText('Nama tampilan penyedia wajib diisi.');
    expect(update).not.toHaveBeenCalled();
    const input = document.getElementById('provider-settings-display-name')!;
    expect(input).toHaveAttribute('aria-describedby', galat.id);
  });

  it('base URL bukan URL sah: update TIDAK terpanggil, galat inline tampil', async () => {
    const update = vi.fn(async () => ({}));
    const { container } = render(<SettingsTab {...propsSettingsTab(update)} />);
    fireEvent.change(document.getElementById('provider-settings-base-url')!, {
      target: { value: 'bukan url' },
    });
    fireEvent.submit(container.querySelector('form')!);
    await screen.findByRole('alert');
    expect(update).not.toHaveBeenCalled();
  });

  it('galat server tampil inline menetap (role=alert), bukan hanya toast', async () => {
    const update = vi.fn(async () => {
      throw new Error('server menolak');
    });
    const props = propsSettingsTab(update);
    const { container } = render(<SettingsTab {...props} />);
    fireEvent.submit(container.querySelector('form')!);
    const galat = await screen.findByText(/Gagal menyimpan konfigurasi: server menolak/);
    expect(galat.closest('[role="alert"]')).not.toBeNull();
  });
});

// ---------------------------------------------------------------- B-1044
describe('B-1044 — penjaga lapis 1: submit ganda hanya memanggil API sekali', () => {
  it('SettingsTab: dua submit saat PUT berjalan = satu PUT', async () => {
    const d = tangguh<Record<string, never>>();
    const update = vi.fn(() => d.promise);
    const { container } = render(<SettingsTab {...propsSettingsTab(update)} />);
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(update).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('PricingDrawer: dua submit saat setPrice berjalan = setPrice sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockSetPrice.mockImplementation(() => d.promise);
    const mapping = {
      id: 'pm-1',
      model_id: 'model-uuid-1',
      provider_id: 'prov-1',
      upstream_model_name: 'model-uji',
      enabled: true,
      created_at: '2026-09-01T00:00:00Z',
    } as ProviderModel;
    render(
      <PricingDrawer mapping={mapping} provider={PROVIDER} onClose={vi.fn()} />,
    );
    await waitFor(() => expect(mockPricingHistory).toHaveBeenCalled());
    fireEvent.change(document.getElementById('harga-input')!, { target: { value: '2' } });
    fireEvent.change(document.getElementById('harga-output')!, { target: { value: '10' } });
    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi formulir dicari di document, bukan wadah render.
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockSetPrice).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('AddModelModal: dua submit saat addModel berjalan = addModel sekali', async () => {
    const d = tangguh<Record<string, never>>();
    const addModel = vi.fn(() => d.promise);
    render(
      <AddModelModal
        isOpen
        onClose={vi.fn()}
        selectedProvider={PROVIDER}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn() }}
        api={{ providers: { addModel } } as never}
      />,
    );
    fireEvent.change(document.getElementById('add-model-id')!, {
      target: { value: 'model-baru' },
    });
    const form = document.getElementById('add-model-manual-form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(addModel).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('CreateEgressDrawer: dua submit saat create berjalan = create sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockEgressCreate.mockImplementation(() => d.promise);
    render(<CreateEgressDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
    fireEvent.change(document.getElementById('create-egress-name')!, {
      target: { value: 'pool-uji' },
    });
    fireEvent.change(document.getElementById('create-egress-proxy-url')!, {
      target: { value: 'socks5://127.0.0.1:1080' },
    });
    const form = document.getElementById('create-egress-form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockEgressCreate).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('CloudProvisionDrawer (Cloudflare): dua submit = provision sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockProvisionCf.mockImplementation(() => d.promise);
    render(
      <CloudProvisionDrawer isOpen onClose={vi.fn()} onSuccess={vi.fn()} />,
    );
    fireEvent.change(document.getElementById('cf-account-id')!, {
      target: { value: 'acc-123' },
    });
    fireEvent.change(document.getElementById('cf-api-token')!, {
      target: { value: 'token-uji' },
    });
    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi formulir dicari di document, bukan wadah render.
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockProvisionCf).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('CredentialsTab: dua submit saat create kredensial berjalan = create sekali', async () => {
    const d = tangguh<Record<string, never>>();
    const create = vi.fn(() => d.promise);
    const { container } = render(
      <CredentialsTab
        selectedProvider={PROVIDER}
        credentials={[]}
        oauthSessions={[]}
        egressPools={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={
          {
            credentials: { create },
            providers: { oauthExchange: vi.fn(async () => ({})) },
          } as never
        }
        copyWithFeedback={vi.fn(async () => {})}
      />,
    );
    // B-1727: tombol header tersembunyi saat daftar kosong — buka lewat CTA keadaan kosong.
    fireEvent.click(screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }));
    fireEvent.change(document.getElementById('cred-secret')!, {
      target: { value: 'sk-uji-rahasia' },
    });
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(create).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('CreateProviderModal: dua submit saat create provider berjalan = create sekali', async () => {
    const d = tangguh<Provider>();
    const create = vi.fn(() => d.promise);
    const { container } = render(
      <CreateProviderModal
        isOpen
        onClose={vi.fn()}
        selectedPreset={null}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={{ success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }}
        api={
          {
            providers: { create, syncModels: vi.fn(async () => ({ count: 0 })) },
            credentials: { create: vi.fn(async () => ({})) },
          } as never
        }
      />,
    );
    fireEvent.change(document.getElementById('provider-unique-id')!, {
      target: { value: 'penyedia-baru' },
    });
    fireEvent.change(document.getElementById('provider-display-name')!, {
      target: { value: 'Penyedia Baru' },
    });
    const form = document.getElementById('create-provider-form')!;
    expect(form).not.toBeNull();
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(create).toHaveBeenCalledTimes(1);
    d.resolve(PROVIDER);
    expect(container).toBeTruthy();
  });

  it('RuleProvidersDrawer: dua submit saat setProviders berjalan = sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockRoutingSetProviders.mockImplementation(() => d.promise);
    const prov = (id: string, dn: string): Provider =>
      ({
        id,
        name: dn.toLowerCase(),
        display_name: dn,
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
      }) as Provider;
    const models = [
      {
        id: 'model-1',
        model_id: 'gpt-uji',
        providers: [{ provider_id: 'prov-1', upstream_model_name: 'gpt-uji-upstream' }],
      },
    ] as unknown as Model[];
    const rule = {
      id: 'rule-1',
      name: 'Aturan Uji',
      priority: 1,
      match_model_id: 'model-1',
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
      providers: [{ provider_id: 'prov-1', position: 0, weight: 1 }],
    } as unknown as RoutingRule;
    render(
      <RuleProvidersDrawer
        isOpen
        onClose={vi.fn()}
        rule={rule}
        models={models}
        providers={[prov('prov-1', 'OpenAI'), prov('prov-2', 'Anthropic')]}
        onReconcile={vi.fn()}
      />,
    );
    // W-01 (Polesan #9): Drawer dirender lewat portal ke document.body,
    // jadi formulir dicari di document, bukan wadah render.
    const form = document.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockRoutingSetProviders).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('EditRuleDrawer: dua submit saat update berjalan = update sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockRoutingUpdate.mockImplementation(() => d.promise);
    const model = {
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
    const rule = {
      id: 'r-1',
      name: 'aturan-uji',
      description: '[model_only] aturan uji',
      priority: 100,
      match_model_id: 'm-1',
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
      providers: [{ provider_id: 'prov-a', position: 0, weight: 1 }],
    } as unknown as RoutingRule;
    render(
      <EditRuleDrawer
        isOpen
        onClose={vi.fn()}
        rule={rule}
        models={[model]}
        providers={[PROVIDER]}
        onReconcile={vi.fn()}
      />,
    );
    const form = document.getElementById('edit-routing-rule-form')!;
    await waitFor(() => expect(form).not.toBeNull());
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockRoutingUpdate).toHaveBeenCalledTimes(1);
    d.resolve({});
  });

  it('CreateRuleDrawer: dua submit saat create berjalan = create sekali', async () => {
    const d = tangguh<Record<string, never>>();
    mockRoutingCreate.mockImplementation(() => d.promise);
    const model = {
      id: 'm-1',
      model_id: 'gpt-uji',
      display_name: 'GPT Uji',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
      providers: [],
    } as unknown as Model;
    render(
      <CreateRuleDrawer
        isOpen
        onClose={vi.fn()}
        models={[model]}
        providers={[]}
        onReconcile={vi.fn()}
      />,
    );
    // Pilih model target lewat Select primitif.
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT Uji/ }));
    const form = document.getElementById('create-routing-rule-form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mockRoutingCreate).toHaveBeenCalledTimes(1);
    d.resolve({});
  });
});

// ---------------------------------------------------------------- B-1048
describe('B-1048 — ComboBuilder: attempts kosong adalah keadaan terlihat, bukan koersi', () => {
  const MODELS = [
    {
      id: 'uuid-gpt-5',
      model_id: 'gpt-5',
      display_name: 'GPT-5',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
    },
  ] as unknown as Model[];

  it('mengosongkan attempts: onChange TIDAK dipanggil (tidak ada koersi ke 1), galat tampil, teks tetap kosong', () => {
    const onChange = vi.fn();
    const value: ComboPipeline = { strategy: 'priority', attempts: 5, models: ['gpt-5'] };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    const input = screen.getByLabelText(/Anggaran Percobaan/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe('');
    expect(screen.getByText('Kolom angka tidak boleh kosong.')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('attempts sah tetap diteruskan ke induk', () => {
    const onChange = vi.fn();
    const value: ComboPipeline = { strategy: 'priority', attempts: 5, models: ['gpt-5'] };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    fireEvent.change(screen.getByLabelText(/Anggaran Percobaan/), { target: { value: '7' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ attempts: 7 }));
  });

  it('attempts di luar rentang: onChange tidak dipanggil, galat rentang tampil', () => {
    const onChange = vi.fn();
    const value: ComboPipeline = { strategy: 'priority', attempts: 5, models: ['gpt-5'] };
    render(
      <ComboBuilder value={value} onChange={onChange} alias="" onAliasChange={() => {}} models={MODELS} />,
    );
    fireEvent.change(screen.getByLabelText(/Anggaran Percobaan/), { target: { value: '99' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(/Nilai maksimal 20/)).toBeInTheDocument();
  });
});
