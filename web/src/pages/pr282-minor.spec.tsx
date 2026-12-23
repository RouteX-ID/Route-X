import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, renderHook, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Providers } from './Providers';
import { Models } from './Models';
import { Egress } from './Egress';
import { RoutingRules } from './RoutingRules';
import { CredentialsTab } from '../components/providers/CredentialsTab';
import { ModelsTab } from '../components/providers/ModelsTab';
import { ApiError } from '../api/client';
import { CreateRuleDrawer } from '../components/routing/CreateRuleDrawer';
import { EditRuleDrawer } from '../components/routing/EditRuleDrawer';
import { AddModelModal } from '../components/providers/AddModelModal';
import { useToast } from '../context/ToastContext';
import { useSubmitProviderBaru } from '../lib/useSubmitProviderBaru';
import type { Provider, EgressPool, ProviderModel, Model, SimulasiRoutingHasil, OAuthSession, KuotaSesi, RoutingRule, Credential } from '../types';
import type { api as ApiClient } from '../api/client';
import type { MuatKuotaBerjalan } from '../components/providers/types';

// CodeRabbit PR #282 (review 6441069164) — 4 temuan minor:
// 1. Pending toggle/sync/kunci di useDataProviders dilacak per ID:
//    operasi A lalu B tidak mengaktifkan lagi tombol A, klik A
//    tidak mengirim request kedua, cleanup A tidak menghapus
//    indikator B.
// 2. Wizard provider (useSubmitProviderBaru) yang memanggil
//    api.providers.syncModels langsung menginvalidasi query
//    kanonis katalog eksplisit, tidak mengandalkan loadData.
// 3. Mutasi pool Egress menginvalidasi probe berjalan
//    (diperhalus review 6451222859: hanya mutasi pool yang
//    sama; pool lain dihapus tidak membuang probe ini).
// 4. Finally probe hanya membersihkan indikator run-nya sendiri
//    (token per operasi).
// Review 6444390123: penyelesaian async disampaikan ke
// pemrakarsa (uji model A selesai sesudah B dibuka; simulasi
// selesai selagi laci tertutup) + sapuan pola sama tahap 3
// (hapus provider, strategi kredensial, kuota sesi, sesi modal
// tambah model, preset proxy per provider).
// Review 6443068612 (minor lanjutan): pola yang sama di uji model
// Providers (testingModelId ID-tunggal) + sapuan tahap 3 — probe
// provider, toggle sesi OAuth, refresh OAuth, pending egress per
// target, dan toggle aturan perutean kini pending per ID juga.
// Review 6445528173: riwayat uji model per provider diinvalidasi
// generasi konfigurasi (URL upstream berubah → hasil lama hilang,
// penyelesaian sesudah perubahan dibuang) + loadRules sukses
// mereset keadaan simulasi; sapuan pola sama: preset egress,
// toggle kredensial, probe provider, kuota sesi sesudah refresh,
// dan status uji socket wizard sesudah base_url berubah.
// Review 6446646794: invalidasi/reset segera sesudah mutasi
// berhasil SEBELUM muat ulang (kredensial, simulasi routing),
// generasi kuota milik pemilik kuotaPerSesi, pending uji socket
// terpisah dari hasil; sapuan: sidik SettingsTab/strategi
// dicatat seketika, invalidasi query sebelum muat ulang rincian.
// Review 6447791558: refresh token gagal menginvalidasi riwayat
// uji + reload rincian; entri daftar basi tidak menginvalidasi
// palsu uji konfigurasi baru; invalidasi global dan reload
// rincian paralel; callback simpan ID + field termutasi saja
// (snapshot lama tidak menimpa field bersamaan); sapuan galat
// mutasi yang mungkin mengubah server-side.
// Review 6448865019: penolakan daftar basi berdasarkan URUTAN
// PERMINTAAN, bukan himpunan nilai lama — respons pra-mutasi
// ditolak, tetapi bacaan pasca-mutasi yang kembali ke nilai
// lama (konsol lain / mutasi kembali respons hilang) diterima:
// overlay bersih, generasi naik, hasil uji lama hilang.
// Review 6449798751: keadaan kredensial teruji dibandingkan
// keadaan terbaca saat reload rincian (konsol lain
// menonaktifkan kredensial tanpa mengubah field sidik → hasil
// lama hilang; sapuan pemetaan model + isi pool egress),
// bacaan Egress sukses yang lebih baru dari data tampil
// diterapkan walau refresh kedua gagal (sapuan RoutingRules),
// GET dedup pra-mutasi tidak berstempel baru sesudah mutasi
// gagal (spec klien), dan overlay field non-sidik yang
// berbeda diterima tidak menginvalidasi hasil uji.
// Review 6450553323: uji model ditahan selagi rincian/OAuth
// dimuat (snapshot pool null membuang hasil berbayar), galat
// sesi OAuth tetap boleh simpan berpenanda, rotasi tertopeng
// (userinfo proxy + secret kredensial) membuat hasil yang
// melewati reload dilabeli belum terverifikasi untuk
// konfigurasi kini, observasi jalur basi dibersihkan/diikat
// sesi uji; sapuan banner probe Egress melewati reload daftar.
// Review 6451222859: rekonsiliasi probe lama tidak menghapus
// panel probe terbaru, mutasi hanya membatalkan probe pool
// yang sama, galat sesi OAuth tidak melewati penandaan belum
// terverifikasi, entri model hilang di Map observasi adalah
// pemetaan terhapus yang menolak penyelesaian uji; sapuan
// galat rincian + reload egress gagal.
// Review 6452445830: hasil uji model berbayar yang sudah
// terkirim tetap dilaporkan toast berlabel konfigurasi lama
// bila perubahan kredensial/konfigurasi selesai selagi
// inferensi (tidak disimpan sebagai verifikasi kini); muat
// kuota epoch baru terpisah dari dedup GET epoch lama lewat
// signal identitas per muat; guard muat kuota terikat token
// generasi:epoch selaras bendera memuat tampil. Sapuan pola
// sama: probe provider + probe egress pool yang diubah.
// Review 6451829319: galat kuota OAuth awet di halaman tidak
// melewati buka ulang laci/reload rincian (galat jaringan +
// DTO berstatus galat dikosongkan, epoch reload membuang
// penyelesaian muat pra-reload, hasil sukses berstempel
// diambil_pada dipertahankan); sapuan galat awet tanpa
// penanda umur tahap 3 (galat simulasi RoutingRules, galat
// validasi drawer buat/edit aturan).
// Review 6453683757: sukses probe Egress yang tergantikan
// probe pool lain disimpan awet per pool (panel teratas milik
// probe terakhir, bukti IP/negara/PoP pool awal tidak dibuang,
// rekonsiliasi probe lain tidak menghapusnya, tutup/edit/hapus
// hanya entri pool itu); mutasi gagal tidak me-replay GET kuota
// refresh=true berkerja upstream (spec klien; bacaan koleksi
// biasa + dedup pra-mutasi tetap terlindungi, mutasi sukses
// tetap me-replay); efek egress Providers mencatat observasi
// jalur sebelum pengecualian hasilKonfigurasiLama sehingga
// perubahan pool selagi uji baru berjalan terdeteksi berlabel
// lama dan hasilnya tidak dihapus efek berikutnya. Sapuan:
// panel bersama lain, GET berkerja upstream lain, dan
// skip-sebelum-observasi lain di tahap 3 (lihat laporan).
// Review 6453040817: panel probe Egress bersama milik probe
// terakhir tetapi kegagalan pool independen yang tergantikan
// tetap toast galat bernama pool (sukses tergantikan senyap
// toast-nya, buktinya per pool sejak review 6453683757);
// hasil uji model berbayar konfigurasi lama awet berlabel di
// baris model di samping toast (reload rincian/egress tidak
// menghapus catatan berlabel itu, uji baru menimpanya); muat
// kuota epoch baru menahan fetch sampai muat lama selesai lalu
// fetch pilihan pemanggil apa adanya (review 6456531246:
// retry cache-eligible tidak dipaksa refresh=true) — signal
// frontend tidak menutup dedup backend cache.klaim yang
// menyajikan hasil pra-reload;
// kunci dedup toast probe menyertakan token run di semua
// jalur. Sapuan: nama pool di semua toast galat probe,
// registri muat kuota berjalan milik halaman lintas remount,
// epoch bergerak lagi selagi menahan membatalkan fetch tengah.
// Review 6454452066: reload biasa dari edit pool tak terkait
// tidak lagi menghapus bukti probe pool tak berubah —
// IP/negara/PoP awet berlabel historis/belum terverifikasi,
// klaim jalur kini berakhir (rotasi kredensial tertopeng);
// setiap reload termasuk rekonsiliasi probe membandingkan
// konfigurasi vs snapshot pemilik feedback (berubah →
// historis, tak berubah pada rekonsiliasi → tetap kini);
// penyelesaian probe memeriksa keberadaan pool di daftar
// terbaru via ref (sudah terhapus → toast berlabel, bukan
// panel kini, entri pool lain awet); kuota refresh=false
// juga berkerja upstream untuk replay mutasi gagal (spec
// klien, dedup + bacaan koleksi biasa tetap terlindungi).
// Review 6455343332: edit lokal pool selagi probe berjalan
// (generasi naik sebelum probe kembali) menyimpan hasil sehat
// sebagai entri historis berlabel konfigurasi lama dengan
// telemetri penuh, bukan hanya toast nama+latensi; panel yatim
// dinilai dari versi permintaan daftar — daftar segar yang
// diterbitkan sesudah entri tersimpan memangkas/menandai
// historis tanpa peduli seq probe pemilik, bacaan yang sudah
// berjalan sebelum entri tersimpan tidak memangkasnya.
// Review 6456531246: muat kuota pengganti sesudah reload
// meneruskan pilihan refresh pemanggil apa adanya (retry
// cache-eligible tidak dipaksa refresh=true melewati cache
// valid; hanya Segarkan eksplisit mengganti slot cache);
// batas kesegaran reload biasa Egress dari saat probe dimulai
// (pool diketahui ada), bukan saat simpan — reload manual
// selama probe yang tiba tanpa pool memangkas panel yatim,
// permintaan sebelum probe dimulai tetap melindungi feedback
// pool baru; DELETE lokal yang berhasil mencatat penanda ID
// terhapus segera sehingga probe bersamaan tidak memasang
// panel historis pool terhapus walau poolsRef belum berubah,
// penanda awet berdasar seq probe (probe baru pool buat-ulang
// ber-ID sama tidak terblokir).

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};
vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast })) };
});

const buatProvider = (id: string, nama: string): Provider => ({
  id,
  name: nama,
  display_name: nama,
  kind: 'openai',
  base_url: 'https://api.example.com/v1',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

const PROV_A = buatProvider('prov-a', 'Provider Alpha');
const PROV_B = buatProvider('prov-b', 'Provider Beta');

const buatPool = (id: string, nama: string): EgressPool =>
  ({
    id,
    name: nama,
    description: '',
    kind: 'http',
    masked_hint: 'http://proxy.corp:8080',
    enabled: true,
    weight: 100,
    region: 'eu-central',
    last_health_status: 'healthy',
    last_latency_ms: 100,
    created_at: '2026-01-01T00:00:00Z',
  }) as EgressPool;

const POOL_A = buatPool('pool-a', 'Pool Alpha');
const POOL_B = buatPool('pool-b', 'Pool Beta');

const mockListAll = vi.fn();
const mockToggle = vi.fn();
const mockEgressList = vi.fn();
const mockEgressTest = vi.fn();
const mockEgressDelete = vi.fn();
const mockEgressCreate = vi.fn(async (_payload: unknown) => ({}));
const mockEgressUpdate = vi.fn(async (_id: string, _payload: unknown) => ({}));
const mockProbe = vi.fn();
const mockTestModel = vi.fn();
const mockModels = vi.fn();
const mockDeleteProvider = vi.fn();
const mockUpdateProvider = vi.fn();
const mockSetCredentialStrategy = vi.fn();
const mockRoutingListAll = vi.fn();
const mockModelsListAll = vi.fn();
const mockSimulate = vi.fn();
const mockRoutingToggle = vi.fn(async (_id: string, _enabled: boolean) => ({}));
const mockRoutingCreate = vi.fn(async (_payload: unknown) => ({}));
const mockRoutingDelete = vi.fn(async (_id: string) => ({}));
const mockRoutingSetProviders = vi.fn(
  async (_id: string, _data: unknown) => ({}),
);
const mockSyncModels = vi.fn(async (_id: string) => ({ count: 0 }));
const mockProvidersCreate = vi.fn(async (_data: unknown) => PROV_A);
const mockCredentialsCreate = vi.fn(
  async (_provId: string, _data: unknown) => ({}),
);
const mockCredentialsList = vi.fn(async (_id: string) => ({ items: [] as Credential[] }));
const mockListOAuthSessions = vi.fn(async (_id: string) => ({ items: [] as OAuthSession[] }));
const mockRefreshOAuth = vi.fn(async (_provId: string, _sessionId: string) => ({}));
const mockDeleteModel = vi.fn(async (_provId: string, _modelId: string) => ({}));
const mockAddModel = vi.fn(async (_provId: string, _nama: string) => ({}));
const mockCredentialToggle = vi.fn(async (_provId: string, _credId: string, _enabled: boolean) => ({}));
const mockSetEgressPool = vi.fn(async (_provId: string, _credId: string, _poolId: string | null) => ({}));
const mockOAuthSessionQuota = vi.fn(
  async (
    _provId: string,
    _sessionId: string,
    _refresh?: boolean,
    _signal?: AbortSignal,
  ) => ({}) as KuotaSesi,
);

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        me: vi.fn(async () => ({})),
      },
      providers: {
        listAll: () => mockListAll(),
        listOAuthSessions: (id: string) => mockListOAuthSessions(id),
        refreshOAuth: (provId: string, sessionId: string) =>
          mockRefreshOAuth(provId, sessionId),
        oauthSessionQuota: (
          provId: string,
          sessionId: string,
          refresh?: boolean,
          signal?: AbortSignal,
        ) => mockOAuthSessionQuota(provId, sessionId, refresh, signal),
        deleteModel: (provId: string, modelId: string) =>
          mockDeleteModel(provId, modelId),
        addModel: (provId: string, nama: string) =>
          mockAddModel(provId, nama),
        models: (id: string) => mockModels(id),
        probe: (id: string) => mockProbe(id),
        testModel: (id: string, nama: string) => mockTestModel(id, nama),
        toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
        syncModels: (id: string) => mockSyncModels(id),
        create: (data: unknown) => mockProvidersCreate(data),
        delete: (id: string) => mockDeleteProvider(id),
        update: (id: string, data: unknown) => mockUpdateProvider(id, data),
        setCredentialStrategy: (id: string, strategi: string) =>
          mockSetCredentialStrategy(id, strategi),
      },
      routing: {
        listAll: () => mockRoutingListAll(),
        simulate: (data: unknown) => mockSimulate(data),
        toggle: (id: string, enabled: boolean) => mockRoutingToggle(id, enabled),
        create: (payload: unknown) => mockRoutingCreate(payload),
        delete: (id: string) => mockRoutingDelete(id),
        setProviders: (id: string, data: unknown) =>
          mockRoutingSetProviders(id, data),
      },
      models: {
        listAll: () => mockModelsListAll(),
        pricingHistory: async () => ({ items: [] }),
        pricingReference: async () => ({
          available: false,
          provider_kind: 'openai',
          upstream_model: 'model-alpha',
        }),
      },
      egress: {
        list: () => mockEgressList(),
        create: (payload: unknown) => mockEgressCreate(payload),
        update: (id: string, payload: unknown) =>
          mockEgressUpdate(id, payload),
        delete: (id: string) => mockEgressDelete(id),
        test: (id: string) => mockEgressTest(id),
        provisionCloudflare: vi.fn(),
        provisionDeno: vi.fn(),
      },
      credentials: {
        create: (provId: string, data: unknown) =>
          mockCredentialsCreate(provId, data),
        list: (id: string) => mockCredentialsList(id),
        setEgressPool: (provId: string, credId: string, poolId: string | null) =>
          mockSetEgressPool(provId, credId, poolId),
        toggle: (provId: string, credId: string, enabled: boolean) =>
          mockCredentialToggle(provId, credId, enabled),
      },
    },
  };
});

function tundaPerId<T>() {
  const penyelesai = new Map<string, (v: T) => void>();
  const impl = (id: string) =>
    new Promise<T>((resolve) => {
      penyelesai.set(id, resolve);
    });
  return { impl, selesaikan: (id: string, v: T) => penyelesai.get(id)?.(v) };
}

const bungkus = (ui: React.ReactElement) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {ui}
  </QueryClientProvider>
);

describe('PR #282 temuan 1 — pending toggle provider per ID', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
  });

  it('toggle A lalu B: tombol A tetap nonaktif, klik A tanpa PUT kedua, selesai A tidak membuka B', async () => {
    const tunda = tundaPerId<Record<string, never>>();
    mockToggle.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Providers />));

    const saklarA = await screen.findByRole('switch', {
      name: 'Nonaktifkan penyedia Provider Alpha',
    });
    const saklarB = screen.getByRole('switch', {
      name: 'Nonaktifkan penyedia Provider Beta',
    });

    fireEvent.click(saklarA);
    expect(mockToggle).toHaveBeenCalledTimes(1);
    expect(saklarA).toBeDisabled();

    // Operasi kedua atas provider lain tidak menggusur indikator A.
    fireEvent.click(saklarB);
    expect(mockToggle).toHaveBeenCalledTimes(2);
    expect(saklarA).toBeDisabled();
    expect(saklarB).toBeDisabled();

    fireEvent.click(saklarA);
    expect(mockToggle).toHaveBeenCalledTimes(2);

    // Cleanup A hanya melepas A; B masih berjalan.
    await act(async () => {
      tunda.selesaikan('prov-a', {});
    });
    expect(saklarA).not.toBeDisabled();
    expect(saklarB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('prov-b', {});
    });
    expect(saklarB).not.toBeDisabled();
  });
});

describe('PR #282 temuan 2 — wizard sinkron menginvalidasi katalog kanonis', () => {
  it('buat provider + sinkron: invalidateQueries katalogModel/kanonik terpanggil', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const spyInvalidasi = vi.spyOn(queryClient, 'invalidateQueries');
    const apiStub = {
      providers: {
        create: vi.fn(async () => PROV_A),
        syncModels: vi.fn(async () => ({ count: 3 })),
        oauthExchange: vi.fn(),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { result } = renderHook(
      () =>
        useSubmitProviderBaru({
          isOpen: true,
          onClose: vi.fn(),
          initialPreset: null,
          providers: [],
          isProvidersError: false,
          isPoolsError: false,
          loadData: vi.fn(async () => {}),
          handleOpenDrawer: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
          // Stub parsial: hanya jalur yang ditempuh submit ini.
          api: apiStub as never,
          t: ((kunci: string) => kunci) as never,
          tJamak: ((_satu: string, lain: string) => lain) as never,
          confirmModal: vi.fn(async () => true) as never,
        }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      },
    );

    act(() => {
      result.current.setNewProv({
        name: 'provider-alpha',
        display_name: 'Provider Alpha',
        kind: 'openai',
        base_url: 'https://api.example.com/v1',
        priority: 100,
        weight: 100,
        timeout_ms: 30000,
        egress_pool_id: undefined,
      });
      result.current.setQuickApiKey('sk-uji');
    });
    await act(async () => {
      await result.current.handleSubmit({
        preventDefault: vi.fn(),
      } as unknown as React.FormEvent);
    });

    expect(apiStub.providers.syncModels).toHaveBeenCalledWith('prov-a');
    expect(spyInvalidasi).toHaveBeenCalledWith({
      queryKey: ['katalogModel', 'kanonik'],
    });
  });
});

describe('PR #282 temuan 3+4 — probe Egress per ID + invalidasi mutasi', () => {
  const hasilSehat = (ip: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressDelete.mockResolvedValue({});
  });

  it('probe A lalu B: A tetap nonaktif, klik A tanpa probe kedua, finally A tidak membuka B', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledTimes(1);
    expect(ujiA).toBeDisabled();

    fireEvent.click(ujiB);
    expect(mockEgressTest).toHaveBeenCalledTimes(2);
    expect(ujiA).toBeDisabled();
    expect(ujiB).toBeDisabled();

    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledTimes(2);

    // Hasil A tiba sesudah B dimulai: bukti A disimpan per
    // pool (review 6453683757), finally A hanya melepas
    // indikator A.
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(ujiA).not.toBeDisabled();
    expect(ujiB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    // Panel B (probe terakhir) di atas panel A; rekonsiliasi B
    // tidak membuang bukti A.
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(
      screen
        .getByText(/203\.0\.113\.2/)
        .compareDocumentPosition(screen.getByText(/203\.0\.113\.1/)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(ujiB).not.toBeDisabled();
  });

  it('probe berjalan lalu pool lain dihapus: probe pool ini tidak ikut dibatalkan (review 6451222859)', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');

    // Mutasi pool lain (hapus Pool Beta) tidak membatalkan
    // probe Pool Alpha — pembatalan mutasi per pool yang sama.
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    const hapus = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapus[hapus.length - 1]);
    });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-b');
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Pool Beta')).toBeNull();

    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.9'));
    });
    expect(await screen.findByText(/203\.0\.113\.9/)).toBeInTheDocument();
    // Indikator uji tetap dibersihkan finally run itu sendiri.
    const [ujiASesudah] = screen.getAllByRole('button', { name: /Uji Ping/ });
    expect(ujiASesudah).not.toBeDisabled();
  });
});

describe('PR #282 review 6443068612 — uji model + probe provider pending per ID', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
  });

  it('uji model A lalu B: tombol A tetap nonaktif, klik A tanpa inferensi kedua, selesai A tidak membuka B', async () => {
    const tunda = tundaPerId<{ status: string; latency_ms: number }>();
    mockTestModel.mockImplementation((_id: string, nama: string) =>
      tunda.impl(nama),
    );
    render(bungkus(<Providers />));

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const ujiA = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    const ujiB = screen.getByRole('button', {
      name: 'Uji inferensi model model-beta',
    });

    fireEvent.click(ujiA);
    expect(mockTestModel).toHaveBeenCalledTimes(1);
    expect(ujiA).toBeDisabled();

    // Uji model kedua tidak menggusur indikator model pertama.
    fireEvent.click(ujiB);
    expect(mockTestModel).toHaveBeenCalledTimes(2);
    expect(ujiA).toBeDisabled();
    expect(ujiB).toBeDisabled();

    fireEvent.click(ujiA);
    expect(mockTestModel).toHaveBeenCalledTimes(2);

    await act(async () => {
      tunda.selesaikan('model-alpha', { status: 'healthy', latency_ms: 10 });
    });
    expect(ujiA).not.toBeDisabled();
    expect(ujiB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('model-beta', { status: 'healthy', latency_ms: 12 });
    });
    expect(ujiB).not.toBeDisabled();
  });

  it('probe provider A lalu B: tombol A tetap nonaktif, klik A tanpa probe kedua, selesai A tidak membuka B', async () => {
    const tunda = tundaPerId<{ status: string; latency_ms: number }>();
    mockProbe.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Providers />));

    const probeA = await screen.findByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    const probeB = screen.getByRole('button', {
      name: 'Uji latensi koneksi Provider Beta',
    });

    fireEvent.click(probeA);
    expect(mockProbe).toHaveBeenCalledTimes(1);
    expect(probeA).toBeDisabled();

    fireEvent.click(probeB);
    expect(mockProbe).toHaveBeenCalledTimes(2);
    expect(probeA).toBeDisabled();
    expect(probeB).toBeDisabled();

    fireEvent.click(probeA);
    expect(mockProbe).toHaveBeenCalledTimes(2);

    await act(async () => {
      tunda.selesaikan('prov-a', { status: 'healthy', latency_ms: 10 });
    });
    expect(probeA).not.toBeDisabled();
    expect(probeB).toBeDisabled();

    await act(async () => {
      tunda.selesaikan('prov-b', { status: 'unhealthy', latency_ms: 12 });
    });
    expect(probeB).not.toBeDisabled();
  });
});

describe('PR #282 review 6444390123 — penyelesaian ke pemrakarsa + sapuan', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const bukaDrawer = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
  });

  it('uji model A selesai sesudah B dibuka: toast tetap sampai, hasil tidak tampil di B, pulih saat kembali ke A', async () => {
    const tunda = tundaPerId<{ status: string; latency_ms: number }>();
    mockTestModel.mockImplementation((_id: string, nama: string) =>
      tunda.impl(nama),
    );
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');

    // Operator membuka provider B sebelum uji A selesai. Daftar
    // model B sengaja memuat id pemetaan yang sama — hasil A
    // tetap tidak boleh tampil di panel B.
    await bukaDrawer('Provider Beta');
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });

    await act(async () => {
      tunda.selesaikan('model-alpha', { status: 'healthy', latency_ms: 10 });
    });
    // Toast penyelesaian tetap disampaikan…
    expect(useToast().toast.success).toHaveBeenCalledWith(
      expect.stringContaining('model-alpha'),
      expect.anything(),
    );
    // …tetapi hasil tidak menempel di panel provider B.
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();

    // Kembali ke A: hasil uji pulih di model pemrakarsanya.
    await bukaDrawer('Provider Alpha');
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('simulasi selesai selagi laci tertutup: masukan + hasil pulih saat laci dibuka lagi', async () => {
    const modelKatalog: Model = {
      id: 'm-1',
      model_id: 'gpt-5',
      display_name: 'GPT-5',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
    };
    const hasilSimulasi: SimulasiRoutingHasil = {
      hipotesis: true,
      dihitung_at: '2026-12-18T00:00:00Z',
      model: { id: 'm-1', model_id: 'gpt-5', aktif: true },
      aturan: { id: 'r-1', name: 'Utama', strategy: 'priority', combo: false },
      strategi: 'priority',
      masukan: {
        model_id: 'gpt-5',
        capabilities: [],
        streaming: true,
        input_tokens: 0,
        output_tokens: 0,
      },
      kandidat: [
        {
          urutan: 1,
          provider_id: 'p-a',
          provider_name: 'Provider A',
          upstream_model_name: 'gpt-5-a',
          prioritas: 1,
          bobot_efektif: 1,
          maks_konteks: null,
          supports_vision: null,
          supports_reasoning: null,
          latensi_ms: null,
          biaya_usd: null,
        },
      ],
      gugur: [],
      catatan: [],
    };
    mockRoutingListAll.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
    let selesaikanSimulasi!: (v: SimulasiRoutingHasil) => void;
    mockSimulate.mockImplementation(
      () =>
        new Promise<SimulasiRoutingHasil>((res) => {
          selesaikanSimulasi = res;
        }),
    );
    render(bungkus(<RoutingRules />));
    await screen.findByText('Belum Ada Aturan Perutean Aktif');
    fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
    const laci = (await screen.findAllByRole('dialog')).find((d) =>
      within(d).queryByText('-- Pilih Model --'),
    )!;
    const pemicu = within(laci).getByText('-- Pilih Model --').closest('button');
    fireEvent.click(pemicu!);
    fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
    fireEvent.click(within(laci).getByLabelText(/Streaming/));
    fireEvent.click(
      within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
    );
    expect(mockSimulate).toHaveBeenCalledWith(
      expect.objectContaining({ model_id: 'gpt-5', streaming: true }),
    );

    // Laci ditutup selagi lari berjalan; penyelesaian tetap mendarat.
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    expect(screen.queryByTestId('panel-simulasi-routing')).toBeNull();
    await act(async () => {
      selesaikanSimulasi(hasilSimulasi);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
    const laciLagi = await screen.findByRole('dialog');
    expect(within(laciLagi).getByText('Provider A')).toBeInTheDocument();
    expect(
      within(laciLagi).getByText(/Aturan yang cocok: Utama/),
    ).toBeInTheDocument();
    expect(within(laciLagi).getByLabelText(/Streaming/)).toBeChecked();
    expect(
      within(laciLagi).getByRole('button', { name: 'Jalankan Simulasi' }),
    ).not.toBeDisabled();
  });

  it('hapus provider A selesai sesudah B dibuka: laci B tidak ikut tertutup', async () => {
    const tunda = tundaPerId<Record<string, never>>();
    mockDeleteProvider.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    expect(mockDeleteProvider).toHaveBeenCalledWith('prov-a');

    await bukaDrawer('Provider Beta');
    const laci = await screen.findByRole('dialog');
    expect(within(laci).getAllByText('Provider Beta').length).toBeGreaterThan(0);

    await act(async () => {
      tunda.selesaikan('prov-a', {});
    });
    const laciSesudah = screen.getByRole('dialog');
    expect(within(laciSesudah).getAllByText('Provider Beta').length).toBeGreaterThan(0);
  });

  it('ubah strategi A selesai sesudah B dibuka: seleksi B tidak tertimpa objek A', async () => {
    const tunda = tundaPerId<Record<string, never>>();
    mockSetCredentialStrategy.mockImplementation((id: string) =>
      tunda.impl(id),
    );
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Priority Failover/ }),
    );
    expect(mockSetCredentialStrategy).toHaveBeenCalledWith(
      'prov-a',
      'priority',
    );

    await bukaDrawer('Provider Beta');
    await act(async () => {
      tunda.selesaikan('prov-a', {});
    });
    const laci = screen.getByRole('dialog');
    expect(within(laci).getAllByText('Provider Beta').length).toBeGreaterThan(0);
    expect(within(laci).queryByText('Provider Alpha')).toBeNull();
  });

  it('preset proxy A berjalan tidak mengunci ubin preset provider B', async () => {
    const tunda = tundaPerId<Record<string, never>>();
    mockUpdateProvider.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Direct \(Tanpa Proxy\)/ }),
    );
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: '',
    });

    await bukaDrawer('Provider Beta');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    const ubinB = await screen.findByRole('button', {
      name: /Direct \(Tanpa Proxy\)/,
    });
    expect(ubinB).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(ubinB);
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-b', {
      egress_pool_id: '',
    });

    await act(async () => {
      tunda.selesaikan('prov-a', {});
      tunda.selesaikan('prov-b', {});
    });
  });

  it('kuota sesi selesai sesudah tab unmount: hasil pulih saat tab dipasang lagi', async () => {
    const sesi = {
      id: 'sesi-1',
      provider_id: 'prov-a',
      credential_id: 'cred-1',
      account_email: 'akun@example.com',
      client_id: 'client-uji',
      redirect_uri: 'https://example.com/callback',
      scopes: [],
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    let selesaikanKuota!: (v: KuotaSesi) => void;
    const apiStub = {
      credentials: { setEgressPool: vi.fn(async () => ({})) },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(
          () =>
            new Promise<KuotaSesi>((res) => {
              selesaikanKuota = res;
            }),
        ),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    } as unknown as typeof ApiClient;

    // Harness memegang kuotaPerSesi seperti halaman Providers;
    // tab dipasang/dilepas seperti pindah tab atau tutup laci.
    function HarnessKuota() {
      const [kuotaPerSesi, setKuotaPerSesi] = useState<
        Record<string, { memuat: boolean; data?: KuotaSesi; galat?: boolean }>
      >({});
      const [tabTerpasang, setTabTerpasang] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setTabTerpasang((v) => !v)}>
            alihkan tab
          </button>
          {tabTerpasang && (
            <CredentialsTab
              selectedProvider={PROV_A}
              credentials={[]}
              oauthSessions={[sesi]}
              handleToggleKey={vi.fn()}
              handleDeleteKey={vi.fn()}
              loadProviderDetails={vi.fn(async () => {})}
              toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
              confirmModal={vi.fn(async () => true)}
              api={apiStub}
              copyWithFeedback={vi.fn()}
              kuotaPerSesi={kuotaPerSesi}
              setKuotaPerSesi={setKuotaPerSesi}
            />
          )}
        </>
      );
    }
    render(<HarnessKuota />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    // Tab dilepas selagi muat berjalan, lalu muat selesai.
    fireEvent.click(screen.getByRole('button', { name: 'alihkan tab' }));
    await act(async () => {
      selesaikanKuota({
        session_id: 'sesi-1',
        account_email: 'akun@example.com',
        status: 'ok',
        diambil_pada: new Date().toISOString(),
        dari_cache: false,
        groups: [],
      } as KuotaSesi);
    });
    fireEvent.click(screen.getByRole('button', { name: 'alihkan tab' }));
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
  });

  it('simpan tambah model A selesai sesudah modal dibuka untuk B: draf B tidak terhapus, modal B tidak tertutup', async () => {
    let selesaikanSimpan!: (v: Record<string, never>) => void;
    const addModel = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanSimpan = res;
        }),
    );
    const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
    const propsModal = {
      onClose: vi.fn(),
      loadProviderDetails: vi.fn(async () => {}),
      toast,
      api: { providers: { addModel } } as unknown as typeof ApiClient,
    };
    const { rerender } = render(
      <AddModelModal isOpen selectedProvider={PROV_A} {...propsModal} />,
    );
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-untuk-a' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    expect(addModel).toHaveBeenCalledWith('prov-a', 'model-untuk-a');

    // Modal ditutup lalu dibuka lagi untuk provider B + draf baru.
    rerender(
      <AddModelModal isOpen={false} selectedProvider={PROV_A} {...propsModal} />,
    );
    rerender(<AddModelModal isOpen selectedProvider={PROV_B} {...propsModal} />);
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'draf-untuk-b' },
    });

    await act(async () => {
      selesaikanSimpan({});
    });
    expect(toast.success).toHaveBeenCalled();
    expect(propsModal.onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/ID Model/)).toHaveValue('draf-untuk-b');
  });
});

describe('PR #282 review 6445528173 — generasi konfigurasi + reset simulasi + sapuan', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const bukaDrawerAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  const ujiModelSukses = async () => {
    const uji = await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  };

  const ubahUrlDasar = async (urlBaru: string) => {
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: urlBaru },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
  };

  const kembaliKeTabModel = async () => {
    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockUpdateProvider.mockResolvedValue({});
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockCredentialToggle.mockResolvedValue({});
    mockRoutingToggle.mockResolvedValue({});
  });

  it('URL upstream berubah: hasil uji sukses lama tidak tampil di samping endpoint baru', async () => {
    render(bungkus(<Providers />));
    await ujiModelSukses();

    const provBaru = { ...PROV_A, base_url: 'https://api-baru.example.com/v2' };
    mockListAll.mockResolvedValue({ items: [provBaru, PROV_B] });
    await ubahUrlDasar('https://api-baru.example.com/v2');
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-a',
      expect.objectContaining({ base_url: 'https://api-baru.example.com/v2' }),
    );

    await kembaliKeTabModel();
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('uji selesai sesudah URL berubah: toast + baris model berlabel konfigurasi lama, bukan verifikasi kini (review 6452445830+6453040817)', async () => {
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    render(bungkus(<Providers />));
    const uji = await bukaDrawerAlpha();
    fireEvent.click(uji);
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');

    const provBaru = { ...PROV_A, base_url: 'https://api-baru.example.com/v2' };
    mockListAll.mockResolvedValue({ items: [provBaru, PROV_B] });
    await ubahUrlDasar('https://api-baru.example.com/v2');

    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    // Inferensi berbayar asal sudah terkirim: hasilnya tetap
    // dilaporkan, berlabel konfigurasi lama/belum terverifikasi.
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('model-alpha') &&
          String(pesan).includes('hasil konfigurasi lama') &&
          String(pesan).includes('konfigurasi kini belum terverifikasi'),
      ),
    ).toBe(true);

    // Review 6453040817: tersimpan awet di baris model berlabel
    // konfigurasi lama/belum terverifikasi — bukan verifikasi
    // konfigurasi kini, dan tidak hilang bila toast terlewat.
    await kembaliKeTabModel();
    expect(
      await screen.findByText(
        /Uji ok · 10 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
  });

  it('sapuan: preset egress berubah menginvalidasi hasil uji jalur lama', async () => {
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    render(bungkus(<Providers />));
    await ujiModelSukses();

    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Alpha/ }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: 'pool-a',
    });

    await kembaliKeTabModel();
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('sapuan: toggle kredensial menginvalidasi hasil uji pool lama', async () => {
    const kredensial: Credential = {
      id: 'cred-1',
      provider_id: 'prov-a',
      label: 'Kunci Utama',
      masked_hint: 'sk-…1234',
      enabled: true,
      is_primary: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    render(bungkus(<Providers />));
    await ujiModelSukses();

    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Nonaktifkan kunci API ke mode siaga',
        }),
      );
    });
    expect(mockCredentialToggle).toHaveBeenCalledWith('prov-a', 'cred-1', false);

    await kembaliKeTabModel();
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('sapuan: probe selesai sesudah URL berubah dilaporkan berlabel konfigurasi lama, bukan sehat kini', async () => {
    let selesaikanProbe!: (v: { status: string; latency_ms: number }) => void;
    mockProbe.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanProbe = res;
        }),
    );
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji latensi koneksi Provider Alpha',
      }),
    );
    expect(mockProbe).toHaveBeenCalledWith('prov-a');

    await bukaDrawerAlpha();
    // Ronde 13 temuan 5: GET pasca-probe mengembalikan
    // URL B bersama status+latensi probe konfigurasi A.
    const provBaru = {
      ...PROV_A,
      base_url: 'https://api-baru.example.com/v2',
      last_health_status: 'healthy',
      last_latency_ms: 10,
    } as Provider;
    mockListAll.mockResolvedValue({ items: [provBaru, PROV_B] });
    await ubahUrlDasar('https://api-baru.example.com/v2');

    await act(async () => {
      selesaikanProbe({ status: 'healthy', latency_ms: 10 });
    });
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    // Hasil permintaan asal tetap dilaporkan berlabel lama;
    // tidak ada pengumuman sehat tanpa label itu.
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('Probe') &&
          String(pesan).includes('hasil konfigurasi lama'),
      ),
    ).toBe(true);
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('Probe') &&
          !String(pesan).includes('hasil konfigurasi lama'),
      ),
    ).toBe(false);
    // Kartu/drawer/KPI tidak mengklaim URL baru sehat.
    const kartu = screen.getByTestId('provider-card-Provider Alpha');
    expect(kartu.textContent).toContain('Netral');
    expect(kartu.textContent).not.toContain('Sehat');
    expect(kartu.textContent).not.toContain('10 ms');
    expect(screen.getByText('BELUM DIUJI')).toBeInTheDocument();
    expect(screen.getByTestId('ringkasan-penyedia').textContent).toContain(
      '0 / 2',
    );
    // Probe segar terpasang membersihkan penanda.
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 12 });
    mockListAll.mockResolvedValue({
      items: [{ ...provBaru, last_latency_ms: 12 }, PROV_B],
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Uji latensi koneksi Provider Alpha',
        }),
      );
    });
    expect(
      screen.getByTestId('provider-card-Provider Alpha').textContent,
    ).toContain('Sehat');
    expect(
      screen.getByTestId('provider-card-Provider Alpha').textContent,
    ).toContain('12 ms');
    expect(screen.getByText(/SEHAT \(12 ms\)/)).toBeInTheDocument();
    expect(screen.getByTestId('ringkasan-penyedia').textContent).toContain(
      '1 / 2',
    );
  });

  it('loadRules sukses sesudah toggle: hasil simulasi lama hilang, masukan bertahan, lari berjalan dibuang', async () => {
    const modelKatalog: Model = {
      id: 'm-1',
      model_id: 'gpt-5',
      display_name: 'GPT-5',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
    };
    const buatAturan = (enabled: boolean): RoutingRule => ({
      id: 'r-1',
      name: 'Utama',
      description: '',
      priority: 50,
      match_model_id: 'm-1',
      match_capabilities: [],
      strategy: 'priority',
      max_attempts: 1,
      backoff_ms: 200,
      failure_threshold: 5,
      open_duration_ms: 30000,
      half_open_probes: 2,
      enabled,
      created_at: '',
      updated_at: '',
    });
    const hasilSimulasi: SimulasiRoutingHasil = {
      hipotesis: true,
      dihitung_at: '2026-12-18T00:00:00Z',
      model: { id: 'm-1', model_id: 'gpt-5', aktif: true },
      aturan: { id: 'r-1', name: 'Utama', strategy: 'priority', combo: false },
      strategi: 'priority',
      masukan: {
        model_id: 'gpt-5',
        capabilities: [],
        streaming: false,
        input_tokens: 0,
        output_tokens: 0,
      },
      kandidat: [
        {
          urutan: 1,
          provider_id: 'p-a',
          provider_name: 'Provider A',
          upstream_model_name: 'gpt-5-a',
          prioritas: 1,
          bobot_efektif: 1,
          maks_konteks: null,
          supports_vision: null,
          supports_reasoning: null,
          latensi_ms: null,
          biaya_usd: null,
        },
      ],
      gugur: [],
      catatan: [],
    };
    let aturanAktif = true;
    mockRoutingListAll.mockImplementation(async () => ({
      items: [buatAturan(aturanAktif)],
    }));
    mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    mockSimulate.mockResolvedValue(hasilSimulasi);
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Utama')).toBeInTheDocument();

    const bukaSimulasi = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
      return screen.findByRole('dialog');
    };
    let laci = await bukaSimulasi();
    const pemicu = within(laci).getByText('-- Pilih Model --').closest('button');
    fireEvent.click(pemicu!);
    fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
    await act(async () => {
      fireEvent.click(
        within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
      );
    });
    expect(within(laci).getByText('Provider A')).toBeInTheDocument();

    // Tutup laci, toggle aturan: loadRules sukses mereset hasil.
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    aturanAktif = false;
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Nonaktifkan aturan Utama' }),
      );
    });
    expect(mockRoutingToggle).toHaveBeenCalledWith('r-1', false);

    laci = await bukaSimulasi();
    expect(within(laci).queryByText('Provider A')).toBeNull();
    // Masukan bertahan: model terpilih tetap gpt-5.
    expect(within(laci).getByText(/gpt-5/)).toBeInTheDocument();

    // Lari kedua berjalan, lalu toggle lagi: penyelesaian lari
    // lama sesudah reset tidak mendaratkan hasil.
    let selesaikanSimulasi!: (v: SimulasiRoutingHasil) => void;
    mockSimulate.mockImplementation(
      () =>
        new Promise<SimulasiRoutingHasil>((res) => {
          selesaikanSimulasi = res;
        }),
    );
    fireEvent.click(
      within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
    );
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    aturanAktif = true;
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Aktifkan aturan Utama' }),
      );
    });
    await act(async () => {
      selesaikanSimulasi(hasilSimulasi);
    });
    laci = await bukaSimulasi();
    expect(within(laci).queryByText('Provider A')).toBeNull();
    expect(
      within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
    ).not.toBeDisabled();
  });

  it('sapuan: refresh token mengosongkan panel kuota + membuang muat kuota berjalan', async () => {
    const sesi = {
      id: 'sesi-1',
      provider_id: 'prov-a',
      credential_id: 'cred-1',
      account_email: 'akun@example.com',
      client_id: 'client-uji',
      redirect_uri: 'https://example.com/callback',
      scopes: [],
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    const penyelesaiKuota: Array<(v: KuotaSesi) => void> = [];
    const onMutasi = vi.fn();
    const apiStub = {
      credentials: { setEgressPool: vi.fn(async () => ({})) },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(
          () =>
            new Promise<KuotaSesi>((res) => {
              penyelesaiKuota.push(res);
            }),
        ),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    } as unknown as typeof ApiClient;
    const dataKuota = {
      session_id: 'sesi-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: new Date().toISOString(),
      dari_cache: false,
      groups: [],
    } as KuotaSesi;

    function HarnessKuota() {
      const [kuotaPerSesi, setKuotaPerSesi] = useState<
        Record<string, { memuat: boolean; data?: KuotaSesi; galat?: boolean }>
      >({});
      return (
        <CredentialsTab
          selectedProvider={PROV_A}
          credentials={[]}
          oauthSessions={[sesi]}
          handleToggleKey={vi.fn()}
          handleDeleteKey={vi.fn()}
          loadProviderDetails={vi.fn(async () => {})}
          onMutasiKredensial={onMutasi}
          toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
          confirmModal={vi.fn(async () => true)}
          api={apiStub}
          copyWithFeedback={vi.fn()}
          kuotaPerSesi={kuotaPerSesi}
          setKuotaPerSesi={setKuotaPerSesi}
        />
      );
    }
    render(<HarnessKuota />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    await act(async () => {
      penyelesaiKuota[0](dataKuota);
    });
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();

    // Refresh token: panel kuota token lama hilang + halaman
    // diberi tahu provider pemrakarsa mutasi pool.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Segarkan token akses OAuth sekarang',
        }),
      );
    });
    expect(
      screen.queryByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeNull();
    expect(onMutasi).toHaveBeenCalledWith('prov-a');

    // Muat kuota berjalan lalu refresh lagi: penyelesaian muat
    // lama tidak menghidupkan panel.
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Segarkan token akses OAuth sekarang',
        }),
      );
    });
    await act(async () => {
      penyelesaiKuota[1](dataKuota);
    });
    expect(
      screen.queryByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeNull();
  });

  it('sapuan: base_url wizard berubah mengosongkan status uji socket + membuang penyelesaian lama', async () => {
    const penyelesaiFetch: Array<(v: { ok: boolean }) => void> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<{ ok: boolean }>((res) => {
            penyelesaiFetch.push(res);
          }),
      ),
    );
    try {
      const apiStub = {
        providers: {
          create: vi.fn(async () => PROV_A),
          syncModels: vi.fn(async () => ({ count: 0 })),
          oauthExchange: vi.fn(),
        },
        credentials: { create: vi.fn(async () => ({})) },
      };
      const { result } = renderHook(
        () =>
          useSubmitProviderBaru({
            isOpen: false,
            onClose: vi.fn(),
            initialPreset: null,
            providers: [],
            isProvidersError: false,
            isPoolsError: false,
            loadData: vi.fn(async () => {}),
            handleOpenDrawer: vi.fn(),
            toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
            api: apiStub as never,
            t: ((kunci: string) => kunci) as never,
            tJamak: ((_satu: string, lain: string) => lain) as never,
            confirmModal: vi.fn(async () => true) as never,
          }),
        {
          wrapper: ({ children }) => (
            <QueryClientProvider
              client={
                new QueryClient({
                  defaultOptions: { queries: { retry: false } },
                })
              }
            >
              {children}
            </QueryClientProvider>
          ),
        },
      );

      // Uji berjalan, base_url diganti, penyelesaian lama dibuang.
      let janjiUji!: Promise<void>;
      act(() => {
        janjiUji = result.current.handleTestSocket();
      });
      expect(result.current.socketTesting).toBe(true);
      act(() => {
        result.current.setNewProv({
          ...result.current.newProv,
          base_url: 'https://lain.example.com/v1',
        });
      });
      expect(result.current.socketPingStatus).toBeNull();
      await act(async () => {
        penyelesaiFetch[0]({ ok: true });
        await janjiUji;
      });
      expect(result.current.socketPingStatus).toBeNull();

      // Uji URL baru sukses, lalu edit URL lagi: status hilang.
      act(() => {
        janjiUji = result.current.handleTestSocket();
      });
      await act(async () => {
        penyelesaiFetch[1]({ ok: true });
        await janjiUji;
      });
      expect(result.current.socketPingStatus?.ok).toBe(true);
      act(() => {
        result.current.setNewProv({
          ...result.current.newProv,
          base_url: 'https://ketiga.example.com/v1',
        });
      });
      expect(result.current.socketPingStatus).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('PR #282 review 6446646794 — invalidasi sebelum muat ulang + generasi kuota + pending socket', () => {
  const sesiOAuth = {
    id: 'sesi-1',
    provider_id: 'prov-a',
    credential_id: 'cred-1',
    account_email: 'akun@example.com',
    client_id: 'client-uji',
    redirect_uri: 'https://example.com/callback',
    scopes: [],
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as OAuthSession;

  const apiTabStub = () =>
    ({
      credentials: {
        setEgressPool: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
        oauthExchange: vi.fn(async () => ({ account_email: 'akun@example.com' })),
      },
    }) as unknown as typeof ApiClient;

  it('toggle + hapus sesi OAuth dan tambah kredensial: onMutasiKredensial sebelum loadProviderDetails', async () => {
    const urutan: string[] = [];
    const propsTab = {
      selectedProvider: PROV_A,
      credentials: [],
      handleToggleKey: vi.fn(),
      handleDeleteKey: vi.fn(),
      loadProviderDetails: vi.fn(async () => {
        urutan.push('muat');
      }),
      onMutasiKredensial: vi.fn(async () => {
        urutan.push('mutasi');
      }),
      toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
      confirmModal: vi.fn(async () => true),
      api: apiTabStub(),
      copyWithFeedback: vi.fn(),
    };

    const { unmount } = render(
      <CredentialsTab {...propsTab} oauthSessions={[sesiOAuth]} />,
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Nonaktifkan akun OAuth ke mode siaga',
        }),
      );
    });
    expect(urutan).toEqual(['mutasi', 'muat']);

    urutan.length = 0;
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus akun OAuth dari pool' }),
      );
    });
    expect(urutan).toEqual(['mutasi', 'muat']);
    unmount();

    urutan.length = 0;
    render(<CredentialsTab {...propsTab} oauthSessions={[]} />);
    fireEvent.click(
      screen.getByRole('button', { name: /Tambah Kunci API Pertama/ }),
    );
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-baru' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial/ }));
    });
    expect(urutan).toEqual(['mutasi', 'muat']);
  });

  it('generasi kuota milik halaman: invalidasi instance tab baru membuang muat kuota instance lama', async () => {
    const penyelesaiKuota: Array<(v: KuotaSesi) => void> = [];
    const apiStub = apiTabStub() as unknown as {
      providers: { oauthSessionQuota: ReturnType<typeof vi.fn> };
    };
    apiStub.providers.oauthSessionQuota = vi.fn(
      () =>
        new Promise<KuotaSesi>((res) => {
          penyelesaiKuota.push(res);
        }),
    );
    const dataKuota = {
      session_id: 'sesi-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: new Date().toISOString(),
      dari_cache: false,
      groups: [],
    } as KuotaSesi;

    // Pemilik kuotaPerSesi + generasinya: halaman. Instance tab
    // berganti lewat key (unmount/remount seperti pindah tab).
    function HarnessKuotaBersama() {
      const [kuotaPerSesi, setKuotaPerSesi] = useState<
        Record<string, { memuat: boolean; data?: KuotaSesi; galat?: boolean }>
      >({});
      const generasiKuotaRef = useRef<Map<string, number>>(new Map());
      const [instansi, setInstansi] = useState(1);
      return (
        <>
          <button type="button" onClick={() => setInstansi(2)}>
            Ganti Instansi Tab
          </button>
          <CredentialsTab
            key={instansi}
            selectedProvider={PROV_A}
            credentials={[]}
            oauthSessions={[sesiOAuth]}
            handleToggleKey={vi.fn()}
            handleDeleteKey={vi.fn()}
            loadProviderDetails={vi.fn(async () => {})}
            toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
            confirmModal={vi.fn(async () => true)}
            api={apiStub as unknown as typeof ApiClient}
            copyWithFeedback={vi.fn()}
            kuotaPerSesi={kuotaPerSesi}
            setKuotaPerSesi={setKuotaPerSesi}
            generasiKuotaRef={generasiKuotaRef}
          />
        </>
      );
    }
    render(<HarnessKuotaBersama />);
    // Instance 1 memulai muat kuota (masih berjalan).
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat kuota akun akun@example.com (boleh dari cache)' }),
    );
    // Tab unmount/remount: instance 2 me-refresh token sesi yang
    // sama — invalidasinya wajib membuang muat instance 1.
    fireEvent.click(screen.getByRole('button', { name: 'Ganti Instansi Tab' }));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Segarkan token akses OAuth sekarang',
        }),
      );
    });
    await act(async () => {
      penyelesaiKuota[0](dataKuota);
    });
    expect(
      screen.queryByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeNull();
  });

  it('uji socket: URL berubah selagi berjalan — pending tetap nonaktif, klik diabaikan jujur, hasil lama dibuang', async () => {
    const penyelesaiFetch: Array<(v: { ok: boolean }) => void> = [];
    const fetchMock = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((res) => {
          penyelesaiFetch.push(res);
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const apiStub = {
        providers: {
          create: vi.fn(async () => PROV_A),
          syncModels: vi.fn(async () => ({ count: 0 })),
          oauthExchange: vi.fn(),
        },
        credentials: { create: vi.fn(async () => ({})) },
      };
      const { result } = renderHook(
        () =>
          useSubmitProviderBaru({
            isOpen: false,
            onClose: vi.fn(),
            initialPreset: null,
            providers: [],
            isProvidersError: false,
            isPoolsError: false,
            loadData: vi.fn(async () => {}),
            handleOpenDrawer: vi.fn(),
            toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
            api: apiStub as never,
            t: ((kunci: string) => kunci) as never,
            tJamak: ((_satu: string, lain: string) => lain) as never,
            confirmModal: vi.fn(async () => true) as never,
          }),
        {
          wrapper: ({ children }) => (
            <QueryClientProvider
              client={
                new QueryClient({
                  defaultOptions: { queries: { retry: false } },
                })
              }
            >
              {children}
            </QueryClientProvider>
          ),
        },
      );

      let janjiUji!: Promise<void>;
      act(() => {
        janjiUji = result.current.handleTestSocket();
      });
      expect(result.current.socketTesting).toBe(true);
      expect(result.current.socketPingStatus).toBeNull();

      // URL berubah: hasil terhapus, pending TETAP — tombol
      // nonaktif selaras ref penjaga, klik kedua tidak menerbitkan
      // fetch baru.
      act(() => {
        result.current.setNewProv({
          ...result.current.newProv,
          base_url: 'https://lain.example.com/v1',
        });
      });
      expect(result.current.socketPingStatus).toBeNull();
      expect(result.current.socketTesting).toBe(true);
      await act(async () => {
        await result.current.handleTestSocket();
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Permintaan lama selesai: hasil URL lama dibuang, pending
      // lepas, uji URL baru boleh jalan dan hasilnya tampil.
      await act(async () => {
        penyelesaiFetch[0]({ ok: true });
        await janjiUji;
      });
      expect(result.current.socketTesting).toBe(false);
      expect(result.current.socketPingStatus).toBeNull();
      act(() => {
        janjiUji = result.current.handleTestSocket();
      });
      expect(result.current.socketTesting).toBe(true);
      await act(async () => {
        penyelesaiFetch[1]({ ok: true });
        await janjiUji;
      });
      expect(result.current.socketTesting).toBe(false);
      expect(result.current.socketPingStatus?.ok).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('RoutingRules — reset simulasi segera sesudah mutasi, sebelum loadRules', () => {
    const modelKatalog: Model = {
      id: 'm-1',
      model_id: 'gpt-5',
      display_name: 'GPT-5',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
    };
    const aturan: RoutingRule = {
      id: 'r-1',
      name: 'Utama',
      description: '',
      priority: 50,
      match_model_id: 'm-1',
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
    };
    const hasilSimulasi: SimulasiRoutingHasil = {
      hipotesis: true,
      dihitung_at: '2026-12-18T00:00:00Z',
      model: { id: 'm-1', model_id: 'gpt-5', aktif: true },
      aturan: { id: 'r-1', name: 'Utama', strategy: 'priority', combo: false },
      strategi: 'priority',
      masukan: {
        model_id: 'gpt-5',
        capabilities: [],
        streaming: false,
        input_tokens: 0,
        output_tokens: 0,
      },
      kandidat: [
        {
          urutan: 1,
          provider_id: 'p-a',
          provider_name: 'Provider A',
          upstream_model_name: 'gpt-5-a',
          prioritas: 1,
          bobot_efektif: 1,
          maks_konteks: null,
          supports_vision: null,
          supports_reasoning: null,
          latensi_ms: null,
          biaya_usd: null,
        },
      ],
      gugur: [],
      catatan: [],
    };

    const siapkanSimulasiBerhasil = async () => {
      render(bungkus(<RoutingRules />));
      expect(await screen.findByText('Utama')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
      const laci = await screen.findByRole('dialog');
      const pemicu = within(laci).getByText('-- Pilih Model --').closest('button');
      fireEvent.click(pemicu!);
      fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
      await act(async () => {
        fireEvent.click(
          within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
        );
      });
      expect(within(laci).getByText('Provider A')).toBeInTheDocument();
      fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    };

    const bukaSimulasi = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
      return screen.findByRole('dialog');
    };

    beforeEach(() => {
      vi.clearAllMocks();
      mockRoutingListAll.mockResolvedValue({ items: [aturan] });
      mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
      mockListAll.mockResolvedValue({ items: [PROV_A] });
      mockSimulate.mockResolvedValue(hasilSimulasi);
      mockRoutingToggle.mockResolvedValue({});
      mockRoutingCreate.mockResolvedValue({});
      mockRoutingDelete.mockResolvedValue({});
    });

    it('toggle aturan + muat ulang GAGAL: hasil simulasi lama tetap hilang, lari berjalan dibuang', async () => {
      await siapkanSimulasiBerhasil();

      // Muat ulang sesudah toggle gagal: reset tidak menunggu
      // keberhasilan loadRules.
      mockRoutingListAll.mockRejectedValue(new Error('jaringan putus'));
      await act(async () => {
        fireEvent.click(
          screen.getByRole('switch', { name: 'Nonaktifkan aturan Utama' }),
        );
      });
      expect(mockRoutingToggle).toHaveBeenCalledWith('r-1', false);
      let laci = await bukaSimulasi();
      expect(within(laci).queryByText('Provider A')).toBeNull();
      expect(within(laci).getByText(/gpt-5/)).toBeInTheDocument();

      // Pulihkan daftar (toggle terkunci selama daftar basi),
      // lalu lari berjalan + toggle dengan muat ulang
      // menggantung: penyelesaian lari lama yang tiba sebelum
      // muat ulang selesai tidak mendaratkan hasil.
      fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
      mockRoutingListAll.mockResolvedValue({ items: [aturan] });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Muat Ulang|Coba Lagi/i }));
      });
      laci = await bukaSimulasi();
      let selesaikanSimulasi!: (v: SimulasiRoutingHasil) => void;
      mockSimulate.mockImplementation(
        () =>
          new Promise<SimulasiRoutingHasil>((res) => {
            selesaikanSimulasi = res;
          }),
      );
      fireEvent.click(
        within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
      );
      fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
      let selesaikanDaftar!: (v: { items: RoutingRule[] }) => void;
      mockRoutingListAll.mockImplementation(
        () =>
          new Promise<{ items: RoutingRule[] }>((res) => {
            selesaikanDaftar = res;
          }),
      );
      await act(async () => {
        fireEvent.click(
          screen.getByRole('switch', { name: 'Nonaktifkan aturan Utama' }),
        );
      });
      await act(async () => {
        selesaikanSimulasi(hasilSimulasi);
      });
      await act(async () => {
        selesaikanDaftar({ items: [{ ...aturan, enabled: false }] });
      });
      laci = await bukaSimulasi();
      expect(within(laci).queryByText('Provider A')).toBeNull();
      expect(
        within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
      ).not.toBeDisabled();
    });

    it('hapus aturan + buat aturan via drawer (onSuccess) + muat ulang GAGAL: hasil simulasi hilang', async () => {
      await siapkanSimulasiBerhasil();
      mockRoutingListAll.mockRejectedValue(new Error('jaringan putus'));

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: /Hapus Aturan Utama|Hapus aturan Utama/ }),
        );
      });
      expect(mockRoutingDelete).toHaveBeenCalledWith('r-1');
      let laci = await bukaSimulasi();
      expect(within(laci).queryByText('Provider A')).toBeNull();
      // Hasilkan lagi hasil simulasi untuk jalur drawer.
      await act(async () => {
        fireEvent.click(
          within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
        );
      });
      expect(within(laci).getByText('Provider A')).toBeInTheDocument();
      fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));

      // Buat aturan lewat drawer: onSuccess mereset sebelum
      // loadRules yang gagal.
      fireEvent.click(screen.getAllByRole('button', { name: /Tambah Aturan/i })[0]);
      fireEvent.change(await screen.findByLabelText(/Nama Aturan/), {
        target: { value: 'cadangan' },
      });
      fireEvent.click(screen.getByLabelText(/Target Model/));
      fireEvent.click(await screen.findByRole('option', { name: /GPT-5/ }));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/i }));
      });
      expect(mockRoutingCreate).toHaveBeenCalledTimes(1);
      laci = await bukaSimulasi();
      expect(within(laci).queryByText('Provider A')).toBeNull();
    });
  });

  it('sapuan: simpan URL SettingsTab menginvalidasi seketika; uji baru sesudah mutasi tidak dibuang muat ulang terlambat', async () => {
    vi.clearAllMocks();
    const model: ProviderModel = {
      id: 'pm-a',
      model_id: 'model-a',
      provider_id: 'prov-a',
      upstream_model_name: 'model-alpha',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [model] });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockUpdateProvider.mockResolvedValue({});
    mockCredentialsList.mockResolvedValue({ items: [] });

    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const tombolUji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // Muat ulang daftar sesudah simpan menggantung: invalidasi
    // hasil lama tidak boleh menunggunya.
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    mockListAll.mockImplementation(
      () =>
        new Promise<{ items: Provider[] }>((res) => {
          selesaikanDaftar = res;
        }),
    );
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://api-baru.example.com/v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await act(async () => {});
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-a',
      expect.objectContaining({ base_url: 'https://api-baru.example.com/v2' }),
    );

    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();

    // Uji konfigurasi baru sebelum muat ulang tiba: hasilnya
    // sah dan tidak dibuang saat muat ulang akhirnya mendarat.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      );
    });
    expect(mockTestModel).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    await act(async () => {
      selesaikanDaftar({
        items: [
          { ...PROV_A, base_url: 'https://api-baru.example.com/v2' },
          PROV_B,
        ],
      });
    });
    // Hasil uji konfigurasi baru tetap ada di tab Model sesudah
    // muat ulang mendarat.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });
});

describe('PR #282 review 6447791558 — galat refresh, daftar basi, paralel, snapshot', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });
  const sesiOAuth = {
    id: 'sesi-1',
    provider_id: 'prov-a',
    credential_id: 'cred-1',
    account_email: 'akun@example.com',
    client_id: 'client-uji',
    redirect_uri: 'https://example.com/callback',
    scopes: [],
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as OAuthSession;

  const bukaDrawer = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha')],
    });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockUpdateProvider.mockResolvedValue({});
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockRefreshOAuth.mockResolvedValue({});
    mockDeleteModel.mockResolvedValue({});
  });

  it('refresh token GAGAL: riwayat uji sukses lama hilang + rincian dimuat ulang', async () => {
    mockListOAuthSessions.mockResolvedValue({ items: [sesiOAuth] });
    mockRefreshOAuth.mockRejectedValue(new Error('sesi dinonaktifkan server'));
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    const tombolUji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    const muatModelSebelum = mockModels.mock.calls.length;

    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Segarkan token akses OAuth sekarang',
        }),
      );
    });
    expect(mockRefreshOAuth).toHaveBeenCalledWith('prov-a', 'sesi-1');
    // Rincian dimuat ulang membaca status sesi sebenarnya.
    expect(mockModels.mock.calls.length).toBeGreaterThan(muatModelSebelum);

    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('daftar cache pra-mutasi sesudah preset egress: pindah provider tidak membuang uji konfigurasi baru', async () => {
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    // Review 6448865019: yang sah ditolak adalah daftar yang
    // permintaannya DIMULAI sebelum mutasi preset dicatat —
    // di sini cache daftar pra-mutasi (egress lama) yang masih
    // tampil selagi bacaan konfirmasi pasca-mutasi belum tiba.
    // Bacaan yang dimulai sesudah mutasi adalah keadaan server
    // kini (lihat describe review 6448865019 di bawah).
    let selesaikanKonfirmasi!: (v: { items: Provider[] }) => void;
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) {
        return Promise.resolve({ items: [PROV_A, PROV_B] });
      }
      if (panggilanDaftar === 2) {
        return new Promise<{ items: Provider[] }>((res) => {
          selesaikanKonfirmasi = res;
        });
      }
      return Promise.resolve({
        items: [{ ...PROV_A, egress_pool_id: 'pool-a' }, PROV_B],
      });
    });
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    // Preset dipilih; bacaan konfirmasi pasca-mutasi (panggilan
    // daftar ke-2) digantung, cache daftar masih pra-mutasi.
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Alpha/ }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: 'pool-a',
    });
    expect(panggilanDaftar).toBe(2);
    expect(
      screen.getByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Uji konfigurasi baru (pool Alpha) dimulai, lalu operator
    // pindah ke provider B dan kembali ke A lewat kartu daftar
    // pra-mutasi (egress lama) selagi konfirmasi belum tiba.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');
    await bukaDrawer('Provider Beta');
    await bukaDrawer('Provider Alpha');
    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    // Hasil + toast uji konfigurasi baru tidak dibuang daftar
    // pra-mutasi, dan objek terpilih tetap pool baru.
    expect(useToast().toast.success).toHaveBeenCalledWith(
      expect.stringContaining('model-alpha'),
      expect.anything(),
    );
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    expect(
      await screen.findByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    // Bacaan konfirmasi pasca-mutasi tiba berisi pool baru:
    // overlay gugur sebagai konfirmasi, hasil uji tetap sah.
    await act(async () => {
      selesaikanKonfirmasi({
        items: [{ ...PROV_A, egress_pool_id: 'pool-a' }, PROV_B],
      });
    });
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('invalidasi global dan reload rincian paralel: reload tidak menunggu refetch invalidasi', async () => {
    // CredentialsTab: onMutasiKredensial menggantung (refetch
    // ringkasan belum selesai) — loadProviderDetails tetap jalan.
    let selesaikanMutasi!: () => void;
    const loadProviderDetails = vi.fn(async () => {});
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
    const { unmount } = render(
      <CredentialsTab
        selectedProvider={PROV_A}
        credentials={[]}
        oauthSessions={[sesiOAuth]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={loadProviderDetails}
        onMutasiKredensial={vi.fn(
          () =>
            new Promise<void>((res) => {
              selesaikanMutasi = res;
            }),
        )}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Nonaktifkan akun OAuth ke mode siaga',
      }),
    );
    await act(async () => {});
    expect(loadProviderDetails).toHaveBeenCalledWith('prov-a');
    await act(async () => {
      selesaikanMutasi();
    });
    unmount();

    // AddModelModal: invalidasi katalog menggantung — reload
    // rincian tetap jalan. Review Blacksmith ronde 3
    // temuan 6: segarkanKatalogPemetaan menginvalidasi
    // DUA kunci paralel — satu gerbang promise bersama
    // untuk keduanya, bukan resolver tunggal yang
    // tertimpa panggilan kedua (promise pertama tidak
    // pernah selesai dan finally handler tidak tercapai).
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    let selesaikanInvalidasi!: () => void;
    const gerbangInvalidasi = new Promise<void>((resolve) => {
      selesaikanInvalidasi = resolve;
    });
    const mataInvalidasi = vi
      .spyOn(queryClient, 'invalidateQueries')
      .mockImplementation((() => gerbangInvalidasi) as never);
    const loadModal = vi.fn(async () => {});
    render(
      <QueryClientProvider client={queryClient}>
        <AddModelModal
          isOpen
          onClose={vi.fn()}
          selectedProvider={PROV_A}
          loadProviderDetails={loadModal}
          toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
          api={
            { providers: { addModel: vi.fn(async () => ({})) } } as unknown as typeof ApiClient
          }
        />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByLabelText(/ID Model/), {
      target: { value: 'model-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    await act(async () => {});
    // Kedua kunci katalog diinvalidasi, reload rincian
    // sudah mulai sebelum gerbang dilepas, dan pending
    // simpan masih menahan tombolnya.
    expect(mataInvalidasi).toHaveBeenCalledWith({
      queryKey: ['katalogModel', 'kanonik'],
    });
    expect(mataInvalidasi).toHaveBeenCalledWith({
      queryKey: ['katalogModel', 'pemetaan', 'prov-a'],
    });
    expect(loadModal).toHaveBeenCalledWith('prov-a');
    expect(screen.getByRole('button', { name: /Simpan Model/ })).toBeDisabled();
    await act(async () => {
      selesaikanInvalidasi();
    });
    // Gerbang selesai: handler benar-benar tuntas dan
    // pending dilepas, bukan menggantung di Promise.all.
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Simpan Model/ }),
      ).not.toBeDisabled(),
    );
  });

  it('hapus model: reload rincian paralel dengan invalidasi katalog yang menggantung', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawer('Provider Alpha');
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    const muatSebelum = mockModels.mock.calls.length;
    // Invalidasi katalog menggantung sesudah DELETE berhasil.
    // Ronde 3 temuan 6: satu gerbang bersama untuk kedua
    // kunci katalog; kunci nonkatalog tetap delegasi ke
    // invalidasi asli.
    let selesaikanInvalidasi!: () => void;
    const gerbangInvalidasi = new Promise<void>((resolve) => {
      selesaikanInvalidasi = resolve;
    });
    const invalidasiAsli = queryClient.invalidateQueries.bind(queryClient);
    const mataInvalidasi = vi
      .spyOn(queryClient, 'invalidateQueries')
      .mockImplementation(((
        opsi: { queryKey?: unknown[] },
      ) => {
        if (opsi?.queryKey?.[0] === 'katalogModel') {
          return gerbangInvalidasi;
        }
        return invalidasiAsli(opsi as never);
      }) as never);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');
    // Kedua kunci katalog diinvalidasi dan rincian sudah
    // dimuat ulang walau refetch katalog belum selesai;
    // pending hapus masih menahan tombolnya.
    expect(mataInvalidasi).toHaveBeenCalledWith({
      queryKey: ['katalogModel', 'kanonik'],
    });
    expect(mataInvalidasi).toHaveBeenCalledWith({
      queryKey: ['katalogModel', 'pemetaan', 'prov-a'],
    });
    expect(mockModels.mock.calls.length).toBeGreaterThan(muatSebelum);
    expect(
      screen.getByRole('button', { name: 'Hapus model model-alpha' }),
    ).toBeDisabled();
    await act(async () => {
      selesaikanInvalidasi();
    });
    // Gerbang selesai: pending hapus benar-benar dilepas.
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      ).not.toBeDisabled(),
    );
  });

  it('simpan URL bersamaan preset egress: snapshot lama tidak menimpa pool baru', async () => {
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    // Daftar membaca keadaan server apa adanya (review
    // 6448865019: bacaan pasca-mutasi adalah kenyataan kini) —
    // pool baru terbaca sesudah preset terapan, URL baru
    // sesudah simpan selesai; yang diuji di sini gabungan field
    // parsialnya, bukan daftar basi tanpa batas.
    let egressServer: string | undefined;
    let urlServer = PROV_A.base_url;
    mockListAll.mockImplementation(() =>
      Promise.resolve({
        items: [
          { ...PROV_A, egress_pool_id: egressServer, base_url: urlServer },
          PROV_B,
        ],
      }),
    );
    let selesaikanSimpan!: (v: Record<string, never>) => void;
    mockUpdateProvider.mockImplementation(
      (
        _id: string,
        data: { egress_pool_id?: string; base_url?: string },
      ) => {
        if (data.egress_pool_id !== undefined) {
          egressServer = data.egress_pool_id || undefined;
          return Promise.resolve({});
        }
        return new Promise<Record<string, never>>((res) => {
          selesaikanSimpan = (v) => {
            urlServer = data.base_url ?? urlServer;
            res(v);
          };
        });
      },
    );
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://api-baru.example.com/v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await act(async () => {});
    // Preset egress selesai selagi simpan URL berjalan.
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Alpha/ }),
      );
    });
    expect(
      screen.getByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    // Simpan URL selesai belakangan: pool tidak tertimpa
    // snapshot sebelum preset, URL baru tetap terpasang.
    await act(async () => {
      selesaikanSimpan({});
    });
    expect(
      screen.getByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('URL Dasar Endpoint')).toHaveValue(
      'https://api-baru.example.com/v2',
    );
  });

  it('sapuan: ubah jalur egress kredensial GAGAL tetap menginvalidasi + reload', async () => {
    const onMutasi = vi.fn(async () => {});
    const loadProviderDetails = vi.fn(async () => {});
    const kredensial: Credential = {
      id: 'cred-1',
      provider_id: 'prov-a',
      label: 'Kunci Utama',
      masked_hint: 'sk-…1234',
      enabled: true,
      is_primary: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    const apiStub = {
      credentials: {
        setEgressPool: vi.fn(async () => {
          throw new Error('respons hilang');
        }),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({})),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    } as unknown as typeof ApiClient;
    render(
      <CredentialsTab
        selectedProvider={PROV_A}
        credentials={[kredensial]}
        oauthSessions={[]}
        egressPools={[POOL_A]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={loadProviderDetails}
        onMutasiKredensial={onMutasi}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub}
        copyWithFeedback={vi.fn()}
      />,
    );
    // Pemilih jalur egress kredensial: buka Select kustom lalu
    // pilih Pool Alpha.
    fireEvent.click(
      screen.getByRole('button', {
        name: /Jalur Keluar \(Proksi\) untuk kredensial Kunci Utama/,
      }),
    );
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Pool Alpha/ }));
    });
    expect(onMutasi).toHaveBeenCalledWith('prov-a');
    expect(loadProviderDetails).toHaveBeenCalledWith('prov-a');
  });
});

describe('PR #282 review 6448865019 — versi permintaan daftar vs overlay lokal', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const bukaDrawer = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha')],
    });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockUpdateProvider.mockResolvedValue({});
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  it('bacaan segar kembali ke egress lama diterima: overlay bersih, hasil uji konfigurasi tak aktif hilang', async () => {
    // Bacaan konfirmasi sesudah preset GAGAL, jadi overlay pool
    // baru belum terkonfirmasi saat konsol lain mengembalikan
    // preset ke Direct. Bacaan berikutnya dimulai sesudah
    // mutasi lokal dicatat: isinya (egress lama) adalah
    // kenyataan kini, bukan daftar basi — overlay wajib gugur
    // dan generasi naik membuang hasil uji pool yang tak aktif.
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 2) {
        return Promise.reject(new Error('konfirmasi putus'));
      }
      return Promise.resolve({ items: [PROV_A, PROV_B] });
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Alpha/ }),
      );
    });
    expect(
      screen.getByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Hasil uji konfigurasi pool baru tampil.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      );
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // Konsol lain mengembalikan preset; bacaan segar pasca-
    // mutasi berisi egress lama (muatan identik cache lama).
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['providers'] });
    });
    expect(panggilanDaftar).toBeGreaterThan(2);
    // Hasil uji konfigurasi yang sudah tidak aktif hilang.
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
    // Overlay bersih: ubin kembali Direct, bukan pool lama.
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    expect(
      await screen.findByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('mutasi kembali ke egress lama respons hilang: reload berisi nilai lama membersihkan overlay + menaikkan generasi', async () => {
    // Preset ke pool baru berhasil tetapi bacaan konfirmasinya
    // gagal (overlay belum terkonfirmasi). Operator mengembalikan
    // ke Direct: PUT terapan di server tetapi responsnya hilang
    // (handler masuk jalur galat + reload). Reload pasca-mutasi
    // berisi egress lama wajib membersihkan overlay pool dan
    // menaikkan generasi — uji yang dimulai sesudah galat itu
    // tetapi sebelum reload tiba mengasumsikan pool yang sudah
    // tidak aktif, penyelesaiannya dibuang.
    let panggilanDaftar = 0;
    let selesaikanReload!: (v: { items: Provider[] }) => void;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 2) {
        return Promise.reject(new Error('konfirmasi putus'));
      }
      if (panggilanDaftar === 3) {
        return new Promise<{ items: Provider[] }>((res) => {
          selesaikanReload = res;
        });
      }
      return Promise.resolve({ items: [PROV_A, PROV_B] });
    });
    mockUpdateProvider.mockImplementation(
      (_id: string, data: { egress_pool_id?: string }) => {
        if (data.egress_pool_id === '') {
          return Promise.reject(new Error('respons hilang'));
        }
        return Promise.resolve({});
      },
    );
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Alpha/ }),
      );
    });
    expect(
      screen.getByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Kembali ke Direct: respons hilang, reload digantung.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: '',
    });
    expect(panggilanDaftar).toBe(3);

    // Uji dimulai selagi reload belum tiba (overlay pool masih
    // tampil), lalu reload berisi egress lama tiba.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');
    await act(async () => {
      selesaikanReload({ items: [PROV_A, PROV_B] });
    });
    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    // Penyelesaian uji konfigurasi tak aktif tidak tampil
    // sebagai verifikasi kini; hasil berbayar asal dilaporkan
    // toast + awet berlabel konfigurasi lama di baris model
    // (6452445830 + 6453040817).
    expect(
      await screen.findByText(
        /Uji ok · 10 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
    expect(useToast().toast.success).toHaveBeenCalledWith(
      expect.stringContaining('hasil konfigurasi lama'),
      expect.anything(),
    );
    // Overlay bersih: ubin kembali Direct.
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    expect(
      await screen.findByRole('button', { name: /Pool Alpha/ }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('PR #282 review 6449798751 — keadaan teruji vs terbaca + versi data + overlay non-sidik', () => {
  const buatModel = (nama: string): ProviderModel => ({
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const bukaDrawer = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };

  const ujiModelAlpha = async () => {
    const tombol = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await act(async () => {
      fireEvent.click(tombol);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  };

  // Reload rincian provider yang sama: klik kartu lagi di luar
  // act (findByRole di dalam act memblokir flush muatannya),
  // lalu flush penyelesaian reload-nya.
  const muatUlangRincianAlpha = async () => {
    await bukaDrawer('Provider Alpha');
    await act(async () => {});
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockModels.mockResolvedValue({ items: [buatModel('model-alpha')] });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockUpdateProvider.mockResolvedValue({});
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockEgressTest.mockResolvedValue({
      status: 'healthy',
      latency_ms: 42,
      exit_ip: '203.0.113.1',
      country: 'Germany',
      datacenter: 'FRA-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy merespons',
    });
    mockRoutingDelete.mockResolvedValue({});
    mockRoutingCreate.mockResolvedValue({});
  });

  it('konsol lain menonaktifkan kredensial: hasil uji lama hilang sesudah reload rincian, reload pool sama mempertahankannya', async () => {
    let kredensialAktif = true;
    mockCredentialsList.mockImplementation(async () => ({
      items: [
        {
          id: 'cred-1',
          provider_id: 'prov-a',
          label: 'Kunci Utama',
          masked_hint: 'sk-...1234',
          enabled: kredensialAktif,
          weight: 100,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        } as Credential,
      ],
    }));
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    await ujiModelAlpha();

    // Reload rincian pool yang sama: hasil sah bertahan.
    await muatUlangRincianAlpha();
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // Konsol lain menonaktifkan kredensial itu tanpa mengubah
    // field sidik provider mana pun; reload rincian berikutnya
    // membaca pool baru — sukses lama tidak boleh tampil di
    // sampingnya.
    kredensialAktif = false;
    await muatUlangRincianAlpha();
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('sapuan: pemetaan model diganti nama konsol lain — hasil uji pemetaan lama hilang sesudah reload rincian', async () => {
    let namaUpstream = 'model-alpha';
    mockModels.mockImplementation(async () => ({
      items: [buatModel(namaUpstream)],
    }));
    render(bungkus(<Providers />));
    await bukaDrawer('Provider Alpha');
    await ujiModelAlpha();

    namaUpstream = 'model-beta';
    await muatUlangRincianAlpha();
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-beta',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('sapuan: isi pool egress berubah di belakang id yang sama — hasil uji jalur lama hilang; ganti nama pool tidak', async () => {
    mockListAll.mockResolvedValue({
      items: [{ ...PROV_A, egress_pool_id: 'pool-a' }, PROV_B],
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawer('Provider Alpha');
    await ujiModelAlpha();

    // Nama pool saja berubah: endpoint teruji sama, hasil sah.
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, name: 'Pool Alpha Baru' }],
    });
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    });
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // URL pool (masked_hint) berubah konsol lain: jalur yang
    // diuji sudah bukan jalur kini.
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, masked_hint: 'http://proxy-lain:8080' }],
    });
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['egressPools'] });
    });
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('Egress: bacaan sukses lebih baru dari data tampil diterapkan walau refresh kedua gagal, penanda data terakhir tetap', async () => {
    let panggilan = 0;
    let selesaikanRefresh!: (v: { items: EgressPool[] }) => void;
    mockEgressList.mockImplementation(() => {
      panggilan += 1;
      if (panggilan === 1) return Promise.resolve({ items: [POOL_A] });
      if (panggilan === 2) {
        return new Promise<{ items: EgressPool[] }>((res) => {
          selesaikanRefresh = res;
        });
      }
      return Promise.reject(new Error('refresh putus'));
    });
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    // Refresh pertama menggantung membawa daftar lebih baru…
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat ulang daftar pool egress' }),
    );
    expect(panggilan).toBe(2);
    // …probe selesai memicu refresh kedua yang GAGAL.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Uji Ping/ }));
    });
    expect(panggilan).toBe(3);
    expect(await screen.findByText(/refresh putus/)).toBeInTheDocument();
    expect(screen.getByText('Pool Alpha')).toBeInTheDocument();

    // Bacaan sukses pertama tiba: lebih baru dari data tampil,
    // wajib diterapkan — tetapi galat refresh terakhir tetap
    // berpenanda data terakhir.
    await act(async () => {
      selesaikanRefresh({ items: [POOL_B] });
    });
    expect(await screen.findByText('Pool Beta')).toBeInTheDocument();
    expect(screen.queryByText('Pool Alpha')).toBeNull();
    expect(screen.getByText(/refresh putus/)).toBeInTheDocument();
    expect(
      screen.getByText(/data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
  });

  it('sapuan RoutingRules: bacaan aturan sukses lebih baru diterapkan walau muat ulang kedua gagal', async () => {
    const modelKatalog: Model = {
      id: 'm-1',
      model_id: 'gpt-5',
      display_name: 'GPT-5',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
    };
    const buatAturan = (id: string, name: string): RoutingRule => ({
      id,
      name,
      description: '',
      priority: 50,
      match_model_id: 'm-1',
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
    });
    let panggilan = 0;
    let selesaikanMuat!: (v: { items: RoutingRule[] }) => void;
    mockRoutingListAll.mockImplementation(() => {
      panggilan += 1;
      if (panggilan === 1) {
        return Promise.resolve({ items: [buatAturan('r-1', 'Utama')] });
      }
      if (panggilan === 2) {
        return new Promise<{ items: RoutingRule[] }>((res) => {
          selesaikanMuat = res;
        });
      }
      return Promise.reject(new Error('jaringan putus'));
    });
    mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
    mockListAll.mockResolvedValue({ items: [PROV_A] });
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Utama')).toBeInTheDocument();

    // Hapus aturan: muat ulang pertama menggantung membawa
    // daftar lebih baru.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Hapus Aturan Utama|Hapus aturan Utama/ }),
      );
    });
    expect(mockRoutingDelete).toHaveBeenCalledWith('r-1');
    expect(panggilan).toBe(2);

    // Buat aturan via drawer selagi muat itu berjalan: muat
    // ulang kedua GAGAL, daftar lama berpenanda data terakhir.
    fireEvent.click(screen.getAllByRole('button', { name: /Tambah Aturan/i })[0]);
    fireEvent.change(await screen.findByLabelText(/Nama Aturan/), {
      target: { value: 'baru' },
    });
    fireEvent.click(screen.getByLabelText(/Target Model/));
    fireEvent.click(await screen.findByRole('option', { name: /GPT-5/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Simpan Aturan/i }));
    });
    expect(mockRoutingCreate).toHaveBeenCalledTimes(1);
    expect(panggilan).toBe(3);
    expect(
      await screen.findByText(/data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
    expect(screen.getByText('Utama')).toBeInTheDocument();

    // Bacaan sukses pertama tiba: diterapkan walau bukan
    // permintaan terakhir; penanda kegagalan tetap.
    await act(async () => {
      selesaikanMuat({ items: [buatAturan('r-2', 'Cadangan')] });
    });
    expect(await screen.findByText('Cadangan')).toBeInTheDocument();
    expect(screen.queryByText('Utama')).toBeNull();
    expect(
      screen.getByText(/data terakhir yang berhasil dimuat/),
    ).toBeInTheDocument();
  });

  it('overlay display_name berbeda diterima bacaan pasca-mutasi tidak menginvalidasi hasil uji', async () => {
    // Simpan nama lokal berhasil tetapi bacaan konfirmasinya
    // gagal (overlay belum terkonfirmasi). Hasil uji tampil,
    // lalu bacaan segar menerima display_name konsol lain yang
    // berbeda dari overlay — field non-sidik, endpoint teruji
    // tidak berubah, hasil wajib bertahan.
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 2) {
        return Promise.reject(new Error('konfirmasi putus'));
      }
      if (panggilanDaftar >= 3) {
        return Promise.resolve({
          items: [
            { ...PROV_A, display_name: 'Alpha Konsol Lain' },
            PROV_B,
          ],
        });
      }
      return Promise.resolve({ items: [PROV_A, PROV_B] });
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawer('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText(/Nama Tampilan/), {
      target: { value: 'Alpha Lokal' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-a',
      expect.objectContaining({ display_name: 'Alpha Lokal' }),
    );
    expect(panggilanDaftar).toBe(2);

    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await ujiModelAlpha();

    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['providers'] });
    });
    expect(panggilanDaftar).toBeGreaterThan(2);
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });
});

describe('PR #282 review 6450553323 — uji ditahan saat rincian dimuat + rotasi tertopeng + observasi basi', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const kredensial: Credential = {
    id: 'cred-1',
    provider_id: 'prov-a',
    label: 'Kunci Utama',
    masked_hint: 'sk-…1234',
    enabled: true,
    is_primary: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const bukaDrawerAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  const ujiModelSukses = async () => {
    const uji = await bukaDrawerAlpha();
    await vi.waitFor(() => expect(uji).not.toBeDisabled());
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockToggle.mockResolvedValue({});
    mockUpdateProvider.mockResolvedValue({});
  });

  it('rincian/OAuth masih dimuat: tombol uji nonaktif + penjelasan, klik tanpa inferensi, selesai dimuat uji jalan', async () => {
    let selesaikanOauth!: (v: { items: OAuthSession[] }) => void;
    mockListOAuthSessions.mockImplementation(
      () =>
        new Promise<{ items: OAuthSession[] }>((res) => {
          selesaikanOauth = res;
        }),
    );
    render(bungkus(<Providers />));
    const uji = await bukaDrawerAlpha();

    // Model sudah tampil, sesi OAuth masih dimuat: uji ditahan
    // dengan penjelasan terlihat, bukan dimulai lalu dibuang.
    expect(uji).toBeDisabled();
    expect(
      screen.getByText(/Uji model ditahan sampai rincian penyedia selesai dimuat/),
    ).toBeInTheDocument();
    fireEvent.click(uji);
    expect(mockTestModel).not.toHaveBeenCalled();

    await act(async () => {
      selesaikanOauth({ items: [] });
    });
    await vi.waitFor(() => expect(uji).not.toBeDisabled());
    expect(
      screen.queryByText(/Uji model ditahan sampai rincian penyedia selesai dimuat/),
    ).toBeNull();

    await act(async () => {
      fireEvent.click(uji);
    });
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('galat sesi OAuth sesudah muat sukses sebelumnya: uji tetap boleh, hasil tersimpan berpenanda galat', async () => {
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    render(bungkus(<Providers />));
    const ujiAwal = await bukaDrawerAlpha();
    await vi.waitFor(() => expect(ujiAwal).not.toBeDisabled());

    // Muat ulang rincian: kredensial terbaca, sesi OAuth gagal.
    // Observasi pool dari muat sukses sebelumnya tidak boleh
    // membuang hasil uji ini (snapshot pool null berpenanda galat).
    mockListOAuthSessions.mockRejectedValue(new Error('oauth tumbang'));
    const uji = await bukaDrawerAlpha();
    expect(
      await screen.findByText(/Sesi OAuth gagal dimuat: hasil uji tetap disimpan/),
    ).toBeInTheDocument();
    await vi.waitFor(() => expect(uji).not.toBeDisabled());

    await act(async () => {
      fireEvent.click(uji);
    });
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    expect(
      screen.getByText(/Sesi OAuth gagal dimuat: hasil uji tetap disimpan/),
    ).toBeInTheDocument();
  });

  it('rotasi userinfo proxy tertopeng: hasil melewati reload egress dilabeli belum terverifikasi, bukan bukti jalur kini', async () => {
    const provEgress = { ...PROV_A, egress_pool_id: 'pool-a' };
    mockListAll.mockResolvedValue({ items: [provEgress, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    render(bungkus(<Providers />));
    // Daftar egress wajib terukur SEBELUM uji dimulai: stempel
    // awal 0 yang baru terisi selagi inferensi berjalan adalah
    // observasi pertama yang sah dilabeli produk, bukan reload
    // yang diuji di sini (flake suite penuh di bawah beban).
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalled());
    await act(async () => {
      await new Promise((res) => setTimeout(res, 0));
    });
    await ujiModelSukses();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();

    // Reload daftar egress membaca pool yang sama persis —
    // masked_hint yang sama tidak membedakan userinfo lama dari
    // hasil rotasi konsol lain. Stempel reload berubah, hasil
    // lama bertahan sebagai catatan berlabel, bukan hijau polos.
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', {
          name: 'Nonaktifkan penyedia Provider Alpha',
        }),
      );
    });
    expect(
      await screen.findByText(/konfigurasi kini belum terverifikasi/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('sapuan rotasi secret kredensial tertopeng: hasil melewati reload rincian dilabeli belum terverifikasi', async () => {
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    render(bungkus(<Providers />));
    await ujiModelSukses();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();

    // Buka ulang laci = reload rincian membaca kredensial yang
    // sama persis (masked_hint sama); rotasi secret di belakang
    // hint itu tidak terbedakan, jadi hasil lama berlabel.
    await bukaDrawerAlpha();
    expect(
      await screen.findByText(/konfigurasi kini belum terverifikasi/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('observasi jalur basi sesudah invalidasi tidak menghalangi uji sah preset baru', async () => {
    const provEgress = { ...PROV_A, egress_pool_id: 'pool-a' };
    mockListAll.mockResolvedValue({ items: [provEgress, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    render(bungkus(<Providers />));
    await ujiModelSukses();

    // Isi pool berubah konsol lain: reload egress menginvalidasi
    // hasil jalur lama (jalurTeramati membaca sidik baru pool-a).
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, weight: 50 }, POOL_B],
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', {
          name: 'Nonaktifkan penyedia Provider Alpha',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );

    // Preset baru Pool Beta: uji sah berikutnya tidak boleh
    // terus dibuang observasi jalur pool-a yang basi.
    mockListAll.mockResolvedValue({
      items: [{ ...PROV_A, egress_pool_id: 'pool-b' }, PROV_B],
    });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Beta/ }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: 'pool-b',
    });

    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    const uji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await vi.waitFor(() => expect(uji).not.toBeDisabled());
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();
  });

  it('sapuan banner probe Egress: reload daftar pool sesudah probe melabeli banner historis, bukti awet (6454452066)', async () => {
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressTest.mockResolvedValue({
      status: 'healthy',
      latency_ms: 42,
      exit_ip: '203.0.113.7',
      country: 'Germany',
      datacenter: 'FRA-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy merespons',
    });
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    await act(async () => {
      fireEvent.click(ujiA);
    });
    // Rekonsiliasi pasca-probe sendiri tidak melabeli banner
    // (konfigurasi sama dengan snapshot).
    expect(await screen.findByText(/203\.0\.113\.7/)).toBeInTheDocument();
    expect(
      screen.queryByText(/Hasil historis — jalur kini belum terverifikasi/),
    ).toBeNull();

    // Reload daftar biasa berikutnya membaca hint yang sama
    // persis — rotasi userinfo tidak terbedakan, klaim jalur
    // kini berakhir tetapi bukti IP/negara/PoP awet
    // berlabel historis (review 6454452066).
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Muat ulang daftar pool egress',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(
        screen.getByText(/Hasil historis — jalur kini belum terverifikasi/),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/203\.0\.113\.7/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
    expect(screen.getByText('FRA-1')).toBeInTheDocument();
  });
});

describe('PR #282 review 6451222859 — rekonsiliasi probe, mutasi per pool, label galat OAuth, pemetaan terhapus', () => {
  const hasilSehat = (ip: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });

  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const kredensial: Credential = {
    id: 'cred-1',
    provider_id: 'prov-a',
    label: 'Kunci Utama',
    masked_hint: 'sk-…1234',
    enabled: true,
    is_primary: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const bukaDrawerAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  const ujiModelSukses = async () => {
    const uji = await bukaDrawerAlpha();
    await vi.waitFor(() => expect(uji).not.toBeDisabled());
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressDelete.mockResolvedValue({});
    mockEgressCreate.mockResolvedValue({});
    mockEgressUpdate.mockResolvedValue({});
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockToggle.mockResolvedValue({});
    mockUpdateProvider.mockResolvedValue({});
  });

  it('refresh rekonsiliasi probe lama yang mendarat belakangan tidak menghapus panel IP probe terbaru; bukti probe lama tampil per pool', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    fireEvent.click(ujiB);
    expect(mockEgressTest).toHaveBeenCalledTimes(2);

    // Probe terbaru (B) selesai lebih dulu: panel IP-nya terpasang.
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();

    // Probe lama (A, tergantikan) selesai belakangan: buktinya
    // disimpan per pool (review 6453683757) dan refresh
    // rekonsiliasinya (daftar tetap menyegarkan kesehatan
    // tersimpan endpoint probe) tidak menghapus panel probe
    // terbaru maupun panelnya sendiri.
    const daftarSebelum = mockEgressList.mock.calls.length;
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1'));
    });
    await vi.waitFor(() =>
      expect(mockEgressList.mock.calls.length).toBeGreaterThan(daftarSebelum),
    );
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });

  it('buat pool baru + ubah pool B selagi probe A berjalan: probe A tetap menampilkan panel', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');

    // Buat pool baru selagi probe A berjalan.
    fireEvent.click(screen.getByRole('button', { name: 'Tambah Pool' }));
    fireEvent.change(await screen.findByLabelText(/Nama Pool/), {
      target: { value: 'Pool Gamma' },
    });
    fireEvent.change(screen.getByLabelText(/URL Proksi Lengkap/), {
      target: { value: 'http://proxy-gamma.corp:8080' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan Pool Egress' }));
    });
    expect(mockEgressCreate).toHaveBeenCalledTimes(1);

    // Ubah pool B selagi probe A masih berjalan.
    const ubah = screen.getAllByRole('button', { name: 'Ubah' });
    fireEvent.click(ubah[ubah.length - 1]);
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledWith(
      'pool-b',
      expect.anything(),
    );

    // Kedua mutasi itu bukan pool A: hasil probe A sah tampil.
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.3'));
    });
    expect(await screen.findByText(/203\.0\.113\.3/)).toBeInTheDocument();
  });

  it('ubah pool yang sama selagi probe-nya berjalan: entri historis konfigurasi lama bertelemetri + toast berlabel, tanpa banner kini (6455343332)', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');

    const [ubahA] = screen.getAllByRole('button', { name: 'Ubah' });
    fireEvent.click(ubahA);
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledWith(
      'pool-a',
      expect.anything(),
    );

    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.4'));
    });
    // Banner hasil kini tidak terpasang; hasil probe asal
    // awet sebagai entri historis berlabel konfigurasi lama
    // dengan telemetri penuh (review 6455343332) dan tetap
    // dilaporkan toast berlabel yang sama.
    expect(await screen.findByText(/203\.0\.113\.4/)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Hasil konfigurasi pool lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(([pesan]) =>
        String(pesan).includes('hasil konfigurasi pool lama'),
      ),
    ).toBe(true);
    const [ujiASesudah] = screen.getAllByRole('button', { name: /Uji Ping/ });
    expect(ujiASesudah).not.toBeDisabled();
  });

  it('reload berakhir galat sesi OAuth: hasil uji lama dilabeli belum terverifikasi, label hilang hanya saat uji baru menimpa', async () => {
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    render(bungkus(<Providers />));
    await ujiModelSukses();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();

    // Reload rincian: kredensial/model terbaca sama persis,
    // sesi OAuth gagal — early-return galat tidak boleh
    // melewati penandaan hasil lama.
    mockListOAuthSessions.mockRejectedValue(new Error('oauth tumbang'));
    const uji = await bukaDrawerAlpha();
    expect(
      await screen.findByText(/Sesi OAuth gagal dimuat: hasil uji tetap disimpan/),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/konfigurasi kini belum terverifikasi/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // Uji baru (tetap boleh saat galat sesi OAuth) menimpa
    // hasil lama: label hilang dan tidak dipasang ulang oleh
    // efek yang berjalan lagi selama galat itu bertahan.
    await vi.waitFor(() => expect(uji).not.toBeDisabled());
    await act(async () => {
      fireEvent.click(uji);
    });
    // Hasil uji lama sudah tampil sebelum uji baru selesai,
    // jadi keberadaannya bukan bukti uji baru mendarat —
    // tunggu labelnya benar-benar hilang (determinisme;
    // asersi sesaat di sini pernah flake di CI).
    // Ronde 20: vi.waitFor bawaan 1 dtk, jauh di bawah
    // asyncUtilTimeout 10 dtk — di CI beban penuh rantai
    // klik→uji→state melewati 1 dtk dan uji ini flake
    // (run 51334981663). Asersi sama, tunggu sejajar.
    await vi.waitFor(
      () =>
        expect(
          screen.queryByText(/konfigurasi kini belum terverifikasi/),
        ).toBeNull(),
      { timeout: 10000 },
    );
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    expect(
      screen.getByText(/Sesi OAuth gagal dimuat: hasil uji tetap disimpan/),
    ).toBeInTheDocument();
  });

  it('sapuan reload egress berakhir galat: hasil rute ber-pool egress dilabeli belum terverifikasi', async () => {
    const provEgress = { ...PROV_A, egress_pool_id: 'pool-a' };
    mockListAll.mockResolvedValue({ items: [provEgress, PROV_B] });
    render(bungkus(<Providers />));
    await ujiModelSukses();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();

    // Reload daftar egress gagal (toggle memicu invalidasi):
    // stempel dataUpdatedAt tidak berubah, tetapi hasil lama
    // melewati reload yang tidak dapat membuktikan userinfo
    // yang sama — dilabeli, bukan hijau polos.
    mockEgressList.mockRejectedValue(new Error('egress tumbang'));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', {
          name: 'Nonaktifkan penyedia Provider Alpha',
        }),
      );
    });
    expect(
      await screen.findByText(/konfigurasi kini belum terverifikasi/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('pemetaan model dihapus selagi uji berjalan: toast berlabel konfigurasi lama, pemetaan terbaca lagi menampilkan catatan berlabel bukan verifikasi kini', async () => {
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    render(bungkus(<Providers />));
    const uji = await bukaDrawerAlpha();
    await vi.waitFor(() => expect(uji).not.toBeDisabled());
    fireEvent.click(uji);
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');

    // Reload rincian selagi uji berjalan membaca pemetaan
    // model-alpha sudah hilang (dihapus konsol lain): entri
    // hilang di Map observasi provider adalah perubahan.
    mockModels.mockResolvedValue({ items: [buatModel('pm-b', 'model-beta')] });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    expect(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-beta',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    ).toBeNull();

    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    await vi.waitFor(
      () => {
        const panggilanSukses = (
          useToast().toast.success as ReturnType<typeof vi.fn>
        ).mock.calls;
        expect(
          panggilanSukses.some(
            ([pesan]) =>
              String(pesan).includes('model-alpha') &&
              String(pesan).includes('hasil konfigurasi lama'),
          ),
        ).toBe(true);
      },
      { timeout: 10_000 },
    );

    // Pemetaan terbaca lagi sesudahnya (review 6453040817):
    // catatan hasil berbayar konfigurasi lama tampil berlabel
    // di sampingnya — bukan verifikasi konfigurasi kini.
    mockModels.mockResolvedValue({
      items: [buatModel('pm-a', 'model-alpha'), buatModel('pm-b', 'model-beta')],
    });
    await bukaDrawerAlpha();
    expect(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        /Uji ok · 10 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
  });
});

describe('PR #282 review 6451829319 — galat kuota tidak awet melewati buka ulang + sapuan galat tanpa penanda umur', () => {
  const sesi = {
    id: 'sesi-1',
    provider_id: 'prov-a',
    credential_id: 'cred-1',
    account_email: 'akun@example.com',
    client_id: 'client-uji',
    redirect_uri: 'https://example.com/callback',
    scopes: [],
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as OAuthSession;

  const kuotaOk = {
    session_id: 'sesi-1',
    account_email: 'akun@example.com',
    status: 'ok',
    diambil_pada: '2026-12-22T01:00:00Z',
    dari_cache: false,
    groups: [],
  } as KuotaSesi;

  const bukaTabKredensialAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    return screen.findByRole('button', {
      name: /Muat kuota akun akun@example\.com \(boleh dari cache\)/,
    });
  };

  const tutupLaci = async () => {
    const laci = await screen.findByRole('dialog');
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' ? [sesi] : [],
    }));
  });

  it('galat jaringan kuota hilang saat laci dibuka lagi; hasil sukses berstempel diambil_pada dipertahankan', async () => {
    mockOAuthSessionQuota
      .mockRejectedValueOnce(new Error('jaringan tumbang'))
      .mockResolvedValue(kuotaOk);
    render(bungkus(<Providers />));

    const tombolKuota = await bukaTabKredensialAlpha();
    fireEvent.click(tombolKuota);
    expect(
      await screen.findByText('Gagal memuat kuota; coba lagi'),
    ).toBeInTheDocument();

    // Tutup-buka laci = reload rincian: galat lama (mis. token
    // sebelum refresh konsol lain) tidak tampil lagi.
    await tutupLaci();
    const tombolLagi = await bukaTabKredensialAlpha();
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
    expect(tombolLagi).not.toBeDisabled();

    fireEvent.click(tombolLagi);
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Diambil /)).toBeInTheDocument();

    // Hasil sukses berstempel waktu ambil sah awet melewati
    // buka ulang berikutnya.
    await tutupLaci();
    await bukaTabKredensialAlpha();
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Diambil /)).toBeInTheDocument();
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
  });

  it('muat kuota berjalan saat laci dibuka lagi: penyelesaian galat lama dibuang, tombol tidak terkunci memuat', async () => {
    let tolakKuota!: (e: Error) => void;
    mockOAuthSessionQuota
      .mockImplementationOnce(
        () =>
          new Promise<KuotaSesi>((_res, rej) => {
            tolakKuota = rej;
          }),
      )
      .mockResolvedValue(kuotaOk);
    render(bungkus(<Providers />));

    const tombolKuota = await bukaTabKredensialAlpha();
    fireEvent.click(tombolKuota);
    expect(await screen.findByText('Memuat kuota…')).toBeInTheDocument();
    expect(tombolKuota).toBeDisabled();

    // Buka ulang selagi muat berjalan (refresh eksternal bisa
    // terjadi di antaranya): epoch reload naik, bendera memuat
    // dilepas, panel lama tidak mengunci tombol.
    await tutupLaci();
    const tombolLagi = await bukaTabKredensialAlpha();
    expect(screen.queryByText('Memuat kuota…')).toBeNull();
    expect(tombolLagi).not.toBeDisabled();

    // Galat muat pra-reload yang baru mendarat tidak terbit.
    await act(async () => {
      tolakKuota(new Error('token lama ditolak'));
    });
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
    expect(tombolLagi).not.toBeDisabled();

    // Muat baru sesudahnya berjalan normal.
    fireEvent.click(tombolLagi);
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
  });

  it('DTO kuota berstatus galat (token kedaluwarsa) hilang saat laci dibuka lagi', async () => {
    mockOAuthSessionQuota.mockResolvedValue({
      ...kuotaOk,
      status: 'token_kedaluwarsa',
      pesan: 'Token sesi kedaluwarsa; refresh token dulu.',
    } as KuotaSesi);
    render(bungkus(<Providers />));

    fireEvent.click(await bukaTabKredensialAlpha());
    expect(
      await screen.findByText('Token sesi kedaluwarsa; refresh token dulu.'),
    ).toBeInTheDocument();

    await tutupLaci();
    const tombolLagi = await bukaTabKredensialAlpha();
    expect(
      screen.queryByText('Token sesi kedaluwarsa; refresh token dulu.'),
    ).toBeNull();
    expect(tombolLagi).not.toBeDisabled();
  });

  it('sapuan: galat simulasi RoutingRules hilang saat laci dibuka lagi, lari berjalan tidak menerbitkan galat lama', async () => {
    const modelKatalog: Model = {
      id: 'm-1',
      model_id: 'gpt-5',
      display_name: 'GPT-5',
      capabilities: [],
      enabled: true,
      routing_priority: 0,
      created_at: '',
      updated_at: '',
    };
    mockRoutingListAll.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
    mockSimulate.mockRejectedValueOnce(new Error('simulasi tumbang'));
    render(bungkus(<RoutingRules />));
    await screen.findByText('Belum Ada Aturan Perutean Aktif');

    fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
    const laci = (await screen.findAllByRole('dialog')).find((d) =>
      within(d).queryByText('-- Pilih Model --'),
    )!;
    const pemicu = within(laci).getByText('-- Pilih Model --').closest('button');
    fireEvent.click(pemicu!);
    fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
    fireEvent.click(
      within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
    );
    expect(
      await within(laci).findByText(/Simulasi gagal: simulasi tumbang/),
    ).toBeInTheDocument();

    // Buka ulang: galat tanpa penanda umur hilang, masukan bertahan.
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
    const laciLagi = await screen.findByRole('dialog');
    expect(
      within(laciLagi).queryByText(/Simulasi gagal: simulasi tumbang/),
    ).toBeNull();
    const jalankan = within(laciLagi).getByRole('button', {
      name: 'Jalankan Simulasi',
    });
    expect(jalankan).not.toBeDisabled();

    // Lari berjalan lalu laci ditutup-dibuka: seq lari naik,
    // galat lari lama yang mendarat sesudahnya tidak terbit.
    let tolakSimulasi!: (e: Error) => void;
    mockSimulate.mockImplementationOnce(
      () =>
        new Promise<SimulasiRoutingHasil>((_res, rej) => {
          tolakSimulasi = rej;
        }),
    );
    fireEvent.click(jalankan);
    fireEvent.click(
      within(laciLagi).getByRole('button', { name: 'Tutup panel' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
    const laciKetiga = await screen.findByRole('dialog');
    expect(
      within(laciKetiga).getByRole('button', { name: 'Jalankan Simulasi' }),
    ).not.toBeDisabled();
    await act(async () => {
      tolakSimulasi(new Error('lari lama tumbang'));
    });
    expect(
      within(laciKetiga).queryByText(/Simulasi gagal: lari lama tumbang/),
    ).toBeNull();
  });

  it('sapuan: galat validasi drawer buat aturan tidak awet ke buka berikutnya', async () => {
    const props = {
      onClose: vi.fn(),
      models: [] as Model[],
      providers: [] as Provider[],
      onReconcile: vi.fn(),
    };
    const { rerender } = render(<CreateRuleDrawer isOpen {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Buat Aturan|Simpan/ }));
    expect(
      await screen.findByText(/Pilih model target dulu/),
    ).toBeInTheDocument();

    const laci = await screen.findByRole('dialog');
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    rerender(<CreateRuleDrawer isOpen={false} {...props} />);
    rerender(<CreateRuleDrawer isOpen {...props} />);
    expect(screen.queryByText(/Pilih model target dulu/)).toBeNull();
  });

  it('sapuan: galat validasi drawer edit aturan tidak awet ke buka berikutnya', async () => {
    const rule = {
      id: 'r-1',
      name: 'aturan-uji',
      description: '',
      priority: 100,
      strategy: 'priority',
      max_attempts: 3,
      backoff_ms: 200,
      failure_threshold: 5,
      open_duration_ms: 30000,
      half_open_probes: 2,
      match_model_id: '',
      providers: [],
    } as unknown as RoutingRule;
    const props = {
      onClose: vi.fn(),
      rule,
      models: [] as Model[],
      providers: [] as Provider[],
      onReconcile: vi.fn(),
    };
    const { rerender } = render(<EditRuleDrawer isOpen {...props} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Simpan Perubahan' }),
    );
    expect(
      await screen.findByText(/Pilih model target dulu/),
    ).toBeInTheDocument();

    rerender(<EditRuleDrawer isOpen={false} {...props} />);
    rerender(<EditRuleDrawer isOpen {...props} />);
    expect(screen.queryByText(/Pilih model target dulu/)).toBeNull();
  });
});

describe('PR #282 review 6452445830 — hasil berbayar berlabel lama + kuota antar-epoch', () => {
  const buatModel = (id: string, nama: string): ProviderModel => ({
    id,
    model_id: `model-${id}`,
    provider_id: 'prov-a',
    upstream_model_name: nama,
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });
  const kredensial: Credential = {
    id: 'cred-1',
    provider_id: 'prov-a',
    label: 'Kunci Utama',
    masked_hint: 'sk-…1234',
    enabled: true,
    is_primary: true,
    weight: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [buatModel('pm-a', 'model-alpha')] });
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  // Uji berbayar dimulai, lalu perubahan kredensial selesai
  // selagi inferensi berjalan (generasi naik): penyelesaian
  // uji adalah hasil permintaan asal berlabel konfigurasi lama.
  const mulaiUjiLaluUbahKredensial = async () => {
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Nonaktifkan kunci API ke mode siaga',
        }),
      );
    });
    expect(mockCredentialToggle).toHaveBeenCalledWith('prov-a', 'cred-1', false);
  };

  it('perubahan kredensial selesai selagi inferensi: toast sukses berlabel lama + hasil awet berlabel di baris model', async () => {
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    await mulaiUjiLaluUbahKredensial();
    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('model-alpha') &&
          String(pesan).includes('hasil konfigurasi lama') &&
          String(pesan).includes('konfigurasi kini belum terverifikasi'),
      ),
    ).toBe(true);
    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    // Review 6453040817: hasil berbayar konfigurasi lama awet
    // berlabel di baris model, bukan hanya toast.
    expect(
      await screen.findByText(
        /Uji ok · 10 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
  });

  it('inferensi gagal sesudah kredensial berubah: toast galat berlabel lama + hasil awet berlabel di baris model', async () => {
    let tolakUji!: (e: Error) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((_res, rej) => {
          tolakUji = rej;
        }),
    );
    await mulaiUjiLaluUbahKredensial();
    await act(async () => {
      tolakUji(new Error('upstream menolak'));
    });
    const panggilanGalat = (
      useToast().toast.error as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanGalat.some(
        ([pesan]) =>
          String(pesan).includes('hasil konfigurasi lama') &&
          String(pesan).includes('konfigurasi kini belum terverifikasi'),
      ),
    ).toBe(true);
    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(
      await screen.findByText(
        /Uji gagal · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
  });

  it('kuota: epoch/generasi bergerak — klik berikutnya menahan fetch sampai muat lama selesai lalu fetch pilihan pemanggil apa adanya, finally lama tidak menghapus guard pengganti (review 6453040817+6456531246)', async () => {
    const sesiOAuth = {
      id: 'sesi-1',
      provider_id: 'prov-a',
      credential_id: 'cred-1',
      account_email: 'akun@example.com',
      client_id: 'client-uji',
      redirect_uri: 'https://example.com/callback',
      scopes: [],
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    const kuotaOk = {
      session_id: 'sesi-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: '2026-12-22T01:00:00Z',
      dari_cache: false,
      groups: [],
    } as KuotaSesi;
    const penyelesai: Array<{
      res: (v: KuotaSesi) => void;
      rej: (e: Error) => void;
    }> = [];
    const signalMuat: Array<AbortSignal | undefined> = [];
    const refreshMuat: Array<boolean | undefined> = [];
    const apiStub = {
      // Review 6466024730: preflight sesi fetch kuota tertunda
      // membaca /me; identitas registri uji ini null, server
      // sama null.
      auth: { me: vi.fn(async () => ({})) },
      credentials: {
        setEgressPool: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(
          (
            _provId: string,
            _sessionId: string,
            refresh?: boolean,
            signal?: AbortSignal,
          ) => {
            refreshMuat.push(refresh);
            signalMuat.push(signal);
            return new Promise<KuotaSesi>((res, rej) => {
              penyelesai.push({ res, rej });
            });
          },
        ),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
        oauthExchange: vi.fn(async () => ({ account_email: 'akun@example.com' })),
      },
    } as unknown as typeof ApiClient;

    // Pemilik kuotaPerSesi + generasi + epoch: halaman. Tombol
    // harness meniru bersihkanGalatKuotaSaatReloadRincian
    // (epoch naik + memuat/galat dibersihkan) dan
    // invalidasiKuotaSesi (generasi naik + entri dihapus)
    // TANPA unmount tab — keadaan guard tak selarasnya.
    function HarnessKuotaEpoch() {
      const [kuotaPerSesi, setKuotaPerSesi] = useState<
        Record<string, { memuat: boolean; data?: KuotaSesi; galat?: boolean; providerId?: string }>
      >({});
      const generasiKuotaRef = useRef<Map<string, number>>(new Map());
      const epochReloadKuotaRef = useRef<Map<string, number>>(new Map());
      const kuotaBerjalanRef = useRef<Map<string, MuatKuotaBerjalan>>(new Map());
      return (
        <>
          <button
            type="button"
            onClick={() => {
              epochReloadKuotaRef.current.set(
                'prov-a',
                (epochReloadKuotaRef.current.get('prov-a') ?? 0) + 1,
              );
              setKuotaPerSesi((prev) => {
                const berikut = { ...prev };
                delete berikut['sesi-1'];
                return berikut;
              });
            }}
          >
            Reload Rincian Epoch Naik
          </button>
          <button
            type="button"
            onClick={() => {
              generasiKuotaRef.current.set(
                'sesi-1',
                (generasiKuotaRef.current.get('sesi-1') ?? 0) + 1,
              );
              setKuotaPerSesi((prev) => {
                const berikut = { ...prev };
                delete berikut['sesi-1'];
                return berikut;
              });
            }}
          >
            Invalidasi Generasi Kuota
          </button>
          <CredentialsTab
            selectedProvider={PROV_A}
            credentials={[]}
            oauthSessions={[sesiOAuth]}
            handleToggleKey={vi.fn()}
            handleDeleteKey={vi.fn()}
            loadProviderDetails={vi.fn(async () => {})}
            toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
            confirmModal={vi.fn(async () => true)}
            api={apiStub}
            copyWithFeedback={vi.fn()}
            kuotaPerSesi={kuotaPerSesi}
            setKuotaPerSesi={setKuotaPerSesi}
            generasiKuotaRef={generasiKuotaRef}
            epochReloadKuotaRef={epochReloadKuotaRef}
            kuotaBerjalanRef={kuotaBerjalanRef}
          />
        </>
      );
    }
    render(<HarnessKuotaEpoch />);
    const tombolKuota = () =>
      screen.getByRole('button', { name: /Muat kuota akun akun@example\.com \(boleh dari cache\)/ });

    // Muat epoch lama berjalan.
    fireEvent.click(tombolKuota());
    expect(penyelesai).toHaveLength(1);
    expect(tombolKuota()).toBeDisabled();

    // Epoch naik + memuat dibersihkan: tombol aktif lagi dan
    // kliknya muat pengganti yang sah (bukan no-op guard lama),
    // TETAPI fetch-nya ditahan selagi muat lama berjalan —
    // request epoch baru yang terbit sekarang akan menunggu
    // dedup backend (cache.klaim) dan menerima hasil
    // pra-reload yang sama. Bendera memuat tetap tampil.
    fireEvent.click(
      screen.getByRole('button', { name: 'Reload Rincian Epoch Naik' }),
    );
    expect(tombolKuota()).not.toBeDisabled();
    fireEvent.click(tombolKuota());
    expect(penyelesai).toHaveLength(1);
    expect(screen.getByText('Memuat kuota…')).toBeInTheDocument();
    expect(tombolKuota()).toBeDisabled();

    // Galat pra-epoch mendarat: dibuang (tidak tampil di epoch
    // baru), finally-nya tidak menghapus guard/memuat pengganti,
    // dan pengganti BARU fetch sesudahnya: signal identitas
    // berbeda + pilihan pemanggil apa adanya. Klik pengganti
    // itu tombol Kuota tanpa data (cache-eligible,
    // refresh=false) — penahanan fetch tidak menaikkannya
    // menjadi refresh=true paksa yang melewati cache valid
    // (review 6456531246).
    await act(async () => {
      penyelesai[0].rej(new Error('token lama ditolak'));
    });
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
    expect(penyelesai).toHaveLength(2);
    expect(signalMuat[0]).toBeInstanceOf(AbortSignal);
    expect(signalMuat[1]).toBeInstanceOf(AbortSignal);
    expect(signalMuat[1]).not.toBe(signalMuat[0]);
    expect(refreshMuat[0]).toBe(false);
    expect(refreshMuat[1]).toBe(false);
    expect(screen.getByText('Memuat kuota…')).toBeInTheDocument();
    expect(tombolKuota()).toBeDisabled();

    // Muat pengganti selesai normal.
    await act(async () => {
      penyelesai[1].res(kuotaOk);
    });
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
    expect(tombolKuota()).not.toBeDisabled();

    // Sapuan generasi: muat berjalan lalu invalidasi generasi
    // menghapus entri — klik berikutnya juga menahan fetch
    // sampai muat lama selesai, lalu fetch segar; penyelesaian
    // muat lama dibuang. Muat berjalan ini Segarkan upstream
    // eksplisit (review 6457592944: tombol terpisah sesudah data
    // tampil, bukan tombol Kuota yang berubah makna).
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Segarkan kuota akun akun@example.com dari upstream',
      }),
    );
    expect(penyelesai).toHaveLength(3);
    fireEvent.click(
      screen.getByRole('button', { name: 'Invalidasi Generasi Kuota' }),
    );
    expect(tombolKuota()).not.toBeDisabled();
    fireEvent.click(tombolKuota());
    expect(penyelesai).toHaveLength(3);
    expect(screen.getByText('Memuat kuota…')).toBeInTheDocument();
    await act(async () => {
      penyelesai[2].res(kuotaOk);
    });
    expect(penyelesai).toHaveLength(4);
    expect(signalMuat[3]).not.toBe(signalMuat[2]);
    // Klik ketiga Segarkan eksplisit (data tampil) tetap
    // refresh=true; klik pengganti sesudah invalidasi tanpa
    // data cache-eligible tetap refresh=false — slot cache
    // tidak diganti tanpa pilihan eksplisit.
    expect(refreshMuat[2]).toBe(true);
    expect(refreshMuat[3]).toBe(false);
    expect(screen.getByText('Memuat kuota…')).toBeInTheDocument();
    await act(async () => {
      penyelesai[3].rej(new Error('jaringan tumbang'));
    });
    expect(
      await screen.findByText('Gagal memuat kuota; coba lagi'),
    ).toBeInTheDocument();
  });
});

describe('PR #282 review 6453040817 — galat probe independen, hasil lama awet, dedup kuota backend, kunci dedup ber-token', () => {
  const hasilSehat = (ip: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
  });

  it('Egress: probe A tidak sehat sesudah B mulai tetap toast galat bernama Pool Alpha; panel milik B; kunci dedup per run', async () => {
    const penyelesai = new Map<
      string,
      Array<{ res: (v: unknown) => void; rej: (e: Error) => void }>
    >();
    mockEgressTest.mockImplementation(
      (id: string) =>
        new Promise((res, rej) => {
          const antre = penyelesai.get(id) ?? [];
          antre.push({ res, rej });
          penyelesai.set(id, antre);
        }),
    );
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    fireEvent.click(ujiB);
    expect(mockEgressTest).toHaveBeenCalledTimes(2);

    // A gagal sesudah B dimulai: kegagalan pool independen
    // tidak ditekan supersesi panel bersama.
    await act(async () => {
      penyelesai.get('pool-a')![0].res({
        status: 'unhealthy',
        success: false,
        message: 'proxy Alpha menolak koneksi',
        checked_at: new Date().toISOString(),
      });
    });
    const panggilanGalat = (
      useToast().toast.error as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(panggilanGalat).toHaveLength(1);
    expect(String(panggilanGalat[0][0])).toContain('Pool Alpha');
    expect(String(panggilanGalat[0][0])).toContain(
      'proxy Alpha menolak koneksi',
    );
    // Ronde 7 temuan 11: kunci memakai seq monotonik
    // tingkat modul — format tetap, angka tidak dikunci.
    expect(panggilanGalat[0][2].dedupeKey).toMatch(/^probe-pool-a-\d+$/);
    expect(ujiA).not.toBeDisabled();
    expect(ujiB).toBeDisabled();

    // Run ulang A atas pool yang sama: kunci dedup berbeda
    // (token run), toast kegagalan baru tidak tertelan dedup
    // toast run sebelumnya.
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledTimes(3);
    await act(async () => {
      penyelesai.get('pool-a')![1].res({
        status: 'unhealthy',
        success: false,
        message: 'proxy Alpha masih menolak',
        checked_at: new Date().toISOString(),
      });
    });
    const panggilanGalat2 = (
      useToast().toast.error as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(panggilanGalat2).toHaveLength(2);
    expect(panggilanGalat2[1][2].dedupeKey).toMatch(/^probe-pool-a-\d+$/);
    expect(panggilanGalat2[1][2].dedupeKey).not.toBe(
      panggilanGalat[0][2].dedupeKey,
    );

    // Sukses B yang tergantikan run ulang A tetap senyap
    // toast-nya, tetapi buktinya disimpan per pool (review
    // 6453683757): panel B tampil, kegagalan A tidak
    // menghapusnya.
    await act(async () => {
      penyelesai.get('pool-b')![0].res(hasilSehat('203.0.113.2'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });

  it('Egress: probe A galat jaringan sesudah B mulai tetap toast bernama Pool Alpha, panel B tampil', async () => {
    const penyelesai = new Map<
      string,
      { res: (v: unknown) => void; rej: (e: Error) => void }
    >();
    mockEgressTest.mockImplementation(
      (id: string) =>
        new Promise((res, rej) => {
          penyelesai.set(id, { res, rej });
        }),
    );
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    fireEvent.click(ujiB);

    await act(async () => {
      penyelesai.get('pool-a')!.rej(new Error('timeout Alpha'));
    });
    const panggilanGalat = (
      useToast().toast.error as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(panggilanGalat).toHaveLength(1);
    expect(String(panggilanGalat[0][0])).toContain('Pool Alpha');
    expect(String(panggilanGalat[0][0])).toContain('timeout Alpha');
    expect(panggilanGalat[0][2].dedupeKey).toMatch(/^probe-pool-a-\d+$/);

    await act(async () => {
      penyelesai.get('pool-b')!.res(hasilSehat('203.0.113.5'));
    });
    expect(await screen.findByText(/203\.0\.113\.5/)).toBeInTheDocument();
  });

  it('Providers: hasil konfigurasi lama awet melewati buka ulang laci (reload rincian), uji baru menimpanya tanpa label lama', async () => {
    const model: ProviderModel = {
      id: 'pm-a',
      model_id: 'model-pm-a',
      provider_id: 'prov-a',
      upstream_model_name: 'model-alpha',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    const kredensial: Credential = {
      id: 'cred-1',
      provider_id: 'prov-a',
      label: 'Kunci Utama',
      masked_hint: 'sk-…1234',
      enabled: true,
      is_primary: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [model] });
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementationOnce(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Nonaktifkan kunci API ke mode siaga',
        }),
      );
    });
    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    expect(
      await screen.findByText(/hasil konfigurasi lama — konfigurasi kini belum terverifikasi/),
    ).toBeInTheDocument();

    // Tutup-buka laci = reload rincian: sidik teruji hasil lama
    // sudah diinvalidasi mutasi kredensial, tetapi catatan
    // berlabelnya tidak boleh ikut terhapus perbandingan reload.
    const laci = await screen.findByRole('dialog');
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    expect(
      await screen.findByText(
        /Uji ok · 10 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();

    // Uji baru konfigurasi kini menimpa catatan lama tanpa label.
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 12 });
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      );
    });
    expect(await screen.findByText(/Uji ok · 12 ms/)).toBeInTheDocument();
    expect(screen.queryByText(/hasil konfigurasi lama/)).toBeNull();
  });

  it('CredentialsTab: muat epoch baru sesudah remount menahan fetch sampai muat lama selesai; epoch bergerak lagi membatalkan penahan tengah', async () => {
    const sesiOAuth = {
      id: 'sesi-1',
      provider_id: 'prov-a',
      credential_id: 'cred-1',
      account_email: 'akun@example.com',
      client_id: 'client-uji',
      redirect_uri: 'https://example.com/callback',
      scopes: [],
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    const kuotaOk = {
      session_id: 'sesi-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: '2026-12-22T01:00:00Z',
      dari_cache: false,
      groups: [],
    } as KuotaSesi;
    const penyelesai: Array<{
      res: (v: KuotaSesi) => void;
      rej: (e: Error) => void;
    }> = [];
    const refreshMuat: Array<boolean | undefined> = [];
    const apiStub = {
      // Review 6466024730: preflight sesi fetch kuota tertunda
      // membaca /me; identitas registri uji ini null, server
      // sama null.
      auth: { me: vi.fn(async () => ({})) },
      credentials: {
        setEgressPool: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(
          (_provId: string, _sessionId: string, refresh?: boolean) => {
            refreshMuat.push(refresh);
            return new Promise<KuotaSesi>((res, rej) => {
              penyelesai.push({ res, rej });
            });
          },
        ),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
        oauthExchange: vi.fn(async () => ({ account_email: 'akun@example.com' })),
      },
    } as unknown as typeof ApiClient;

    function HarnessKuotaRemount() {
      const [kuotaPerSesi, setKuotaPerSesi] = useState<
        Record<string, { memuat: boolean; data?: KuotaSesi; galat?: boolean; providerId?: string }>
      >({});
      const [tabTampil, setTabTampil] = useState(true);
      const generasiKuotaRef = useRef<Map<string, number>>(new Map());
      const epochReloadKuotaRef = useRef<Map<string, number>>(new Map());
      const kuotaBerjalanRef = useRef<Map<string, MuatKuotaBerjalan>>(
        new Map(),
      );
      return (
        <>
          <button
            type="button"
            onClick={() => {
              epochReloadKuotaRef.current.set(
                'prov-a',
                (epochReloadKuotaRef.current.get('prov-a') ?? 0) + 1,
              );
              setKuotaPerSesi((prev) => {
                const berikut = { ...prev };
                delete berikut['sesi-1'];
                return berikut;
              });
            }}
          >
            Reload Epoch Naik
          </button>
          <button type="button" onClick={() => setTabTampil((v) => !v)}>
            Alih Tab
          </button>
          {tabTampil && (
            <CredentialsTab
              selectedProvider={PROV_A}
              credentials={[]}
              oauthSessions={[sesiOAuth]}
              handleToggleKey={vi.fn()}
              handleDeleteKey={vi.fn()}
              loadProviderDetails={vi.fn(async () => {})}
              toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
              confirmModal={vi.fn(async () => true)}
              api={apiStub}
              copyWithFeedback={vi.fn()}
              kuotaPerSesi={kuotaPerSesi}
              setKuotaPerSesi={setKuotaPerSesi}
              generasiKuotaRef={generasiKuotaRef}
              epochReloadKuotaRef={epochReloadKuotaRef}
              kuotaBerjalanRef={kuotaBerjalanRef}
            />
          )}
        </>
      );
    }
    render(<HarnessKuotaRemount />);
    const tombolKuota = () =>
      screen.getByRole('button', { name: /Muat kuota akun akun@example\.com \(boleh dari cache\)/ });

    // Muat lama berjalan, lalu reload epoch + tab unmount/remount.
    fireEvent.click(tombolKuota());
    expect(penyelesai).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reload Epoch Naik' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alih Tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alih Tab' }));
    expect(tombolKuota()).not.toBeDisabled();

    // Klik epoch baru di instance tab baru: fetch ditahan
    // (registri berjalan milik halaman), bukan request kedua
    // yang meminjam hasil pra-reload dedup backend.
    fireEvent.click(tombolKuota());
    expect(penyelesai).toHaveLength(1);
    expect(screen.getByText('Memuat kuota…')).toBeInTheDocument();

    // Epoch bergerak LAGI selagi penahan tengah menunggu, lalu
    // klik berikutnya: penahan tengah batal fetch saat terbangun,
    // klik terakhir yang fetch — total tetap 2 request, dan
    // pilihannya cache-eligible apa adanya (tanpa data,
    // refresh=false; review 6456531246).
    fireEvent.click(screen.getByRole('button', { name: 'Reload Epoch Naik' }));
    expect(tombolKuota()).not.toBeDisabled();
    fireEvent.click(tombolKuota());
    expect(penyelesai).toHaveLength(1);
    await act(async () => {
      penyelesai[0].rej(new Error('token pra-reload ditolak'));
    });
    expect(screen.queryByText('Gagal memuat kuota; coba lagi')).toBeNull();
    expect(penyelesai).toHaveLength(2);
    expect(refreshMuat[0]).toBe(false);
    expect(refreshMuat[1]).toBe(false);
    await act(async () => {
      penyelesai[1].res(kuotaOk);
    });
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
  });
});

describe('PR #282 review 6453683757 — bukti probe per pool + observasi jalur sebelum pengecualian legacy', () => {
  const hasilSehat = (ip: string, negara: string, pop: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: negara,
    datacenter: pop,
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockToggle.mockResolvedValue({});
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  it('Egress: probe B mulai+sukses tidak membuang bukti A; panel terakhir di atas; tutup+reload biasa per entri', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
    expect(screen.getByText('FRA-1')).toBeInTheDocument();

    // Probe pool lain mulai: panel A tidak ikut dibersihkan
    // selagi B berjalan, dan sukses B + rekonsiliasinya tidak
    // membuang bukti A (IP/negara/PoP).
    fireEvent.click(ujiB);
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
    expect(screen.getByText('FRA-1')).toBeInTheDocument();
    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.getByText('CDG-1')).toBeInTheDocument();
    // Panel bersama teratas milik probe terakhir yang dimulai.
    expect(
      screen
        .getByText(/203\.0\.113\.2/)
        .compareDocumentPosition(screen.getByText(/203\.0\.113\.1/)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Tutup panel A (tombol kedua, sesudah panel B) hanya
    // menghapus entri A.
    const tutup = screen.getAllByRole('button', {
      name: 'Tutup notifikasi',
    });
    expect(tutup).toHaveLength(2);
    fireEvent.click(tutup[1]);
    expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();

    // Reload biasa berikutnya tetap mengakhiri klaim jalur
    // kini yang tersisa (rotasi userinfo tertopeng tidak
    // terbedakan, sapuan review 6450553323) tetapi sejak
    // review 6454452066 buktinya tidak dihapus: IP/negara/
    // PoP awet berlabel historis.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Muat ulang daftar pool egress',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(
        screen.getByText(/Hasil historis — jalur kini belum terverifikasi/),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.getByText('CDG-1')).toBeInTheDocument();
  });

  it('Egress: uji ulang pool yang sama gagal hanya membersihkan entri pool itu, entri pool lain bertahan', async () => {
    const penyelesai = new Map<string, Array<(v: unknown) => void>>();
    mockEgressTest.mockImplementation(
      (id: string) =>
        new Promise((res) => {
          const antre = penyelesai.get(id) ?? [];
          antre.push(res);
          penyelesai.set(id, antre);
        }),
    );
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    fireEvent.click(ujiB);
    await act(async () => {
      penyelesai.get('pool-a')![0](
        hasilSehat('203.0.113.1', 'Germany', 'FRA-1'),
      );
      penyelesai.get('pool-b')![0](
        hasilSehat('203.0.113.2', 'France', 'CDG-1'),
      );
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();

    // Uji ulang A: entri A dibersihkan saat mulai, entri B
    // tetap; kegagalan A toast bernama pool dan tidak
    // menghapus bukti B.
    fireEvent.click(ujiA);
    expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await act(async () => {
      penyelesai.get('pool-a')![1]({
        status: 'unhealthy',
        success: false,
        message: 'proxy Alpha menolak koneksi',
        checked_at: new Date().toISOString(),
      });
    });
    const panggilanGalat = (
      useToast().toast.error as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanGalat.some(([pesan]) =>
        String(pesan).includes('Pool Alpha'),
      ),
    ).toBe(true);
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });

  it('Egress sapuan: panel pool yang dihapus konsol lain dipangkas rekonsiliasi probe berikutnya', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();

    // Pool Alpha hilang dari daftar rekonsiliasi probe B
    // (dihapus konsol lain): panelnya yatim dan dipangkas,
    // panel B tetap tampil.
    mockEgressList.mockResolvedValue({ items: [POOL_B] });
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull(),
    );
  });

  it('Providers: hasil lama tampil + pool berubah selagi uji baru berjalan → toast+baris berlabel lama, tidak dihapus efek berikut', async () => {
    const model: ProviderModel = {
      id: 'pm-a',
      model_id: 'model-pm-a',
      provider_id: 'prov-a',
      upstream_model_name: 'model-alpha',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    const kredensial: Credential = {
      id: 'cred-1',
      provider_id: 'prov-a',
      label: 'Kunci Utama',
      masked_hint: 'sk-…1234',
      enabled: true,
      is_primary: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    mockListAll.mockResolvedValue({
      items: [{ ...PROV_A, egress_pool_id: 'pool-a' }, PROV_B],
    });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockModels.mockResolvedValue({ items: [model] });
    mockCredentialsList.mockResolvedValue({ items: [kredensial] });
    const penyelesaiUji: Array<
      (v: { status: string; latency_ms: number }) => void
    > = [];
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          penyelesaiUji.push(res);
        }),
    );
    render(bungkus(<Providers />));
    // Daftar egress terukur sebelum uji pertama dimulai.
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalled());
    await act(async () => {
      await new Promise((res) => setTimeout(res, 0));
    });
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const uji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await vi.waitFor(() => expect(uji).not.toBeDisabled());

    // Uji pertama: kredensial diubah selagi berjalan →
    // hasilnya disimpan berlabel konfigurasi lama.
    fireEvent.click(uji);
    expect(penyelesaiUji).toHaveLength(1);
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Nonaktifkan kunci API ke mode siaga',
        }),
      );
    });
    await act(async () => {
      penyelesaiUji[0]({ status: 'healthy', latency_ms: 10 });
    });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    expect(
      await screen.findByText(
        /Uji ok · 10 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();

    // Uji baru selagi catatan lama masih tampil; isi pool
    // egress berubah (bobot) dan daftar egress dimuat ulang
    // selagi uji baru berjalan. Efek egress wajib mencatat
    // observasi jalur baru walau hasil tersimpan masih
    // berlabel lama.
    const ujiBaru = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await vi.waitFor(() => expect(ujiBaru).not.toBeDisabled());
    fireEvent.click(ujiBaru);
    expect(penyelesaiUji).toHaveLength(2);
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, weight: 50 }],
    });
    const egressSebelum = mockEgressList.mock.calls.length;
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', {
          name: 'Nonaktifkan penyedia Provider Alpha',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(mockEgressList.mock.calls.length).toBeGreaterThan(egressSebelum),
    );
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });

    await act(async () => {
      penyelesaiUji[1]({ status: 'healthy', latency_ms: 12 });
    });
    // Perubahan pool terdeteksi: toast DAN baris berlabel
    // konfigurasi lama (bukan toast tanpa label), dan hasil
    // itu awet — efek egress berikutnya tidak menghapusnya.
    expect(
      await screen.findByText(
        /Uji ok · 12 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(([pesan]) =>
        String(pesan).includes('hasil konfigurasi lama'),
      ),
    ).toBe(true);
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(
      screen.getByText(
        /Uji ok · 12 ms · hasil konfigurasi lama — konfigurasi kini belum terverifikasi/,
      ),
    ).toBeInTheDocument();
  });
});

describe('PR #282 review 6454452066 — bukti probe historis + snapshot konfigurasi + pool terhapus', () => {
  const hasilSehat = (ip: string, negara: string, pop: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: negara,
    datacenter: pop,
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });
  const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressUpdate.mockResolvedValue({});
    mockToggle.mockResolvedValue({});
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  it('arsitektur: edit pool B (reload biasa) tidak menghapus bukti A tak berubah — keduanya awet berlabel historis', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Edit pool B saja; daftar reload biasa memuat B berubah
    // (bobot), A persis sama. Bukti A tidak boleh hilang:
    // klaim jalur kinanya berakhir (rotasi tertopeng tak
    // terbedakan) tetapi IP/negara/PoP awet berlabel
    // historis; bukti B yang berubah juga historis.
    mockEgressList.mockResolvedValue({
      items: [POOL_A, { ...POOL_B, weight: 50 }],
    });
    const ubah = screen.getAllByRole('button', { name: 'Ubah' });
    fireEvent.click(ubah[ubah.length - 1]);
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledWith(
      'pool-b',
      expect.anything(),
    );
    await vi.waitFor(() =>
      expect(screen.getAllByText(labelHistoris)).toHaveLength(2),
    );
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
    expect(screen.getByText('FRA-1')).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.getByText('CDG-1')).toBeInTheDocument();
  });

  it('rekonsiliasi probe membandingkan snapshot: pool lain berubah → historis, pool tak berubah tetap kini', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Konfigurasi A berubah di konsol lain; rekonsiliasi
    // probe B membaca perubahan itu. A dilabeli historis
    // (buktinya awet), B yang tak berubah tetap bukti kini
    // tanpa label.
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, weight: 25 }, POOL_B],
    });
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getAllByText(labelHistoris)).toHaveLength(1),
    );
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
  });

  it('rekonsiliasi probe sendiri: konfigurasi pemilik berubah selagi probe → panel historis, bukan kini', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    // Daftar rekonsiliasi sesudah probe memuat A berubah
    // (region) dari snapshot saat probe dimulai.
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, region: 'us-east' }, POOL_B],
    });
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getAllByText(labelHistoris)).toHaveLength(1),
    );
  });

  it('pool sudah terhapus diketahui saat probe selesai: tanpa panel kini, toast berlabel historis, entri pool lain awet', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Bukti pool B terpasang lebih dulu.
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();

    // Probe A berjalan; reload biasa mengetahui A sudah
    // terhapus (konsol lain) — daftar terbaru hanya B.
    fireEvent.click(ujiA);
    mockEgressList.mockResolvedValue({ items: [POOL_B] });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Muat ulang daftar pool egress',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('Pool Alpha')).toBeNull(),
    );

    // Sukses probe A tidak dipasangi panel kini; dilaporkan
    // toast berlabel historis, bukti B tetap tampil.
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('Pool Alpha') &&
          String(pesan).includes(
            'Hasil historis — jalur kini belum terverifikasi',
          ),
      ),
    ).toBe(true);
    expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });
});

describe('PR #282 review 6455343332 — entri historis konfigurasi lama + versi permintaan daftar', () => {
  const hasilSehat = (ip: string, negara: string, pop: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: negara,
    datacenter: pop,
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });
  const labelKonfigurasiLamaPanel =
    /Hasil konfigurasi pool lama — konfigurasi kini belum terverifikasi/;
  const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressUpdate.mockResolvedValue({});
    mockToggle.mockResolvedValue({});
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  it('arsitektur: edit lokal pool A selagi probe berjalan → entri historis konfigurasi lama bertelemetri penuh + toast berlabel', async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Bukti pool B terpasang lebih dulu.
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();

    // Probe A berjalan; pool A diubah lokal (generasi naik)
    // sebelum probe kembali.
    fireEvent.click(ujiA);
    mockEgressList.mockResolvedValue({
      items: [{ ...POOL_A, weight: 50 }, POOL_B],
    });
    const ubah = screen.getAllByRole('button', { name: 'Ubah' });
    fireEvent.click(ubah[0]);
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledWith(
      'pool-a',
      expect.anything(),
    );

    // Hasil sehat konfigurasi lama: telemetri penuh awet
    // sebagai entri historis berlabel konfigurasi lama —
    // bukan hanya toast nama+latensi, bukan panel kini.
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
    expect(screen.getByText('FRA-1')).toBeInTheDocument();
    expect(screen.getByText(labelKonfigurasiLamaPanel)).toBeInTheDocument();
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('Pool Alpha') &&
          String(pesan).includes('hasil konfigurasi pool lama'),
      ),
    ).toBe(true);
    // Bukti pool B tetap tampil (reload edit A melabelinya
    // historis, telemetrinya tidak hilang).
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.getByText('CDG-1')).toBeInTheDocument();
  });

  // Antrean bacaan daftar tertunda: tiap panggilan list
  // sesudah muat awal menunggu penyelesaian eksplisit agar
  // urutan terbit vs tersimpan entri terkendali.
  const antreDaftarTertunda = () => {
    const penyelesai: Array<(v: { items: EgressPool[] }) => void> = [];
    let panggilan = 0;
    mockEgressList.mockImplementation(() => {
      panggilan += 1;
      if (panggilan === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      return new Promise<{ items: EgressPool[] }>((res) => {
        penyelesai.push(res);
      });
    });
    return penyelesai;
  };

  it('minor: daftar segar memastikan pool absen memangkas panel yatim tanpa peduli seq probe pemilik', async () => {
    const daftar = antreDaftarTertunda();
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Probe B mulai lebih dulu (seq pemilik rekonsiliasi
    // lebih kecil), probe A sesudahnya dan selesai lebih
    // dulu: panel A tersimpan, rekonsiliasinya membaca A ada.
    fireEvent.click(ujiB);
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await act(async () => {
      daftar[0]({ items: [POOL_A, POOL_B] });
    });
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();

    // Probe B selesai; rekonsiliasinya diterbitkan SESUDAH
    // entri A tersimpan (daftar segar untuk entri A) dan
    // memastikan A absen (dihapus konsol lain). Panel A
    // dipangkas walau seq probe pemiliknya lebih besar dari
    // seq probe rekonsiliasi ini.
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await act(async () => {
      daftar[1]({ items: [POOL_B] });
    });
    await vi.waitFor(() =>
      expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull(),
    );
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });

  it('minor: daftar segar menandai historis panel berubah tanpa peduli seq probe pemilik', async () => {
    const daftar = antreDaftarTertunda();
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });

    fireEvent.click(ujiB);
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await act(async () => {
      daftar[0]({ items: [POOL_A, POOL_B] });
    });
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Rekonsiliasi B (seq pemilik lebih kecil) diterbitkan
    // sesudah entri A tersimpan dan membaca konfigurasi A
    // berubah: A dilabeli historis bertelemetri awet, B yang
    // tidak berubah tetap bukti kini.
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await act(async () => {
      daftar[1]({ items: [{ ...POOL_A, weight: 25 }, POOL_B] });
    });
    await vi.waitFor(() =>
      expect(screen.getAllByText(labelHistoris)).toHaveLength(1),
    );
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText('Germany')).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });

  it('bacaan daftar yang sudah berjalan sebelum entri tersimpan tidak memangkas panelnya', async () => {
    const daftar = antreDaftarTertunda();
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Probe B selesai lebih dulu: rekonsiliasinya (daftar[0])
    // diterbitkan sebelum entri A ada dan snapshot-nya belum
    // memuat A (pool baru dibuat sesudah snapshot itu).
    fireEvent.click(ujiB);
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-b', hasilSehat('203.0.113.2', 'France', 'CDG-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1', 'Germany', 'FRA-1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();

    // Bacaan lama daftar[0] tiba sesudah entri A tersimpan
    // tanpa A: tidak memangkas panel A. Rekonsiliasi A
    // sendiri (daftar[1], segar) membaca A ada dan panelnya
    // tetap bukti kini.
    await act(async () => {
      daftar[0]({ items: [POOL_B] });
    });
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await act(async () => {
      daftar[1]({ items: [POOL_A, POOL_B] });
    });
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();
  });
});

describe('PR #282 review 6456531246 — batas kesegaran probe-mulai + penanda pool terhapus', () => {
  const hasilSehat = (ip: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: new Date().toISOString(),
    message: 'Proxy merespons',
  });
  const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressDelete.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  // Antrean bacaan daftar tertunda: muat awal langsung,
  // panggilan berikutnya menunggu penyelesaian eksplisit agar
  // urutan terbit permintaan vs mulai/simpan probe terkendali.
  const antreDaftarTertunda = () => {
    const penyelesai: Array<(v: { items: EgressPool[] }) => void> = [];
    let panggilan = 0;
    mockEgressList.mockImplementation(() => {
      panggilan += 1;
      if (panggilan === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      return new Promise<{ items: EgressPool[] }>((res) => {
        penyelesai.push(res);
      });
    });
    return penyelesai;
  };

  it('arsitektur: reload manual dimulai selama probe, respons tanpa pool tiba sesudah hasil tersimpan — panel yatim dipangkas, bukan dipertahankan tanpa label', async () => {
    const daftar = antreDaftarTertunda();
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Probe A berjalan (pool diketahui ada); reload manual
    // dimulai SEBELUM hasil probe disimpan — seq reload ini
    // sama dengan versi catat simpan entri nanti.
    fireEvent.click(ujiA);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat ulang daftar pool egress',
      }),
    );
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Respons reload manual itu tanpa A (dihapus konsol lain
    // sesudah probe dimulai) diterapkan: panel A yatim
    // dipangkas. Rekonsiliasi probe (daftar[1]) sesudahnya
    // juga tanpa A dan panel tidak hidup lagi.
    await act(async () => {
      daftar[0]({ items: [POOL_B] });
    });
    await vi.waitFor(() =>
      expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull(),
    );
    await act(async () => {
      daftar[1]({ items: [POOL_B] });
    });
    expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull();
    expect(screen.getByText('Pool Beta')).toBeInTheDocument();
  });

  it('minor: permintaan daftar lama sebelum probe dimulai tidak memangkas feedback — pool baru sesudah permintaan lama terlindungi', async () => {
    const daftar = antreDaftarTertunda();
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Permintaan daftar lama diterbitkan SEBELUM probe dimulai
    // (snapshot-nya bisa mendahului pembuatan pool yang
    // diuji); responsnya tiba sesudah entri tersimpan tanpa A.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat ulang daftar pool egress',
      }),
    );
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1'));
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await act(async () => {
      daftar[0]({ items: [POOL_B] });
    });
    // Bacaan lama itu tidak memangkas panelnya; rekonsiliasi
    // probe sendiri (daftar[1], segar) membaca A ada dan
    // panel tetap bukti kini tanpa label historis.
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await act(async () => {
      daftar[1]({ items: [POOL_A, POOL_B] });
    });
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();
  });

  it('minor: DELETE berhasil selagi probe berjalan — hasil probe tidak memasang panel historis pool terhapus walau reload belum diterapkan; probe baru pool buat-ulang ber-ID sama tidak terblokir penanda', async () => {
    const daftar = antreDaftarTertunda();
    const tunda = tundaPerId<ReturnType<typeof hasilSehat>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });

    // Probe A berjalan; DELETE A berhasil bersamaan. Reload
    // sesudah hapus (daftar[0]) belum diterapkan, jadi
    // poolsRef masih memuat A saat hasil probe tiba.
    fireEvent.click(ujiA);
    const hapus = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapus[0]);
    });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-a');
    expect(screen.getByText('Pool Alpha')).toBeInTheDocument();

    // Hasil sehat probe lama: tanpa panel apa pun (bukan
    // panel kini, bukan entri historis konfigurasi lama) —
    // dilaporkan toast berlabel historis.
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.1'));
    });
    expect(screen.queryByText(/203\.0\.113\.1/)).toBeNull();
    const panggilanSukses = (
      useToast().toast.success as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanSukses.some(
        ([pesan]) =>
          String(pesan).includes('Pool Alpha') &&
          String(pesan).includes(
            'Hasil historis — jalur kini belum terverifikasi',
          ),
      ),
    ).toBe(true);
    expect(
      panggilanSukses.some(([pesan]) =>
        String(pesan).includes('hasil konfigurasi pool lama'),
      ),
    ).toBe(false);

    // Reload sesudah hapus + rekonsiliasi probe diterapkan
    // tanpa A: panel tetap tidak ada. Penanda tidak dibersihkan
    // hanya karena daftar tidak memuat ID itu — tetapi probe
    // BARU sesudah pool dibuat ulang dengan ID sama (seq lebih
    // besar dari penanda) memasang panelnya normal.
    await act(async () => {
      daftar[0]({ items: [POOL_B] });
    });
    await act(async () => {
      daftar[1]({ items: [POOL_B] });
    });
    expect(screen.queryByText('Pool Alpha')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Muat ulang daftar pool egress',
      }),
    );
    await act(async () => {
      daftar[2]({ items: [POOL_A, POOL_B] });
    });
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiABaru] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiABaru);
    await act(async () => {
      tunda.selesaikan('pool-a', hasilSehat('203.0.113.7'));
    });
    expect(await screen.findByText(/203\.0\.113\.7/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();
    await act(async () => {
      daftar[3]({ items: [POOL_A, POOL_B] });
    });
    expect(screen.getByText(/203\.0\.113\.7/)).toBeInTheDocument();
  });
});

describe('PR #282 review 6460980223 — observasi kesehatan lebih baru bertentangan melabeli panel probe historis', () => {
  const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;
  const hasilSehatPada = (ip: string, checkedAt: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: checkedAt,
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressUpdate.mockResolvedValue({});
    mockToggle.mockResolvedValue({});
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  // Panel sukses pool A terpasang pada checked_at 10:00,
  // konfigurasi A tidak berubah sesudahnya.
  const pasangPanelA = async () => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehatPada>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    await act(async () => {
      tunda.selesaikan(
        'pool-a',
        hasilSehatPada('203.0.113.1', '2026-12-22T10:00:00.000Z'),
      );
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();
    return tunda;
  };

  const probeB = async (
    tunda: ReturnType<typeof tundaPerId<ReturnType<typeof hasilSehatPada>>>,
  ) => {
    const [, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan(
        'pool-b',
        hasilSehatPada('203.0.113.2', '2026-12-22T10:10:00.000Z'),
      );
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
  };

  it('konsol lain mencatat unhealthy lebih baru untuk A, probe B me-refresh kartu: panel A historis bertelemetri awet, panel B tetap kini', async () => {
    const tunda = await pasangPanelA();

    // Konfigurasi A persis sama; yang berubah hanya observasi
    // kesehatan: unhealthy pada 10:05, sesudah panel A 10:00.
    // Rekonsiliasi probe B membaca kartu A unhealthy — panel
    // sukses lama tidak boleh tampil tanpa label historis di
    // sampingnya.
    mockEgressList.mockResolvedValue({
      items: [
        {
          ...POOL_A,
          last_health_status: 'unhealthy',
          last_health_at: '2026-12-22T10:05:00.000Z',
          last_latency_ms: null,
        },
        {
          ...POOL_B,
          last_health_status: 'healthy',
          last_health_at: '2026-12-22T10:10:01.000Z',
        },
      ],
    });
    await probeB(tunda);

    expect(await screen.findByText('Tidak Terhubung')).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getAllByText(labelHistoris)).toHaveLength(1),
    );
    // Bukti A awet berlabel, bukan dihapus; panel B kini
    // tanpa label (rekonsiliasi sendiri: stempel sesaat
    // sesudah checked_at, status sama).
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });

  it('observasi healthy lebih baru untuk A tidak melabeli panel A historis', async () => {
    const tunda = await pasangPanelA();

    mockEgressList.mockResolvedValue({
      items: [
        {
          ...POOL_A,
          last_health_status: 'healthy',
          last_health_at: '2026-12-22T10:05:00.000Z',
        },
        {
          ...POOL_B,
          last_health_status: 'healthy',
          last_health_at: '2026-12-22T10:10:01.000Z',
        },
      ],
    });
    await probeB(tunda);

    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(screen.queryByText(labelHistoris)).toBeNull();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });

  it('observasi unhealthy yang stempelnya lebih lama dari panel A tidak melabelinya historis', async () => {
    const tunda = await pasangPanelA();

    // Kartu membaca unhealthy 09:55, panel sukses A 10:00
    // adalah bukti yang lebih baru — perbandingan stempel,
    // bukan sekadar perbedaan status, yang menentukan.
    mockEgressList.mockResolvedValue({
      items: [
        {
          ...POOL_A,
          last_health_status: 'unhealthy',
          last_health_at: '2026-12-22T09:55:00.000Z',
          last_latency_ms: null,
        },
        {
          ...POOL_B,
          last_health_status: 'healthy',
          last_health_at: '2026-12-22T10:10:01.000Z',
        },
      ],
    });
    await probeB(tunda);

    expect(await screen.findByText('Tidak Terhubung')).toBeInTheDocument();
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(screen.queryByText(labelHistoris)).toBeNull();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });
});

describe('PR #282 review 6462316853 — checked_at bukan batas akhir penulisan probe', () => {
  const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;
  const hasilSehatPada = (checkedAt: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: '203.0.113.1',
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: checkedAt,
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressUpdate.mockResolvedValue({});
    mockToggle.mockResolvedValue({});
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  // Urutan temuan: probe A mencatat checked_at 10:00; bacaan
  // daftar yang dimulai sebelum hasil probe tersimpan membaca
  // unhealthy konsol lain 10:05; probe A selesai menulis
  // healthy dan memasang panel; respons daftar pra-simpan
  // tiba sesudah panel terpasang; rekonsiliasi pemilik probe
  // membaca keadaan sesudah penulisan sukses itu.
  const jalankanUrutan = async (
    kesehatanRekonsiliasi: Record<string, unknown>,
  ) => {
    let selesaikanDaftarPraSimpan!: (v: unknown) => void;
    let selesaikanRekonsiliasi!: (v: unknown) => void;
    let jumlahList = 0;
    mockEgressList.mockImplementation(() => {
      jumlahList += 1;
      if (jumlahList === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      if (jumlahList === 2) {
        return new Promise((res) => {
          selesaikanDaftarPraSimpan = res;
        });
      }
      return new Promise((res) => {
        selesaikanRekonsiliasi = res;
      });
    });
    const tunda = tundaPerId<ReturnType<typeof hasilSehatPada>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    // Bacaan daftar dimulai selagi probe A berjalan (sebelum
    // hasil probe tersimpan) — snapshot-nya unhealthy 10:05.
    fireEvent.click(
      screen.getByRole('button', { name: 'Muat ulang daftar pool egress' }),
    );
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalledTimes(2));

    // Probe A selesai: menulis healthy, panel sukses terpasang,
    // rekonsiliasi pemilik probe diterbitkan (bacaan ketiga).
    await act(async () => {
      tunda.selesaikan(
        'pool-a',
        hasilSehatPada('2026-12-22T10:00:00.000Z'),
      );
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Respons daftar pra-simpan tiba: unhealthy 10:05 sesudah
    // checked_at — label historis SEMENTARA, belum permanen.
    await act(async () => {
      selesaikanDaftarPraSimpan({
        items: [
          {
            ...POOL_A,
            last_health_status: 'unhealthy',
            last_health_at: '2026-12-22T10:05:00.000Z',
            last_latency_ms: null,
          },
          POOL_B,
        ],
      });
    });
    expect(await screen.findByText(labelHistoris)).toBeInTheDocument();

    // Rekonsiliasi pemilik probe membaca keadaan sesudah
    // penulisan sukses probe A.
    await act(async () => {
      selesaikanRekonsiliasi({
        items: [{ ...POOL_A, ...kesehatanRekonsiliasi }, POOL_B],
      });
    });
  };

  // Review 6463615657 (9648): bacaan pra-simpan di urutan
  // ini adalah reload BIASA manual — kedaluwarsanya menempel
  // pada label sementara, jadi rekonsiliasi healthy ber-sidik
  // sama menetapkan historis permanen, bukan memulihkan
  // panel (rotasi kredensial tertopeng tidak terbedakan).
  // Pemulihan snapshot pra-simpan yang hanya bertentangan
  // (rekonsiliasi probe) diuji describe 6463615657 di bawah.
  it('9648: reload biasa pra-simpan + rekonsiliasi healthy: label historis permanen, panel tidak pulih', async () => {
    await jalankanUrutan({
      last_health_status: 'healthy',
      last_health_at: '2026-12-22T10:06:00.000Z',
    });
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(screen.getByText(labelHistoris)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });

  it('rekonsiliasi membuktikan unhealthy lebih baru tetap berlaku: label historis menjadi permanen', async () => {
    await jalankanUrutan({
      last_health_status: 'unhealthy',
      last_health_at: '2026-12-22T10:05:00.000Z',
      last_latency_ms: null,
    });
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(screen.getByText(labelHistoris)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });
});

describe('PR #282 review 6463615657 — panel probe vs invalidasi permanen + catch menyegarkan daftar', () => {
  const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;
  const hasilSehatPada = (ip: string, checkedAt: string) => ({
    status: 'healthy',
    latency_ms: 42,
    exit_ip: ip,
    country: 'Germany',
    datacenter: 'FRA-1',
    checked_at: checkedAt,
    message: 'Proxy merespons',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressUpdate.mockResolvedValue({});
    mockToggle.mockResolvedValue({});
    mockCredentialToggle.mockResolvedValue({});
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  // Antrean bacaan daftar: muat awal langsung, bacaan
  // berikutnya tertahan sampai dilepas uji per urutan terbit.
  const antreDaftar = () => {
    const penyelesai: Array<(v: { items: EgressPool[] }) => void> = [];
    let panggilan = 0;
    mockEgressList.mockImplementation(() => {
      panggilan += 1;
      if (panggilan === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      return new Promise<{ items: EgressPool[] }>((res) => {
        penyelesai.push(res);
      });
    });
    return penyelesai;
  };

  // Snapshot pra-simpan dari REKONSILIASI probe pool lain:
  // probe B selesai selagi probe A berjalan, rekonsiliasi B
  // (bacaan kedua) membaca A unhealthy 10:05; probe A
  // selesai menulis healthy + panel; bacaan pra-simpan tiba
  // sesudah panel terpasang → label historis sementara.
  const pasangLabelSementaraRekonsiliasi = async (
    daftar: Array<(v: { items: EgressPool[] }) => void>,
    bukaEditA = false,
  ) => {
    const tunda = tundaPerId<ReturnType<typeof hasilSehatPada>>();
    mockEgressTest.mockImplementation((id: string) => tunda.impl(id));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    if (bukaEditA) {
      const [ubahA] = screen.getAllByRole('button', { name: 'Ubah' });
      fireEvent.click(ubahA);
      expect(
        await screen.findByRole('button', { name: 'Simpan Perubahan' }),
      ).toBeInTheDocument();
    }
    const [ujiA, ujiB] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    fireEvent.click(ujiB);
    await act(async () => {
      tunda.selesaikan(
        'pool-b',
        hasilSehatPada('203.0.113.2', '2026-12-22T10:10:00.000Z'),
      );
    });
    expect(await screen.findByText(/203\.0\.113\.2/)).toBeInTheDocument();
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalledTimes(2));
    await act(async () => {
      tunda.selesaikan(
        'pool-a',
        hasilSehatPada('203.0.113.1', '2026-12-22T10:00:00.000Z'),
      );
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(labelHistoris)).toBeNull();
    // Bacaan pra-simpan (rekonsiliasi B) tiba: A unhealthy
    // 10:05 sesudah checked_at panel A.
    await act(async () => {
      daftar[0]({
        items: [
          {
            ...POOL_A,
            last_health_status: 'unhealthy',
            last_health_at: '2026-12-22T10:05:00.000Z',
            last_latency_ms: null,
          } as EgressPool,
          {
            ...POOL_B,
            last_health_status: 'healthy',
            last_health_at: '2026-12-22T10:10:01.000Z',
          } as EgressPool,
        ],
      });
    });
    expect(await screen.findByText(labelHistoris)).toBeInTheDocument();
  };

  const selesaikanRekonsiliasiASehat = async (
    daftar: Array<(v: { items: EgressPool[] }) => void>,
    indeks = 1,
  ) => {
    await act(async () => {
      daftar[indeks]({
        items: [
          {
            ...POOL_A,
            last_health_status: 'healthy',
            last_health_at: '2026-12-22T10:06:00.000Z',
          } as EgressPool,
          {
            ...POOL_B,
            last_health_status: 'healthy',
            last_health_at: '2026-12-22T10:10:01.000Z',
          } as EgressPool,
        ],
      });
    });
  };

  it('pemulihan snapshot pra-simpan rekonsiliasi yang hanya bertentangan tetap berlaku', async () => {
    const daftar = antreDaftar();
    await pasangLabelSementaraRekonsiliasi(daftar);
    await selesaikanRekonsiliasiASehat(daftar);
    await vi.waitFor(() =>
      expect(screen.queryByText(labelHistoris)).toBeNull(),
    );
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.2/)).toBeInTheDocument();
  });

  it('9629: edit berhasil saat label sementara — rekonsiliasi snapshot konfigurasi lama tidak memulihkan panel', async () => {
    const daftar = antreDaftar();
    await pasangLabelSementaraRekonsiliasi(daftar, true);

    // Edit pool A berhasil selagi rekonsiliasi pemilik probe
    // masih berjalan: invalidasi permanen, reload biasa
    // sesudah edit diterbitkan (bacaan keempat, tertahan).
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledWith(
      'pool-a',
      expect.anything(),
    );
    await vi.waitFor(() => expect(mockEgressList).toHaveBeenCalledTimes(4));

    // Rekonsiliasi berjalan membaca snapshot sebelum PATCH
    // edit commit (healthy, konfigurasi lama cocok) — panel
    // tidak boleh pulih sebagai bukti kini.
    await selesaikanRekonsiliasiASehat(daftar);
    await act(async () => {
      await new Promise((res) => setTimeout(res, 5));
    });
    expect(screen.getByText(labelHistoris)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();

    // Reload sesudah edit membaca konfigurasi baru: label
    // historis A tetap, bukti awet. Reload biasa itu juga
    // mengakhiri klaim kini panel B (kedaluwarsa reload
    // biasa), jadi kedua panel berlabel historis.
    await act(async () => {
      daftar[2]({
        items: [{ ...POOL_A, weight: 50 } as EgressPool, POOL_B],
      });
    });
    expect(screen.getAllByText(labelHistoris)).toHaveLength(2);
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });

  it('9663: probe gagal transport run terbaru memuat ulang daftar, kartu membaca kesehatan tercatat backend', async () => {
    let jumlahList = 0;
    mockEgressList.mockImplementation(() => {
      jumlahList += 1;
      if (jumlahList === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      return Promise.resolve({
        items: [
          {
            ...POOL_A,
            last_health_status: 'unhealthy',
            last_health_at: '2026-12-22T10:05:00.000Z',
            last_latency_ms: null,
          } as EgressPool,
          POOL_B,
        ],
      });
    });
    mockEgressTest.mockRejectedValue(new Error('jaringan putus'));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Tidak Terhubung')).toBeNull();

    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    await act(async () => {
      fireEvent.click(ujiA);
    });

    // Toast galat tetap tampil dan daftar dimuat ulang tanpa
    // muat manual: kartu A membaca unhealthy tercatat.
    expect(await screen.findByText('Tidak Terhubung')).toBeInTheDocument();
    expect(mockEgressList).toHaveBeenCalledTimes(2);
    const panggilanGalat = (
      useToast().toast.error as ReturnType<typeof vi.fn>
    ).mock.calls;
    expect(
      panggilanGalat.some(([pesan]) =>
        String(pesan).includes('Pool Alpha'),
      ),
    ).toBe(true);
  });

  it('sapuan: hapus pool gagal transport tetap menyegarkan daftar', async () => {
    let jumlahList = 0;
    mockEgressList.mockImplementation(() => {
      jumlahList += 1;
      if (jumlahList === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      return Promise.resolve({ items: [POOL_B] });
    });
    mockEgressDelete.mockRejectedValue(new Error('jaringan putus'));
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    const [hapusA] = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapusA);
    });

    // DELETE mungkin terapan: daftar dibaca ulang dan pool A
    // yang sudah tidak ada di server hilang dari kartu.
    await vi.waitFor(() =>
      expect(screen.queryByText('Pool Alpha')).toBeNull(),
    );
    expect(mockEgressList).toHaveBeenCalledTimes(2);
  });

  it('sapuan: toggle aturan gagal transport tetap memuat ulang daftar aturan', async () => {
    const aturan: RoutingRule = {
      id: 'r-1',
      name: 'Utama',
      description: '',
      priority: 50,
      match_model_id: 'm-1',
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
    };
    let jumlahList = 0;
    mockRoutingListAll.mockImplementation(() => {
      jumlahList += 1;
      return Promise.resolve({
        items: [{ ...aturan, enabled: jumlahList === 1 }],
      });
    });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockRoutingToggle.mockRejectedValue(new Error('jaringan putus'));
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Utama')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', { name: 'Nonaktifkan aturan Utama' }),
      );
    });

    // PUT mungkin terapan: daftar dibaca ulang (switch kini
    // menawarkan pengaktifan kembali).
    expect(
      await screen.findByRole('switch', { name: 'Aktifkan aturan Utama' }),
    ).toBeInTheDocument();
    expect(mockRoutingListAll).toHaveBeenCalledTimes(2);
  });

  it('sapuan: probe provider gagal transport tetap memuat ulang daftar provider', async () => {
    mockEgressList.mockResolvedValue({ items: [] });
    mockProbe.mockRejectedValue(new Error('jaringan putus'));
    render(bungkus(<Providers />));
    const probeA = await screen.findByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    const jumlahListAwal = mockListAll.mock.calls.length;
    await act(async () => {
      fireEvent.click(probeA);
    });
    await vi.waitFor(() =>
      expect(mockListAll.mock.calls.length).toBeGreaterThan(jumlahListAwal),
    );
    expect(probeA).not.toBeDisabled();
  });
});

describe('PR #282 review 6464864035 — probe + preset egress hanya menyegarkan daftar penyedia', () => {
  // Probe hanya mengubah kesehatan penyedia. Refresh sesudah
  // probe (gagal transport maupun sukses, sapuan pola sama)
  // wajib daftar penyedia saja: memuat ulang pool egress
  // menandai hasil uji model yang memakai pool itu sebagai
  // belum terverifikasi walau pool tidak berubah.
  const buatModelAlpha = (): ProviderModel => ({
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  });

  const pasangHasilUjiModelBerPool = async () => {
    mockListAll.mockResolvedValue({
      items: [{ ...PROV_A, egress_pool_id: 'pool-a' }, PROV_B],
    });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockModels.mockResolvedValue({ items: [buatModelAlpha()] });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const tombolUji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();
    return {
      jumlahProvider: mockListAll.mock.calls.length,
      jumlahEgress: mockEgressList.mock.calls.length,
      jumlahKredensial: mockCredentialsList.mock.calls.length,
    };
  };

  const klikProbeAlpha = async () => {
    const probeA = screen.getByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    await act(async () => {
      fireEvent.click(probeA);
    });
    expect(probeA).not.toBeDisabled();
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('probe gagal transport: kesehatan disegarkan, pool egress + ringkasan tidak dimuat ulang, hasil uji model tetap terverifikasi', async () => {
    const awal = await pasangHasilUjiModelBerPool();
    mockProbe.mockRejectedValue(new Error('jaringan putus'));

    await klikProbeAlpha();

    await vi.waitFor(() =>
      expect(mockListAll.mock.calls.length).toBeGreaterThan(
        awal.jumlahProvider,
      ),
    );
    expect(mockEgressList.mock.calls.length).toBe(awal.jumlahEgress);
    expect(mockCredentialsList.mock.calls.length).toBe(
      awal.jumlahKredensial,
    );
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();
  });

  it('sapuan: probe sukses pola yang sama — hanya daftar penyedia yang disegarkan', async () => {
    const awal = await pasangHasilUjiModelBerPool();
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 12 });

    await klikProbeAlpha();

    await vi.waitFor(() =>
      expect(mockListAll.mock.calls.length).toBeGreaterThan(
        awal.jumlahProvider,
      ),
    );
    expect(mockEgressList.mock.calls.length).toBe(awal.jumlahEgress);
    expect(mockCredentialsList.mock.calls.length).toBe(
      awal.jumlahKredensial,
    );
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    expect(
      screen.queryByText(/konfigurasi kini belum terverifikasi/),
    ).toBeNull();
  });

  // Sapuan pola sama: preset egress drawer hanya mengubah
  // assignment penyedia ini — refresh-nya daftar penyedia
  // saja, bukan loadData() yang memuat ulang pool egress.
  const klikPresetPoolAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Pool Alpha/ }),
      );
    });
  };

  it('sapuan drawer egress: preset sukses hanya menyegarkan daftar penyedia', async () => {
    const awal = await pasangHasilUjiModelBerPool();
    mockUpdateProvider.mockResolvedValue({});

    await klikPresetPoolAlpha();

    await vi.waitFor(() =>
      expect(mockListAll.mock.calls.length).toBeGreaterThan(
        awal.jumlahProvider,
      ),
    );
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: 'pool-a',
    });
    expect(mockEgressList.mock.calls.length).toBe(awal.jumlahEgress);
    expect(mockCredentialsList.mock.calls.length).toBe(
      awal.jumlahKredensial,
    );
  });

  it('sapuan drawer egress: preset gagal hanya menyegarkan daftar penyedia', async () => {
    const awal = await pasangHasilUjiModelBerPool();
    mockUpdateProvider.mockRejectedValue(new Error('respons hilang'));

    await klikPresetPoolAlpha();

    await vi.waitFor(() =>
      expect(mockListAll.mock.calls.length).toBeGreaterThan(
        awal.jumlahProvider,
      ),
    );
    expect(mockEgressList.mock.calls.length).toBe(awal.jumlahEgress);
    expect(mockCredentialsList.mock.calls.length).toBe(
      awal.jumlahKredensial,
    );
  });
});

// Review Blacksmith PR h-black01#1 ronde 1 (7971991791):
// 1. Buka ulang Pengaturan selagi GET konfirmasi tertahan
//    tidak mengembalikan URL lama dari snapshot kartu.
// 2. PUT egress yang selesai sesudah remount penuh halaman
//    Penyedia (tanpa pilihan kedua) menyegarkan selector +
//    menginvalidasi kuota halaman baru.
// 3. Simpan tanpa perubahan (400 no_changes) tidak menghapus
//    bukti uji/probe; galat jaringan tetap menginvalidasi.
// 4. Mutasi katalog selagi muat awal katalog terbang meminta
//    ulang katalog (cancel + invalidate), hitungan kartu benar.
// 5. Penanda historis hasil uji membungkus, tidak truncate.
describe('Blacksmith PR h-black01#1 ronde 1 — overlay, penerima remount, no_changes, katalog, bungkus label', () => {
  const modelAlpha: ProviderModel = {
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [modelAlpha] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
  });

  const bukaDrawerAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  it('temuan 1: buka ulang Pengaturan selagi GET konfirmasi tertahan menampilkan URL baru; simpan nama saja tidak mengembalikan URL lama', async () => {
    render(bungkus(<Providers />));
    await bukaDrawerAlpha();

    // Simpan URL baru; GET daftar konfirmasi tertahan sehingga
    // snapshot kartu masih membawa URL lama.
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    mockListAll.mockImplementation(
      () =>
        new Promise<{ items: Provider[] }>((res) => {
          selesaikanDaftar = res;
        }),
    );
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://api-baru.example.com/v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await act(async () => {});
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-a',
      expect.objectContaining({ base_url: 'https://api-baru.example.com/v2' }),
    );

    // Tutup lalu buka kembali langsung lewat ikon Pengaturan
    // kartu (snapshot lama): URL baru wajib langsung tampil.
    const laci = await screen.findByRole('dialog');
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    const inputUrl = await screen.findByLabelText('URL Dasar Endpoint');
    expect((inputUrl as HTMLInputElement).value).toBe(
      'https://api-baru.example.com/v2',
    );

    // Ubah nama saja lalu simpan: PUT kedua tetap URL baru.
    fireEvent.change(await screen.findByLabelText('Nama Tampilan'), {
      target: { value: 'Provider Alpha Baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await act(async () => {});
    expect(mockUpdateProvider).toHaveBeenCalledTimes(2);
    expect(mockUpdateProvider).toHaveBeenLastCalledWith(
      'prov-a',
      expect.objectContaining({
        display_name: 'Provider Alpha Baru',
      }),
    );
    await act(async () => {
      selesaikanDaftar({
        items: [
          {
            ...PROV_A,
            display_name: 'Provider Alpha Baru',
            },
          PROV_B,
        ],
      });
    });
  });

  it('temuan 3: simpan Pengaturan tanpa perubahan (no_changes) mempertahankan hasil uji; galat jaringan tetap menginvalidasi', async () => {
    render(bungkus(<Providers />));
    const tombolUji = await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    mockUpdateProvider.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    // Pesan galat tetap tampil, bukti uji tetap sah.
    expect(
      await screen.findByText(/tidak ada perubahan yang diminta/),
    ).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // Kontrol: galat ambigu (jaringan) tetap menginvalidasi.
    mockUpdateProvider.mockRejectedValueOnce(new Error('jaringan putus'));
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull();
  });

  it('temuan 3: edit pool tanpa perubahan (no_changes) mempertahankan panel probe; galat jaringan melabeli historis', async () => {
    const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockEgressTest.mockResolvedValue({
      status: 'healthy',
      latency_ms: 42,
      exit_ip: '203.0.113.1',
      country: 'Germany',
      datacenter: 'FRA-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy merespons',
    });
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    await act(async () => {
      fireEvent.click(ujiA);
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();

    mockEgressUpdate.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Kontrol ambigu: drawer masih terbuka, simpan lagi gagal
    // jaringan — panel dilabeli historis permanen.
    mockEgressUpdate.mockRejectedValueOnce(new Error('jaringan putus'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    });
    expect(await screen.findByText(labelHistoris)).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.1/)).toBeInTheDocument();
  });

  it('temuan 2: PUT egress selesai sesudah remount penuh Providers tanpa pilihan kedua menyegarkan selector + kuota halaman baru', async () => {
    const sesiAwal = {
      id: 'sesi-1',
      provider_id: 'prov-a',
      credential_id: 'cred-1',
      account_email: 'akun@example.com',
      client_id: 'client-uji',
      redirect_uri: 'https://example.com/callback',
      scopes: [],
      enabled: true,
      egress_pool_id: 'pool-a',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    let putSelesai = false;
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockModels.mockResolvedValue({ items: [] });
    mockCredentialsList.mockImplementation(async () => ({
      items: [
        {
          id: 'cred-1',
          label: 'oauth:akun@example.com',
          egress_pool_id: putSelesai ? 'pool-b' : 'pool-a',
        },
      ] as unknown as Credential[],
    }));
    mockListOAuthSessions.mockImplementation(async (id: string) => ({
      items:
        id === 'prov-a'
          ? [
              {
                ...sesiAwal,
                egress_pool_id: putSelesai ? 'pool-b' : 'pool-a',
              } as OAuthSession,
            ]
          : [],
    }));
    mockOAuthSessionQuota.mockResolvedValue({
      session_id: 'sesi-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: '2026-12-22T01:00:00Z',
      dari_cache: false,
      groups: [],
    } as KuotaSesi);
    let selesaikanPut!: (v: Record<string, never>) => void;
    mockSetEgressPool.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPut = res;
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const bukaKredensial = async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        }),
      );
      fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
      return screen.findByRole('button', {
        name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
      });
    };

    // Halaman pertama: pilih Pool Beta, PUT tertahan.
    const pertama = render(halaman);
    const selectorPertama = await bukaKredensial();
    fireEvent.click(selectorPertama);
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Pool Beta/ }));
    });
    expect(mockSetEgressPool).toHaveBeenCalledTimes(1);
    expect(mockSetEgressPool).toHaveBeenCalledWith('prov-a', 'cred-1', 'pool-b');

    // Pindah halaman SPA lalu kembali: Providers remount penuh
    // (state halaman baru), buka kredensial yang sama, TANPA
    // pilihan kedua. Selector masih pool lama selagi PUT jalan.
    pertama.unmount();
    render(halaman);
    const selectorBaru = await bukaKredensial();
    await vi.waitFor(() =>
      expect(selectorBaru.textContent).toContain('Pool Alpha'),
    );

    // Kuota dibaca di halaman baru selagi PUT tertahan:
    // snapshot jalur lama tampil berstempel ambil.
    fireEvent.click(
      screen.getByRole('button', {
        name: /Muat kuota akun akun@example\.com \(boleh dari cache\)/,
      }),
    );
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();

    // PUT selesai: halaman baru wajib disegarkan penerima
    // aktifnya — selector menjadi Pool Beta, snapshot kuota
    // jalur lama terinvalidasi, tetap satu PUT.
    putSelesai = true;
    await act(async () => {
      selesaikanPut({});
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
        }).textContent,
      ).toContain('Pool Beta'),
    );
    await vi.waitFor(() =>
      expect(
        screen.queryByText('Tidak ada grup kuota pada respons ini.'),
      ).toBeNull(),
    );
    expect(mockSetEgressPool).toHaveBeenCalledTimes(1);
  });

  it('temuan 4: hapus pemetaan selagi muat awal katalog terbang meminta ulang katalog; hitungan kartu benar', async () => {
    // Muat awal katalog (berhalaman di server) tertahan;
    // snapshot-nya masih memuat pemetaan yang akan dihapus.
    let selesaikanKatalogAwal!: (v: { items: Model[] }) => void;
    let jumlahKatalog = 0;
    mockModelsListAll.mockImplementation(() => {
      jumlahKatalog += 1;
      if (jumlahKatalog === 1) {
        return new Promise<{ items: Model[] }>((res) => {
          selesaikanKatalogAwal = res;
        });
      }
      return Promise.resolve({ items: [] as Model[] });
    });
    mockDeleteModel.mockResolvedValue({});
    render(bungkus(<Providers />));
    await bukaDrawerAlpha();
    expect(mockModelsListAll).toHaveBeenCalledTimes(1);

    // Hapus pemetaan selagi katalog awal masih terbang:
    // invalidasi wajib membatalkan bacaan itu dan meminta
    // ulang, bukan memakai ulang promise pra-hapus.
    mockModels.mockResolvedValue({ items: [] });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');
    await vi.waitFor(() =>
      expect(mockModelsListAll.mock.calls.length).toBeGreaterThan(1),
    );
    await vi.waitFor(() =>
      expect(screen.getAllByText('0 model').length).toBeGreaterThan(0),
    );
    expect(screen.queryByText('1 model')).toBeNull();

    // Snapshot katalog awal yang basi tiba belakangan tidak
    // menghidupkan hitungan lama.
    await act(async () => {
      selesaikanKatalogAwal({
        items: [
          {
            id: 'model-a',
            providers: [{ provider_id: 'prov-a' }],
          } as unknown as Model,
        ],
      });
    });
    expect(screen.queryByText('1 model')).toBeNull();
    expect(screen.getAllByText('0 model').length).toBeGreaterThan(0);
  });

  it('temuan 5: penanda historis hasil uji sukses + gagal membungkus tanpa truncate', () => {
    const propsDasar = {
      models: [modelAlpha],
      selectedProvider: PROV_A,
      syncingIds: new Set<string>(),
      testingModelIds: new Set<string>(),
      handleSyncModels: vi.fn(),
      handleTestModel: vi.fn(),
      handleDeleteModel: vi.fn(),
      onOpenAddModelModal: vi.fn(),
      copyWithFeedback: vi.fn(),
    };
    const { rerender } = render(
      <ModelsTab
        {...propsDasar}
        modelTestResults={{
          'pm-a': {
            ok: true,
            latency_ms: 10,
            timestamp: '12:00:00',
            hasilKonfigurasiLama: true,
          },
        }}
      />,
    );
    const pesanSukses = screen.getByText(/hasil konfigurasi lama/);
    expect(pesanSukses.className).toContain('whitespace-normal');
    expect(pesanSukses.className).toContain('break-words');
    expect(pesanSukses.className).not.toContain('truncate');
    expect(pesanSukses.parentElement?.className).not.toContain('truncate');
    expect(
      pesanSukses.closest('[role="status"]')?.className,
    ).toContain('flex-wrap');

    rerender(
      <ModelsTab
        {...propsDasar}
        modelTestResults={{
          'pm-a': {
            ok: false,
            latency_ms: 0,
            timestamp: '12:00:00',
            konfigurasiKiniBelumTerverifikasi: true,
          },
        }}
      />,
    );
    const pesanGagal = screen.getByText(/konfigurasi kini belum terverifikasi/);
    expect(pesanGagal.className).toContain('whitespace-normal');
    expect(pesanGagal.className).not.toContain('truncate');
    expect(pesanGagal.parentElement?.className).not.toContain('truncate');
    expect(pesanGagal.closest('[role="status"]')?.className).toContain(
      'flex-wrap',
    );
  });
});

// Review Blacksmith PR h-black01#1 ronde 2 (7972599805):
// 1. no_changes tidak mempertahankan konfigurasi lama bila
//    konsol lain sudah menerapkan nilai yang diminta
//    (sakelar system_as_user, form penyedia, edit pool).
// 2. Penerima rekonsiliasi milik halaman, bukan tab
//    Kredensial — pindah tab Model / langsung tab Model
//    tetap menerima penyelesaian PUT lama.
// 3. Katalog Model & Harga tidak menampilkan pemetaan yang
//    sudah dihapus (kanonis + pemetaan penyedia disegarkan).
describe('Blacksmith PR h-black01#1 ronde 2 — no_changes eksternal, penerima halaman, katalog pemetaan', () => {
  const modelAlpha: ProviderModel = {
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [modelAlpha] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
  });

  const bukaDrawerAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  it('temuan 1: sakelar system_as_user ditolak no_changes karena konsol lain mendahului — sakelar ikut server, klik berikutnya mengirim false, bukti lama gugur', async () => {
    const provGoogle = {
      ...PROV_A,
      kind: 'google' as Provider['kind'],
      system_as_user: false,
    };
    mockListAll.mockResolvedValue({ items: [provGoogle, PROV_B] });
    render(bungkus(<Providers />));
    const tombolUji = await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    // Konsol lain mengaktifkan mitigasi lebih dulu; PUT
    // nilai-sama kita ditolak no_changes dan daftar segar
    // membawa nilai server yang sebenarnya.
    mockUpdateProvider.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    mockListAll.mockResolvedValue({
      items: [{ ...provGoogle, system_as_user: true }, PROV_B],
    });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    const sakelar = await screen.findByRole('switch', {
      name: /System prompt sebagai pesan user/,
    });
    expect(sakelar).toHaveAttribute('aria-checked', 'false');
    await act(async () => {
      fireEvent.click(sakelar);
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      system_as_user: true,
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('switch', {
          name: /System prompt sebagai pesan user/,
        }),
      ).toHaveAttribute('aria-checked', 'true'),
    );

    // Hasil uji konfigurasi lama tidak diklaim bukti baru.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );

    // Klik berikutnya mematikan (false), bukan mengulang true.
    mockListAll.mockResolvedValue({ items: [provGoogle, PROV_B] });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('switch', {
          name: /System prompt sebagai pesan user/,
        }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenLastCalledWith('prov-a', {
      system_as_user: false,
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('switch', {
          name: /System prompt sebagai pesan user/,
        }),
      ).toHaveAttribute('aria-checked', 'false'),
    );
  });

  it('temuan 1: simpan form URL yang sudah diterapkan konsol lain (no_changes) menyegarkan daftar; sidik menggugurkan bukti lama', async () => {
    render(bungkus(<Providers />));
    const tombolUji = await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://api-eksternal.example.com/v9' },
    });
    mockUpdateProvider.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    mockListAll.mockResolvedValue({
      items: [
        { ...PROV_A, base_url: 'https://api-eksternal.example.com/v9' },
        PROV_B,
      ],
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    expect(
      await screen.findByText(/tidak ada perubahan yang diminta/),
    ).toBeInTheDocument();
    // Daftar segar terbaca: URL server tampil, bukan snapshot lama.
    await vi.waitFor(() =>
      expect(
        (screen.getByLabelText('URL Dasar Endpoint') as HTMLInputElement)
          .value,
      ).toBe('https://api-eksternal.example.com/v9'),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );
  });

  it('temuan 1: edit pool nilai baru ditolak no_changes (sudah diterapkan konsol lain) melabeli panel probe historis', async () => {
    const labelHistoris = /Hasil historis — jalur kini belum terverifikasi/;
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockEgressTest.mockResolvedValue({
      status: 'healthy',
      latency_ms: 42,
      exit_ip: '203.0.113.1',
      country: 'Germany',
      datacenter: 'FRA-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy merespons',
    });
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    await act(async () => {
      fireEvent.click(ujiA);
    });
    expect(await screen.findByText(/203\.0\.113\.1/)).toBeInTheDocument();
    expect(screen.queryByText(labelHistoris)).toBeNull();

    // Sunting nama ke nilai yang ternyata sudah diterapkan
    // konsol lain: submit kotor ditolak no_changes, bukti
    // probe konfigurasi lama tidak lagi sah.
    mockEgressUpdate.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ubah' }));
    fireEvent.change(await screen.findByLabelText('Nama Pool *'), {
      target: { value: 'Pool Eksternal' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Perubahan' }),
      );
    });
    expect(mockEgressUpdate).toHaveBeenCalledWith(
      'pool-a',
      expect.objectContaining({ name: 'Pool Eksternal' }),
    );
    expect(await screen.findByText(labelHistoris)).toBeInTheDocument();
  });

  // Skenario temuan 2: PUT egress tertahan, halaman Penyedia
  // remount penuh (QueryClient sama), tanpa pilihan kedua.
  const buatSkenarioPutTertahan = async () => {
    const sesiAwal = {
      id: 'sesi-1',
      provider_id: 'prov-a',
      credential_id: 'cred-1',
      account_email: 'akun@example.com',
      client_id: 'client-uji',
      redirect_uri: 'https://example.com/callback',
      scopes: [],
      enabled: true,
      egress_pool_id: 'pool-a',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    let putSelesai = false;
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockModels.mockResolvedValue({ items: [] });
    mockCredentialsList.mockImplementation(async () => ({
      items: [
        {
          id: 'cred-1',
          label: 'oauth:akun@example.com',
          egress_pool_id: putSelesai ? 'pool-b' : 'pool-a',
        },
      ] as unknown as Credential[],
    }));
    mockListOAuthSessions.mockImplementation(async (id: string) => ({
      items:
        id === 'prov-a'
          ? [
              {
                ...sesiAwal,
                egress_pool_id: putSelesai ? 'pool-b' : 'pool-a',
              } as OAuthSession,
            ]
          : [],
    }));
    mockOAuthSessionQuota.mockResolvedValue({
      session_id: 'sesi-1',
      account_email: 'akun@example.com',
      status: 'ok',
      diambil_pada: '2026-12-22T01:00:00Z',
      dari_cache: false,
      groups: [],
    } as KuotaSesi);
    let selesaikanPutMentah!: (v: Record<string, never>) => void;
    mockSetEgressPool.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPutMentah = res;
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const bukaDrawer = async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        }),
      );
    };
    const bukaKredensial = async () => {
      await bukaDrawer();
      fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
      return screen.findByRole('button', {
        name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
      });
    };
    const pertama = render(halaman);
    const selectorPertama = await bukaKredensial();
    fireEvent.click(selectorPertama);
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Pool Beta/ }));
    });
    expect(mockSetEgressPool).toHaveBeenCalledTimes(1);
    expect(mockSetEgressPool).toHaveBeenCalledWith('prov-a', 'cred-1', 'pool-b');
    pertama.unmount();
    return {
      halaman,
      bukaDrawer,
      bukaKredensial,
      selesaikanPut: async () => {
        putSelesai = true;
        await act(async () => {
          selesaikanPutMentah({});
        });
      },
    };
  };

  it('temuan 2: pindah tab Model sebelum PUT lama selesai — kembali Kredensial pool baru tampil, kuota jalur lama hilang, satu PUT', async () => {
    const skenario = await buatSkenarioPutTertahan();
    render(skenario.halaman);
    const selectorBaru = await skenario.bukaKredensial();
    await vi.waitFor(() =>
      expect(selectorBaru.textContent).toContain('Pool Alpha'),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: /Muat kuota akun akun@example\.com \(boleh dari cache\)/,
      }),
    );
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();

    // Tab Kredensial tidak lagi tampil saat PUT selesai:
    // penerima halaman tetap menerima rekonsiliasinya.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await skenario.selesaikanPut();

    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
        }).textContent,
      ).toContain('Pool Beta'),
    );
    await vi.waitFor(() =>
      expect(
        screen.queryByText('Tidak ada grup kuota pada respons ini.'),
      ).toBeNull(),
    );
    expect(mockSetEgressPool).toHaveBeenCalledTimes(1);
  });

  it('temuan 2: halaman baru langsung tab Model saat PUT lama selesai — Kredensial menampilkan pool baru, satu PUT', async () => {
    const skenario = await buatSkenarioPutTertahan();
    render(skenario.halaman);
    await skenario.bukaDrawer();
    const tabModel = await screen.findByRole('tab', {
      name: /Model Upstream/,
    });
    expect(tabModel).toHaveAttribute('aria-selected', 'true');
    await skenario.selesaikanPut();

    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: /Jalur Keluar \(Proksi\) untuk akun akun@example\.com/,
        }).textContent,
      ).toContain('Pool Beta'),
    );
    expect(mockSetEgressPool).toHaveBeenCalledTimes(1);
  });

  it('temuan 3: hapus pemetaan tertahan lalu buka Model & Harga (QueryClient sama) — baris + aksi harga hilang sesudah DELETE selesai tanpa navigasi', async () => {
    let terhapus = false;
    mockModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' && !terhapus ? [modelAlpha] : [],
    }));
    mockModelsListAll.mockImplementation(async () => ({
      items: terhapus
        ? []
        : [
            {
              id: 'model-a',
              model_id: 'model-alpha',
              providers: [{ provider_id: 'prov-a' }],
            } as unknown as Model,
          ],
    }));
    let selesaikanDelete!: () => void;
    mockDeleteModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');

    // Tautan Model & Harga selagi DELETE tertahan: baris
    // pemetaan lama termuat dan terlihat lebih dulu.
    render(
      <QueryClientProvider client={queryClient}>
        <Models onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByTestId('baris-model-pm-a'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Atur harga model-alpha di Provider Alpha',
      }),
    ).toBeInTheDocument();

    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(screen.queryByTestId('baris-model-pm-a')).toBeNull(),
    );
    expect(
      screen.queryByRole('button', {
        name: 'Atur harga model-alpha di Provider Alpha',
      }),
    ).toBeNull();
  });
});

// Review Blacksmith PR h-black01#1 ronde 3 (7973421341):
// 1. no_changes form URL + GET konfirmasi gagal: bukti
//    endpoint lama gugur, Pengaturan tetap URL server.
// 2. Pemetaan terhapus + penyegaran katalog gagal: baris
//    + aksi harga hilang di bawah alert, Coba Lagi
//    terarah memulihkan sesuai respons terbaru.
// 3. Tambah model manual selesai sesudah remount penuh
//    Providers: drawer aktif menampilkan model baru.
// 4. DELETE penyedia selesai sesudah remount + drawer
//    dibuka kembali: drawer terhapus tertutup, drawer
//    penyedia lain tetap terbuka.
// Sapuan pola sama: preset egress no_changes + GET
// gagal, drawer edit pool egress terhapus sesudah
// remount, drawer harga pemetaan terhapus sesudah
// remount.
describe('Blacksmith PR h-black01#1 ronde 3 — no_changes GET gagal, katalog galat, penerima tambah/hapus, drawer entitas terhapus', () => {
  const modelAlpha: ProviderModel = {
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };
  const modelBeta: ProviderModel = {
    id: 'pm-b',
    model_id: 'model-b',
    provider_id: 'prov-b',
    upstream_model_name: 'model-beta',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [modelAlpha] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockAddModel.mockResolvedValue({});
    mockDeleteProvider.mockResolvedValue({});
    mockDeleteModel.mockResolvedValue({});
    mockEgressDelete.mockResolvedValue({});
  });

  const bukaDrawer = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };
  const bukaDrawerAlpha = async () => {
    await bukaDrawer('Provider Alpha');
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  it('temuan 1: no_changes form URL + GET konfirmasi gagal — bukti URL lama gugur, buka ulang Pengaturan tetap URL server sesudah daftar pulih', async () => {
    render(bungkus(<Providers />));
    const tombolUji = await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://api-eksternal.example.com/v9' },
    });
    mockUpdateProvider.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    // GET daftar konfirmasi gagal: data daftar lama (URL
    // A) dipertahankan cache, tetapi nilai form yang
    // ditolak no_changes sudah terkonfirmasi di server.
    mockListAll.mockRejectedValueOnce(new Error('daftar tak terjangkau'));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    expect(
      await screen.findByText(/tidak ada perubahan yang diminta/),
    ).toBeInTheDocument();
    // Bukti inferensi endpoint lama tidak tampil sebagai
    // bukti kini walau daftar belum bisa dibaca ulang.
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );

    // Daftar pulih membawa URL server; membuka ulang
    // Pengaturan tetap menampilkan URL itu.
    mockListAll.mockResolvedValue({
      items: [
        { ...PROV_A, base_url: 'https://api-eksternal.example.com/v9' },
        PROV_B,
      ],
    });
    const laci = await screen.findByRole('dialog');
    fireEvent.click(within(laci).getByRole('button', { name: 'Tutup panel' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Coba Lagi' }));
    });
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    await vi.waitFor(() =>
      expect(
        (screen.getByLabelText('URL Dasar Endpoint') as HTMLInputElement)
          .value,
      ).toBe('https://api-eksternal.example.com/v9'),
    );
  });

  it('sapuan temuan 1: preset egress no_changes (konsol lain mendahului) + GET konfirmasi gagal — bukti jalur lama gugur, ubin ikut server', async () => {
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    render(bungkus(<Providers />));
    const tombolUji = await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(tombolUji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    const ubin = await screen.findByRole('button', { name: /Pool Alpha/ });
    expect(ubin).toHaveAttribute('aria-pressed', 'false');
    mockUpdateProvider.mockRejectedValueOnce(
      new ApiError(400, 'no_changes', 'tidak ada perubahan yang diminta'),
    );
    mockListAll.mockRejectedValueOnce(new Error('daftar tak terjangkau'));
    await act(async () => {
      fireEvent.click(ubin);
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith('prov-a', {
      egress_pool_id: 'pool-a',
    });
    // Ubin menunjukkan jalur terkonfirmasi server walau
    // daftar gagal dibaca ulang, dan bukti jalur lama
    // (Direct) tidak lagi diklaim bukti kini.
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Pool Alpha/ }),
      ).toHaveAttribute('aria-pressed', 'true'),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Model Upstream/ }));
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );
  });

  it('temuan 2: DELETE pemetaan sukses lalu GET pemetaan A gagal — alert A, baris + aksi harga A hilang, B tetap, Coba Lagi terarah pulih', async () => {
    let terhapus = false;
    let gagalPemetaanA = false;
    mockModels.mockImplementation(async (id: string) => {
      if (id === 'prov-a') {
        if (gagalPemetaanA) throw new Error('pemetaan tak terjangkau');
        return { items: terhapus ? [] : [modelAlpha] };
      }
      return { items: [modelBeta] };
    });
    mockModelsListAll.mockImplementation(async () => ({
      items: [
        ...(terhapus
          ? []
          : [
              {
                id: 'model-a',
                model_id: 'model-alpha',
                providers: [{ provider_id: 'prov-a' }],
              } as unknown as Model,
            ]),
        {
          id: 'model-b',
          model_id: 'model-beta',
          providers: [{ provider_id: 'prov-b' }],
        } as unknown as Model,
      ],
    }));
    let selesaikanDelete!: () => void;
    mockDeleteModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            gagalPemetaanA = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');

    render(
      <QueryClientProvider client={queryClient}>
        <Models onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('baris-model-pm-a')).toBeInTheDocument();
    expect(await screen.findByTestId('baris-model-pm-b')).toBeInTheDocument();

    await act(async () => {
      selesaikanDelete();
    });
    // Alert menamai A dan baris + aksi harganya benar-
    // benar hilang (data cache lama tidak membentuk
    // baris yang bisa diaksi); baris B tetap tampil.
    const alertA = await screen.findByText(
      /Model dari Provider Alpha belum dapat dimuat/,
    );
    await vi.waitFor(() =>
      expect(screen.queryByTestId('baris-model-pm-a')).toBeNull(),
    );
    expect(
      screen.queryByRole('button', {
        name: 'Atur harga model-alpha di Provider Alpha',
      }),
    ).toBeNull();
    expect(screen.getByTestId('baris-model-pm-b')).toBeInTheDocument();

    // Coba Lagi hanya menyegarkan pemetaan A yang gagal;
    // respons terbaru (kosong) memulihkan tanpa
    // menghidupkan baris terhapus dan tanpa membatalkan
    // bacaan pemetaan B.
    const panggilanB = mockModels.mock.calls.filter(
      (c) => c[0] === 'prov-b',
    ).length;
    const panggilanA = mockModels.mock.calls.filter(
      (c) => c[0] === 'prov-a',
    ).length;
    gagalPemetaanA = false;
    await act(async () => {
      fireEvent.click(
        within(alertA.closest('div') as HTMLElement).getByRole('button', {
          name: 'Coba Lagi',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(
        screen.queryByText(/Model dari Provider Alpha belum dapat dimuat/),
      ).toBeNull(),
    );
    expect(screen.queryByTestId('baris-model-pm-a')).toBeNull();
    expect(screen.getByTestId('baris-model-pm-b')).toBeInTheDocument();
    expect(
      mockModels.mock.calls.filter((c) => c[0] === 'prov-a').length,
    ).toBeGreaterThan(panggilanA);
    expect(
      mockModels.mock.calls.filter((c) => c[0] === 'prov-b').length,
    ).toBe(panggilanB);
  });

  it('temuan 3: tambah model manual selesai sesudah remount penuh Providers — satu POST, hitungan kartu naik, baris baru tampil di drawer aktif tanpa dibuka ulang', async () => {
    const modelBaru: ProviderModel = {
      id: 'pm-baru',
      model_id: 'model-baru-id',
      provider_id: 'prov-a',
      upstream_model_name: 'model-baru',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    let ditambah = false;
    mockModels.mockImplementation(async (id: string) => ({
      items:
        id === 'prov-a'
          ? ditambah
            ? [modelAlpha, modelBaru]
            : [modelAlpha]
          : [],
    }));
    mockModelsListAll.mockImplementation(async () => ({
      items: [
        {
          id: 'model-a',
          model_id: 'model-alpha',
          providers: [{ provider_id: 'prov-a' }],
        } as unknown as Model,
        ...(ditambah
          ? [
              {
                id: 'model-baru-id',
                model_id: 'model-baru',
                providers: [{ provider_id: 'prov-a' }],
              } as unknown as Model,
            ]
          : []),
      ],
    }));
    let selesaikanPost!: () => void;
    mockAddModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPost = () => {
            ditambah = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    await bukaDrawerAlpha();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Tambah model manual' }),
    );
    fireEvent.change(await screen.findByLabelText(/ID Model/), {
      target: { value: 'model-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Model/ }));
    expect(mockAddModel).toHaveBeenCalledTimes(1);
    expect(mockAddModel).toHaveBeenCalledWith('prov-a', 'model-baru');

    // Tutup modal selagi POST tertahan, pindah halaman,
    // kembali (remount penuh), buka drawer A lagi.
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    pertama.unmount();
    render(halaman);
    await bukaDrawerAlpha();
    expect(screen.queryByText('model-baru')).toBeNull();
    expect(screen.getAllByText('1 model').length).toBeGreaterThan(0);

    await act(async () => {
      selesaikanPost();
    });
    // Drawer aktif menampilkan baris model baru tanpa
    // dibuka ulang dan hitungan kartu ikut naik.
    expect(await screen.findByText('model-baru')).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getAllByText('2 model').length).toBeGreaterThan(0),
    );
    expect(mockAddModel).toHaveBeenCalledTimes(1);
  });

  const buatSkenarioHapusProviderTertahan = async () => {
    let terhapus = false;
    mockListAll.mockImplementation(async () => ({
      items: terhapus ? [PROV_B] : [PROV_A, PROV_B],
    }));
    let selesaikanDeleteMentah!: () => void;
    mockDeleteProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDeleteMentah = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    await bukaDrawerAlpha();
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    expect(mockDeleteProvider).toHaveBeenCalledWith('prov-a');
    pertama.unmount();
    return {
      halaman,
      selesaikanDelete: async () => {
        await act(async () => {
          selesaikanDeleteMentah();
        });
      },
    };
  };

  it('temuan 4: DELETE penyedia selesai sesudah remount + drawer A dibuka kembali — drawer A tertutup, kartu A hilang', async () => {
    const skenario = await buatSkenarioHapusProviderTertahan();
    render(skenario.halaman);
    await bukaDrawer('Provider Alpha');
    const laci = await screen.findByRole('dialog');
    expect(within(laci).getAllByText('Provider Alpha').length).toBeGreaterThan(0);

    await skenario.selesaikanDelete();
    await vi.waitFor(() =>
      expect(screen.queryByRole('dialog')).toBeNull(),
    );
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        }),
      ).toBeNull(),
    );
    expect(
      screen.getByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Beta',
      }),
    ).toBeInTheDocument();
  });

  it('temuan 4 kontrol: DELETE A selesai sesudah remount selagi drawer B terbuka — drawer B tetap terbuka', async () => {
    const skenario = await buatSkenarioHapusProviderTertahan();
    render(skenario.halaman);
    await bukaDrawer('Provider Beta');
    const laci = await screen.findByRole('dialog');
    expect(within(laci).getAllByText('Provider Beta').length).toBeGreaterThan(0);

    await skenario.selesaikanDelete();
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        }),
      ).toBeNull(),
    );
    const laciSesudah = screen.getByRole('dialog');
    expect(
      within(laciSesudah).getAllByText('Provider Beta').length,
    ).toBeGreaterThan(0);
  });

  it('sapuan temuan 4: DELETE pool egress selesai sesudah remount + drawer edit dibuka kembali — drawer tertutup, kartu pool hilang', async () => {
    let terhapus = false;
    mockEgressList.mockImplementation(async () => ({
      items: terhapus ? [POOL_B] : [POOL_A, POOL_B],
    }));
    let selesaikanDelete!: () => void;
    mockEgressDelete.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const halaman = bungkus(<Egress />);
    const pertama = render(halaman);
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const hapus = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapus[0]);
    });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-a');

    pertama.unmount();
    render(halaman);
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    // Ronde 5 temuan 6: drawer edit pool yang DELETE-nya
    // berjalan tidak dibuka lagi dari instance hasil
    // remount (registry modul) — Ubah A nonaktif, B aktif.
    const ubah = screen.getAllByRole('button', { name: 'Ubah' });
    expect(ubah[0]).toBeDisabled();
    expect(ubah[1]).not.toBeDisabled();
    fireEvent.click(ubah[0]);
    expect(screen.queryByLabelText('Nama Pool *')).toBeNull();

    await act(async () => {
      selesaikanDelete();
    });
    expect(screen.queryByText('Pool Alpha')).toBeNull();
    expect(screen.getByText('Pool Beta')).toBeInTheDocument();
  });

  it('sapuan temuan 4: DELETE pemetaan selesai sesudah remount ke katalog + drawer harga dibuka — drawer harga tertutup, baris hilang', async () => {
    let terhapus = false;
    mockModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' && !terhapus ? [modelAlpha] : [],
    }));
    mockModelsListAll.mockImplementation(async () => ({
      items: terhapus
        ? []
        : [
            {
              id: 'model-a',
              model_id: 'model-alpha',
              providers: [{ provider_id: 'prov-a' }],
            } as unknown as Model,
          ],
    }));
    let selesaikanDelete!: () => void;
    mockDeleteModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const pertama = render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');

    pertama.unmount();
    render(
      <QueryClientProvider client={queryClient}>
        <Models onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('baris-model-pm-a')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Atur harga model-alpha di Provider Alpha',
      }),
    );
    expect(
      await screen.findByRole('heading', { name: /Harga — model-alpha/ }),
    ).toBeInTheDocument();

    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: /Harga — model-alpha/ }),
      ).toBeNull(),
    );
    await vi.waitFor(() =>
      expect(screen.queryByTestId('baris-model-pm-a')).toBeNull(),
    );
  });
});

describe('Blacksmith PR h-black01#1 ronde 4 — cache entitas terhapus, modal/drawer anak, drawer pool instance sama, pending inferensi modul', () => {
  const modelAlpha: ProviderModel = {
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };
  const modelAlpha2: ProviderModel = {
    id: 'pm-a2',
    model_id: 'model-a2',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha-dua',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };
  const modelBeta: ProviderModel = {
    id: 'pm-b',
    model_id: 'model-b',
    provider_id: 'prov-b',
    upstream_model_name: 'model-beta',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [modelAlpha] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockAddModel.mockResolvedValue({});
    mockDeleteProvider.mockResolvedValue({});
    mockDeleteModel.mockResolvedValue({});
    mockEgressDelete.mockResolvedValue({});
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 5 });
    mockRoutingDelete.mockResolvedValue({});
  });

  const bukaDrawer = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };
  const bukaDrawerAlpha = async () => {
    await bukaDrawer('Provider Alpha');
    return screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
  };

  // Skenario DELETE penyedia A tertahan dari drawer
  // Pengaturan, lalu instance pertama unmount (pola
  // ronde 3 temuan 4).
  const buatSkenarioHapusProviderTertahan = async () => {
    let terhapus = false;
    mockListAll.mockImplementation(async () => ({
      items: terhapus ? [PROV_B] : [PROV_A, PROV_B],
    }));
    let selesaikanDeleteMentah!: () => void;
    mockDeleteProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDeleteMentah = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    await bukaDrawerAlpha();
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    expect(mockDeleteProvider).toHaveBeenCalledWith('prov-a');
    pertama.unmount();
    return {
      halaman,
      queryClient,
      selesaikanDelete: async () => {
        await act(async () => {
          selesaikanDeleteMentah();
        });
      },
    };
  };

  it('temuan 1: DELETE pemetaan sukses, GET pemetaan pasca-DELETE tertahan lalu gagal — baris + aksi harga A hilang sebelum GET lepas, B tetap', async () => {
    let terhapus = false;
    const penolakGetA: Array<(e: Error) => void> = [];
    mockModels.mockImplementation((id: string) => {
      if (id === 'prov-b') return Promise.resolve({ items: [modelBeta] });
      if (!terhapus) return Promise.resolve({ items: [modelAlpha] });
      // GET konfirmasi pasca-DELETE tertahan sampai tes
      // menggagalkannya (semua panggilan: kunci registry
      // hapus pemetaan ronde 5 menunggu rekonsiliasi ini).
      return new Promise<{ items: ProviderModel[] }>((_res, rej) => {
        penolakGetA.push(rej);
      });
    });
    mockModelsListAll.mockImplementation(async () => ({
      items: [
        ...(terhapus
          ? []
          : [
              {
                id: 'model-a',
                model_id: 'model-alpha',
                providers: [{ provider_id: 'prov-a' }],
              } as unknown as Model,
            ]),
        {
          id: 'model-b',
          model_id: 'model-beta',
          providers: [{ provider_id: 'prov-b' }],
        } as unknown as Model,
      ],
    }));
    let selesaikanDelete!: () => void;
    mockDeleteModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Models onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('baris-model-pm-a')).toBeInTheDocument();
    expect(await screen.findByTestId('baris-model-pm-b')).toBeInTheDocument();

    await act(async () => {
      selesaikanDelete();
    });
    // GET konfirmasi A masih tertahan: baris A + aksi
    // harganya sudah hilang dari cache, B tetap teraksi.
    await vi.waitFor(() =>
      expect(screen.queryByTestId('baris-model-pm-a')).toBeNull(),
    );
    expect(
      screen.queryByRole('button', {
        name: 'Atur harga model-alpha di Provider Alpha',
      }),
    ).toBeNull();
    expect(screen.getByTestId('baris-model-pm-b')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Atur harga model-beta di Provider Beta',
      }),
    ).toBeInTheDocument();

    // GET konfirmasi gagal: alert A tampil, baris A tidak
    // hidup lagi dari cache lama, B tetap.
    await act(async () => {
      penolakGetA.forEach((gagalkan) =>
        gagalkan(new Error('pemetaan tak terjangkau')),
      );
    });
    expect(
      await screen.findByText(/Model dari Provider Alpha belum dapat dimuat/),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('baris-model-pm-a')).toBeNull();
    expect(screen.getByTestId('baris-model-pm-b')).toBeInTheDocument();
  });

  it('temuan 1: DELETE penyedia sukses, GET daftar tertahan — kartu A hilang sebelum GET lepas, kartu B tetap', async () => {
    let terhapus = false;
    const penyelesaiGet: Array<(v: { items: Provider[] }) => void> = [];
    mockListAll.mockImplementation(() => {
      if (!terhapus) return Promise.resolve({ items: [PROV_A, PROV_B] });
      return new Promise<{ items: Provider[] }>((res) => {
        penyelesaiGet.push(res);
      });
    });
    let selesaikanDelete!: () => void;
    mockDeleteProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    render(bungkus(<Providers />));
    await bukaDrawerAlpha();
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        }),
      ).toBeNull(),
    );
    expect(
      screen.getByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Beta',
      }),
    ).toBeInTheDocument();
    await act(async () => {
      penyelesaiGet.forEach((selesaikan) =>
        selesaikan({ items: [PROV_B] }),
      );
    });
    expect(
      screen.queryByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    ).toBeNull();
  });

  it('temuan 1: DELETE penyedia sukses lalu GET daftar gagal — kartu A tidak hidup lagi dari cache', async () => {
    let terhapus = false;
    mockListAll.mockImplementation(async () => {
      if (!terhapus) return { items: [PROV_A, PROV_B] };
      throw new Error('daftar tak terjangkau');
    });
    mockDeleteProvider.mockImplementation(async () => {
      terhapus = true;
      return {};
    });
    render(bungkus(<Providers />));
    await bukaDrawerAlpha();
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        }),
      ).toBeNull(),
    );
  });

  it('temuan 2: DELETE A selesai selagi modal Tambah Model Manual A terbuka (remount) — modal + drawer tertutup, draf tidak terbawa ke B', async () => {
    const skenario = await buatSkenarioHapusProviderTertahan();
    render(skenario.halaman);
    await bukaDrawerAlpha();
    // Ronde 5 temuan 6: modal tambah model penyedia yang
    // DELETE-nya berjalan tidak dibuka lagi dari instance
    // hasil remount — tombolnya nonaktif (registry modul).
    expect(
      await screen.findByRole('button', { name: 'Tambah model manual' }),
    ).toBeDisabled();

    await skenario.selesaikanDelete();
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Buka drawer B + modal tambah: draf A tidak terbawa.
    await bukaDrawer('Provider Beta');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Tambah model manual' }),
    );
    const input = (await screen.findByLabelText(
      /ID Model/,
    )) as HTMLInputElement;
    expect(input.value).toBe('');
  });

  it('temuan 2: DELETE penyedia A selesai selagi drawer harga pemetaan A terbuka di katalog — drawer harga tertutup, baris B tetap', async () => {
    mockModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' ? [modelAlpha] : [modelBeta],
    }));
    const skenario = await buatSkenarioHapusProviderTertahan();
    render(
      <QueryClientProvider client={skenario.queryClient}>
        <Models onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('baris-model-pm-a')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Atur harga model-alpha di Provider Alpha',
      }),
    );
    expect(
      await screen.findByRole('heading', { name: /Harga — model-alpha/ }),
    ).toBeInTheDocument();

    await skenario.selesaikanDelete();
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: /Harga — model-alpha/ }),
      ).toBeNull(),
    );
    await vi.waitFor(() =>
      expect(screen.queryByTestId('baris-model-pm-a')).toBeNull(),
    );
    expect(screen.getByTestId('baris-model-pm-b')).toBeInTheDocument();
  });

  it('temuan 2 kontrol: DELETE penyedia A selesai selagi drawer harga pemetaan B terbuka — drawer B tetap terbuka', async () => {
    mockModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' ? [modelAlpha] : [modelBeta],
    }));
    const skenario = await buatSkenarioHapusProviderTertahan();
    render(
      <QueryClientProvider client={skenario.queryClient}>
        <Models onNavigate={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('baris-model-pm-b')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Atur harga model-beta di Provider Beta',
      }),
    );
    expect(
      await screen.findByRole('heading', { name: /Harga — model-beta/ }),
    ).toBeInTheDocument();

    await skenario.selesaikanDelete();
    await vi.waitFor(() =>
      expect(screen.queryByTestId('baris-model-pm-a')).toBeNull(),
    );
    expect(
      screen.getByRole('heading', { name: /Harga — model-beta/ }),
    ).toBeInTheDocument();
  });

  it('temuan 3: DELETE pool A tertahan instance sama — Ubah A nonaktif, Ubah B aktif, DELETE A selesai tidak menutup drawer B', async () => {
    let terhapus = false;
    mockEgressList.mockImplementation(async () => ({
      items: terhapus ? [POOL_B] : [POOL_A, POOL_B],
    }));
    let selesaikanDelete!: () => void;
    mockEgressDelete.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const hapus = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapus[0]);
    });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-a');

    const ubah = screen.getAllByRole('button', { name: 'Ubah' });
    expect(ubah[0]).toBeDisabled();
    expect(ubah[1]).not.toBeDisabled();
    fireEvent.click(ubah[1]);
    const namaPool = (await screen.findByLabelText(
      'Nama Pool *',
    )) as HTMLInputElement;
    expect(namaPool.value).toBe('Pool Beta');

    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('Pool Alpha')).toBeNull(),
    );
    const namaPoolSesudah = screen.getByLabelText(
      'Nama Pool *',
    ) as HTMLInputElement;
    expect(namaPoolSesudah.value).toBe('Pool Beta');
  });

  it('temuan 4: uji inferensi tertahan, remount Providers sesi sama — tombol A tetap nonaktif, satu POST, B bisa diuji, selesai A aktif lagi', async () => {
    mockModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' ? [modelAlpha, modelAlpha2] : [modelBeta],
    }));
    const penyelesai = new Map<string, (v: unknown) => void>();
    mockTestModel.mockImplementation(
      (_provId: string, nama: string) =>
        new Promise((res) => {
          penyelesai.set(nama, res as (v: unknown) => void);
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    const tombolUjiA = await bukaDrawerAlpha();
    fireEvent.click(tombolUjiA);
    expect(mockTestModel).toHaveBeenCalledTimes(1);
    expect(mockTestModel).toHaveBeenCalledWith('prov-a', 'model-alpha');

    // Navigasi ke katalog lalu kembali: remount penuh.
    pertama.unmount();
    render(halaman);
    const tombolUjiABaru = await bukaDrawerAlpha();
    expect(tombolUjiABaru).toBeDisabled();
    fireEvent.click(tombolUjiABaru);
    expect(mockTestModel).toHaveBeenCalledTimes(1);

    // Model B (pemetaan lain penyedia sama) tetap bisa diuji.
    const tombolUjiB = screen.getByRole('button', {
      name: 'Uji inferensi model model-alpha-dua',
    });
    expect(tombolUjiB).not.toBeDisabled();
    fireEvent.click(tombolUjiB);
    expect(mockTestModel).toHaveBeenCalledTimes(2);
    expect(mockTestModel).toHaveBeenLastCalledWith(
      'prov-a',
      'model-alpha-dua',
    );

    await act(async () => {
      penyelesai.get('model-alpha')?.({
        status: 'healthy',
        latency_ms: 10,
      });
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      ).not.toBeDisabled(),
    );
    await act(async () => {
      penyelesai.get('model-alpha-dua')?.({
        status: 'healthy',
        latency_ms: 11,
      });
    });
  });

  it('sapuan temuan 3: DELETE model tertahan instance sama — tombol uji inferensi + atur harga model itu nonaktif', async () => {
    let selesaikanDelete!: () => void;
    mockDeleteModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => res({});
        }),
    );
    render(bungkus(<Providers />));
    await bukaDrawerAlpha();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');
    expect(
      screen.getByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Atur harga model model-alpha' }),
    ).toBeDisabled();
    await act(async () => {
      selesaikanDelete();
    });
  });

  it('sapuan temuan 3+2: DELETE aturan tertahan instance sama — Ubah A nonaktif, drawer edit B tidak ikut tertutup', async () => {
    const buatAturan = (id: string, name: string): RoutingRule => ({
      id,
      name,
      description: '',
      priority: 50,
      match_model_id: 'm-1',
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
    });
    let terhapus = false;
    mockRoutingListAll.mockImplementation(async () => ({
      items: terhapus
        ? [buatAturan('r-b', 'Aturan Beta')]
        : [buatAturan('r-a', 'Aturan Alpha'), buatAturan('r-b', 'Aturan Beta')],
    }));
    mockModelsListAll.mockResolvedValue({
      items: [
        {
          id: 'm-1',
          model_id: 'gpt-5',
          display_name: 'GPT-5',
          capabilities: [],
          enabled: true,
          routing_priority: 0,
          created_at: '',
          updated_at: '',
        } as Model,
      ],
    });
    let selesaikanDelete!: () => void;
    mockRoutingDelete.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan Alpha')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus aturan Aturan Alpha' }),
      );
    });
    expect(mockRoutingDelete).toHaveBeenCalledWith('r-a');
    expect(
      screen.getByRole('button', { name: 'Ubah aturan Aturan Alpha' }),
    ).toBeDisabled();
    const ubahB = screen.getByRole('button', {
      name: 'Ubah aturan Aturan Beta',
    });
    expect(ubahB).not.toBeDisabled();
    fireEvent.click(ubahB);
    expect(await screen.findByLabelText(/Nama Aturan/)).toBeInTheDocument();

    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('Aturan Alpha')).toBeNull(),
    );
    expect(screen.getByLabelText(/Nama Aturan/)).toBeInTheDocument();
  });

  it('sapuan temuan 4: probe penyedia tertahan, remount Providers — probe A tetap terkunci, satu POST probe', async () => {
    let selesaikanProbe!: (v: unknown) => void;
    mockProbe.mockImplementation(
      () =>
        new Promise((res) => {
          selesaikanProbe = res as (v: unknown) => void;
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    const tombolProbe = await screen.findByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    fireEvent.click(tombolProbe);
    expect(mockProbe).toHaveBeenCalledTimes(1);

    pertama.unmount();
    render(halaman);
    const tombolProbeBaru = await screen.findByRole('button', {
      name: 'Uji latensi koneksi Provider Alpha',
    });
    expect(tombolProbeBaru).toBeDisabled();
    fireEvent.click(tombolProbeBaru);
    expect(mockProbe).toHaveBeenCalledTimes(1);

    await act(async () => {
      selesaikanProbe({ status: 'healthy', latency_ms: 5 });
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: 'Uji latensi koneksi Provider Alpha',
        }),
      ).not.toBeDisabled(),
    );
  });
});

// Review Blacksmith PR h-black01#1 ronde 5 — Perutean
// mendengar penghapusan penyedia/aturan, wisaya target
// awal vs aktif, kepemilikan hasil remount, penjaga
// DELETE registry modul, Uji Ping menunggu konfirmasi.
describe('Blacksmith PR h-black01#1 ronde 5 — perutean, wisaya, hasil remount, penjaga DELETE, probe pool', () => {
  const modelAlpha: ProviderModel = {
    id: 'pm-a',
    model_id: 'model-a',
    provider_id: 'prov-a',
    upstream_model_name: 'model-alpha',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };
  const modelAlpha2: ProviderModel = {
    ...modelAlpha,
    id: 'pm-a2',
    model_id: 'model-a2',
    upstream_model_name: 'model-alpha-dua',
  };
  const buatAturan = (
    id: string,
    name: string,
    providers: RoutingRule['providers'] = [],
  ): RoutingRule => ({
    id,
    name,
    description: '',
    priority: 50,
    match_model_id: 'm-1',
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
    providers,
  });
  const modelKatalog = {
    id: 'm-1',
    model_id: 'gpt-5',
    display_name: 'GPT-5',
    capabilities: [],
    enabled: true,
    routing_priority: 0,
    created_at: '',
    updated_at: '',
    providers: [
      { provider_id: 'prov-a', upstream_model_name: 'gpt-5-a' },
      { provider_id: 'prov-b', upstream_model_name: 'gpt-5-b' },
    ],
  } as unknown as Model;

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [modelAlpha] });
    mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    mockDeleteProvider.mockResolvedValue({});
    mockDeleteModel.mockResolvedValue({});
    mockEgressDelete.mockResolvedValue({});
    mockEgressTest.mockResolvedValue({
      status: 'healthy',
      latency_ms: 5,
      exit_ip: '203.0.113.9',
    });
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 5 });
    mockRoutingDelete.mockResolvedValue({});
    mockRoutingSetProviders.mockResolvedValue({});
    mockSyncModels.mockResolvedValue({ count: 0 });
    mockCredentialsCreate.mockResolvedValue({});
  });

  const bukaDrawerPenyedia = async (nama: string) => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: `Kelola model dan akun penyedia ${nama}`,
      }),
    );
  };

  // DELETE penyedia A tertahan dari instance Providers
  // pertama; pengumuman terhapus tiba saat diselesaikan.
  const hapusProviderATertahan = async (
    queryClient: QueryClient,
  ) => {
    let terhapus = false;
    mockListAll.mockImplementation(async () => ({
      items: terhapus ? [PROV_B] : [PROV_A, PROV_B],
    }));
    let selesaikanMentah!: () => void;
    mockDeleteProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanMentah = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const pertama = render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    await bukaDrawerPenyedia('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    expect(mockDeleteProvider).toHaveBeenCalledWith('prov-a');
    return {
      pertama,
      selesaikanDelete: async () => {
        await act(async () => {
          selesaikanMentah();
        });
      },
    };
  };

  it('temuan 1: kandidat [A,B] drawer terbuka, bobot draf B bertahan, DELETE A + GET konfirmasi gagal — A hilang, simpan hanya B', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const aturan = buatAturan('r-1', 'Aturan Utama', [
      { provider_id: 'prov-a', position: 1, weight: 5 },
      { provider_id: 'prov-b', position: 2, weight: 7 },
    ]);
    let terhapus = false;
    mockRoutingListAll.mockImplementation(async () => {
      if (terhapus) throw new Error('daftar aturan putus');
      return { items: [aturan] };
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RoutingRules />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Aturan Utama')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Kelola penyedia untuk aturan Aturan Utama',
      }),
    );
    const centangA = await screen.findByRole('checkbox', {
      name: 'Pilih penyedia Provider Alpha',
    });
    const centangB = screen.getByRole('checkbox', {
      name: 'Pilih penyedia Provider Beta',
    });
    expect(centangA).toBeChecked();
    expect(centangB).toBeChecked();
    // Bobot draf B diubah sebelum DELETE A tiba.
    fireEvent.change(screen.getByLabelText('Bobot Provider Beta'), {
      target: { value: '9' },
    });

    const skenario = await hapusProviderATertahan(queryClient);
    terhapus = true;
    await skenario.selesaikanDelete();

    // GET konfirmasi Perutean gagal: A tetap hilang dari
    // drawer, B + bobot drafnya bertahan tanpa re-init.
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('checkbox', {
          name: 'Pilih penyedia Provider Alpha',
        }),
      ).toBeNull(),
    );
    expect(
      screen.getByRole('checkbox', {
        name: 'Pilih penyedia Provider Beta',
      }),
    ).toBeChecked();
    expect(screen.getByLabelText('Bobot Provider Beta')).toHaveValue('9');

    // GET pulih membaca daftar lama yang masih memuat
    // ikatan A: drawer tetap menyaring A dari draf +
    // payload simpan.
    terhapus = false;
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Coba Lagi' })[0],
      );
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Simpan Penyedia' }),
      ).not.toBeDisabled(),
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Penyedia' }),
      );
    });
    expect(mockRoutingSetProviders).toHaveBeenCalledWith('r-1', {
      provider_ids: ['prov-b'],
      weights: { 'prov-b': 9 },
    });
  });

  it('temuan 1: kandidat [A] saja — sesudah DELETE A tampil semua penyedia tersisa, simpan tanpa ID terhapus', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const aturan = buatAturan('r-1', 'Aturan Utama', [
      { provider_id: 'prov-a', position: 1, weight: 5 },
    ]);
    mockRoutingListAll.mockResolvedValue({ items: [aturan] });
    render(
      <QueryClientProvider client={queryClient}>
        <RoutingRules />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Aturan Utama')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Kelola penyedia untuk aturan Aturan Utama',
      }),
    );
    expect(
      await screen.findByRole('checkbox', {
        name: 'Pilih penyedia Provider Alpha',
      }),
    ).toBeChecked();

    const skenario = await hapusProviderATertahan(queryClient);
    await skenario.selesaikanDelete();

    await vi.waitFor(() =>
      expect(
        screen.queryByRole('checkbox', {
          name: 'Pilih penyedia Provider Alpha',
        }),
      ).toBeNull(),
    );
    // Kandidat kosong = semua penyedia: B tampil belum
    // tercentang, bukan aturan terkunci ke A yang hilang.
    expect(
      screen.getByRole('checkbox', {
        name: 'Pilih penyedia Provider Beta',
      }),
    ).not.toBeChecked();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Penyedia' }),
      );
    });
    expect(mockRoutingSetProviders).toHaveBeenCalledWith('r-1', {
      provider_ids: [],
      weights: {},
    });
  });

  it('temuan 2: DELETE aturan selesai sesudah remount, GET model lama lepas belakangan + GET konfirmasi gagal — aturan terhapus tidak muncul lagi', async () => {
    const aturanA = buatAturan('r-a', 'Aturan Alpha');
    const aturanB = buatAturan('r-b', 'Aturan Beta');
    let terhapus = false;
    let pulih = false;
    let panggilanDaftar = 0;
    mockRoutingListAll.mockImplementation(async () => {
      panggilanDaftar += 1;
      if (pulih) return { items: [aturanB] };
      if (terhapus) throw new Error('daftar aturan putus');
      return { items: [aturanA, aturanB] };
    });
    let selesaikanDelete!: () => void;
    mockRoutingDelete.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const pertama = render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan Alpha')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus aturan Aturan Alpha' }),
      );
    });
    expect(mockRoutingDelete).toHaveBeenCalledWith('r-a');
    pertama.unmount();

    // Remount: GET aturan selesai, GET model tertahan.
    const penyelesaiModel: Array<(v: { items: Model[] }) => void> = [];
    mockModelsListAll.mockImplementation(
      () =>
        new Promise<{ items: Model[] }>((res) => {
          penyelesaiModel.push(res);
        }),
    );
    render(bungkus(<RoutingRules />));
    // GET aturan selesai tetapi GET model tertahan:
    // daftar belum diterapkan.
    await act(async () => {});
    expect(screen.queryByText('Aturan Alpha')).toBeNull();

    await act(async () => {
      selesaikanDelete();
    });
    // GET konfirmasi gagal; bacaan model pra-DELETE yang
    // lepas belakangan tidak menghidupkan aturan A.
    mockModelsListAll.mockResolvedValue({ items: [modelKatalog] });
    await act(async () => {
      penyelesaiModel.forEach((selesaikan) =>
        selesaikan({ items: [modelKatalog] }),
      );
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('Aturan Alpha')).toBeNull(),
    );
    expect(panggilanDaftar).toBeGreaterThan(1);
    // GET pulih: B tampil, A tidak hidup lagi.
    expect(
      await screen.findByText('daftar aturan putus'),
    ).toBeInTheDocument();
    pulih = true;
    const tombolCobaLagi = await screen.findByRole('button', {
      name: 'Coba Lagi',
    });
    await act(async () => {
      fireEvent.click(tombolCobaLagi);
    });
    expect(await screen.findByText('Aturan Beta')).toBeInTheDocument();
    expect(screen.queryByText('Aturan Alpha')).toBeNull();
  });

  it('temuan 2: simulasi sukses + simulasi tertahan di halaman hasil remount — DELETE aturan menghapus hasil lama, masukan bertahan', async () => {
    const aturan = buatAturan('r-1', 'Aturan Utama');
    let terhapus = false;
    mockRoutingListAll.mockImplementation(async () => ({
      items: terhapus ? [] : [aturan],
    }));
    const hasilSimulasi: SimulasiRoutingHasil = {
      hipotesis: true,
      dihitung_at: '2026-12-18T00:00:00Z',
      model: { id: 'm-1', model_id: 'gpt-5', aktif: true },
      aturan: { id: 'r-1', name: 'Aturan Utama', strategy: 'priority', combo: false },
      strategi: 'priority',
      masukan: {
        model_id: 'gpt-5',
        capabilities: [],
        streaming: false,
        input_tokens: 0,
        output_tokens: 0,
      },
      kandidat: [
        {
          urutan: 1,
          provider_id: 'prov-a',
          provider_name: 'Provider Alpha',
          upstream_model_name: 'gpt-5-a',
          prioritas: 1,
          bobot_efektif: 1,
          maks_konteks: null,
          supports_vision: null,
          supports_reasoning: null,
          latensi_ms: null,
          biaya_usd: null,
        },
      ],
      gugur: [],
      catatan: [],
    };
    let selesaikanDelete!: () => void;
    mockRoutingDelete.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const pertama = render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan Utama')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus aturan Aturan Utama' }),
      );
    });
    pertama.unmount();

    mockSimulate.mockResolvedValue(hasilSimulasi);
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan Utama')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Simulasi Perutean' }),
    );
    const laci = await screen.findByRole('dialog');
    const pemicu = within(laci).getByText('-- Pilih Model --').closest('button');
    fireEvent.click(pemicu!);
    fireEvent.click(await screen.findByRole('option', { name: /gpt-5/ }));
    await act(async () => {
      fireEvent.click(
        within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
      );
    });
    expect(within(laci).getByText('Provider Alpha')).toBeInTheDocument();

    // Lari kedua tertahan saat DELETE aturan selesai:
    // hasil sukses lama hilang dan penyelesaian lari
    // tertahan tidak mendaratkan hasil lagi.
    let selesaikanSimulasi!: (v: SimulasiRoutingHasil) => void;
    mockSimulate.mockImplementation(
      () =>
        new Promise<SimulasiRoutingHasil>((res) => {
          selesaikanSimulasi = res;
        }),
    );
    fireEvent.click(
      within(laci).getByRole('button', { name: 'Jalankan Simulasi' }),
    );
    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(within(laci).queryByText('Provider Alpha')).toBeNull(),
    );
    await act(async () => {
      selesaikanSimulasi(hasilSimulasi);
    });
    expect(within(laci).queryByText('Provider Alpha')).toBeNull();
    // Masukan operator bertahan.
    expect(within(laci).getByText(/gpt-5/)).toBeInTheDocument();
  });

  it('temuan 3: wisaya berpindah preset Gemini + draf bertahan saat DELETE target awal A selesai; kontrol wisaya target A tertutup', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const skenario = await hapusProviderATertahan(queryClient);
    skenario.pertama.unmount();
    const kedua = render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    // Wisaya dibuka untuk entitas baru (override A sudah
    // tidak bisa dibuka dari kartu yang DELETE-nya
    // berjalan), lalu berpindah preset Gemini + draf.
    fireEvent.click(
      await screen.findByRole('button', { name: /Tambah Penyedia/ }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pilih preset Google Gemini',
      }),
    );
    expect(
      await screen.findByRole('button', {
        name: 'Pilih preset Google Gemini',
        pressed: true,
      }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-draf-gemini-r5' },
    });

    await skenario.selesaikanDelete();
    // Draf Gemini + wisaya bertahan.
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue(
      'kunci-draf-gemini-r5',
    );
    expect(
      screen.getByRole('button', {
        name: 'Pilih preset Google Gemini',
        pressed: true,
      }),
    ).toBeInTheDocument();
    kedua.unmount();

    // Kontrol: wisaya yang masih menarget A tertutup.
    mockDeleteProvider.mockResolvedValue({});
    let terhapusKontrol = false;
    mockListAll.mockImplementation(async () => ({
      items: terhapusKontrol ? [PROV_B] : [PROV_A, PROV_B],
    }));
    let selesaikanKontrol!: () => void;
    mockDeleteProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanKontrol = () => {
            terhapusKontrol = true;
            res({});
          };
        }),
    );
    const queryClient2 = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halamanKontrol = (
      <QueryClientProvider client={queryClient2}>
        <Providers />
      </QueryClientProvider>
    );
    const kontrol1 = render(halamanKontrol);
    const kontrol2 = render(halamanKontrol);
    // Wisaya target A dibuka di instance kedua SEBELUM
    // DELETE dimulai di instance pertama.
    fireEvent.click(
      await within(kontrol2.container).findByRole('button', {
        name: 'Tambah kunci API untuk Provider Alpha',
      }),
    );
    expect(
      await screen.findByRole('button', {
        name: /Tambahkan ke Pool/,
      }),
    ).toBeInTheDocument();
    await within(kontrol1.container).findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    });
    fireEvent.click(
      within(kontrol1.container).getByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('tab', {
        name: /Pengaturan & Proksi/,
      }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Hapus penyedia',
        }),
      );
    });
    await act(async () => {
      selesaikanKontrol();
    });
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('button', {
          name: /Tambahkan ke Pool/,
        }),
      ).toBeNull(),
    );
  });

  it('temuan 5: uji inferensi tertahan, remount + URL berubah — hasil baris + toast berlabel konfigurasi lama, bukan bukti kini', async () => {
    mockModels.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' ? [modelAlpha, modelAlpha2] : [],
    }));
    let selesaikanUji!: (v: unknown) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise((res) => {
          selesaikanUji = res as (v: unknown) => void;
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    await bukaDrawerPenyedia('Provider Alpha');
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    expect(mockTestModel).toHaveBeenCalledTimes(1);
    pertama.unmount();

    // Halaman baru: URL penyedia berubah sebelum promise
    // uji lama selesai.
    const provABaru = {
      ...PROV_A,
      base_url: 'https://api-baru.example.com/v1',
    };
    mockListAll.mockResolvedValue({ items: [provABaru, PROV_B] });
    render(halaman);
    await bukaDrawerPenyedia('Provider Alpha');
    expect(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    ).toBeDisabled();

    const toastSuccess = useToast().toast.success as ReturnType<
      typeof vi.fn
    >;
    toastSuccess.mockClear();
    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 12 });
    });
    // Hasil awet di baris model halaman baru berlabel
    // belum terverifikasi + toast berlabel konfigurasi
    // lama.
    expect(
      await screen.findByText(/konfigurasi kini belum terverifikasi/),
    ).toBeInTheDocument();
    expect(
      toastSuccess.mock.calls.some(([pesan]) =>
        String(pesan).includes('hasil konfigurasi lama'),
      ),
    ).toBe(true);
  });

  it('ronde 13 temuan 7: hasil uji mendarat walau drawer B/tanpa drawer saat respons tiba', async () => {
    for (const bukaBeta of [false, true]) {
      mockTestModel.mockClear();
      mockModels.mockImplementation(async (id: string) => ({
        items: id === 'prov-a' ? [modelAlpha, modelAlpha2] : [],
      }));
      let selesaikanUji!: (v: unknown) => void;
      let tolakUji!: (e: unknown) => void;
      mockTestModel.mockImplementation(
        () =>
          new Promise((res, rej) => {
            selesaikanUji = res as (v: unknown) => void;
            tolakUji = rej;
          }),
      );
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      const halaman = (
        <QueryClientProvider client={queryClient}>
          <Providers />
        </QueryClientProvider>
      );
      const pertama = render(halaman);
      await bukaDrawerPenyedia('Provider Alpha');
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      );
      expect(mockTestModel).toHaveBeenCalledTimes(1);
      pertama.unmount();
      mockListAll.mockResolvedValue({
        items: [
          { ...PROV_A, base_url: 'https://api-baru.example.com/v1' },
          PROV_B,
        ],
      });
      const kedua = render(halaman);
      if (bukaBeta) {
        await bukaDrawerPenyedia('Provider Beta');
      } else {
        await screen.findByRole('button', {
          name: 'Kelola model dan akun penyedia Provider Alpha',
        });
      }
      await act(async () => {
        // Varian drawer B lewat jalur galat (catch).
        if (bukaBeta) tolakUji(new Error('upstream menolak'));
        else selesaikanUji({ status: 'healthy', latency_ms: 12 });
      });
      if (bukaBeta) {
        expect(
          screen.queryByText(/konfigurasi kini belum terverifikasi/),
        ).toBeNull();
      }
      await bukaDrawerPenyedia('Provider Alpha');
      expect(
        await screen.findByText(/konfigurasi kini belum terverifikasi/),
      ).toBeInTheDocument();
      expect(mockTestModel).toHaveBeenCalledTimes(1);
      kedua.unmount();
    }
  });

  it('temuan 5 sapuan: probe pool Egress tertahan, remount — panel historis + rekonsiliasi daftar halaman aktif', async () => {
    let selesaikanProbe!: (v: unknown) => void;
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockEgressTest.mockImplementation(
      () =>
        new Promise((res) => {
          selesaikanProbe = res as (v: unknown) => void;
        }),
    );
    const pertama = render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const [ujiA] = screen.getAllByRole('button', { name: /Uji Ping/ });
    fireEvent.click(ujiA);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');
    pertama.unmount();

    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const panggilanDaftarSebelum = mockEgressList.mock.calls.length;
    await act(async () => {
      selesaikanProbe({
        status: 'healthy',
        latency_ms: 5,
        exit_ip: '203.0.113.9',
      });
    });
    // Panel hasil mendarat di halaman aktif berlabel
    // historis + daftar direkonsiliasi halaman itu.
    expect(await screen.findByText(/203\.0\.113\.9/)).toBeInTheDocument();
    expect(
      screen.getByText(/Hasil historis — jalur kini belum terverifikasi/),
    ).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(mockEgressList.mock.calls.length).toBeGreaterThan(
        panggilanDaftarSebelum,
      ),
    );

  });

  it('temuan 6: DELETE pemetaan tertahan, remount — uji target nol POST, model lain bisa, DELETE gagal melepas kunci', async () => {
    mockModels.mockImplementation(async () => ({
      items: [modelAlpha, modelAlpha2],
    }));
    let gagalkanDelete!: (e: Error) => void;
    mockDeleteModel.mockImplementation(
      () =>
        new Promise<Record<string, never>>((_res, rej) => {
          gagalkanDelete = rej;
        }),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    await bukaDrawerPenyedia('Provider Alpha');
    expect(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Hapus model model-alpha',
        }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');
    pertama.unmount();

    render(halaman);
    await bukaDrawerPenyedia('Provider Alpha');
    const ujiA = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    expect(ujiA).toBeDisabled();
    fireEvent.click(ujiA);
    expect(mockTestModel).not.toHaveBeenCalled();
    // Model lain tetap bisa diuji.
    const ujiB = screen.getByRole('button', {
      name: 'Uji inferensi model model-alpha-dua',
    });
    expect(ujiB).not.toBeDisabled();
    fireEvent.click(ujiB);
    expect(mockTestModel).toHaveBeenCalledWith(
      'prov-a',
      'model-alpha-dua',
    );

    // DELETE gagal melepas kunci registry.
    await act(async () => {
      gagalkanDelete(new Error('hapus gagal'));
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      ).not.toBeDisabled(),
    );
  });

  it('temuan 8: DELETE pool sukses, GET konfirmasi tertahan lalu gagal — Uji Ping terkunci nol POST; GET sukses pool dibuat ulang probe diizinkan', async () => {
    let tahap = 0;
    let selesaikanGet!: (v: { items: EgressPool[] }) => void;
    let gagalkanGet!: (e: Error) => void;
    mockEgressList.mockImplementation(() => {
      tahap += 1;
      if (tahap === 1) {
        return Promise.resolve({ items: [POOL_A, POOL_B] });
      }
      if (tahap === 2) {
        return new Promise<{ items: EgressPool[] }>((res, rej) => {
          selesaikanGet = res;
          gagalkanGet = rej;
        });
      }
      return Promise.resolve({ items: [POOL_A, POOL_B] });
    });
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    const hapus = screen.getAllByRole('button', { name: /Hapus/ });
    await act(async () => {
      fireEvent.click(hapus[0]);
    });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-a');

    // GET konfirmasi tertahan: kartu lama masih tampil,
    // Uji Ping A terkunci, B tetap bisa.
    const [ujiA, ujiB] = screen.getAllByRole('button', {
      name: /Uji Ping/,
    });
    expect(ujiA).toBeDisabled();
    fireEvent.click(ujiA);
    expect(mockEgressTest).not.toHaveBeenCalledWith('pool-a');
    expect(ujiB).not.toBeDisabled();

    // GET konfirmasi gagal: penanda bertahan.
    await act(async () => {
      gagalkanGet(new Error('daftar putus'));
    });
    const [ujiAGagal] = screen.getAllByRole('button', {
      name: /Uji Ping/,
    });
    expect(ujiAGagal).toBeDisabled();
    fireEvent.click(ujiAGagal);
    expect(mockEgressTest).not.toHaveBeenCalledWith('pool-a');

    // Muat ulang sukses: pool dibuat ulang ber-ID sama
    // tampil dan probe diizinkan lagi (bukan blokir
    // permanen).
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Muat ulang daftar pool egress',
        }),
      );
    });
    const [ujiABaru] = screen.getAllByRole('button', {
      name: /Uji Ping/,
    });
    await vi.waitFor(() => expect(ujiABaru).not.toBeDisabled());
    fireEvent.click(ujiABaru);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');
    void selesaikanGet;
  });
});

// Blacksmith PR h-black01#1 ronde 7.
describe('Blacksmith PR h-black01#1 ronde 7 — snapshot pra-mutasi, penerima halaman, probe tertunda', () => {
  const buatAturan7 = (
    id: string,
    name: string,
    providers: RoutingRule['providers'] = [],
  ): RoutingRule => ({
    id,
    name,
    description: '',
    priority: 50,
    match_model_id: 'm-1',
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
    providers,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockRoutingSetProviders.mockResolvedValue({});
    mockEgressUpdate.mockResolvedValue({});
    mockEgressTest.mockResolvedValue({
      status: 'healthy',
      latency_ms: 5,
      exit_ip: '203.0.113.9',
    });
  });

  it('temuan 3+4: simpan kandidat aturan tertahan — drawer snapshot tidak dibuka; selesai sesudah remount menyegarkan halaman aktif', async () => {
    const aturanLama = buatAturan7('r-1', 'Aturan Utama', [
      { provider_id: 'prov-a', position: 1, weight: 5 },
    ]);
    const aturanBaru = buatAturan7('r-1', 'Aturan Hasil Simpan', [
      { provider_id: 'prov-a', position: 1, weight: 9 },
    ]);
    let tersimpan = false;
    mockRoutingListAll.mockImplementation(async () => ({
      items: [tersimpan ? aturanBaru : aturanLama],
    }));
    let selesaikanSimpan!: () => void;
    mockRoutingSetProviders.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanSimpan = () => {
            tersimpan = true;
            res({});
          };
        }),
    );
    const pertama = render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan Utama')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Kelola penyedia untuk aturan Aturan Utama',
      }),
    );
    fireEvent.change(
      await screen.findByLabelText('Bobot Provider Alpha'),
      { target: { value: '9' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Penyedia' }));
    expect(mockRoutingSetProviders).toHaveBeenCalledTimes(1);
    // Tutup drawer: tombol buka snapshot pra-mutasi
    // nonaktif selama simpan berjalan.
    fireEvent.click(screen.getByRole('button', { name: /Tutup panel/ }));
    expect(
      screen.getByRole('button', { name: 'Ubah aturan Aturan Utama' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', {
        name: 'Kelola penyedia untuk aturan Aturan Utama',
      }),
    ).toBeDisabled();

    // Pindah halaman + kembali; daftar baru termuat lama.
    pertama.unmount();
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan Utama')).toBeInTheDocument();
    const panggilanSebelum = mockRoutingListAll.mock.calls.length;
    await act(async () => {
      selesaikanSimpan();
    });
    // Penerima halaman aktif memuat ulang daftarnya.
    expect(
      await screen.findByText('Aturan Hasil Simpan'),
    ).toBeInTheDocument();
    expect(mockRoutingListAll.mock.calls.length).toBeGreaterThan(
      panggilanSebelum,
    );
  });

  it('temuan 3+4: simpan edit pool tertahan — Ubah nonaktif; selesai sesudah remount menyegarkan halaman aktif', async () => {
    const poolBaru = { ...POOL_A, name: 'Pool Hasil Simpan' };
    let tersimpan = false;
    mockEgressList.mockImplementation(async () => ({
      items: [tersimpan ? poolBaru : POOL_A, POOL_B],
    }));
    let selesaikanSimpan!: () => void;
    mockEgressUpdate.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanSimpan = () => {
            tersimpan = true;
            res({});
          };
        }),
    );
    const pertama = render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Ubah/ })[0]);
    fireEvent.change(await screen.findByLabelText(/Nama Pool/), {
      target: { value: 'Pool Hasil Simpan' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Simpan Perubahan' }),
    );
    expect(mockEgressUpdate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Tutup panel/ }));
    expect(
      screen.getAllByRole('button', { name: /Ubah/ })[0],
    ).toBeDisabled();
    expect(
      screen.getAllByRole('button', { name: /Ubah/ })[1],
    ).not.toBeDisabled();

    pertama.unmount();
    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    await act(async () => {
      selesaikanSimpan();
    });
    expect(
      await screen.findByText('Pool Hasil Simpan'),
    ).toBeInTheDocument();
  });

  it('temuan 10: hasil probe tiba sebelum daftar penerima pertama termuat — panel muncul sesudah daftar lepas', async () => {
    let selesaikanProbe!: (v: unknown) => void;
    mockEgressTest.mockImplementation(
      () =>
        new Promise((res) => {
          selesaikanProbe = res as (v: unknown) => void;
        }),
    );
    const pertama = render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Uji Ping/ })[0]);
    expect(mockEgressTest).toHaveBeenCalledWith('pool-a');
    pertama.unmount();

    // Halaman hasil remount: GET daftar pertama tertahan.
    let selesaikanDaftar!: (v: { items: EgressPool[] }) => void;
    mockEgressList.mockImplementation(
      () =>
        new Promise<{ items: EgressPool[] }>((res) => {
          selesaikanDaftar = res;
        }),
    );
    render(bungkus(<Egress />));
    await act(async () => {
      selesaikanProbe({
        status: 'healthy',
        latency_ms: 5,
        exit_ip: '203.0.113.77',
        exit_country: 'SG',
        colo: 'SIN',
      });
    });
    await act(async () => {
      selesaikanDaftar({ items: [POOL_A, POOL_B] });
    });
    expect(await screen.findByText(/203\.0\.113\.77/)).toBeInTheDocument();
  });

  it('temuan 11: kunci dedup toast probe berbeda sesudah remount', async () => {
    mockEgressTest.mockRejectedValue(new Error('probe gagal'));
    const pertama = render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Uji Ping/ })[0]);
    });
    await vi.waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledTimes(1),
    );
    const kunciPertama = (
      mockToast.error.mock.calls[0][2] as { dedupeKey: string }
    ).dedupeKey;
    pertama.unmount();

    render(bungkus(<Egress />));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: /Uji Ping/ })[0]);
    });
    await vi.waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledTimes(2),
    );
    const kunciKedua = (
      mockToast.error.mock.calls[1][2] as { dedupeKey: string }
    ).dedupeKey;
    expect(kunciKedua).not.toBe(kunciPertama);
  });
});

// Blacksmith PR h-black01#1 ronde 7 temuan 5+6+7 (kredensial).
describe('Blacksmith PR h-black01#1 ronde 7 — antrean egress vs DELETE selesai, inline kredensial', () => {
  const POOL_C = buatPool('pool-c', 'Pool Gamma');
  const sesi7 = {
    id: 'sesi-7',
    provider_id: 'prov-a',
    credential_id: 'cred-7',
    account_email: 'akun7@example.com',
    client_id: 'client-uji',
    redirect_uri: 'https://example.com/callback',
    scopes: [],
    enabled: true,
    egress_pool_id: 'pool-a',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as OAuthSession;
  const cred7 = {
    id: 'cred-7',
    label: 'oauth:akun7@example.com',
    egress_pool_id: 'pool-a',
    enabled: true,
  } as unknown as Credential;

  const renderTab = (
    apiStub: unknown,
    toast = {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    },
    tanpaSesiOAuth = false,
  ) =>
    render(
      <CredentialsTab
        selectedProvider={PROV_A}
        credentials={[
          tanpaSesiOAuth
            ? ({ ...cred7, label: 'Kunci Langsung' } as Credential)
            : cred7,
        ]}
        oauthSessions={tanpaSesiOAuth ? [] : [sesi7]}
        egressPools={[POOL_A, POOL_B, POOL_C]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={toast}
        confirmModal={vi.fn(async () => true)}
        api={apiStub as typeof ApiClient}
        copyWithFeedback={vi.fn()}
      />,
    );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('temuan 5: pilihan antrean ke pool yang DELETE-nya selesai sebelum dispatch tidak diterbitkan', async () => {
    let selesaikanPut!: (v: Record<string, never>) => void;
    const setEgressPool = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPut = res;
        }),
    );
    const apiStub = {
      auth: { me: vi.fn(async () => ({})) },
      credentials: { setEgressPool },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({}) as KuotaSesi),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    };
    renderTab(apiStub);
    const selector = await screen.findByRole('button', {
      name: /Jalur Keluar \(Proksi\) untuk akun akun7@example\.com/,
    });
    fireEvent.click(selector);
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Pool Beta/ }));
    });
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(setEgressPool).toHaveBeenCalledWith('prov-a', 'cred-7', 'pool-b');
    // Antrekan pilihan Pool Gamma selagi PUT Beta tertahan.
    fireEvent.click(
      screen.getByRole('button', {
        name: /Jalur Keluar \(Proksi\) untuk akun akun7@example\.com/,
      }),
    );
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: /Pool Gamma/ }));
    });
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    // DELETE Pool Gamma selesai + kuncinya lepas sebelum
    // dispatch antrean (pengumuman terkonfirmasi).
    const { umumkanEntitasTerhapus } = await import(
      '../lib/entitasTerhapus'
    );
    const { identitasSesiKini } = await import('../lib/identitasSesi');
    act(() => {
      umumkanEntitasTerhapus(
        'poolEgress',
        'pool-c',
        identitasSesiKini(),
      );
    });
    await act(async () => {
      selesaikanPut({});
    });
    // Tidak ada PUT lanjutan ke pool terhapus.
    expect(setEgressPool).toHaveBeenCalledTimes(1);
    expect(setEgressPool).not.toHaveBeenCalledWith(
      'prov-a',
      'cred-7',
      'pool-c',
    );
  });

  it('temuan 6+7: POST tambah kredensial identik didedup sesudah Batal+buka lagi; draf beku selama simpan', async () => {
    const penahan: Array<(v: Record<string, never>) => void> = [];
    const create = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          penahan.push(res);
        }),
    );
    const apiStub = {
      auth: { me: vi.fn(async () => ({})) },
      credentials: {
        create,
        setEgressPool: vi.fn(async () => ({})),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({}) as KuotaSesi),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
        oauthExchange: vi.fn(async () => ({})),
      },
    };
    renderTab(
      apiStub,
      { success: vi.fn(), error: vi.fn(), info: vi.fn() },
      true,
    );
    const bukaForm = async () => {
      fireEvent.click(
        await screen.findByRole('button', {
          name: /Tambah Kunci/,
        }),
      );
    };
    await bukaForm();
    fireEvent.change(screen.getByLabelText(/Label Kredensial/), {
      target: { value: 'Kunci Satu' },
    });
    const fieldSecret = screen.getByLabelText(/Kunci Rahasia API/);
    fireEvent.change(fieldSecret, { target: { value: 'sk-uji-satu' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial|Tambah Kredensial$/ }));
    expect(create).toHaveBeenCalledTimes(1);
    // Draf sesi form ini beku selama POST berjalan.
    expect(screen.getByLabelText(/Label Kredensial/)).toBeDisabled();

    // Batal + buka lagi, isi sama: POST kedua ditolak.
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await bukaForm();
    fireEvent.change(screen.getByLabelText(/Label Kredensial/), {
      target: { value: 'Kunci Satu' },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-satu' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Kredensial|Tambah Kredensial$/ }));
    expect(create).toHaveBeenCalledTimes(1);

    await act(async () => {
      penahan[0]({});
    });
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 1+8 (halaman Penyedia).
describe('Blacksmith PR h-black01#1 ronde 8 — penerima konfigurasi remount + kunci strategi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
    mockSetCredentialStrategy.mockResolvedValue({});
  });

  const bukaPengaturanAlpha = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    return screen.findByLabelText('URL Dasar Endpoint');
  };

  it('temuan 1: remount halaman selagi PUT tertahan — PUT selesai mengisi URL B ke formulir baru; simpan nama tidak mengembalikan URL A', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    const pertama = render(halaman);
    const inputUrl = await bukaPengaturanAlpha();
    let selesaikanPut!: (v: Record<string, never>) => void;
    mockUpdateProvider.mockImplementationOnce(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPut = res;
        }),
    );
    fireEvent.change(inputUrl, {
      target: { value: 'https://api-baru-r8.example.com/v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    expect(mockUpdateProvider).toHaveBeenCalledTimes(1);
    // GET konfirmasi sesudah PUT selesai ditahan; halaman
    // di-remount dengan QueryClient yang sama (cache lama).
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    mockListAll.mockImplementation(
      () =>
        new Promise<{ items: Provider[] }>((res) => {
          selesaikanDaftar = res;
        }),
    );
    pertama.unmount();
    render(halaman);
    const inputUrlBaru = await bukaPengaturanAlpha();
    // Formulir baru mulai dari cache lama, operator edit nama saja.
    fireEvent.change(await screen.findByLabelText('Nama Tampilan'), {
      target: { value: 'Provider Alpha R8' },
    });
    await act(async () => {
      selesaikanPut({});
    });
    // Penerima halaman aktif menerima field terkonfirmasi
    // sebelum GET konfirmasi selesai: URL B terisi.
    await vi.waitFor(() =>
      expect(
        (screen.getByLabelText('URL Dasar Endpoint') as HTMLInputElement)
          .value,
      ).toBe('https://api-baru-r8.example.com/v2'),
    );
    expect(inputUrlBaru).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await act(async () => {});
    expect(mockUpdateProvider).toHaveBeenCalledTimes(2);
    expect(mockUpdateProvider).toHaveBeenLastCalledWith(
      'prov-a',
      expect.objectContaining({
        display_name: 'Provider Alpha R8',
      }),
    );
    await act(async () => {
      selesaikanDaftar({
        items: [
          {
            ...PROV_A,
            display_name: 'Provider Alpha R8',
            },
          PROV_B,
        ],
      });
    });
  });

  it('temuan 8: PUT strategi tertahan, pindah tab dan kembali — Round Robin tidak menerbitkan PUT kedua; penyedia B bebas', async () => {
    let selesaikanStrategi!: (v: Record<string, never>) => void;
    mockSetCredentialStrategy.mockImplementationOnce(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanStrategi = res;
        }),
    );
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Priority Failover/ }),
    );
    expect(mockSetCredentialStrategy).toHaveBeenCalledTimes(1);
    expect(mockSetCredentialStrategy).toHaveBeenCalledWith(
      'prov-a',
      'priority',
    );
    // Pindah tab (CredentialsTab dilepas) lalu kembali.
    fireEvent.click(await screen.findByRole('tab', { name: /Model/ }));
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    const roundRobin = await screen.findByRole('button', {
      name: /Round Robin/,
    });
    expect(roundRobin).toBeDisabled();
    fireEvent.click(roundRobin);
    expect(mockSetCredentialStrategy).toHaveBeenCalledTimes(1);
    // Sesudah PUT selesai pilihan berikutnya tersedia lagi.
    await act(async () => {
      selesaikanStrategi({});
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Round Robin/ }),
      ).not.toBeDisabled(),
    );
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 6+10+12.
describe('Blacksmith PR h-black01#1 ronde 8 — wisaya lama segarkan rincian, dedup inline dijelaskan, DELETE aturan satu rekonsiliasi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockSyncModels.mockResolvedValue({ count: 0 });
    mockCredentialsCreate.mockResolvedValue({});
  });

  it('temuan 6: tambah akun wisaya selesai sesudah remount — baris akun baru muncul di drawer aktif tanpa tutup-buka', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    let akunTersimpan = false;
    mockCredentialsList.mockImplementation(async () => ({
      items: akunTersimpan
        ? [
            {
              id: 'cred-r8',
              label: 'Kunci Wisaya R8',
              enabled: true,
            } as unknown as Credential,
          ]
        : [],
    }));
    let selesaikanPost!: (v: Record<string, never>) => void;
    mockCredentialsCreate.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPost = (v) => {
            akunTersimpan = true;
            res(v);
          };
        }),
    );
    const pertama = render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Tambah kunci API untuk Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-wisaya-r8' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await vi.waitFor(() =>
      expect(mockCredentialsCreate).toHaveBeenCalledTimes(1),
    );
    // Remount halaman; drawer target dibuka, rincian lama
    // (tanpa akun baru) selesai dimuat lebih dulu.
    pertama.unmount();
    render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await act(async () => {});
    expect(screen.queryByText('Kunci Wisaya R8')).toBeNull();
    await act(async () => {
      selesaikanPost({});
    });
    expect(await screen.findByText('Kunci Wisaya R8')).toBeInTheDocument();
  });

  it('temuan 10: inline label berbeda selagi POST pertama berjalan — alasan tampil, simpan nonaktif, draf bisa disunting, aktif lagi sesudah selesai', async () => {
    const penahan: Array<(v: Record<string, never>) => void> = [];
    const create = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          penahan.push(res);
        }),
    );
    const apiStub = {
      auth: { me: vi.fn(async () => ({})) },
      credentials: {
        create,
        setEgressPool: vi.fn(async () => ({})),
      },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota: vi.fn(async () => ({}) as KuotaSesi),
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
        oauthExchange: vi.fn(async () => ({})),
      },
    };
    render(
      <CredentialsTab
        selectedProvider={PROV_A}
        credentials={[]}
        oauthSessions={[]}
        egressPools={[]}
        handleToggleKey={vi.fn()}
        handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)}
        api={apiStub as unknown as typeof ApiClient}
        copyWithFeedback={vi.fn()}
      />,
    );
    const bukaForm = async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: /Tambah Kunci/ }),
      );
    };
    await bukaForm();
    fireEvent.change(screen.getByLabelText(/Label Kredensial/), {
      target: { value: 'Kunci Satu R8' },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-satu-r8' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Simpan Kredensial|Tambah Kredensial$/ }),
    );
    expect(create).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await bukaForm();
    fireEvent.change(screen.getByLabelText(/Label Kredensial/), {
      target: { value: 'Kunci Dua R8' },
    });
    const fieldSecret = screen.getByLabelText(/Kunci Rahasia API/);
    fireEvent.change(fieldSecret, { target: { value: 'sk-dua-r8' } });
    expect(
      await screen.findByText(/Penyimpanan kredensial sebelumnya/),
    ).toBeInTheDocument();
    const tombolSimpan = screen.getByRole('button', {
      name: /Simpan Kredensial|Tambah Kredensial$/,
    });
    expect(tombolSimpan).toBeDisabled();
    expect(fieldSecret).not.toBeDisabled();
    fireEvent.change(fieldSecret, { target: { value: 'sk-dua-r8-edit' } });
    expect(fieldSecret).toHaveValue('sk-dua-r8-edit');
    await act(async () => {
      penahan[0]({});
    });
    await vi.waitFor(() => expect(tombolSimpan).not.toBeDisabled());
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('temuan 12: DELETE aturan selesai sesudah remount — tepat satu batch rekonsiliasi per sumber', async () => {
    const aturan = {
      id: 'r-r8',
      name: 'Aturan R8',
      description: '',
      priority: 100,
      strategy: 'priority',
      max_attempts: 3,
      backoff_ms: 200,
      failure_threshold: 5,
      open_duration_ms: 30000,
      half_open_probes: 2,
      enabled: true,
      match_model_id: '',
      match_capabilities: [],
      providers: [],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as RoutingRule;
    let terhapus = false;
    mockRoutingListAll.mockImplementation(async () => ({
      items: terhapus ? [] : [aturan],
    }));
    let selesaikanDelete!: () => void;
    mockRoutingDelete.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanDelete = () => {
            terhapus = true;
            res({});
          };
        }),
    );
    const pertama = render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan R8')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus aturan Aturan R8' }),
      );
    });
    expect(mockRoutingDelete).toHaveBeenCalledWith('r-r8');
    pertama.unmount();
    render(bungkus(<RoutingRules />));
    expect(await screen.findByText('Aturan R8')).toBeInTheDocument();
    await act(async () => {});
    const awal = {
      aturan: mockRoutingListAll.mock.calls.length,
      model: mockModelsListAll.mock.calls.length,
      penyedia: mockListAll.mock.calls.length,
    };
    await act(async () => {
      selesaikanDelete();
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('Aturan R8')).toBeNull(),
    );
    await act(async () => {});
    expect(mockRoutingListAll.mock.calls.length - awal.aturan).toBe(1);
    expect(mockModelsListAll.mock.calls.length - awal.model).toBe(1);
    expect(mockListAll.mock.calls.length - awal.penyedia).toBe(1);
  });
});

// Blacksmith PR h-black01#1 ronde 9 temuan 3, 4, 8, 12.
describe('Blacksmith PR h-black01#1 ronde 9 — overlay konsumen, drawer terkini, invalidasi segera, probe DELETE', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockSyncModels.mockResolvedValue({ count: 0 });
    mockCredentialsCreate.mockResolvedValue({});
    mockUpdateProvider.mockResolvedValue({});
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 5 });
  });

  it('temuan 4: overlay URL terkonfirmasi dipakai kartu selagi GET tertahan; GET pascamutasi C menggantikannya', async () => {
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) {
        return Promise.resolve({ items: [PROV_A, PROV_B] });
      }
      if (panggilanDaftar === 2) {
        return new Promise<{ items: Provider[] }>((res) => {
          selesaikanDaftar = res;
        });
      }
      return Promise.resolve({
        items: [
          { ...PROV_A, base_url: 'https://c.example.com/v1' },
          PROV_B,
        ],
      });
    });
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://b.example.com/v1' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-a',
      expect.objectContaining({ base_url: 'https://b.example.com/v1' }),
    );
    // Tutup drawer selagi GET konfirmasi tertahan: kartu
    // menampilkan + menyalin B, bukan A.
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    expect(await screen.findByText('b.example.com/v1')).toBeInTheDocument();
    // Sisa satu api.example.com/v1 adalah kartu Beta.
    expect(screen.queryAllByText('api.example.com/v1')).toHaveLength(1);
    // GET pascamutasi membawa C: overlay gugur, kartu C.
    await act(async () => {
      selesaikanDaftar({
        items: [{ ...PROV_A, base_url: 'https://c.example.com/v1' }, PROV_B],
      });
    });
    expect(await screen.findByText('c.example.com/v1')).toBeInTheDocument();
    expect(screen.queryByText('b.example.com/v1')).toBeNull();
  });

  it('temuan 3: drawer sesudah rekonsiliasi wisaya memakai konfigurasi cache terkini, bukan snapshot lama', async () => {
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(async () => {
      panggilanDaftar += 1;
      return {
        items: [
          panggilanDaftar === 1
            ? PROV_A
            : { ...PROV_A, base_url: 'https://b.example.com/v1' },
          PROV_B,
        ],
      };
    });
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Tambah kunci API untuk Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-r9-drawer' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Tambahkan ke Pool/ }),
      );
    });
    // Drawer kredensial terbuka dari snapshot target lama;
    // Pengaturan wajib berisi B dari daftar terkini.
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    expect(await screen.findByLabelText('URL Dasar Endpoint')).toHaveValue(
      'https://b.example.com/v1',
    );
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Alpha Baru' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    expect(mockUpdateProvider).toHaveBeenCalledWith(
      'prov-a',
      expect.objectContaining({
        display_name: 'Alpha Baru',
      }),
    );
  });

  it('temuan 8: invalidasi hasil uji remount segera sesudah POST akun, tanpa menunggu sinkron; hasil baru tidak diinvalidasi ulang', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    mockModels.mockResolvedValue({
      items: [
        {
          id: 'pm-a',
          model_id: 'model-alpha',
          provider_id: 'prov-a',
          upstream_model_name: 'model-alpha',
          enabled: true,
          created_at: '2026-01-01T00:00:00Z',
        } as unknown as ProviderModel,
      ],
    });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    let selesaikanPost!: (v: Record<string, never>) => void;
    mockCredentialsCreate.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPost = res;
        }),
    );
    let selesaikanSinkron!: (v: { count: number }) => void;
    mockSyncModels.mockImplementation(
      () =>
        new Promise<{ count: number }>((res) => {
          selesaikanSinkron = res;
        }),
    );
    const pertama = render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Tambah kunci API untuk Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-r9-invalidasi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await vi.waitFor(() =>
      expect(mockCredentialsCreate).toHaveBeenCalledTimes(1),
    );
    pertama.unmount();
    render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const uji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    // POST akun selesai, sinkronisasi tertahan: hasil uji
    // lama gugur SEKARANG juga.
    await act(async () => {
      selesaikanPost({});
    });
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );
    expect(mockSyncModels).toHaveBeenCalledTimes(1);
    // Uji baru sesudah mutasi; penyelesaian akhir sinkron
    // tidak menginvalidasinya ulang.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      );
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    await act(async () => {
      selesaikanSinkron({ count: 1 });
    });
    await act(async () => {});
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('temuan 12: tombol probe header drawer nonaktif selama DELETE; aktif lagi sesudah DELETE gagal', async () => {
    let tolakHapus!: (e: Error) => void;
    mockDeleteProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((_res, rej) => {
          tolakHapus = rej;
        }),
    );
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Hapus penyedia' }),
      );
    });
    expect(mockDeleteProvider).toHaveBeenCalledWith('prov-a');
    const probe = screen.getByRole('button', {
      name: 'Periksa status kesehatan penyedia',
    });
    expect(probe).toBeDisabled();
    fireEvent.click(probe);
    expect(mockProbe).not.toHaveBeenCalled();
    await act(async () => {
      tolakHapus(new Error('hapus gagal'));
    });
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: 'Periksa status kesehatan penyedia',
        }),
      ).not.toBeDisabled(),
    );
  });
});


// Blacksmith PR h-black01#1 ronde 10 temuan 2, 3, 5, 7.
describe('Blacksmith PR h-black01#1 ronde 10 — hasil baru, invalidasi halaman, sesi pengganti, memo overlay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockSyncModels.mockResolvedValue({ count: 0 });
    mockCredentialsCreate.mockResolvedValue({});
    mockUpdateProvider.mockResolvedValue({});
    mockProbe.mockResolvedValue({ status: 'healthy', latency_ms: 5 });
  });
  afterEach(async () => {
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi(null);
  });

  it('temuan 2: fixture kredensial berubah — hasil inferensi baru sesudah POST bertahan sesudah sinkron selesai', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    mockModels.mockResolvedValue({
      items: [
        {
          id: 'pm-a',
          model_id: 'model-alpha',
          provider_id: 'prov-a',
          upstream_model_name: 'model-alpha',
          enabled: true,
          created_at: '2026-01-01T00:00:00Z',
        } as unknown as ProviderModel,
      ],
    });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
    const kredBaru: Credential = {
      id: 'cred-r10',
      provider_id: 'prov-a',
      label: 'Kunci R10',
      masked_hint: 'sk-…9999',
      enabled: true,
      is_primary: true,
      weight: 1,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    let tersimpan = false;
    mockCredentialsList.mockImplementation(async () => ({
      items: tersimpan ? [kredBaru] : [],
    }));
    let selesaikanPost!: (v: Record<string, never>) => void;
    mockCredentialsCreate.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPost = res;
        }),
    );
    let selesaikanSinkron!: (v: { count: number }) => void;
    mockSyncModels.mockImplementation(
      () =>
        new Promise<{ count: number }>((res) => {
          selesaikanSinkron = res;
        }),
    );
    const pertama = render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Tambah kunci API untuk Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-r10-hasil-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await vi.waitFor(() =>
      expect(mockCredentialsCreate).toHaveBeenCalledTimes(1),
    );
    pertama.unmount();
    render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const uji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    // POST selesai (kredensial kini ada di server),
    // sinkron tertahan: hasil lama gugur + rincian
    // drawer disegarkan segera.
    tersimpan = true;
    const panggilanKredSebelum = mockCredentialsList.mock.calls.length;
    await act(async () => {
      selesaikanPost({});
    });
    await vi.waitFor(() =>
      expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
    );
    await vi.waitFor(() =>
      expect(mockCredentialsList.mock.calls.length).toBeGreaterThan(
        panggilanKredSebelum,
      ),
    );
    expect(mockSyncModels).toHaveBeenCalledTimes(1);
    // Uji baru merekam sidik pool mutakhir.
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Uji inferensi model model-alpha',
        }),
      );
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
    await act(async () => {
      selesaikanSinkron({ count: 1 });
    });
    await act(async () => {});
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });

  it('temuan 3: probe kartu tanpa drawer berlabel lama sesudah POST akun remount selesai', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    let selesaikanPost!: (v: Record<string, never>) => void;
    mockCredentialsCreate.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPost = res;
        }),
    );
    const pertama = render(halaman);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Tambah kunci API untuk Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-r10-probe-kartu' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await vi.waitFor(() =>
      expect(mockCredentialsCreate).toHaveBeenCalledTimes(1),
    );
    pertama.unmount();
    render(halaman);
    // Probe langsung dari kartu, tanpa drawer.
    let selesaikanProbe!: (v: { status: string; latency_ms: number }) => void;
    mockProbe.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanProbe = res;
        }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji latensi koneksi Provider Alpha',
      }),
    );
    await vi.waitFor(() => expect(mockProbe).toHaveBeenCalledTimes(1));
    await act(async () => {
      selesaikanPost({});
    });
    await act(async () => {
      selesaikanProbe({ status: 'healthy', latency_ms: 7 });
    });
    await vi.waitFor(() =>
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringContaining('konfigurasi lama'),
        expect.anything(),
      ),
    );
  });

  it('temuan 7: identitas A->B langsung tanpa remount membuang proyeksi overlay A', async () => {
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi('sesi-r10-a');
    let selesaikanDaftar!: (v: { items: Provider[] }) => void;
    let panggilanDaftar = 0;
    mockListAll.mockImplementation(() => {
      panggilanDaftar += 1;
      if (panggilanDaftar === 1) {
        return Promise.resolve({ items: [PROV_A, PROV_B] });
      }
      return new Promise<{ items: Provider[] }>((res) => {
        selesaikanDaftar = res;
      });
    });
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://b.example.com/v1' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));
    expect(await screen.findByText('b.example.com/v1')).toBeInTheDocument();
    // Refresh principal mengganti identitas langsung;
    // referensi daftar tidak berubah (GET tertahan).
    act(() => {
      catatIdentitasSesi('sesi-r10-b');
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('b.example.com/v1')).toBeNull(),
    );
    await act(async () => {
      selesaikanDaftar({ items: [PROV_A, PROV_B] });
    });
  });

  it('temuan 5: galat Pengaturan sesudah sesi berganti tidak toast/reload sesi pengganti', async () => {
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi('sesi-r10-a');
    let tolakPut!: (e: Error) => void;
    mockUpdateProvider.mockImplementation(
      () =>
        new Promise<Record<string, never>>((_res, rej) => {
          tolakPut = rej;
        }),
    );
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Buka pengaturan penyedia Provider Alpha',
      }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://b.example.com/v1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Konfigurasi' }));
    await vi.waitFor(() => expect(mockUpdateProvider).toHaveBeenCalled());
    act(() => {
      catatIdentitasSesi(null);
      catatIdentitasSesi('sesi-r10-b');
    });
    // Ronde 11 temuan 2: halaman sesi B memuat daftarnya
    // sendiri saat mount; galat PUT A tidak menambah
    // reload di atas muatan B itu.
    await act(async () => {});
    const panggilanDaftarSebelum = mockListAll.mock.calls.length;
    await act(async () => {
      tolakPut(new Error('put gagal'));
    });
    await act(async () => {});
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockListAll.mock.calls.length).toBe(panggilanDaftarSebelum);
  });

  it('temuan 3 create_new: probe X sebelum kredensial pertama selesai berlabel lama', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const halaman = (
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>
    );
    mockListAll.mockResolvedValue({
      items: [{ ...PROV_B, kind: 'anthropic', base_url: 'https://api.anthropic.com' }],
    });
    mockProvidersCreate.mockResolvedValue(PROV_A);
    let selesaikanPost!: (v: Record<string, never>) => void;
    mockCredentialsCreate.mockImplementation(
      () =>
        new Promise<Record<string, never>>((res) => {
          selesaikanPost = res;
        }),
    );
    const pertama = render(halaman);
    await screen.findByText('Provider Beta');
    fireEvent.click(
      screen.getByRole('button', { name: /Tambah Penyedia/ }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Pilih preset OpenAI/ }),
    );
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-r10-create-baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await vi.waitFor(() =>
      expect(mockCredentialsCreate).toHaveBeenCalledTimes(1),
    );
    pertama.unmount();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    render(halaman);
    let selesaikanProbe!: (v: { status: string; latency_ms: number }) => void;
    mockProbe.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanProbe = res;
        }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji latensi koneksi Provider Alpha',
      }),
    );
    await vi.waitFor(() => expect(mockProbe).toHaveBeenCalledTimes(1));
    await act(async () => {
      selesaikanPost({});
    });
    await act(async () => {
      selesaikanProbe({ status: 'healthy', latency_ms: 7 });
    });
    await vi.waitFor(() =>
      expect(mockToast.success).toHaveBeenCalledWith(
        expect.stringContaining('konfigurasi lama'),
        expect.anything(),
      ),
    );
  });
});


// Blacksmith Homebody-z ronde 13 temuan 3, 4, 6.
describe('Blacksmith ronde 13 — pool terhapus, perutean segar, kuota remount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockEgressDelete.mockResolvedValue({});
    mockModels.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockRoutingListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockSyncModels.mockResolvedValue({ count: 1 });
  });
  afterEach(async () => {
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi(null);
  });

  it('temuan 3: DELETE pool melepas assignment kredensial + sesi OAuth tampil, GET lama sesudahnya tidak menghidupkan', async () => {
    const cred = {
      id: 'cred-r13', provider_id: 'prov-a', label: 'Kunci R13',
      masked_hint: 'sk-…1111', enabled: true, is_primary: true, weight: 1,
      egress_pool_id: 'pool-a',
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Credential;
    const sesi = {
      id: 'sesi-r13-pool', provider_id: 'prov-a', credential_id: 'cred-r13-oauth',
      account_email: 'r13@example.com', client_id: 'c', redirect_uri: 'https://example.com/cb',
      scopes: [], enabled: true, egress_pool_id: 'pool-a',
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    // GET rincian selalu mengembalikan assignment lama
    // (bacaan pra-DELETE yang selesai sesudah DELETE).
    mockCredentialsList.mockResolvedValue({ items: [cred] });
    mockListOAuthSessions.mockResolvedValue({ items: [sesi] });
    render(bungkus(<><Providers /><Egress /></>));
    fireEvent.click(await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    const pemilihJalur = () =>
      screen.getAllByRole('button', { name: /Jalur Keluar \(Proksi\)/ });
    await vi.waitFor(() => {
      expect(pemilihJalur().length).toBeGreaterThanOrEqual(2);
      for (const b of pemilihJalur()) {
        expect(b.textContent).toContain('Pool Alpha');
      }
    });
    mockEgressList.mockResolvedValue({ items: [] });
    const hapus = screen.getAllByRole('button').find(
      (b) => b.textContent?.trim() === 'Hapus',
    )!;
    await act(async () => { fireEvent.click(hapus); });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-a');
    await vi.waitFor(() => {
      for (const b of pemilihJalur()) {
        expect(b.textContent).not.toContain('Pool Alpha');
      }
    });
    await act(async () => {});
    for (const b of pemilihJalur()) {
      expect(b.textContent).not.toContain('Pool Alpha');
    }
  });

  it('temuan 4: sinkron model menyegarkan Perutean terbuka (daftar model dimuat ulang)', async () => {
    const modelBaru = {
      id: 'm-r13', model_id: 'model-r13-baru', display_name: 'Model R13',
      capabilities: [], enabled: true, routing_priority: 0,
      created_at: '', updated_at: '',
      providers: [{ provider_id: 'prov-a', provider_name: 'Provider Alpha', display_name: 'Provider Alpha', upstream_model_name: 'model-r13-baru' }],
    } as unknown as Model;
    let tersinkron = false;
    mockModelsListAll.mockImplementation(async () => ({ items: tersinkron ? [modelBaru] : [] }));
    mockSyncModels.mockImplementation(async () => { tersinkron = true; return { count: 1 }; });
    render(bungkus(<><Providers /><RoutingRules /></>));
    await screen.findByText('Belum Ada Aturan Perutean Aktif');
    const panggilanSebelum = mockModelsListAll.mock.calls.length;
    fireEvent.click(await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    }));
    fireEvent.click(await screen.findByRole('button', { name: /Tarik Model Upstream/ }));
    await vi.waitFor(() => expect(mockSyncModels).toHaveBeenCalledWith('prov-a'));
    await vi.waitFor(() =>
      expect(mockModelsListAll.mock.calls.length).toBeGreaterThan(panggilanSebelum),
    );
    // Model baru kini dikenal Perutean: buka simulasi, opsi ada.
    fireEvent.click(screen.getByRole('button', { name: 'Simulasi Perutean' }));
    const laci = (await screen.findAllByRole('dialog')).find((d) => within(d).queryByText('-- Pilih Model --'))!;
    const pemicu = within(laci).getByText('-- Pilih Model --').closest('button');
    fireEvent.click(pemicu!);
    expect(await screen.findByRole('option', { name: /model-r13-baru/ })).toBeInTheDocument();
  });

  it('temuan 6: penahanan kuota bertahan lintas remount penuh tab/halaman', async () => {
    const sesi = {
      id: 'sesi-r13-kuota', provider_id: 'prov-a', credential_id: 'cred-1',
      account_email: 'kuota-r13@example.com', client_id: 'c',
      redirect_uri: 'https://example.com/cb', scopes: [], enabled: true,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    const penyelesai: Array<(v: KuotaSesi) => void> = [];
    const oauthSessionQuota = vi.fn(
      () => new Promise<KuotaSesi>((res) => { penyelesai.push(res); }),
    );
    const apiStub = {
      auth: { me: vi.fn(async () => ({})) },
      credentials: { setEgressPool: vi.fn(async () => ({})) },
      providers: {
        setCredentialStrategy: vi.fn(async () => ({})),
        refreshOAuth: vi.fn(async () => ({})),
        oauthSessionQuota,
        toggleOAuthSession: vi.fn(async () => ({})),
        deleteOAuthSession: vi.fn(async () => ({})),
      },
    } as unknown as typeof ApiClient;
    const tab = (
      <CredentialsTab
        selectedProvider={PROV_A} credentials={[]} oauthSessions={[sesi]}
        handleToggleKey={vi.fn()} handleDeleteKey={vi.fn()}
        loadProviderDetails={vi.fn(async () => {})}
        toast={{ success: vi.fn(), error: vi.fn(), info: vi.fn() }}
        confirmModal={vi.fn(async () => true)} api={apiStub}
        copyWithFeedback={vi.fn()}
      />
    );
    const pertama = render(tab);
    fireEvent.click(screen.getByRole('button', {
      name: 'Muat kuota akun kuota-r13@example.com (boleh dari cache)',
    }));
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    pertama.unmount();
    render(tab);
    fireEvent.click(screen.getByRole('button', {
      name: 'Muat kuota akun kuota-r13@example.com (boleh dari cache)',
    }));
    await act(async () => {});
    // Fetch kedua ditahan di belakang muat lama.
    expect(oauthSessionQuota).toHaveBeenCalledTimes(1);
    const kuotaOk = {
      session_id: 'sesi-r13-kuota', account_email: 'kuota-r13@example.com',
      status: 'ok', diambil_pada: new Date().toISOString(),
      dari_cache: false, groups: [],
    } as KuotaSesi;
    await act(async () => { penyelesai[0](kuotaOk); });
    await vi.waitFor(() => expect(oauthSessionQuota).toHaveBeenCalledTimes(2));
    await act(async () => { penyelesai[1](kuotaOk); });
    expect(await screen.findByText('Tidak ada grup kuota pada respons ini.')).toBeInTheDocument();
  });
});

// Blacksmith Homebody-z ronde 14 temuan 2, 3, 8.
describe('Blacksmith ronde 14 — probe gagal, historis ambigu, hostname uppercase', () => {
  const modelAlpha: ProviderModel = {
    id: 'pm-a', model_id: 'model-alpha', provider_id: 'prov-a',
    upstream_model_name: 'model-alpha', enabled: true,
    created_at: '2026-01-01T00:00:00Z',
  };
  beforeEach(() => {
    vi.clearAllMocks();
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({ items: [modelAlpha] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockRoutingListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockUpdateProvider.mockResolvedValue({});
  });
  afterEach(async () => {
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi(null);
  });

  it('temuan 3: probe gagal transport tidak membersihkan penanda kesehatan lama', async () => {
    const provSehat = {
      ...PROV_A, last_health_status: 'healthy', last_latency_ms: 10,
    } as Provider;
    mockListAll.mockResolvedValue({ items: [provSehat, PROV_B] });
    // Sesi unik: penanda kesehatan uji sebelumnya atas
    // prov-a tidak boleh membuat kartu awal Netral.
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi('sesi-r14-probe-gagal');
    render(bungkus(<Providers />));
    const kartuAwal = await screen.findByTestId(
      'provider-card-Provider Alpha',
    );
    await vi.waitFor(() => expect(kartuAwal.textContent).toContain('Sehat'));
    const { umumkanKonfigurasiAktif } = await import(
      '../lib/penerimaKonfigurasiPenyedia'
    );
    const { identitasSesiKini } = await import('../lib/identitasSesi');
    act(() => {
      umumkanKonfigurasiAktif(identitasSesiKini(), 'prov-a', {
        base_url: 'https://api-baru-r19.example.com/v2',
      });
    });
    await vi.waitFor(() =>
      expect(
        screen.getByTestId('provider-card-Provider Alpha').textContent,
      ).toContain('Netral'),
    );
    mockProbe.mockRejectedValue(new Error('jaringan putus'));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Uji latensi koneksi Provider Alpha',
        }),
      );
    });
    expect(mockProbe).toHaveBeenCalledWith('prov-a');
    expect(
      screen.getByTestId('provider-card-Provider Alpha').textContent,
    ).not.toContain('Sehat');
    // Kontrol positif: pengukuran sah unhealthy membersihkan
    // penanda (status tampil apa adanya, bukan unknown).
    mockProbe.mockResolvedValue({ status: 'unhealthy', latency_ms: 99 });
    mockListAll.mockResolvedValue({
      items: [
        { ...provSehat, last_health_status: 'unhealthy', last_latency_ms: 99 },
        PROV_B,
      ],
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Uji latensi koneksi Provider Alpha',
        }),
      );
    });
    await vi.waitFor(() =>
      expect(
        screen.getByTestId('provider-card-Provider Alpha').textContent,
      ).toContain('Terganggu'),
    );
  });

  it('temuan 8: DELETE pemetaan gagal mempertahankan hasil historis berlabel', async () => {
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    let selesaikanUji!: (v: { status: string; latency_ms: number }) => void;
    mockTestModel.mockImplementation(
      () =>
        new Promise<{ status: string; latency_ms: number }>((res) => {
          selesaikanUji = res;
        }),
    );
    render(bungkus(<Providers />));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Uji inferensi model model-alpha',
      }),
    );
    const provBaru = { ...PROV_A, base_url: 'https://api-baru.example.com/v2' };
    mockListAll.mockResolvedValue({ items: [provBaru, PROV_B] });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    fireEvent.change(await screen.findByLabelText('URL Dasar Endpoint'), {
      target: { value: 'https://api-baru.example.com/v2' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Simpan Konfigurasi' }),
      );
    });
    await act(async () => {
      selesaikanUji({ status: 'healthy', latency_ms: 10 });
    });
    fireEvent.click(
      await screen.findByRole('tab', { name: /Model Upstream/ }),
    );
    expect(
      await screen.findByText(/hasil konfigurasi lama/),
    ).toBeInTheDocument();
    mockDeleteModel.mockRejectedValue(new Error('respons hilang'));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus model model-alpha' }),
      );
    });
    expect(mockDeleteModel).toHaveBeenCalledWith('prov-a', 'pm-a');
    expect(screen.getByText(/hasil konfigurasi lama/)).toBeInTheDocument();
  });

  it('temuan 2: wisaya menormalisasi hostname uppercase sebelum simpan', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const create = vi.fn(async (data: { base_url: string }) => ({
      ...PROV_A, id: 'prov-r14', kind: 'google', base_url: data.base_url,
    }));
    const apiStub = {
      providers: {
        create,
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({ account_email: 'a@example.com' })),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const { result } = renderHook(
      () =>
        useSubmitProviderBaru({
          isOpen: true,
          onClose: vi.fn(),
          initialPreset: null,
          providers: [],
          isProvidersError: false,
          isPoolsError: false,
          loadData: vi.fn(async () => {}),
          handleOpenDrawer: vi.fn(),
          toast: { success: vi.fn(), error: vi.fn(), warn: vi.fn() },
          api: apiStub as never,
          t: ((kunci: string) => kunci) as never,
          tJamak: ((_satu: string, lain: string) => lain) as never,
          confirmModal: vi.fn(async () => true) as never,
        }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      },
    );
    act(() => {
      result.current.setNewProv({
        name: 'google-gemini-r14',
        display_name: 'Gemini R14',
        kind: 'google',
        base_url: 'https://GENERATIVELANGUAGE.GOOGLEAPIS.COM',
        priority: 100,
        weight: 100,
        timeout_ms: 30000,
        egress_pool_id: undefined,
      });
      result.current.setQuickApiKey('kunci-uji-r14');
    });
    await act(async () => {
      await result.current.handleSubmit({
        preventDefault: vi.fn(),
      } as unknown as React.FormEvent);
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        base_url: 'https://generativelanguage.googleapis.com',
      }),
    );
  });
});

// Blacksmith Homebody-z ronde 14 temuan 7.
describe('Blacksmith ronde 14 — kuota pool terhapus lintas drawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A] });
    mockEgressDelete.mockResolvedValue({});
    mockModels.mockResolvedValue({ items: [] });
    mockModelsListAll.mockResolvedValue({ items: [] });
    mockRoutingListAll.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
  });
  afterEach(async () => {
    const { catatIdentitasSesi } = await import('../lib/identitasSesi');
    catatIdentitasSesi(null);
  });

  it('snapshot kuota A hilang sesudah DELETE pool saat drawer B tampil', async () => {
    const sesi = {
      id: 'sesi-r14-kuota', provider_id: 'prov-a',
      credential_id: 'cred-r14-oauth',
      account_email: 'kuota-r14@example.com', client_id: 'c',
      redirect_uri: 'https://example.com/cb', scopes: [],
      enabled: true, egress_pool_id: 'pool-a',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as OAuthSession;
    mockListOAuthSessions.mockImplementation(async (id: string) => ({
      items: id === 'prov-a' ? [sesi] : [],
    }));
    mockOAuthSessionQuota.mockResolvedValue({
      session_id: 'sesi-r14-kuota',
      account_email: 'kuota-r14@example.com',
      status: 'ok', diambil_pada: new Date().toISOString(),
      dari_cache: false, groups: [],
    } as KuotaSesi);
    render(bungkus(<><Providers /><Egress /></>));
    fireEvent.click(await screen.findByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    fireEvent.click(await screen.findByRole('button', {
      name: 'Muat kuota akun kuota-r14@example.com (boleh dari cache)',
    }));
    expect(
      await screen.findByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeInTheDocument();
    // Pindah drawer B: rincian aktif bukan A lagi.
    fireEvent.click(screen.getByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Beta',
    }));
    await act(async () => {});
    mockEgressList.mockResolvedValue({ items: [] });
    const hapus = screen.getAllByRole('button').find(
      (b) => b.textContent?.trim() === 'Hapus',
    )!;
    await act(async () => { fireEvent.click(hapus); });
    expect(mockEgressDelete).toHaveBeenCalledWith('pool-a');
    // Kembali A: snapshot jalur pool terhapus tidak tampil lagi.
    fireEvent.click(screen.getByRole('button', {
      name: 'Kelola model dan akun penyedia Provider Alpha',
    }));
    fireEvent.click(await screen.findByRole('tab', { name: /Kunci API/ }));
    await screen.findByRole('button', {
      name: 'Muat kuota akun kuota-r14@example.com (boleh dari cache)',
    });
    expect(
      screen.queryByText('Tidak ada grup kuota pada respons ini.'),
    ).toBeNull();
  });
});

// Blacksmith ronde 20 temuan 5.
describe('Blacksmith ronde 20 — dialek Google masuk sidik inferensi', () => {
  const provGoogle = (name: string, display_name = 'Provider Alpha'): Provider => ({
    ...PROV_A,
    name,
    display_name,
    kind: 'google',
    base_url: 'https://generativelanguage.googleapis.com/v1beta',
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockEgressList.mockResolvedValue({ items: [] });
    mockModels.mockResolvedValue({
      items: [
        {
          id: 'pm-a',
          model_id: 'model-alpha',
          provider_id: 'prov-a',
          upstream_model_name: 'model-alpha',
          enabled: true,
          created_at: '2026-01-01T00:00:00Z',
        } as ProviderModel,
      ],
    });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
    mockTestModel.mockResolvedValue({ status: 'healthy', latency_ms: 10 });
  });

  const renderDenganKlien = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <Providers />
      </QueryClientProvider>,
    );
    return queryClient;
  };

  const ujiSukses = async () => {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    const uji = await screen.findByRole('button', {
      name: 'Uji inferensi model model-alpha',
    });
    await vi.waitFor(() => expect(uji).not.toBeDisabled(), { timeout: 10000 });
    await act(async () => {
      fireEvent.click(uji);
    });
    expect(await screen.findByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  };

  it('nama teknis corp → antigravity-corp menggugurkan hasil uji lama', async () => {
    mockListAll.mockResolvedValue({ items: [provGoogle('corp'), PROV_B] });
    const queryClient = renderDenganKlien();
    await ujiSukses();

    mockListAll.mockResolvedValue({
      items: [provGoogle('antigravity-corp'), PROV_B],
    });
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['providers'] });
    });
    await vi.waitFor(
      () =>
        expect(screen.queryByText(/Uji ok · 10 ms/)).toBeNull(),
      { timeout: 10000 },
    );
  });

  it('perubahan display_name saja tidak menggugurkan hasil uji', async () => {
    mockListAll.mockResolvedValue({ items: [provGoogle('corp'), PROV_B] });
    const queryClient = renderDenganKlien();
    await ujiSukses();

    mockListAll.mockResolvedValue({
      items: [provGoogle('corp', 'Provider Alpha Baru'), PROV_B],
    });
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['providers'] });
    });
    await act(async () => {});
    expect(screen.getByText(/Uji ok · 10 ms/)).toBeInTheDocument();
  });
});

// Blacksmith ronde 20 temuan 8.
describe('Blacksmith ronde 20 — refresh Egress menyegarkan cache pool Penyedia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListAll.mockResolvedValue({ items: [PROV_A, PROV_B] });
    mockEgressList.mockResolvedValue({ items: [POOL_A, POOL_B] });
    mockModels.mockResolvedValue({ items: [] });
    mockCredentialsList.mockResolvedValue({ items: [] });
    mockListOAuthSessions.mockResolvedValue({ items: [] });
  });

  it('pool terhapus eksternal hilang dari pilihan Pengaturan sesudah refresh Egress', async () => {
    render(bungkus(<><Providers /><Egress /></>));
    expect(await screen.findByText('Pool Alpha')).toBeInTheDocument();

    // Konsol lain menghapus Pool Alpha; refresh Egress
    // membaca daftar tanpa pool itu.
    mockEgressList.mockResolvedValue({ items: [POOL_B] });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Muat ulang daftar pool egress' }),
      );
    });
    await vi.waitFor(
      () => expect(screen.queryByText('Pool Alpha')).toBeNull(),
      { timeout: 10000 },
    );

    // Kembali ke Penyedia dalam jendela staleTime: pool
    // terhapus tidak tersedia sebagai pilihan aktif.
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kelola model dan akun penyedia Provider Alpha',
      }),
    );
    fireEvent.click(
      await screen.findByRole('tab', { name: /Pengaturan & Proksi/ }),
    );
    expect(
      await screen.findByRole('button', { name: /Pool Beta/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pool Alpha/ })).toBeNull();
  });
});
