import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Client } from './Client';
import { ToastProvider } from '../context/ToastContext';
import type { APIKey } from '../types';

// B-445: drawer scope kunci API — daftar model yang GAGAL dimuat
// tidak boleh tampil sebagai klaim kosong + footer "Akses Bebas",
// dan Simpan harus nonaktif (menyimpan dari daftar kosong akan
// menulis scope kosong = akses bebas).

const KEY: APIKey = {
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const mockKeysList = vi.fn(async () => ({ items: [KEY] as APIKey[] }));
const mockModelsList = vi.fn();
const mockBudgetsList = vi.fn(async () => ({ items: [] as unknown[] }));
const mockGetAllowed = vi.fn(async (_id: string) => ({ model_ids: [] as string[], provider_ids: [] as string[] }));
const mockSetAllowed = vi.fn(async (_id: string, _body: unknown) => ({}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      cli: { detected: vi.fn(async () => ({ tools: [] })) },
      observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      apiKeys: {
        listAll: () => mockKeysList(),
        getAllowed: (id: string) => mockGetAllowed(id),
        setAllowed: (id: string, body: unknown) => mockSetAllowed(id, body),
      },
      models: {
        listAll: () => mockModelsList(),
      },
      budgets: {
        list: () => mockBudgetsList(),
        listAll: () => mockBudgetsList(),
      },
    },
  };
});

const MODEL_CAMPURAN = [
  {
    id: 'model-1',
    model_id: 'model-a1',
    display_name: 'Model A1',
    providers: [{ provider_id: 'prov-a', provider_name: 'Provider A', display_name: 'Provider A' }],
  },
  {
    id: 'model-2',
    model_id: 'model-a2',
    display_name: 'Model A2',
    providers: [{ provider_id: 'prov-a', provider_name: 'Provider A', display_name: 'Provider A' }],
  },
  {
    id: 'model-3',
    model_id: 'model-b1',
    display_name: 'Model B1',
    providers: [{ provider_id: 'prov-b', provider_name: 'Provider B', display_name: 'Provider B' }],
  },
];

const renderHalaman = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Client />
      </ToastProvider>
    </QueryClientProvider>
  );
};

describe('APIKeys — drawer scope saat model gagal dimuat (B-445)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockKeysList.mockResolvedValue({ items: [KEY] });
    mockBudgetsList.mockResolvedValue({ items: [] });
    mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: [] });
  });

  it('model gagal → klaim kosong & footer akses bebas TIDAK tampil, Simpan nonaktif', async () => {
    mockModelsList.mockRejectedValue(new Error('jaringan putus'));
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole("button", { name: /konfigurasi cakupan model/i }));

    expect((await screen.findAllByText(/Daftar model belum dapat dimuat/)).length).toBeGreaterThan(0);
    expect(
      screen.queryByText('Tidak ada model atau penyedia yang cocok dengan kriteria pencarian.')
    ).toBeNull();
    expect(screen.queryByText('Akses Bebas (Seluruh model diizinkan)')).toBeNull();
    const simpan = screen.getByRole('button', { name: /simpan hak akses/i });
    expect(simpan).toBeDisabled();
    fireEvent.click(simpan);
    expect(mockSetAllowed).not.toHaveBeenCalled();
  });

  // B-906 (Putaran Bersih UI/UX #11): kolom cari toolbar halaman
  // sebelumnya berlabel HANYA placeholder — tanpa nama aksesibel.
  // Pola kolom cari yang sudah hidup (RequestFilterBar, ModelsTab):
  // aria-label deskriptif pada kontrolnya.
  it('kolom cari kunci bernama "Cari kunci API berdasarkan nama atau awalan kunci" (B-906)', async () => {
    mockModelsList.mockResolvedValue({ items: [] });
    renderHalaman();

    expect(
      await screen.findByRole('textbox', {
        name: 'Cari kunci API berdasarkan nama atau awalan kunci',
      }),
    ).toBeInTheDocument();
  });

  it('FE-08: cakupan khusus-penyedia yang utuh disimpan kembali sebagai provider_ids saja', async () => {
    mockModelsList.mockResolvedValue({ items: MODEL_CAMPURAN });
    mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: ['prov-a'] });
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole('button', { name: /konfigurasi cakupan model/i }));

    // Turunan khusus-penyedia: kedua model Provider A tercentang,
    // model Provider B tidak.
    expect(await screen.findByRole('checkbox', { name: /Pilih model Model A1/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Pilih model Model A2/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Pilih model Model B1/ })).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /simpan hak akses/i }));

    await vi.waitFor(() => expect(mockSetAllowed).toHaveBeenCalled());
    expect(mockSetAllowed).toHaveBeenCalledWith('key-1', {
      model_ids: [],
      provider_ids: ['prov-a'],
    });
  });

  it('FE-08 (Neon ronde 1 PR #53): seleksi campuran diserialkan eksplisit per model', async () => {
    mockModelsList.mockResolvedValue({ items: MODEL_CAMPURAN });
    mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: ['prov-a'] });
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole('button', { name: /konfigurasi cakupan model/i }));

    // Tambahkan satu model Provider B di atas cakupan khusus-
    // penyedia Provider A yang utuh: backend menerapkan allowlist
    // model DAN penyedia secara konjungsi, jadi payload campuran
    // wajib menyebut SEMUA model terpilih secara eksplisit — kalau
    // tidak, model Provider A ditolak diam-diam.
    fireEvent.click(await screen.findByRole('checkbox', { name: /Pilih model Model B1/ }));
    fireEvent.click(screen.getByRole('button', { name: /simpan hak akses/i }));

    await vi.waitFor(() => expect(mockSetAllowed).toHaveBeenCalled());
    const [, payload] = mockSetAllowed.mock.calls[0] as unknown as [
      string,
      { model_ids: string[]; provider_ids: string[] },
    ];
    expect([...payload.model_ids].sort()).toEqual(['model-1', 'model-2', 'model-3']);
    expect([...payload.provider_ids].sort()).toEqual(['prov-a', 'prov-b']);
  });

  it('FE-08 (Neon ronde 2 PR #53): penyedia tanpa model di daftar — pembatasan dipertahankan saat simpan', async () => {
    mockModelsList.mockResolvedValue({ items: MODEL_CAMPURAN });
    mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: ['prov-x'] });
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole('button', { name: /konfigurasi cakupan model/i }));

    // prov-x tidak memiliki model terdaftar: tidak ada opsi
    // untuknya, drawer memberi catatan dan footer tidak mengklaim
    // akses bebas.
    expect(
      await screen.findByText(/Pembatasan untuk penyedia berikut dipertahankan/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Akses Bebas (Seluruh model diizinkan)')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /simpan hak akses/i }));

    await vi.waitFor(() => expect(mockSetAllowed).toHaveBeenCalled());
    expect(mockSetAllowed).toHaveBeenCalledWith('key-1', {
      model_ids: [],
      provider_ids: ['prov-x'],
    });
  });

  it('FE-08 (Neon ronde 2 PR #53): campuran dengan penyedia tanpa model — ID tak terwakili ikut disimpan', async () => {
    mockModelsList.mockResolvedValue({ items: MODEL_CAMPURAN });
    mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: ['prov-a', 'prov-x'] });
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole('button', { name: /konfigurasi cakupan model/i }));
    expect(await screen.findByRole('checkbox', { name: /Pilih model Model A1/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /simpan hak akses/i }));

    await vi.waitFor(() => expect(mockSetAllowed).toHaveBeenCalled());
    const [, payload] = mockSetAllowed.mock.calls[0] as unknown as [
      string,
      { model_ids: string[]; provider_ids: string[] },
    ];
    // prov-a utuh khusus-penyedia → model_ids kosong; prov-x tak
    // terwakili → dipertahankan, bukan hilang diam-diam.
    expect(payload.model_ids).toEqual([]);
    expect([...payload.provider_ids].sort()).toEqual(['prov-a', 'prov-x']);
  });

  it('getAllowed gagal → keadaan galat tampil dan Simpan nonaktif walau model termuat', async () => {
    mockModelsList.mockResolvedValue({
      items: [
        {
          id: 'model-1',
          model_id: 'gpt-uji',
          display_name: 'GPT Uji',
          providers: [],
        },
      ],
    });
    mockGetAllowed.mockRejectedValue(new Error('server menolak'));
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole("button", { name: /konfigurasi cakupan model/i }));

    expect((await screen.findAllByText(/Daftar model belum dapat dimuat/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /simpan hak akses/i })).toBeDisabled();
    expect(mockSetAllowed).not.toHaveBeenCalled();
  });

  it('FE-08 (Neon ronde 3 PR #53): getAllowed selesai sesudah model termuat tidak menimpa seleksi benar', async () => {
    // Balapan closure basi: drawer dibuka saat model masih memuat,
    // model selesai dulu (efek menurunkan seleksi benar), lalu
    // getAllowed selesai — resolveSelected basi (closure scopeOptions
    // lama = []) dulu menimpa seleksi menjadi [] (= "Akses Bebas").
    const KEY_BALAPAN: APIKey = { ...KEY, id: 'key-balapan', allowed_models: ['model-a1'] };
    mockKeysList.mockResolvedValue({ items: [KEY_BALAPAN] });
    let selesaikanModel!: (v: { items: unknown[] }) => void;
    let selesaikanAllowed!: (v: { model_ids: string[]; provider_ids: string[] }) => void;
    mockModelsList.mockImplementation(
      () => new Promise<{ items: unknown[] }>((selesai) => { selesaikanModel = selesai; }),
    );
    mockGetAllowed.mockImplementation(
      () =>
        new Promise<{ model_ids: string[]; provider_ids: string[] }>((selesai) => {
          selesaikanAllowed = selesai;
        }),
    );
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole('button', { name: /konfigurasi cakupan model/i }));

    // Model selesai dimuat dulu; getAllowed masih menggantung (daftar
    // belum tampil — keadaan 'memuat' menyembunyikan opsi).
    selesaikanModel({ items: MODEL_CAMPURAN });
    // getAllowed selesai belakangan dengan isi yang sama — seleksi
    // harus TETAP tercentang, bukan ditimpa menjadi kosong.
    selesaikanAllowed({ model_ids: ['model-a1'], provider_ids: [] });
    expect(await screen.findByRole('checkbox', { name: /Pilih model Model A1/ })).toBeChecked();
    expect(screen.queryByText('Akses Bebas (Seluruh model diizinkan)')).toBeNull();
  });

  it('FE-08 (Neon ronde 3 PR #53): catatan penyedia tak terwakili tidak tampil positif-palsu saat model belum siap', async () => {
    // getAllowed menyebut penyedia tanpa model (prov-x) sementara
    // daftar model masih memuat: seluruh provider_ids dulu dianggap
    // "belum memiliki model terdaftar" padahal penyebabnya adalah
    // daftar belum terukur (melanggar invarian B-445).
    let selesaikanModel!: (v: { items: unknown[] }) => void;
    mockModelsList.mockImplementation(
      () => new Promise<{ items: unknown[] }>((selesai) => { selesaikanModel = selesai; }),
    );
    mockGetAllowed.mockResolvedValue({ model_ids: [], provider_ids: ['prov-x'] });
    renderHalaman();

    fireEvent.click(await screen.findByRole('button', { name: /^Detail kunci/ }));
    fireEvent.click(await screen.findByRole('button', { name: /konfigurasi cakupan model/i }));

    // Selagi model memuat: catatan TIDAK boleh tampil.
    expect(screen.queryByText(/Pembatasan untuk penyedia berikut dipertahankan/)).toBeNull();
    // Sesudah model termuat: prov-x benar-benar tak terwakili,
    // catatan tampil.
    selesaikanModel({ items: MODEL_CAMPURAN });
    expect(await screen.findByText(/Pembatasan untuk penyedia berikut dipertahankan/)).toBeInTheDocument();
  });
});
