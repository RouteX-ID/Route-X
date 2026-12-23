import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from './Settings';
import { api } from '../api/client';
import type { DomainConfig, BackupStatusResponse } from '../types';

// FASE 36 — B-716/B-717/B-718 (W4-K5/K6/K7, Putaran Bersih
// #23): sensus mekanis gerbang aksi tulis Settings per TAB ×
// sumber. Halaman Settings belum pernah masuk enumerasi
// gerbang putaran mana pun sebelum #23; probe menemukan
// Simpan/Hapus parameter (tab Lanjutan), Lepas Domain (tab
// Domain), dan Kosongkan Cache (tab Cache — sisa gerbang
// parsial B-650) tetap menembak dari keadaan basi. Fase 36
// menggerbang ketiganya di tombol DAN handler.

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
  { key: 'custom:timeout_threshold', value: 5000, description: 'Custom global timeout' },
  { key: 'cli:config:version', value: '1.2.0', description: 'CLI Subsystem Config' },
  { key: 'system:instance_id', value: 'rtx-prod-01', description: 'Internal System ID' },
];

const MOCK_CACHE_STATS = {
  enabled: true,
  ttl_seconds: 3600,
  total_entries: 5,
  hits: 3,
  misses: 1,
  hit_ratio: 0.75,
};

const mockConfirmModal = vi.fn(async () => true);

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: mockConfirmModal })) };
});

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      system: {
        settings: vi.fn(async () => ({ items: MOCK_SETTINGS })),
        updateSetting: vi.fn(async () => {}),
        deleteSetting: vi.fn(async () => {}),
        cacheStats: vi.fn(async () => MOCK_CACHE_STATS),
        updateCacheSettings: vi.fn(async () => ({})),
        flushCache: vi.fn(async () => ({ status: 'ok' })),
        domain: {
          get: vi.fn(async () => MOCK_DOMAIN_CONFIG),
          update: vi.fn(async (payload: { domain: string; mode: string }) => ({
            ...MOCK_DOMAIN_CONFIG,
            domain: payload.domain,
            mode: payload.mode,
            message: 'Domain berhasil diverifikasi!',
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
  };
});

describe('Settings — sensus gerbang aksi tulis per tab atas keadaan basi (B-716/B-717/B-718)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirmModal.mockResolvedValue(true);
    vi.mocked(api.system.settings).mockResolvedValue({ items: [...MOCK_SETTINGS] });
    vi.mocked(api.system.domain.get).mockResolvedValue({ ...MOCK_DOMAIN_CONFIG });
    vi.mocked(api.system.backup.status).mockResolvedValue({ ...MOCK_BACKUP_STATUS });
    vi.mocked(api.system.cacheStats).mockResolvedValue({ ...MOCK_CACHE_STATS });
  });

  it('B-716: muat ulang settings gagal sesudah Tambah Parameter → Simpan Perubahan + Hapus baris TERKUNCI', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    expect(await screen.findByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));
    expect(await screen.findByText('custom:timeout_threshold')).toBeInTheDocument();
    // Tahap 5 Sistem: nilai dan aksinya di drawer per parameter.
    fireEvent.click(screen.getByRole('button', { name: 'Ubah parameter custom:timeout_threshold' }));
    expect(screen.getByRole('button', { name: 'Simpan Perubahan' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hapus' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup panel' }));

    // Induksi basi: Tambah Parameter berhasil (updateSetting
    // lolos) lalu loadSettings() penuh yang dipicu sesudahnya
    // GAGAL — daftar lama tetap tampil sebagai data terakhir.
    vi.mocked(api.system.settings).mockRejectedValue(new Error('daftar settings 502'));
    fireEvent.click(screen.getAllByRole('button', { name: /Tambah Parameter/i })[0]);
    expect(await screen.findByText('Kunci Parameter (Key) *')).toBeInTheDocument();
    // Putaran #60 (K-1): penyeleksi diselaraskan ke placeholder
    // catatan netral — contoh kunci fungsional lama menyiratkan
    // kunci kustom diterapkan sistem, padahal tidak dibaca.
    // W11-01/W11-03 (B-1621): kedua placeholder dipersingkat lagi
    // (terpotong pada fon 16px anti-zoom) — penyeleksi mengikuti.
    fireEvent.change(screen.getByPlaceholderText(/catatan:jadwal-pemeliharaan/i), {
      target: { value: 'feature:smart_routing' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Fungsi atau tujuan parameter…/i), {
      target: { value: 'Enable smart routing engine' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Masukkan teks biasa, angka, boolean, atau format JSON…/i), {
      target: { value: 'true' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Parameter/i }));
    await waitFor(() => {
      expect(api.system.updateSetting).toHaveBeenCalledWith(
        'feature:smart_routing',
        'true',
        'Enable smart routing engine',
      );
    });

    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah parameter custom:timeout_threshold' }));
    const simpan = screen.getByRole('button', { name: 'Simpan Perubahan' });
    expect(simpan).toBeDisabled();
    fireEvent.click(simpan);
    expect(api.system.updateSetting).toHaveBeenCalledTimes(1);
    const hapus = screen.getByRole('button', { name: 'Hapus' });
    expect(hapus).toBeDisabled();
    fireEvent.click(hapus);
    expect(api.system.deleteSetting).not.toHaveBeenCalled();
  });

  it('Sisa W4-B04: muat ulang settings gagal sesudah sukses → penanda data terakhir BERCAP WAKTU tampil dan baris lama tetap ada', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    expect(await screen.findByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Pengaturan Lanjutan/i }));
    expect(await screen.findByText('custom:timeout_threshold')).toBeInTheDocument();
    // Keadaan sehat: belum ada penanda basi.
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();

    // Segarkan daftar parameter GAGAL — daftar lama tetap tampil
    // dan penandanya kini mencantumkan waktu muat-sukses terakhir.
    vi.mocked(api.system.settings).mockRejectedValue(new Error('daftar settings 502'));
    fireEvent.click(screen.getByRole('button', { name: 'Segarkan' }));

    const penanda = await screen.findByText(/data terakhir yang berhasil dimuat pada/);
    expect(penanda).toHaveTextContent(/bukan keadaan terukur saat ini/);
    expect(screen.getByText('custom:timeout_threshold')).toBeInTheDocument();
  });

  it('B-717: Segarkan konfigurasi domain gagal → Lepas Domain TERKUNCI dan delete tidak terkirim', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const lepas = await screen.findByRole('button', { name: /Lepas Domain/i });
    expect(lepas).not.toBeDisabled();

    vi.mocked(api.system.domain.get).mockRejectedValue(new Error('domain 502'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan/ }));
    // Cabang basi B-546: konfigurasi lama tampil + penanda
    // "Segarkan terakhir gagal" menetap.
    expect(
      await screen.findByText(/Segarkan terakhir gagal: domain 502/),
    ).toBeInTheDocument();

    const lepasBasi = screen.getByRole('button', { name: /Lepas Domain/i });
    expect(lepasBasi).toBeDisabled();
    fireEvent.click(lepasBasi);
    expect(api.system.domain.delete).not.toHaveBeenCalled();
  });

  it('B-718: Nonaktifkan Cache berhasil lalu statistik gagal dimuat ulang → Kosongkan Cache TERKUNCI (menutup sisa B-650)', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    expect(await screen.findByText('Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Performa & Cache/i }));
    expect(await screen.findByRole('button', { name: 'Kosongkan Cache' })).not.toBeDisabled();

    // Induksi basi persis probe W4-K7: Nonaktifkan berhasil di
    // server, muat ulang statistik sesudahnya gagal.
    vi.mocked(api.system.cacheStats).mockRejectedValue(new Error('statistik cache 502'));
    fireEvent.click(screen.getByRole('button', { name: 'Nonaktifkan Cache' }));
    await waitFor(() => {
      expect(api.system.updateCacheSettings).toHaveBeenCalledWith(false, 3600);
    });
    expect(await screen.findByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();

    const kosongkan = screen.getByRole('button', { name: 'Kosongkan Cache' });
    expect(kosongkan).toBeDisabled();
    fireEvent.click(kosongkan);
    expect(api.system.flushCache).not.toHaveBeenCalled();
  });

  it('PR-8 ronde 4 (sensus PR8-R4-1): DELETE domain selesai, refresh konfigurasi tertunda → Lepas Domain TERKUNCI, DELETE tepat 1x', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const lepas = await screen.findByRole('button', { name: /Lepas Domain/i });
    expect(lepas).not.toBeDisabled();

    let selesaikan!: (v: DomainConfig) => void;
    vi.mocked(api.system.domain.get).mockImplementationOnce(
      () => new Promise<DomainConfig>((r) => { selesaikan = r; }),
    );
    fireEvent.click(lepas);
    await waitFor(() => expect(api.system.domain.delete).toHaveBeenCalledTimes(1));

    // Refresh tertunda: konfigurasi lama (berdomain) masih
    // tampil, tombol terkunci dan klik kedua ditolak handler.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Lepas Domain/i })).toBeDisabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Lepas Domain/i }));
    expect(api.system.domain.delete).toHaveBeenCalledTimes(1);
    expect(mockConfirmModal).toHaveBeenCalledTimes(1);

    selesaikan({ ...MOCK_DOMAIN_CONFIG, domain: '', status: 'unconfigured' });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Lepas Domain/i })).toBeNull(),
    );
    expect(api.system.domain.delete).toHaveBeenCalledTimes(1);
  });

  it('PR-8 ronde 5: DELETE domain tertunda → Segarkan TERKUNCI, tidak ada GET pra-hapus, domain tidak muncul lagi', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const lepas = await screen.findByRole('button', { name: /Lepas Domain/i });
    const panggilanGetAwal = vi.mocked(api.system.domain.get).mock.calls.length;

    let selesaikanDelete!: (v: { status: string }) => void;
    vi.mocked(api.system.domain.delete).mockImplementationOnce(
      () => new Promise<{ status: string }>((r) => { selesaikanDelete = r; }),
    );
    fireEvent.click(lepas);
    await waitFor(() => expect(api.system.domain.delete).toHaveBeenCalledTimes(1));

    // Selama DELETE tertunda Segarkan nonaktif dan kliknya tidak
    // memulai GET yang bisa menangkap konfigurasi pra-hapus.
    const segarkan = screen.getByRole('button', { name: /Segarkan/ });
    expect(segarkan).toBeDisabled();
    fireEvent.click(segarkan);
    expect(vi.mocked(api.system.domain.get).mock.calls.length).toBe(panggilanGetAwal);

    vi.mocked(api.system.domain.get).mockResolvedValue({
      ...MOCK_DOMAIN_CONFIG, domain: '', status: 'unconfigured',
    });
    await act(async () => { selesaikanDelete({ status: 'ok' }); });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Lepas Domain/i })).toBeNull(),
    );
    expect(api.system.domain.delete).toHaveBeenCalledTimes(1);
  });

  it('UI14: DELETE domain tertunda → simpan (klik + submit Enter) terkunci, hanya satu mutasi berjalan', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const lepas = await screen.findByRole('button', { name: /Lepas Domain/i });

    let selesaikanDelete!: (v: { status: string }) => void;
    vi.mocked(api.system.domain.delete).mockImplementationOnce(
      () => new Promise<{ status: string }>((r) => { selesaikanDelete = r; }),
    );
    fireEvent.click(lepas);
    await waitFor(() => expect(api.system.domain.delete).toHaveBeenCalledTimes(1));

    // Selama DELETE belum selesai, simpan domain valid tidak boleh
    // ikut berjalan — baik lewat tombol maupun submit formulir.
    const simpan = screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i });
    expect(simpan).toBeDisabled();
    fireEvent.click(simpan);
    const formulir = simpan.closest('form');
    expect(formulir).not.toBeNull();
    fireEvent.submit(formulir!);
    expect(api.system.domain.update).not.toHaveBeenCalled();

    // Sesudah DELETE selesai + sinkron ulang, simpan pulih.
    vi.mocked(api.system.domain.get).mockResolvedValue({
      ...MOCK_DOMAIN_CONFIG, domain: '', status: 'unconfigured',
    });
    await act(async () => { selesaikanDelete({ status: 'ok' }); });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Lepas Domain/i })).toBeNull(),
    );
    fireEvent.change(screen.getByLabelText(/Nama Domain/i), {
      target: { value: 'baru.routex.io' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verifikasi & Aktifkan HTTPS/i }));
    await waitFor(() => expect(api.system.domain.update).toHaveBeenCalledTimes(1));
  });

  it('UI14: simpan domain tertunda → Lepas Domain terkunci; sesudah selesai lepas pulih', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const simpan = await screen.findByRole('button', { name: /Perbarui & Verifikasi Domain/i });

    let selesaikanSimpan!: (v: DomainConfig) => void;
    vi.mocked(api.system.domain.update).mockImplementationOnce(
      () => new Promise<DomainConfig>((r) => { selesaikanSimpan = r; }),
    );
    fireEvent.click(simpan);
    await waitFor(() => expect(api.system.domain.update).toHaveBeenCalledTimes(1));

    const lepas = screen.getByRole('button', { name: /Lepas Domain/i });
    expect(lepas).toBeDisabled();
    fireEvent.click(lepas);
    expect(mockConfirmModal).not.toHaveBeenCalled();
    expect(api.system.domain.delete).not.toHaveBeenCalled();

    await act(async () => { selesaikanSimpan({ ...MOCK_DOMAIN_CONFIG }); });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Lepas Domain/i })).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Lepas Domain/i }));
    await waitFor(() => expect(api.system.domain.delete).toHaveBeenCalledTimes(1));
  });

  it('UI14: konfirmasi lepas dibatalkan → kunci mutasi lepas, simpan dapat berjalan', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const lepas = await screen.findByRole('button', { name: /Lepas Domain/i });

    mockConfirmModal.mockResolvedValueOnce(false);
    fireEvent.click(lepas);
    await waitFor(() => expect(mockConfirmModal).toHaveBeenCalledTimes(1));
    expect(api.system.domain.delete).not.toHaveBeenCalled();

    const simpan = screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i });
    await waitFor(() => expect(simpan).not.toBeDisabled());
    fireEvent.click(simpan);
    await waitFor(() => expect(api.system.domain.update).toHaveBeenCalledTimes(1));
  });

  it('UI14 zip kedua: DELETE selesai tetapi GET sinkronisasi tertunda → simpan tetap terkunci sampai GET selesai', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const lepas = await screen.findByRole('button', { name: /Lepas Domain/i });
    let selesaikanGet!: (v: DomainConfig) => void;
    vi.mocked(api.system.domain.get).mockImplementationOnce(
      () => new Promise<DomainConfig>((r) => { selesaikanGet = r; }),
    );
    fireEvent.click(lepas);
    await waitFor(() => expect(api.system.domain.delete).toHaveBeenCalledTimes(1));
    // GET lanjutan masih tertunda: kunci mutasi belum lepas.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i })).toBeDisabled(),
    );
    const simpan = screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i });
    fireEvent.change(screen.getByLabelText(/Nama Domain/i), {
      target: { value: 'baru.routex.io' },
    });
    fireEvent.submit(simpan.closest('form')!);
    expect(api.system.domain.update).not.toHaveBeenCalled();

    await act(async () => {
      selesaikanGet({ ...MOCK_DOMAIN_CONFIG, domain: '', status: 'unconfigured' });
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Lepas Domain/i })).toBeNull(),
    );
    const simpanBaru = screen.getByRole('button', { name: /Verifikasi & Aktifkan HTTPS/i });
    await waitFor(() => expect(simpanBaru).not.toBeDisabled());
  });

  it('UI14 zip kedua: segarkan domain tertunda (memuat) → simpan terkunci di tombol dan handler', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const simpan = await screen.findByRole('button', { name: /Perbarui & Verifikasi Domain/i });
    await waitFor(() => expect(simpan).not.toBeDisabled());
    let selesaikanGet!: (v: DomainConfig) => void;
    vi.mocked(api.system.domain.get).mockImplementationOnce(
      () => new Promise<DomainConfig>((r) => { selesaikanGet = r; }),
    );
    fireEvent.click(screen.getByRole('button', { name: /Segarkan/ }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i })).toBeDisabled(),
    );
    fireEvent.submit(screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i }).closest('form')!);
    expect(api.system.domain.update).not.toHaveBeenCalled();
    await act(async () => { selesaikanGet({ ...MOCK_DOMAIN_CONFIG }); });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i })).not.toBeDisabled(),
    );
  });

  it('UI14 zip kedua: data domain basi (segarkan gagal) → simpan terkunci seperti lepas', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    const simpan = await screen.findByRole('button', { name: /Perbarui & Verifikasi Domain/i });
    await waitFor(() => expect(simpan).not.toBeDisabled());
    vi.mocked(api.system.domain.get).mockRejectedValue(new Error('domain 502'));
    fireEvent.click(screen.getByRole('button', { name: /Segarkan/ }));
    expect(await screen.findByText(/Segarkan terakhir gagal: domain 502/)).toBeInTheDocument();
    const simpanBasi = screen.getByRole('button', { name: /Perbarui & Verifikasi Domain/i });
    expect(simpanBasi).toBeDisabled();
    fireEvent.submit(simpanBasi.closest('form')!);
    expect(api.system.domain.update).not.toHaveBeenCalled();
  });
});
