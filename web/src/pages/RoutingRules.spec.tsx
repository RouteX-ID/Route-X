import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RoutingRules } from './RoutingRules';
import type { Model, Provider, RoutingRule } from '../types';

// Harness: seluruh dependensi eksternal (api client + toast context) dimock agar
// test halaman ini hanya mengukur perilaku form & deteksi mode, bukan jaringan.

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
const MODEL_LLAMA = buatModel('m-llama', 'llama-3', 'Llama 3');

const PROVIDER_A: Provider = {
  id: 'prov-a',
  name: 'Provider A',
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
};

// vi.mock harus hoisting; payloadStore dipakai test untuk membaca payload yang
// dikirim ke api.routing.create/update.
const payloadStore = {
  create: null as Record<string, unknown> | null,
  update: null as Record<string, unknown> | null,
};

// confirmStore mengatur jawaban confirmModal tiruan per test (B-229):
// bawaan true (perilaku lama factory), test penolakan menyetelnya false.
const confirmStore = {
  hasil: true,
  panggilan: null as Record<string, unknown> | null,
};

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      routing: {
        list: vi.fn(async () => ({ items: [] as RoutingRule[] })),
        listAll: vi.fn(async () => ({ items: [] as RoutingRule[] })),
        create: vi.fn(async (data: Record<string, unknown>) => {
          payloadStore.create = data;
          return { id: 'r-baru' } as RoutingRule;
        }),
        update: vi.fn(async (_id: string, data: Record<string, unknown>) => {
          payloadStore.update = data;
          return { id: _id } as RoutingRule;
        }),
        delete: vi.fn(async () => undefined),
        toggle: vi.fn(async () => ({}) as RoutingRule),
        setProviders: vi.fn(async () => ({}) as RoutingRule),
      },
      models: {
        list: vi.fn(async () => ({ items: [MODEL_GPT5, MODEL_GEMINI, MODEL_LLAMA] })),
        listAll: vi.fn(async () => ({ items: [MODEL_GPT5, MODEL_GEMINI, MODEL_LLAMA] })),
        addAlias: vi.fn(async () => ({})),
      },
      providers: {
        list: vi.fn(async () => ({ items: [PROVIDER_A] })),
        listAll: vi.fn(async () => ({ items: [PROVIDER_A] })),
      },
      breakers: {
        list: vi.fn(async () => ({ items: [] })),
        reset: vi.fn(async () => undefined),
      },
    },
  };
});

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
    showToast: vi.fn(),
    confirmModal: vi.fn(async (opsi: Record<string, unknown>) => {
      confirmStore.panggilan = opsi;
      return confirmStore.hasil;
    }),
  }),
}));

// jsdom tidak punya layout, jadi focus-trap-react melempar "must have at least
// one tabbable node" saat drawer dibuka. Drawer hanya butuh children-nya terender
// untuk test ini — perilaku fokus asli divalidasi manual, bukan di sini.
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const api = (await import('../api/client')).api;

// renderHalaman memuat rules ke mock sebelum render, karena loadRules dipanggil
// sekali di useEffect. Badge mode di kartu jadi sinyal "data sudah siap".
// B-1083: badge memakai label Indonesia; alternatif MULTI-PROVIDER lama
// dicabut — itu BUKAN mode keempat, melainkan potongan deskripsi
// empty-state ("Failover multi-penyedia otomatis",
// RoutingRules.tsx:318). Sinyal daftar kosong kini judul empty-state
// itu sendiri, yang sama-sama baru tampil sesudah muatan selesai.
const renderHalaman = async (rules: RoutingRule[]) => {
  vi.mocked(api.routing.list).mockResolvedValue({ items: rules });
  vi.mocked(api.routing.listAll).mockResolvedValue({ items: rules });
  render(<RoutingRules />);
  await waitFor(() =>
    expect(
      screen.queryAllByText(/Model Saja|Failover & Kaskade Combo|Perutean Cerdas/i).length +
        screen.queryAllByText('Belum Ada Aturan Perutean Aktif').length,
    ).toBeGreaterThan(0),
  );
};

const bukaDrawerBuat = () => {
  // Saat daftar kosong, tombol "Tambah Aturan Pertama" juga cocok dengan pola ini.
  // Header selalu dirender lebih dulu, jadi indeks 0 tepat.
  fireEvent.click(screen.getAllByRole('button', { name: /Tambah Aturan/i })[0]);
};

const bukaDrawerEdit = () => {
  fireEvent.click(screen.getByRole('button', { name: /Ubah Aturan/i }));
};

const pilihModeCombo = async () => {
  await waitFor(() => screen.getByRole('button', { name: /Kaskade Combo/i }));
  fireEvent.click(screen.getByRole('button', { name: /Kaskade Combo/i }));
  await waitFor(() => expect(screen.getByTestId('combo-builder')).toBeInTheDocument());
};

const pilihModel = async (labelSelect: string, namaOpsi: string) => {
  fireEvent.click(screen.getByLabelText(labelSelect));
  await waitFor(() => screen.getByRole('option', { name: new RegExp(namaOpsi) }));
  fireEvent.click(screen.getByRole('option', { name: new RegExp(namaOpsi) }));
};

describe('RoutingRules — deteksi mode (perbaikan K2)', () => {
  beforeEach(() => {
    payloadStore.create = null;
    payloadStore.update = null;
    vi.clearAllMocks();
  });

  it('rule combo jsonb dengan max_attempts 1 tetap terbaca COMBO, bukan model_only', async () => {
    // Bug K2: max_attempts===1 dulu dipakai menentukan mode, sehingga rule combo
    // dengan anggaran 1 salah dibaca model_only dan simpan berikutnya menghapus
    // provider/weights. Sumber kebenaran sekarang adalah kolom pipeline.
    const rule: RoutingRule = {
      id: 'r-combo-1',
      name: 'murah-cerdas',
      description: 'Combo Prioritas: GPT-5 -> Gemini 2.5 Flash',
      priority: 50,
      match_model_id: MODEL_GPT5.id,
      match_capabilities: [],
      strategy: 'priority',
      max_attempts: 1,
      backoff_ms: 200,
      failure_threshold: 5,
      open_duration_ms: 30000,
      half_open_probes: 2,
      enabled: true,
      created_at: '',
      updated_at: '',
      pipeline: { strategy: 'priority', attempts: 1, models: ['gpt-5', 'gemini-2.5-flash'] },
      virtual_alias: 'murah-cerdas',
    };

    await renderHalaman([rule]);

    expect(screen.getByText('Failover & Kaskade Combo')).toBeInTheDocument();
    // Alias tampil di kartu dalam elemen <code>, terpisah dari nama aturan (h4).
    expect(screen.getByText('murah-cerdas', { selector: 'code' })).toBeInTheDocument();
    expect(screen.queryByText('Model Saja')).not.toBeInTheDocument();
  });

  it('rule produksi lama berbasis tag tetap terbaca COMBO dengan alias dari tag', async () => {
    // Aturan raute-x di produksi: alias + resep combo ada di description, kolom
    // jsonb belum terisi. Kompatibilitas ini wajib berjalan sampai dikonversi.
    const rule: RoutingRule = {
      id: 'r-raute-x',
      name: 'raute-x',
      description:
        '[combo:alias=raute-x] [combo:tier2=gemini-2.5-flash] [combo:pipeline=[{"tier":2,"model":"gemini-2.5-flash","providers":["prov-a"]}] Smart Tiered Cascade',
      priority: 60,
      match_model_id: MODEL_GPT5.id,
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
    };

    await renderHalaman([rule]);

    expect(screen.getByText('Failover & Kaskade Combo')).toBeInTheDocument();
    expect(screen.getByText('raute-x', { selector: 'code' })).toBeInTheDocument();
    // Rantai model di kartu membaca pipeline (jsonb) lalu jatuh ke tag: kedua
    // model harus tampil, bukan hanya match_model_id.
    // D09: label peran teks menggantikan jargon T1:/T2:.
    expect(screen.getByText('Utama: GPT-5')).toBeInTheDocument();
    expect(screen.getByText('Cadangan #1: Gemini 2.5 Flash')).toBeInTheDocument();
  });
});

describe('RoutingRules — form combo (create)', () => {
  beforeEach(() => {
    payloadStore.create = null;
    payloadStore.update = null;
    vi.clearAllMocks();
  });

  it('menyimpan resep ke pipeline + virtual_alias tanpa menulis tag description', async () => {
    await renderHalaman([]);
    bukaDrawerBuat();
    await pilihModeCombo();

    // Isi dua model. Slot pertama belum ada sebelum "Tambah Model" diklik karena
    // resep baru dimulai kosong (pipelineKosong).
    fireEvent.click(screen.getByLabelText('Tambah Model'));
    await pilihModel('Model urutan 1', 'GPT-5');
    fireEvent.click(screen.getByLabelText('Tambah Model'));
    await pilihModel('Model urutan 2', 'Gemini 2.5 Flash');

    // Alias.
    // Ronde 8 PR #53 (temuan UI-3 Neon ronde 4): label "Endpoint Virtual (Alias)".
    fireEvent.change(screen.getByLabelText('Endpoint Virtual (Alias)'), {
      target: { value: 'hemat-cerdas' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/i }));
    await waitFor(() => expect(payloadStore.create).not.toBeNull());

    const payload = payloadStore.create as Record<string, unknown>;
    const pipeline = payload.pipeline as { strategy: string; attempts: number; models: string[] };

    expect(pipeline.models).toEqual(['gpt-5', 'gemini-2.5-flash']);
    expect(pipeline.strategy).toBe('priority');
    expect(payload.virtual_alias).toBe('hemat-cerdas');
    expect(payload.match_model_id).toBe(MODEL_GPT5.id);
    // Anggaran dibawa dari resep, bukan (tier+1)*2 seperti rumus lama.
    expect(payload.max_attempts).toBe(pipeline.attempts);

    // Deskripsi tidak boleh membawa tag [combo:...] — jalur baru menyimpan resep
    // di kolom jsonb, bukan lagi sebagai tag.
    const deskripsi = String(payload.description ?? '');
    expect(deskripsi).not.toMatch(/\[combo:/);
    expect(deskripsi).toContain('Combo');

    // Alias didaftarkan sebagai kolom aturan, bukan panggilan terpisah ke model.
    expect(api.models.addAlias).not.toHaveBeenCalled();
  });

  it('menolak menyimpan combo tanpa model', async () => {
    await renderHalaman([]);
    bukaDrawerBuat();
    await pilihModeCombo();

    // Tidak menambah model apa pun — validasi wajib menahan submit.
    fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/i }));

    await waitFor(() => expect(payloadStore.create).toBeNull());
  });
});

describe('RoutingRules — form combo (edit, perbaikan K2)', () => {
  beforeEach(() => {
    payloadStore.create = null;
    payloadStore.update = null;
    vi.clearAllMocks();
  });

  it('menyimpan combo membersihkan ikatan provider warisan (B-184)', async () => {
    // Inti perbaikan K2: handler lama menimpa seluruh payload per mode. Payload
    // sekarang dimulai dari keadaan tersimpan, lalu hanya menimpa field yang
    // dikelola mode aktif.
    //
    // PENYESUAIAN FE-07 (issue #49): versi awal uji ini menuntut
    // provider_ids/weights aturan combo DIPERTAHANKAN. Itu bertabrakan
    // dengan kontrak backend B-184 — aturan ber-pipeline tidak boleh
    // membawa ikatan provider (mesin mengabaikannya; jalur tulis
    // menolak kombinasi itu dengan provider_tidak_berlaku_untuk_combo),
    // jadi aturan warisan yang masih terikat provider justru macet 400
    // setiap disimpan dari mode combo. Mode combo MENGELOLA field
    // ikatan provider: dengan membersihkannya. Aseri di bawah dikunci
    // ke kontrak B-184; field lain yang tidak dikelola mode combo
    // (resep, alias) tetap dipertahankan sesuai semangat K2.
    const rule: RoutingRule = {
      id: 'r-combo-edit',
      name: 'murah-cerdas',
      description: 'Combo Prioritas: GPT-5 -> Gemini 2.5 Flash',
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
      providers: [{ provider_id: 'prov-a', position: 1, weight: 7 }],
      pipeline: { strategy: 'priority', attempts: 3, models: ['gpt-5', 'gemini-2.5-flash'] },
      virtual_alias: 'murah-cerdas',
    };

    await renderHalaman([rule]);
    bukaDrawerEdit();
    await waitFor(() => expect(screen.getByTestId('combo-builder')).toBeInTheDocument());

    // Simpan langsung tanpa mengubah apa pun — cukup untuk memverifikasi bahwa
    // payload dimulai dari keadaan tersimpan.
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/i }));

    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    const payload = payloadStore.update as Record<string, unknown>;

    // Ikatan provider warisan dibersihkan eksplisit (B-184/FE-07):
    // mengirim ['prov-a'] akan ditolak backend 400, dan
    // mempertahankannya pun menyesatkan karena mesin mengabaikan
    // ikatan provider pada resep combo.
    expect(payload.provider_ids).toEqual([]);
    expect(payload.weights).toEqual({});
    // Resep & alias dikirim ulang utuh.
    expect((payload.pipeline as { models: string[] }).models).toEqual([
      'gpt-5',
      'gemini-2.5-flash',
    ]);
    expect(payload.virtual_alias).toBe('murah-cerdas');
  });

  it('mengonversi aturan berbasis tag ke kolom jsonb saat disimpan', async () => {
    // Edit rule produksi lama (tag) lalu simpan: resep pindah ke pipeline jsonb,
    // alias pindah ke virtual_alias, dan description dibersihkan dari tag.
    const rule: RoutingRule = {
      id: 'r-raute-x-edit',
      name: 'raute-x',
      description:
        '[combo:alias=raute-x] [combo:tier2=gemini-2.5-flash] [combo:pipeline=[{"tier":2,"model":"gemini-2.5-flash","providers":["prov-a"]}] Smart Tiered Cascade',
      priority: 60,
      match_model_id: MODEL_GPT5.id,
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
    };

    await renderHalaman([rule]);
    bukaDrawerEdit();
    await waitFor(() => expect(screen.getByTestId('combo-builder')).toBeInTheDocument());

    // ComboBuilder memuat kedua model dari tag (Tier 1 = match_model_id).
    expect(screen.getByLabelText('Model urutan 1')).toHaveTextContent('GPT-5');
    expect(screen.getByLabelText('Model urutan 2')).toHaveTextContent('Gemini 2.5 Flash');
    expect(screen.getByLabelText('Endpoint Virtual (Alias)')).toHaveValue('raute-x');

    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/i }));
    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    const payload = payloadStore.update as Record<string, unknown>;

    expect((payload.pipeline as { models: string[] }).models).toEqual([
      'gpt-5',
      'gemini-2.5-flash',
    ]);
    expect(payload.virtual_alias).toBe('raute-x');
    expect(String(payload.description ?? '')).not.toMatch(/\[combo:/);
  });

  it('membersihkan pipeline & alias saat beralih dari combo ke model_only', async () => {
    // Backend menolak alias tanpa pipeline (alias yatim) dengan 400. Beralih ke
    // model_only wajib mengosongkan keduanya sekaligus, bukan hanya pipeline.
    const rule: RoutingRule = {
      id: 'r-combo-ke-mo',
      name: 'murah-cerdas',
      description: 'Combo Prioritas: GPT-5 -> Gemini 2.5 Flash',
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
      pipeline: { strategy: 'priority', attempts: 3, models: ['gpt-5', 'gemini-2.5-flash'] },
      virtual_alias: 'murah-cerdas',
    };

    await renderHalaman([rule]);
    bukaDrawerEdit();
    await waitFor(() => screen.getByRole('button', { name: /Model Saja/i }));

    // Tombol toggle mode di drawer edit (bukan badge kartu, yang bukan <button>).
    fireEvent.click(screen.getByRole('button', { name: /Model Saja/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/i }));

    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    const payload = payloadStore.update as Record<string, unknown>;

    expect(payload.pipeline).toBeNull();
    expect(payload.virtual_alias).toBe('');
  });
});

describe('RoutingRules — aturan legacy routing (FE-06, issue #49)', () => {
  beforeEach(() => {
    payloadStore.create = null;
    payloadStore.update = null;
    vi.clearAllMocks();
  });

  it('aturan legacy routing dibuka sebagai model_only dan strategi dipertahankan saat disimpan', async () => {
    // FE-06 (issue #49): aturan lama bertipe 'routing' (tanpa pipeline
    // jsonb) dibuka sebagai model_only, bukan dikonversi paksa ke combo
    // 1-model (yang selalu ditolak backend karena pipeline wajib >= 2
    // model unik). Strategi aturan legacy wajib dipertahankan — mengeras
    // ke 'priority' membuangnya secara senyap setiap kali disunting.
    const rule: RoutingRule = {
      id: 'r-legacy-routing',
      name: 'aturan-legacy',
      description: 'Aturan legacy',
      priority: 50,
      match_model_id: MODEL_GPT5.id,
      match_capabilities: [],
      strategy: 'round_robin',
      max_attempts: 3,
      backoff_ms: 200,
      failure_threshold: 5,
      open_duration_ms: 30000,
      half_open_probes: 2,
      enabled: true,
      created_at: '',
      updated_at: '',
      pipeline: null,
    };

    await renderHalaman([rule]);
    bukaDrawerEdit();

    // Drawer terbuka pada mode Model Saja (tombol mode ada, pembangun
    // combo tidak dirender).
    await waitFor(() => expect(screen.getByRole('button', { name: /Model Saja/i })).toBeInTheDocument());
    expect(screen.queryByTestId('combo-builder')).not.toBeInTheDocument();

    // Simpan langsung tanpa mengubah apa pun.
    fireEvent.click(screen.getByRole('button', { name: /Simpan Perubahan/i }));
    await waitFor(() => expect(payloadStore.update).not.toBeNull());
    const payload = payloadStore.update as Record<string, unknown>;

    expect(payload.strategy).toBe('round_robin');
    expect(payload.pipeline).toBeNull();
    expect(payload.max_attempts).toBe(3);
    expect(payload.match_model_id).toBe(MODEL_GPT5.id);
  });
});

// B-229 (reset breaker wajib konfirmasi) dulu dikunci di halaman ini.
// Refaktor UI/UX Des 2026: panel pemutus sirkuit — beserta reset
// berkonfirmasinya — PINDAH ke Kesehatan Sistem (paket kerja WP1
// mengunci B-229 di sana). Di sini kini dikunci kebalikannya: halaman
// Perutean tidak lagi memuat breaker, tidak merender panelnya, dan
// tidak punya jalur reset; yang tersisa hanya tautan senyap ke
// Kesehatan Sistem.
describe('RoutingRules — pemutus sirkuit TIDAK lagi di halaman ini (B-229 → Kesehatan Sistem)', () => {
  const BREAKER_OPEN = {
    provider_id: 'prov-a',
    model: 'gpt-5',
    state: 'open' as const,
    failure_count: 7,
  };

  const renderDenganBreakerOpen = async () => {
    vi.mocked(api.breakers.list).mockClear();
    vi.mocked(api.breakers.list).mockResolvedValue({ items: [BREAKER_OPEN] });
    vi.mocked(api.breakers.reset).mockClear();
    confirmStore.hasil = true;
    confirmStore.panggilan = null;
    await renderHalaman([]);
  };

  it('breaker open di server → panel & tombol Pulihkan tidak dirender, api.breakers tidak dipanggil', async () => {
    await renderDenganBreakerOpen();

    expect(screen.queryByRole('button', { name: /Pulihkan sirkuit untuk penyedia/i })).toBeNull();
    expect(screen.queryByText('Pemutus Sirkuit')).toBeNull();
    expect(vi.mocked(api.breakers.list)).not.toHaveBeenCalled();
    expect(vi.mocked(api.breakers.reset)).not.toHaveBeenCalled();
  });

  it('tautan senyap menunjuk Kesehatan Sistem (#/system/health), tanpa konfirmasi reset apa pun', async () => {
    await renderDenganBreakerOpen();

    const tautan = screen.getByRole('link', { name: /Pemutus sirkuit ada di Kesehatan Sistem/ });
    expect(tautan).toHaveAttribute('href', '#/system/health');
    expect(confirmStore.panggilan).toBeNull();
  });
});

// B-1673 (pola B-1665/B-1672): saat daftar kosong hanya CTA
// EmptyState "Tambah Aturan Pertama" yang tampil; tombol header
// "Tambah Aturan" (nama persis) tidak ikut dirender.
describe('RoutingRules — CTA tunggal saat kosong (B-1673)', () => {
  it('daftar kosong: header tanpa "Tambah Aturan", EmptyState dengan "Tambah Aturan Pertama"', async () => {
    await renderHalaman([]);
    expect(
      screen.queryByRole('button', { name: 'Tambah Aturan' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Tambah Aturan Pertama' }),
    ).toBeInTheDocument();
  });
});

// Audit tahap 3 temuan 2+4: loadRules ber-seq (panggilan lama
// tidak menimpa data baru / mematikan loading panggilan baru) dan
// finally toggle hanya membersihkan indikator miliknya sendiri.
describe('RoutingRules — audit tahap 3: seq muat + pending toggle', () => {
  const buatAturan = (id: string, name: string): RoutingRule => ({
    id,
    name,
    description: '',
    priority: 10,
    match_model_id: MODEL_GPT5.id,
    match_capabilities: [],
    strategy: 'priority',
    max_attempts: 2,
    backoff_ms: 100,
    failure_threshold: 5,
    open_duration_ms: 30000,
    half_open_probes: 2,
    enabled: true,
    created_at: '',
    updated_at: '',
    providers: [],
  });

  it('muat lama yang selesai belakangan tidak menimpa hasil muat terbaru', async () => {
    vi.clearAllMocks();
    // Sumber model gagal pada muatan awal → banner sumber gagal
    // membawa tombol Coba Lagi sebagai pemicu muat ulang.
    vi.mocked(api.routing.listAll).mockResolvedValue({ items: [buatAturan('r-lama', 'Aturan Lama')] });
    vi.mocked(api.models.listAll).mockRejectedValueOnce(new Error('model putus'));
    vi.mocked(api.providers.listAll).mockResolvedValue({ items: [PROVIDER_A] });
    render(<RoutingRules />);
    await screen.findByText('Aturan Lama');
    const cobaLagi = await screen.findByRole('button', { name: 'Coba Lagi' });

    // Muat #2 tertunda, lalu muat #3 (banner masih tampil selama
    // galat lama belum terganti) selesai lebih dulu dengan data baru.
    let selesaikanLama!: (v: { items: RoutingRule[] }) => void;
    vi.mocked(api.routing.listAll).mockImplementationOnce(
      () => new Promise((res) => { selesaikanLama = res; }),
    );
    vi.mocked(api.models.listAll).mockResolvedValue({ items: [MODEL_GPT5] });
    fireEvent.click(cobaLagi);
    vi.mocked(api.routing.listAll).mockResolvedValueOnce({ items: [buatAturan('r-baru', 'Aturan Baru')] });
    fireEvent.click(cobaLagi);
    await screen.findByText('Aturan Baru');

    // Muat #2 selesai belakangan dengan data lama — wajib diabaikan.
    selesaikanLama({ items: [buatAturan('r-lama', 'Aturan Lama')] });
    await waitFor(() => expect(screen.getByText('Aturan Baru')).toBeInTheDocument());
    expect(screen.queryByText('Aturan Lama')).toBeNull();
  });

  it('finally toggle aturan A tidak membuka indikator toggle aturan B', async () => {
    vi.clearAllMocks();
    vi.mocked(api.models.listAll).mockResolvedValue({ items: [MODEL_GPT5] });
    vi.mocked(api.providers.listAll).mockResolvedValue({ items: [PROVIDER_A] });
    await renderHalaman([buatAturan('r-a', 'Aturan A'), buatAturan('r-b', 'Aturan B')]);

    const penunda = new Map<string, () => void>();
    vi.mocked(api.routing.toggle).mockImplementation(
      (id: string) => new Promise((res) => { penunda.set(id, () => res({} as RoutingRule)); }),
    );
    fireEvent.click(screen.getByRole('switch', { name: /Nonaktifkan aturan Aturan A/ }));
    fireEvent.click(screen.getByRole('switch', { name: /Nonaktifkan aturan Aturan B/ }));
    expect(screen.getByRole('switch', { name: /Nonaktifkan aturan Aturan B/ })).toBeDisabled();

    // Toggle A selesai + muat ulangnya tuntas; B masih berjalan,
    // switch B wajib tetap nonaktif.
    penunda.get('r-a')!();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /Nonaktifkan aturan Aturan A/ })).not.toBeDisabled(),
    );
    expect(screen.getByRole('switch', { name: /Nonaktifkan aturan Aturan B/ })).toBeDisabled();
    penunda.get('r-b')!();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /Nonaktifkan aturan Aturan B/ })).not.toBeDisabled(),
    );
  });
});
