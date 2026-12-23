// Audit tahap 3: judul banner probe kini menyebut nama pool — query teks memakai regex.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Egress } from './Egress';
import type { EgressPool, EgressProbeResult } from '../types';

// Mock focus-trap-react untuk lingkungan jsdom
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockConfirmModal = vi.fn();

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, error: mockToastError, confirmModal: mockConfirmModal })) };
});

const MOCK_POOLS: EgressPool[] = [
  {
    id: 'pool-sg-1',
    name: 'Singapore SOCKS5',
    description: 'Pool residensial utama',
    kind: 'socks5',
    masked_hint: 'socks5://****@sg.proxy.com:1080',
    enabled: true,
    weight: 100,
    region: 'ap-southeast-1',
    last_health_status: 'healthy',
    last_latency_ms: 45,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'pool-us-2',
    name: 'US HTTP Gateway',
    description: '',
    kind: 'http',
    masked_hint: 'http://us-east.proxy.corp:8080',
    enabled: false,
    weight: 50,
    region: 'us-east-1',
    last_health_status: 'unhealthy',
    last_latency_ms: 0,
    created_at: '2026-01-02T00:00:00Z',
  },
];

const mockListFn = vi.fn();
const mockCreateFn = vi.fn();
const mockUpdateFn = vi.fn();
const mockDeleteFn = vi.fn();
const mockTestFn = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      egress: {
        list: () => mockListFn(),
        create: (data: unknown) => mockCreateFn(data),
        update: (id: string, data: unknown) => mockUpdateFn(id, data),
        delete: (id: string) => mockDeleteFn(id),
        test: (id: string) => mockTestFn(id),
        provisionCloudflare: vi.fn(),
        provisionDeno: vi.fn(),
      },
    },
  };
});

describe('Egress Page — Unit & Modular Decomposition Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: MOCK_POOLS });
    mockConfirmModal.mockResolvedValue(true);
  });

  it('B-852: tombol muat ulang header bernama aksesibel dan memuat ulang daftar pool', async () => {
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    // Tombol ikon-saja ini dulu satu-satunya tanpa nama aksesibel: kini
    // bernama lewat aria-label, membawa title yang sama, dan ikonnya
    // tersembunyi dari teknologi bantu.
    const tombol = screen.getByRole('button', { name: 'Muat ulang daftar pool egress' });
    expect(tombol).toHaveAttribute('title', 'Muat ulang daftar pool egress');
    expect(tombol.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');

    // Klik tombol benar-benar memicu pemuatan ulang daftar pool.
    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });
    expect(mockListFn).toHaveBeenCalledTimes(1);
    fireEvent.click(tombol);
    await waitFor(() => {
      expect(mockListFn).toHaveBeenCalledTimes(2);
    });
  });

  it('B-893: tombol deploy berbunyi "Sebarkan Otomatis Relay Proksi Cloud", bukan "Auto-Deploy Cloud Relay"', async () => {
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    // Persis judul drawer yang dibukanya (B-881).
    expect(
      screen.getByRole('button', { name: 'Sebarkan Otomatis Relay Proksi Cloud' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Auto-Deploy Cloud Relay')).not.toBeInTheDocument();
  });

  it('merender daftar kartu pool dengan status, protokol, masked hint, dan bobot', async () => {
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    // Tunggu data dimuat dan kartu ditampilkan
    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    expect(screen.getByText('US HTTP Gateway')).toBeInTheDocument();

    // Verifikasi badge status enabled (B-958: label Indonesia helper)
    expect(screen.getByText('Aktif')).toBeInTheDocument();
    expect(screen.getByText('Nonaktif')).toBeInTheDocument();

    // Verifikasi protokol dan wilayah
    expect(screen.getByText(/SOCKS5 • ap-southeast-1/i)).toBeInTheDocument();
    expect(screen.getByText(/HTTP • us-east-1/i)).toBeInTheDocument();

    // Verifikasi masked hint
    expect(screen.getByText('socks5://****@sg.proxy.com:1080')).toBeInTheDocument();
    expect(screen.getByText('http://us-east.proxy.corp:8080')).toBeInTheDocument();

    // Verifikasi status koneksi
    expect(screen.getByText(/Terhubung \(45 ms\)/i)).toBeInTheDocument();
    expect(screen.getByText('Tidak Terhubung')).toBeInTheDocument();
  });

  it('merender empty state dengan benar saat tidak ada proxy pool terdaftar', async () => {
    mockListFn.mockResolvedValueOnce({ items: [] });
    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Belum Ada Pool Proksi Egress')).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Tambahkan proksi keluar \(seperti BrightData, Smartproxy, atau VPS\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Tambah Pool Egress Sekarang')).toBeInTheDocument();
    // B-1673: pola B-1665 — CTA header "Tambah Pool" TIDAK ikut
    // tampil saat daftar kosong (hanya CTA EmptyState yang primer).
    expect(screen.queryByRole('button', { name: 'Tambah Pool' })).toBeNull();
  });

  it('dapat membuka drawer Tambah Pool dan menambahkan pool baru', async () => {
    mockCreateFn.mockResolvedValueOnce({
      id: 'pool-new',
      name: 'Tokyo SOCKS5',
      kind: 'socks5',
      weight: 150,
      region: 'ap-northeast-1',
      enabled: true,
      created_at: new Date().toISOString(),
    });

    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    // Buka drawer buat pool
    const tambahButtons = screen.getAllByRole('button', { name: /Tambah Pool/i });
    fireEvent.click(tambahButtons[0]);

    // Drawer muncul
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Tambah Pool Proksi Egress')).toBeInTheDocument();

    // Isi formulir
    const nameInput = screen.getByPlaceholderText('residential-sg-1 atau my-proxy');
    const urlInput = screen.getByPlaceholderText('socks5://user:pass@host:1080');
    const regionInput = screen.getByPlaceholderText('auto / ap-southeast-1');

    fireEvent.change(nameInput, { target: { value: 'Tokyo SOCKS5' } });
    fireEvent.change(urlInput, { target: { value: 'socks5://tokyo.proxy:1080' } });
    fireEvent.change(regionInput, { target: { value: 'ap-northeast-1' } });

    // Submit formulir
    const simpanBtn = screen.getByRole('button', { name: /Simpan Pool Egress/i });
    fireEvent.click(simpanBtn);

    await waitFor(() => {
      expect(mockCreateFn).toHaveBeenCalledWith({
        name: 'Tokyo SOCKS5',
        description: '',
        kind: 'socks5',
        proxy_url: 'socks5://tokyo.proxy:1080',
        region: 'ap-northeast-1',
      });
    });

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Pool proksi egress baru berhasil ditambahkan.',
      'Egress Dibuat'
    );
  });

  it('dapat membuka drawer Ubah Pool dan memperbarui data pool', async () => {
    mockUpdateFn.mockResolvedValueOnce({
      ...MOCK_POOLS[0],
      region: 'ap-southeast-2',
    });

    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    // Klik tombol Ubah pada kartu pertama
    const editButtons = screen.getAllByRole('button', { name: /Ubah/i });
    fireEvent.click(editButtons[0]);

    // Drawer edit terbuka
    expect(screen.getByText('Ubah Pool Proksi Egress')).toBeInTheDocument();

    // Ganti wilayah (field bobot alokasi sudah dicabut dari UI —
    // Putaran #53: nilainya tidak dibaca logika pemilihan mana pun)
    const regionInput = screen.getByDisplayValue('ap-southeast-1');
    fireEvent.change(regionInput, { target: { value: 'ap-southeast-2' } });

    // Submit edit
    const simpanPerubahanBtn = screen.getByRole('button', { name: /Simpan Perubahan/i });
    fireEvent.click(simpanPerubahanBtn);

    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith('pool-sg-1', {
        name: 'Singapore SOCKS5',
        description: 'Pool residensial utama',
        kind: 'socks5',
        region: 'ap-southeast-2',
        enabled: true,
      });
    });

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Pool proksi egress berhasil diperbarui.',
      'Perubahan Disimpan'
    );
  });

  it('menjalankan live probe ping test dan menampilkan banner EgressProbeFeedback', async () => {
    const probeResult: EgressProbeResult = {
      status: 'healthy',
      latency_ms: 32,
      exit_ip: '103.21.244.2',
      country: 'Singapore',
      datacenter: 'SIN-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy SOCKS5 merespons dengan latensi normal',
    };
    mockTestFn.mockResolvedValueOnce(probeResult);

    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    // Klik tombol Uji Ping kartu pertama
    const ujiPingButtons = screen.getAllByRole('button', { name: /Uji Ping/i });
    fireEvent.click(ujiPingButtons[0]);

    // Verifikasi pemanggilan api
    await waitFor(() => {
      expect(mockTestFn).toHaveBeenCalledWith('pool-sg-1');
    });

    // Banner feedback live probe muncul
    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.getByText(/Uji Koneksi Berhasil/)).toBeInTheDocument();
      expect(screen.getByText('32 ms')).toBeInTheDocument();
      expect(screen.getByText('103.21.244.2')).toBeInTheDocument();
      expect(screen.getByText('Singapore')).toBeInTheDocument();
      expect(screen.getByText('SIN-1')).toBeInTheDocument();
    });

    // Tombol tutup feedback dapat diklik
    const closeFeedbackBtn = screen.getByRole('button', { name: /Tutup notifikasi/i });
    fireEvent.click(closeFeedbackBtn);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('menampilkan notifikasi toast error tunggal dan tidak menduplikasi banner saat live probe test mengalami error', async () => {
    mockTestFn.mockRejectedValueOnce(new Error('Koneksi timeout ke exit node'));

    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    const ujiPingButtons = screen.getAllByRole('button', { name: /Uji Ping/i });
    fireEvent.click(ujiPingButtons[0]);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'Singapore SOCKS5 · Uji koneksi egress gagal: Koneksi timeout ke exit node',
        'Uji Egress Gagal',
        expect.objectContaining({
          dedupeKey: expect.stringMatching(/^probe-pool-sg-1-\d+$/),
        })
      );
    });

    // Pastikan banner alert duplikat TIDAK ditampilkan
    expect(screen.queryByText(/Uji Koneksi Gagal/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('menampilkan toast error tunggal dan tidak menduplikasi banner saat live probe test mengembalikan status unhealthy', async () => {
    const unhealthyResult: EgressProbeResult = {
      status: 'unhealthy',
      success: false,
      message: 'Gagal terhubung melalui proxy Singapore SOCKS5: dial tcp: lookup proxy-sg.internal: no such host',
      error: 'lookup proxy-sg.internal: no such host',
      checked_at: new Date().toISOString(),
    };
    mockTestFn.mockResolvedValueOnce(unhealthyResult);

    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    const ujiPingButtons = screen.getAllByRole('button', { name: /Uji Ping/i });
    fireEvent.click(ujiPingButtons[0]);

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'Singapore SOCKS5 · Gagal terhubung melalui proxy Singapore SOCKS5: dial tcp: lookup proxy-sg.internal: no such host',
        'Uji Egress Gagal',
        expect.objectContaining({
          dedupeKey: expect.stringMatching(/^probe-pool-sg-1-\d+$/),
        })
      );
    });

    // Pastikan toast sukses TIDAK PERNAH dipanggil
    expect(mockToastSuccess).not.toHaveBeenCalled();
    // Pastikan tidak ada banner error duplikat
    expect(screen.queryByText(/Uji Koneksi Gagal/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('menghapus pool saat konfirmasi disetujui', async () => {
    mockDeleteFn.mockResolvedValueOnce(undefined);

    render(
      // FE-12 (issue #49): akar produksi memasang QueryClientProvider.
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    const hapusButtons = screen.getAllByRole('button', { name: /Hapus/i });
    fireEvent.click(hapusButtons[0]);

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Hapus Pool Egress?',
          danger: true,
        })
      );
      expect(mockDeleteFn).toHaveBeenCalledWith('pool-sg-1');
    });

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Pool egress "Singapore SOCKS5" berhasil dihapus.',
      'Egress Dihapus'
    );
  });

  it('FE-12: hapus pool membersihkan banner probe dan menginvalidasi cache [egressPools]', async () => {
    const probeResult: EgressProbeResult = {
      status: 'healthy',
      latency_ms: 32,
      exit_ip: '103.21.244.2',
      country: 'Singapore',
      datacenter: 'SIN-1',
      checked_at: new Date().toISOString(),
      message: 'Proxy SOCKS5 merespons dengan latensi normal',
    };
    mockTestFn.mockResolvedValueOnce(probeResult);
    mockDeleteFn.mockResolvedValueOnce(undefined);
    const invalidateSpy = vi.spyOn(QueryClient.prototype, 'invalidateQueries');

    render(
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Singapore SOCKS5')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Uji Ping/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Uji Koneksi Berhasil/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Hapus/i })[0]);
    await waitFor(() => {
      expect(mockDeleteFn).toHaveBeenCalledWith('pool-sg-1');
    });
    // Halaman lain membaca ['egressPools'] (staleTime 5 menit) — tanpa
    // invalidasi, pool terhapus tetap tampil di sana.
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['egressPools'] });
    });
    // Banner hasil ping pool yang baru dihapus tidak boleh tertinggal.
    expect(screen.queryByText(/Uji Koneksi Berhasil/)).toBeNull();
    invalidateSpy.mockRestore();
  });
});

// Audit tahap 3 temuan 3+4: loadPools ber-seq dan probe ber-seq
// per lari — hasil lama tidak menimpa/menghapus yang lebih baru,
// finally tidak membuka indikator pool lain, banner menyebut pool.
describe('Egress — audit tahap 3: seq muat + probe', () => {
  const renderEgress = () =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Egress />
      </QueryClientProvider>,
    );

  beforeEach(() => {
    vi.clearAllMocks();
    mockListFn.mockResolvedValue({ items: MOCK_POOLS });
    mockConfirmModal.mockResolvedValue(true);
  });

  it('muat lama yang selesai belakangan tidak menimpa daftar terbaru', async () => {
    renderEgress();
    await screen.findByText('Singapore SOCKS5');

    // Refresh manual tertunda (muat lama)...
    let selesaikanLama!: (v: { items: EgressPool[] }) => void;
    mockListFn.mockImplementationOnce(
      () => new Promise((res) => { selesaikanLama = res; }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Muat ulang daftar pool egress' }));

    // ...lalu probe sukses memicu muat yang lebih baru dan selesai
    // lebih dulu dengan daftar tanpa pool Singapore.
    mockTestFn.mockResolvedValueOnce({ status: 'healthy', latency_ms: 12, message: 'ok' });
    mockListFn.mockResolvedValueOnce({ items: [MOCK_POOLS[1]] });
    fireEvent.click(screen.getAllByRole('button', { name: /Uji Ping/i })[0]);
    await waitFor(() => expect(screen.queryByText('Singapore SOCKS5')).toBeNull());
    expect(screen.getByText('US HTTP Gateway')).toBeInTheDocument();

    // Muat lama selesai belakangan — daftar terbaru tidak tertimpa
    // dan indikator muat tidak dibuka oleh panggilan lama.
    await act(async () => { selesaikanLama({ items: MOCK_POOLS }); });
    expect(screen.queryByText('Singapore SOCKS5')).toBeNull();
    expect(screen.getByText('US HTTP Gateway')).toBeInTheDocument();
  });

  it('probe lama menulis panel per pool-nya sendiri / tidak membuka indikator probe pool lain', async () => {
    renderEgress();
    await screen.findByText('Singapore SOCKS5');

    const penunda = new Map<string, (v: EgressProbeResult) => void>();
    mockTestFn.mockImplementation(
      (id: string) => new Promise((res) => { penunda.set(id, res); }),
    );
    const tombolUji = () => screen.getAllByRole('button', { name: /Uji Ping/i });
    fireEvent.click(tombolUji()[0]); // pool Singapore
    fireEvent.click(tombolUji()[1]); // pool US — lari lebih baru
    expect(tombolUji()[1]).toHaveAttribute('aria-busy', 'true');

    // Probe lama (Singapore) selesai belakangan: buktinya
    // disimpan panel per pool-nya sendiri (review 6453683757)
    // dan indikator pool US tetap berjalan.
    await act(async () => {
      penunda.get('pool-sg-1')!({ status: 'healthy', latency_ms: 9, message: 'ok' } as EgressProbeResult);
    });
    expect(
      await screen.findByText(/Uji Koneksi Berhasil — Singapore SOCKS5/),
    ).toBeInTheDocument();
    expect(tombolUji()[1]).toHaveAttribute('aria-busy', 'true');

    // Probe terbaru selesai: panelnya tampil di atas panel
    // Singapore, keduanya menyebut nama pool-nya.
    await act(async () => {
      penunda.get('pool-us-2')!({ status: 'healthy', latency_ms: 20, message: 'ok' } as EgressProbeResult);
    });
    await screen.findByText(/Uji Koneksi Berhasil — US HTTP Gateway/);
    expect(
      screen.getByText(/Uji Koneksi Berhasil — Singapore SOCKS5/),
    ).toBeInTheDocument();
  });
});
