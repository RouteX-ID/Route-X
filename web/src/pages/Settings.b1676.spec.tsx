import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from './Settings';
import { api } from '../api/client';
import type { DomainConfig, BackupStatusResponse, ResetDataResponse } from '../types';

// Spec alur penuh fitur Reset Data (B-1676) di halaman Pengaturan:
// zona bahaya → modal ketik-ulang → API terpanggil dengan lingkup +
// konfirmasi yang benar → umpan balik menetap menyebut berkas
// cadangan pra-reset. Mock API meniru pola Settings.spec.tsx.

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
};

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

vi.mock('../api/client', () => ({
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
      settings: vi.fn(async () => ({ items: [] })),
      updateSetting: vi.fn(async () => {}),
      deleteSetting: vi.fn(async () => {}),
      cacheStats: vi.fn(async () => ({
        enabled: true,
        ttl_seconds: 3600,
        total_entries: 0,
        hits: 0,
        misses: 0,
        hit_ratio: 0,
      })),
      domain: {
        get: vi.fn(async () => MOCK_DOMAIN_CONFIG),
        update: vi.fn(async () => MOCK_DOMAIN_CONFIG),
        delete: vi.fn(async () => ({ status: 'ok' })),
      },
      backup: {
        status: vi.fn(async () => MOCK_BACKUP_STATUS),
        download: vi.fn(async () => {}),
        restore: vi.fn(async () => ({ status: 'ok' })),
        resetData: vi.fn(async () => ({
          status: 'success',
          scope: 'operasional',
          backup_file: 'routex_reset_operasional_20261125_120000.sql.gz',
          backup_size_bytes: 2048,
          counts: { requests: 10 },
        })),
      },
    },
  },
}));

describe('Settings — alur Reset Data (B-1676)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.backup.status).mockResolvedValue({ ...MOCK_BACKUP_STATUS });
    vi.mocked(api.system.backup.resetData).mockResolvedValue({
      status: 'success',
      scope: 'operasional',
      backup_file: 'routex_reset_operasional_20261125_120000.sql.gz',
      backup_size_bytes: 2048,
      counts: { requests: 10 },
    });
  });

  it('reset operasional: modal → ketik RESET → API terpanggil → umpan balik menyebut cadangan', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Operasional…' }));

    const kolom = await screen.findByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    fireEvent.click(screen.getByRole('button', { name: /Ya, Reset Data Operasional/ }));

    await waitFor(() => {
      expect(api.system.backup.resetData).toHaveBeenCalledWith('operasional', 'RESET');
    });
    expect(
      await screen.findByText(/Cadangan pra-reset tersimpan di server sebagai routex_reset_operasional_20261125_120000\.sql\.gz/),
    ).toBeInTheDocument();
    expect(mockToast.success).toHaveBeenCalled();
  });

  it('eksekusi ganda sangat cepat hanya memanggil API sekali (penjaga re-entrancy)', async () => {
    let lepaskan: (nilai: ResetDataResponse) => void = () => {};
    vi.mocked(api.system.backup.resetData).mockImplementation(
      () =>
        new Promise<ResetDataResponse>((resolve) => {
          lepaskan = resolve;
        }),
    );
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Operasional…' }));

    const kolom = await screen.findByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    const tombol = screen.getByRole('button', { name: /Ya, Reset Data Operasional/ });
    fireEvent.click(tombol);
    fireEvent.click(tombol);

    expect(api.system.backup.resetData).toHaveBeenCalledTimes(1);
    lepaskan({
      status: 'success',
      scope: 'operasional',
      backup_file: 'routex_reset_operasional_20261125_120000.sql.gz',
      backup_size_bytes: 2048,
      counts: { requests: 10 },
    });
    expect(
      await screen.findByText(/Cadangan pra-reset tersimpan di server sebagai routex_reset_operasional_20261125_120000\.sql\.gz/),
    ).toBeInTheDocument();
  });

  it('reset pabrik: lingkup yang terkirim adalah pabrik', async () => {
    vi.mocked(api.system.backup.resetData).mockResolvedValue({
      status: 'success',
      scope: 'pabrik',
      backup_file: 'routex_reset_pabrik_20261125_120000.sql.gz',
      backup_size_bytes: 2048,
      counts: { providers: 4 },
    });
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Pabrik…' }));

    const kolom = await screen.findByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    fireEvent.click(screen.getByRole('button', { name: /Ya, Reset Pabrik Sekarang/ }));

    await waitFor(() => {
      expect(api.system.backup.resetData).toHaveBeenCalledWith('pabrik', 'RESET');
    });
  });

  it('peringatan pendamping: toast.warn terpanggil dan umpan balik warning tetap menyebut berkas cadangan', async () => {
    vi.mocked(api.system.backup.resetData).mockResolvedValue({
      status: 'success',
      scope: 'operasional',
      backup_file: 'routex_reset_operasional_20261125_120000.sql.gz',
      backup_size_bytes: 2048,
      counts: { requests: 10 },
      peringatan: 'Data berhasil direset, tetapi cache respons gagal dikosongkan.',
    });
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Operasional…' }));

    const kolom = await screen.findByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    fireEvent.click(screen.getByRole('button', { name: /Ya, Reset Data Operasional/ }));

    await waitFor(() => {
      expect(mockToast.warn).toHaveBeenCalledWith(
        'Data berhasil direset, tetapi cache respons gagal dikosongkan.',
        'Reset Selesai Dengan Peringatan',
      );
    });
    expect(
      await screen.findByText(/cache respons gagal dikosongkan\. Cadangan pra-reset tersimpan di server sebagai routex_reset_operasional_20261125_120000\.sql\.gz/),
    ).toBeInTheDocument();
  });

  it('kegagalan API: umpan balik galat menetap di tab dan API tidak dipanggil ulang', async () => {
    vi.mocked(api.system.backup.resetData).mockRejectedValue(new Error('cadangan gagal ditulis'));
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Operasional…' }));

    const kolom = await screen.findByLabelText(/Ketik RESET untuk mengonfirmasi/);
    fireEvent.change(kolom, { target: { value: 'RESET' } });
    fireEvent.click(screen.getByRole('button', { name: /Ya, Reset Data Operasional/ }));

    expect(await screen.findByText(/Gagal mereset data: cadangan gagal ditulis/)).toBeInTheDocument();
    expect(mockToast.error).toHaveBeenCalled();
    expect(api.system.backup.resetData).toHaveBeenCalledTimes(1);
    // Modal ikut tertutup pada kegagalan — operator tidak dibiarkan
    // menatap dialog konfirmasi yang aksinya sudah gagal.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
