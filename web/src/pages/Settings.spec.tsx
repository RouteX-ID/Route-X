import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from './Settings';
import { api, ApiError } from '../api/client';
import { aturBahasaAktif } from '../lib/bahasa/inti';
import type { DomainConfig, BackupStatusResponse } from '../types';

// Mock focus-trap-react untuk jsdom
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../test/mock-bersama');
  return { default: Passthrough };
});

const MOCK_DOMAIN_CONFIG: DomainConfig = {
  domain: 'ai.routex.io',
  mode: 'letsencrypt',
  status: 'active',
  public_url: 'https://ai.routex.io',
  base_url: 'https://ai.routex.io/v1',
  server_ip: '203.0.113.10',
  dns_matched: true,
};

const MOCK_BACKUP_STATUS: BackupStatusResponse = {
  database_name: 'routex_prod',
  database_size: '12.4 MB',
  database_bytes: 13002342,
  total_tables: 24,
  models_count: 8,
  providers_count: 4,
  routing_rules_count: 6,
  api_keys_count: 12,
  last_server_backup: {
    file_name: 'backup_2026-09-25.sql.gz',
    file_size_bytes: 1887437,
    created_at: '2026-09-25T12:00:00Z',
  },
};

const MOCK_SETTINGS = [
  {
    key: 'custom:timeout_threshold',
    value: 5000,
    description: 'Custom global timeout',
  },
  {
    key: 'cli:config:version',
    value: '1.2.0',
    description: 'CLI Subsystem Config',
  },
  {
    key: 'system:instance_id',
    value: 'rtx-prod-01',
    description: 'Internal System ID',
  },
];

const MOCK_CACHE_STATS = {
  enabled: true,
  ttl_seconds: 3600,
  total_entries: 5,
  hits: 3,
  misses: 1,
  hit_ratio: 0.75,
};

const mockToast = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};

const mockConfirmModal = vi.fn(async () => true);

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast, confirmModal: mockConfirmModal })) };
});

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    param?: string;
    kunciPesan?: string;
    nilaiPesan?: Record<string, string | number>;
    constructor(
      status: number,
      code: string,
      message: string,
      param?: string,
      kunciPesan?: string,
      nilaiPesan?: Record<string, string | number>,
    ) {
      super(message);
      this.status = status;
      this.code = code;
      this.param = param;
      this.kunciPesan = kunciPesan;
      this.nilaiPesan = nilaiPesan;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    system: {
      settings: vi.fn(async () => ({ items: MOCK_SETTINGS })),
      updateSetting: vi.fn(async () => {}),
      deleteSetting: vi.fn(async () => {}),
      cacheStats: vi.fn(async () => MOCK_CACHE_STATS),
      domain: {
        get: vi.fn(async () => MOCK_DOMAIN_CONFIG),
        update: vi.fn(async (payload) => ({
          ...MOCK_DOMAIN_CONFIG,
          domain: payload.domain,
          mode: payload.mode,
          message: 'Domain berhasil diverifikasi dan HTTPS otomatis telah diaktifkan!',
        })),
        delete: vi.fn(async () => ({ status: 'ok' })),
      },
      backup: {
        status: vi.fn(async () => MOCK_BACKUP_STATUS),
        download: vi.fn(async () => {}),
        restore: vi.fn(async () => ({ status: 'ok' })),
      },
    },
  },
}));

describe('Settings — Pengujian Halaman Modular & Terisolasi', () => {
  afterEach(() => {
    act(() => aturBahasaAktif('id'));
    localStorage.removeItem('routex_bahasa');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.settings).mockResolvedValue({ items: [...MOCK_SETTINGS] });
    vi.mocked(api.system.domain.get).mockResolvedValue({ ...MOCK_DOMAIN_CONFIG });
    vi.mocked(api.system.backup.status).mockResolvedValue({ ...MOCK_BACKUP_STATUS });
  });

  it('merender default tab Domain & HTTPS beserta data domain aktif', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    // SEMUA assertion dibungkus satu waitFor: data domain dimuat async
    // (api.system.domain.get), jadi assertion sinkron sesudah waitFor
    // parsial berlomba dengan render data dan flaky di suite penuh
    // (lulus sendirian, gagal saat beban) — temuan audit F11.
    await waitFor(() => {
      // Judul halaman kini milik Header (App); halaman membuktikan diri
      // lewat deskripsi PageHeader-nya (W4-B01/B02).
      expect(
        screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')
      ).toBeInTheDocument();
      expect(screen.getByText('Domain Publik & Otomatis HTTPS (SSL)')).toBeInTheDocument();

      // Verifikasi badge status aktif
      expect(screen.getByText(/Aktif & Terlindungi/i)).toBeInTheDocument();

      // Verifikasi nilai domain yang terisi pada input
      const domainInput = screen.getByLabelText(/Nama Domain FQDN/i) as HTMLInputElement;
      expect(domainInput.value).toBe('ai.routex.io');

      // Verifikasi IP server
      expect(screen.getByText('203.0.113.10')).toBeInTheDocument();

      // Verifikasi info panel dan endpoint live
      expect(screen.getByText('https://ai.routex.io')).toBeInTheDocument();
      expect(screen.getByText('https://ai.routex.io/v1')).toBeInTheDocument();
      expect(screen.getByText('Terverifikasi')).toBeInTheDocument();

      // Verifikasi tombol submit & lepas domain
      expect(screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Lepas Domain/i })).toBeInTheDocument();
    });
  });

  it('B-451: konfigurasi domain gagal dimuat → penanda galat persisten di tab Domain', async () => {
    vi.mocked(api.system.domain.get).mockRejectedValue(new Error('jaringan putus'));
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    expect(
      await screen.findByText(/Konfigurasi domain belum dapat dimuat: jaringan putus/)
    ).toBeInTheDocument();
  });

  it('Blacksmith ronde 3 PR #170: banner galat muat domain ikut saklar bahasa tanpa request ulang', async () => {
    // Galat frontend berkunci (offline): pesannya lahir Indonesia,
    // tetapi banner wajib berubah PENUH sesudah saklar bahasa —
    // pindah tab tidak memuat ulang, jadi string beku akan
    // tertinggal bahasa lama di belakang judul Inggris.
    vi.mocked(api.system.domain.get).mockRejectedValue(
      new ApiError(
        0,
        'network',
        'Tidak dapat menghubungi server Route-X. Periksa koneksi jaringan.',
        undefined,
        'umum.tidakDapatMenghubungiServer',
      ),
    );
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    expect(
      await screen.findByText(
        /Konfigurasi domain belum dapat dimuat: Tidak dapat menghubungi server Route-X\. Periksa koneksi jaringan\./,
      ),
    ).toBeInTheDocument();
    expect(api.system.domain.get).toHaveBeenCalledTimes(1);

    act(() => aturBahasaAktif('en'));

    expect(
      screen.getByText(
        /Domain configuration could not be loaded: Cannot reach the Route-X server\. Check your network connection\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Tidak dapat menghubungi/)).not.toBeInTheDocument();
    // Tanpa request ulang: perubahan murni render ulang dari galat
    // mentah yang disimpan.
    expect(api.system.domain.get).toHaveBeenCalledTimes(1);
  });

  it('berganti ke tab Backup dan memverifikasi status backup serta tombol download/upload', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();
    });

    // Pindah ke tab Cadangan & Pemulihan
    fireEvent.click(screen.getByRole('tab', { name: /Cadangan & Pemulihan/i }));

    await waitFor(() => {
      expect(screen.getByText('Pencadangan & Pemulihan Basis Data (SQL)')).toBeInTheDocument();
    });

    // Cek ringkasan database
    expect(screen.getByText('routex_prod')).toBeInTheDocument();
    expect(screen.getByText('Ukuran: 12,4 MB')).toBeInTheDocument();
    expect(screen.getByText('24 Tabel')).toBeInTheDocument();
    expect(screen.getByText(/8 Model · 4 Penyedia/i)).toBeInTheDocument();

    // Cek opsi format dan tombol download — sejak audit3 B-045 ekspor adalah
    // POST lewat API client (bukan tautan GET), jadi yang dirender tombol
    // yang memanggil api.system.backup.download.
    expect(screen.getAllByText('.sql.gz').length).toBeGreaterThan(0);
    expect(screen.getAllByText('.sql').length).toBeGreaterThan(0);
    const downloadBtn = screen.getByRole('button', { name: /Unduh Cadangan SQL/i });
    fireEvent.click(downloadBtn);
    await waitFor(() => {
      expect(api.system.backup.download).toHaveBeenCalledWith('sql.gz');
    });

    // Tombol restore dalam keadaan belum ada berkas terpilih
    const restoreBtn = screen.getByRole('button', { name: /Pilih Berkas Dahulu/i });
    expect(restoreBtn).toBeDisabled();
  });

  it('berganti ke tab Advanced Settings dan memverifikasi daftar runtime settings', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();
    });

    // Pindah ke tab Pengaturan Lanjutan
    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));

    await waitFor(() => {
      expect(screen.getByText('Parameter Runtime')).toBeInTheDocument();
    });

    // Setting kustom muncul dengan key dan textarea nilainya
    expect(screen.getByText('custom:timeout_threshold')).toBeInTheDocument();
    expect(screen.getByText('Custom global timeout')).toBeInTheDocument();
    expect(screen.getByDisplayValue('5000')).toBeInTheDocument();
    expect(screen.getByText('Kustom')).toBeInTheDocument();

    // Section Subsistem Terkelola (Read-Only)
    expect(screen.getByText('Setelan Terkelola Subsistem (Read-Only)')).toBeInTheDocument();
    expect(screen.getByText('cli:config:version')).toBeInTheDocument();
    expect(screen.getByText('system:instance_id')).toBeInTheDocument();
    expect(screen.getByText('Integrasi CLI')).toBeInTheDocument();
  });

  it('membuka modal Tambah Setting dan submit setting baru', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();
    });

    // Pindah ke tab Pengaturan Lanjutan
    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));

    await waitFor(() => {
      expect(screen.getByText('Parameter Runtime')).toBeInTheDocument();
    });

    // Klik tombol Tambah Parameter
    const addBtns = screen.getAllByRole('button', { name: /Tambah Parameter/i });
    fireEvent.click(addBtns[0]);

    // Modal terbuka
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Kunci Parameter (Key) *')).toBeInTheDocument();
    });

    // Isi formulir
    // Putaran #60 (K-1): placeholder diselaraskan — contoh kunci
    // fungsional lama (gateway:maintenance_mode / timeout_ms)
    // menyiratkan kunci kustom diterapkan sistem, padahal tidak
    // dibaca logika mana pun; contoh kini catatan netral.
    // W11-01/W11-03 (B-1621): kedua placeholder dipersingkat lagi
    // (terpotong pada fon 16px anti-zoom) — penyeleksi mengikuti.
    const keyInput = screen.getByPlaceholderText(/catatan:jadwal-pemeliharaan/i);
    const descInput = screen.getByPlaceholderText(/Fungsi atau tujuan parameter…/i);
    const valInput = screen.getByPlaceholderText(/Masukkan teks biasa, angka, boolean, atau format JSON…/i);

    fireEvent.change(keyInput, { target: { value: 'feature:smart_routing' } });
    fireEvent.change(descInput, { target: { value: 'Enable smart routing engine' } });
    fireEvent.change(valInput, { target: { value: 'true' } });

    // Submit formulir
    fireEvent.click(screen.getByRole('button', { name: /Simpan Parameter/i }));

    await waitFor(() => {
      expect(api.system.updateSetting).toHaveBeenCalledWith(
        'feature:smart_routing',
        'true',
        'Enable smart routing engine'
      );
    });

    expect(mockToast.success).toHaveBeenCalledWith('Parameter "feature:smart_routing" berhasil dibuat.', 'Parameter Dibuat');
  });

  it('membuka modal Restore Backup saat file dipilih dan melakukan pemulihan', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();
    });

    // Pindah ke tab Backup
    fireEvent.click(screen.getByRole('tab', { name: /Cadangan & Pemulihan/i }));

    await waitFor(() => {
      expect(screen.getByText('Pencadangan & Pemulihan Basis Data (SQL)')).toBeInTheDocument();
    });

    // Simulasikan pemilihan berkas .sql
    const dummyFile = new File(['-- Route-X PostgreSQL dump'], 'routex_restore_test.sql', {
      type: 'application/sql',
    });

    const fileInput = document.getElementById('restore-file-input') as HTMLInputElement;
    expect(fileInput).toBeInTheDocument();

    fireEvent.change(fileInput, { target: { files: [dummyFile] } });

    // Tombol restore aktif
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Mulai Pemulihan Basis Data…/i })).toBeEnabled();
    });

    // Klik tombol pemicu modal
    const restoreTriggerBtn = screen.getByRole('button', { name: /Mulai Pemulihan Basis Data…/i });
    fireEvent.click(restoreTriggerBtn);

    // Verifikasi modal konfirmasi muncul
    await waitFor(() => {
      expect(screen.getByText('Konfirmasi Pemulihan Basis Data')).toBeInTheDocument();
      expect(screen.getByText('Tindakan Ini Berdampak Besar')).toBeInTheDocument();
      expect(screen.getAllByText('routex_restore_test.sql').length).toBeGreaterThan(0);
    });

    // Klik konfirmasi pemulihan
    fireEvent.click(screen.getByRole('button', { name: /Ya, Pulihkan Sekarang/i }));

    await waitFor(() => {
      expect(api.system.backup.restore).toHaveBeenCalledWith(dummyFile);
    });

    expect(mockToast.success).toHaveBeenCalledWith('Basis data berhasil dipulihkan!', 'Basis Data Dipulihkan');
  });
  it('FE-11: pemulihan basis data membersihkan cache query dan memuat ulang konfigurasi domain', async () => {
    const clearSpy = vi.spyOn(QueryClient.prototype, 'clear');
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();
    });
    const panggilanDomainAwal = vi.mocked(api.system.domain.get).mock.calls.length;

    fireEvent.click(screen.getByRole('tab', { name: /Cadangan & Pemulihan/i }));
    await waitFor(() => {
      expect(screen.getByText('Pencadangan & Pemulihan Basis Data (SQL)')).toBeInTheDocument();
    });

    const dummyFile = new File(['-- Route-X PostgreSQL dump'], 'routex_restore_test.sql', {
      type: 'application/sql',
    });
    const fileInput = document.getElementById('restore-file-input') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [dummyFile] } });
    fireEvent.click(await screen.findByRole('button', { name: /Mulai Pemulihan Basis Data…/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ya, Pulihkan Sekarang/i }));

    await waitFor(() => {
      expect(api.system.backup.restore).toHaveBeenCalledWith(dummyFile);
    });
    // Cache TanStack Query dari basis data LAMA wajib dibuang dan
    // konfigurasi domain dimuat ulang dari basis data BARU.
    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalled();
      expect(vi.mocked(api.system.domain.get).mock.calls.length).toBeGreaterThan(panggilanDomainAwal);
    });
    clearSpy.mockRestore();
  });

  it('menangani penanganan error API dengan notifikasi query error / feedback', async () => {
    // Simulasikan kegagalan load settings
    vi.mocked(api.system.settings).mockRejectedValueOnce(new Error('Koneksi basis data terputus'));

    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Koneksi basis data terputus')).toBeInTheDocument();
    });

    // Cek tombol coba lagi
    expect(screen.getByRole('button', { name: /Coba Lagi/i })).toBeInTheDocument();
  });

  it('Sisa W4-B03: konten tiap tab dibatasi max-w-[660px] (patokan mockup Calm Console)', async () => {
    const { container } = render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    await waitFor(() => {
      expect(screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();
    });

    const pembatas = () => container.querySelector('.max-w-\\[660px\\]');

    // Tab bawaan: Domain & HTTPS (formulir).
    expect(pembatas()).not.toBeNull();

    // Performa & Cache (set-row).
    fireEvent.click(screen.getByRole('tab', { name: /Performa & Cache/i }));
    await waitFor(() => {
      expect(screen.getByText('Cache Respons Redis')).toBeInTheDocument();
    });
    expect(pembatas()).not.toBeNull();

    // Cadangan & Pemulihan (ringkasan set-row).
    fireEvent.click(screen.getByRole('tab', { name: /Cadangan & Pemulihan/i }));
    await waitFor(() => {
      expect(screen.getByText('Pencadangan & Pemulihan Basis Data (SQL)')).toBeInTheDocument();
    });
    expect(pembatas()).not.toBeNull();

    // Pengaturan Lanjutan (daftar parameter formulir).
    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));
    await waitFor(() => {
      expect(screen.getByText('Parameter Runtime')).toBeInTheDocument();
    });
    expect(pembatas()).not.toBeNull();
  });
});

// B-917 + B-1878: subnav Pengaturan adalah tab sejati (panel
// berganti) — pola tablist baku repo: role=tab + aria-selected +
// tabpanel terhubung, bukan warna/border saja.
describe('Settings — tablist subnav (B-917/B-1878)', () => {
  it('tab aktif ber-aria-selected true, lainnya false; klik memindahkan keadaan', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const domain = await screen.findByRole('tab', { name: /Domain & HTTPS/ });
    const cache = screen.getByRole('tab', { name: /Performa & Cache/ });
    expect(domain).toHaveAttribute('aria-selected', 'true');
    expect(cache).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(cache);
    expect(cache).toHaveAttribute('aria-selected', 'true');
    expect(domain).toHaveAttribute('aria-selected', 'false');
  });

  // B-1879: pasangan aria-controls tab ↔ role=tabpanel +
  // aria-labelledby terkunci eksplisit; tablist vertikal di lg:
  // ber-aria-orientation="vertical".
  it('tab terhubung ke tabpanel-nya dan tablist berorientasi vertikal', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const domain = await screen.findByRole('tab', { name: /Domain & HTTPS/ });
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    expect(domain).toHaveAttribute('aria-controls', 'settings-tabpanel-domain');
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'settings-tabpanel-domain');
    expect(panel).toHaveAttribute('aria-labelledby', 'settings-tab-domain');
    for (const [nama, kunci] of [
      [/Performa & Cache/, 'cache'],
      [/Cadangan & Pemulihan/, 'backup'],
      [/Pengaturan Lanjutan/, 'advanced'],
    ] as const) {
      const tab = screen.getByRole('tab', { name: nama });
      fireEvent.click(tab);
      expect(tab).toHaveAttribute('aria-controls', `settings-tabpanel-${kunci}`);
      const p = screen.getByRole('tabpanel');
      expect(p).toHaveAttribute('id', `settings-tabpanel-${kunci}`);
      expect(p).toHaveAttribute('aria-labelledby', `settings-tab-${kunci}`);
    }
  });
});

// B-947 (Putaran Bersih UI/UX #16): validasi kunci/awalan/nilai
// CreateSettingModal wajib tampil sebagai galat inline GalatField
// terasosiasi ke field-nya (pola B-812) — bukan toast saja dari handler
// induk. Pesan persis pesan toast lama.
describe('Settings — galat inline CreateSettingModal (B-947)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.settings).mockResolvedValue({ items: [...MOCK_SETTINGS] });
    vi.mocked(api.system.domain.get).mockResolvedValue({ ...MOCK_DOMAIN_CONFIG });
    vi.mocked(api.system.backup.status).mockResolvedValue({ ...MOCK_BACKUP_STATUS });
  });

  async function bukaModalParameter() {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    await waitFor(() => {
      expect(
        screen.getByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));
    await waitFor(() => {
      expect(screen.getByText('Parameter Runtime')).toBeInTheDocument();
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Tambah Parameter/i })[0]);
    await waitFor(() => {
      expect(screen.getByText('Kunci Parameter (Key) *')).toBeInTheDocument();
    });
  }

  it('kunci kosong → galat terhubung ke setting-key; awalan dicadangkan → setting-key; nilai kosong → setting-value', async () => {
    await bukaModalParameter();
    const kunci = screen.getByLabelText(/Kunci Parameter/);
    const nilai = screen.getByLabelText(/Nilai Parameter/);

    fireEvent.click(screen.getByRole('button', { name: /Simpan Parameter/i }));
    const galatKunci = await screen.findByText('Kunci parameter tidak boleh kosong.');
    expect(galatKunci.id).toBe('setting-key-galat');
    expect(galatKunci).toHaveAttribute('role', 'alert');
    expect(kunci).toHaveAttribute('aria-invalid', 'true');
    expect(kunci.getAttribute('aria-describedby')).toContain('setting-key-galat');
    // Petunjuk statis tetap dirujuk bersama galat.
    expect(kunci.getAttribute('aria-describedby')).toContain('setting-key-hint');

    fireEvent.change(kunci, { target: { value: 'system:foo' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Parameter/i }));
    const galatCadangan = await screen.findByText(/dicadangkan untuk modul internal/);
    expect(galatCadangan.id).toBe('setting-key-galat');

    fireEvent.change(kunci, { target: { value: 'custom:baru' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Parameter/i }));
    const galatNilai = await screen.findByText(/Nilai parameter tidak boleh kosong/);
    expect(galatNilai.id).toBe('setting-value-galat');
    expect(galatNilai).toHaveAttribute('role', 'alert');
    expect(nilai).toHaveAttribute('aria-invalid', 'true');
    expect(nilai.getAttribute('aria-describedby')).toContain('setting-value-galat');
  });
});

// PR-F6 — FE-32 (issue #49): loadDomainConfig membungkus setter
// dalam `if (res.domain)` sehingga sesudah domain Cloudflare
// dilepas, inputMode tertinggal 'cloudflare' (domainConfig.mode
// sudah 'letsencrypt') dan penjaga navigasi kotor macet. Uji ini
// memuat konfigurasi cloudflare, melepas domain, lalu memastikan
// mode kembali ke Let's Encrypt sesudah muat ulang.
describe('Settings — reset inputMode sesudah domain dilepas (FE-32, PR-F6)', () => {
  // Temuan Neon ronde 1: blok ini berada di luar beforeEach blok
  // describe saudara — mock domain.get wajib disetel ulang di sini
  // agar tidak tertinggal mengembalikan CONFIG_KOSONG bagi blok
  // uji lain (dan agar urutan acak tidak mengubah hasil).
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.settings).mockResolvedValue({ items: [...MOCK_SETTINGS] });
    vi.mocked(api.system.domain.get).mockResolvedValue({ ...MOCK_DOMAIN_CONFIG });
    vi.mocked(api.system.backup.status).mockResolvedValue({ ...MOCK_BACKUP_STATUS });
  });

  it('lepas domain mereset mode SSL ke letsencrypt, bukan macet di cloudflare', async () => {
    const CONFIG_KOSONG: DomainConfig = {
      domain: '',
      mode: 'letsencrypt',
      status: 'unconfigured',
      public_url: '',
      base_url: '',
      server_ip: '203.0.113.10',
      dns_matched: false,
    };
    vi.mocked(api.system.domain.get)
      .mockResolvedValueOnce({ ...MOCK_DOMAIN_CONFIG, mode: 'cloudflare' })
      .mockResolvedValueOnce({ ...CONFIG_KOSONG });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Settings />
      </QueryClientProvider>,
    );

    // Konfigurasi cloudflare termuat: pemilih menampilkan Cloudflare.
    await waitFor(() => {
      const pemilih = screen.getByLabelText(/Metode Penyedia SSL/) as HTMLButtonElement;
      expect(pemilih.textContent).toContain('Cloudflare Proxy');
    });

    // Lepas domain → delete sukses → loadDomainConfig memuat
    // konfigurasi kosong (mode letsencrypt).
    fireEvent.click(screen.getByRole('button', { name: /Lepas Domain/i }));
    await waitFor(() => {
      expect(screen.getByText(/Domain kustom berhasil dilepas/)).toBeInTheDocument();
    });
    await waitFor(() => {
      const pemilih = screen.getByLabelText(/Metode Penyedia SSL/) as HTMLButtonElement;
      expect(pemilih.textContent).toContain("Let's Encrypt");
    });
    expect(
      (screen.getByLabelText(/Metode Penyedia SSL/) as HTMLButtonElement).textContent,
    ).not.toContain('Cloudflare Proxy');
  });
});
