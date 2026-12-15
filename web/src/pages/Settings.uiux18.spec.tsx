import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from './Settings';
import { api } from '../api/client';
import type { BackupStatusResponse, DomainConfig } from '../types';

// B-1023 (Putaran Bersih UI/UX #18, Lane 3 K-05): pemulihan cadangan —
// validasi berkas (.sql/.gz/>50MB) hanya toast dan galat restore hanya
// toast, padahal slot umpan balik menetap `backupFeedback` di BackupTab
// ada tetapi tak pernah diisi non-null. Spec ini MERAH di basis
// (tak ada umpan balik menetap sesudah validasi/restore gagal) dan
// HIJAU sesudah slot itu dipakai. Pola mock mengikuti Settings.spec.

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

const mockToast = { success: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() };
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
      },
    },
  },
}));

const keTabBackup = async () => {
  render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);
  await waitFor(() => {
    expect(
      screen.getByText(
        'Pengaturan gateway: domain dan HTTPS, performa dan cache, cadangan dan pemulihan, serta parameter runtime.',
      ),
    ).toBeInTheDocument();
  });
  fireEvent.click(screen.getByRole('tab', { name: /Cadangan & Pemulihan/i }));
  await waitFor(() => {
    expect(screen.getByText('Pencadangan & Pemulihan Basis Data (SQL)')).toBeInTheDocument();
  });
  return document.getElementById('restore-file-input') as HTMLInputElement;
};

describe('Settings — umpan balik menetap pemulihan cadangan (B-1023)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.backup.status).mockResolvedValue({ ...MOCK_BACKUP_STATUS });
    vi.mocked(api.system.backup.restore).mockResolvedValue({ status: 'ok' });
  });

  it('berkas format salah: backupFeedback terisi galat menetap role="alert", berkas tidak terpilih', async () => {
    const input = await keTabBackup();
    const berkas = new File(['isi'], 'cadangan.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [berkas] } });

    const umpan = await screen.findByText('Berkas cadangan harus berupa format .sql atau .sql.gz');
    expect(umpan.closest('[role="alert"]')).not.toBeNull();
    // Berkas tertolak tidak boleh tampil sebagai terpilih.
    expect(screen.queryByText('cadangan.txt')).toBeNull();
    expect(screen.getByRole('button', { name: /Pilih Berkas Dahulu/i })).toBeDisabled();
  });

  it('berkas melebihi 50 MB: backupFeedback terisi galat ukuran menetap', async () => {
    const input = await keTabBackup();
    const besar = new File(['x'], 'cadangan.sql', { type: 'application/sql' });
    Object.defineProperty(besar, 'size', { value: 51 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [besar] } });

    const umpan = await screen.findByText('Ukuran berkas melebihi batas 50 MB.');
    expect(umpan.closest('[role="alert"]')).not.toBeNull();
  });

  it('restore gagal di server: galat menetap di slot backupFeedback, bukan hanya toast', async () => {
    vi.mocked(api.system.backup.restore).mockRejectedValue(new Error('dump rusak'));
    const input = await keTabBackup();
    const berkas = new File(['-- dump'], 'cadangan.sql', { type: 'application/sql' });
    fireEvent.change(input, { target: { files: [berkas] } });

    const tombolMulai = await screen.findByRole('button', { name: /Mulai Pemulihan Basis Data…/i });
    fireEvent.click(tombolMulai);

    // Modal konfirmasi destruktif: konfirmasi pemulihan.
    const konfirmasi = await screen.findByRole('button', { name: /Ya, Pulihkan Sekarang/i });
    fireEvent.click(konfirmasi);

    const umpan = await screen.findByText(/Gagal memulihkan basis data: dump rusak/);
    expect(umpan.closest('[role="alert"]')).not.toBeNull();
    expect(api.system.backup.restore).toHaveBeenCalledWith(berkas);
  });
});
