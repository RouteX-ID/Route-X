import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Settings } from './Settings';
import { api } from '../api/client';
import type { DomainConfig, BackupStatusResponse } from '../types';

// Spek bukti Putaran #38 W-D — B-1444.
// Backend restore menerbitkan BackupRestoreResponse{status,
// safety_database, schema_version, peringatan} — `peringatan` terisi
// bila restore berhasil TETAPI langkah pendamping wajibnya gagal
// (B-475: siraman response cache). Tipe klien api.system.backup.restore
// hanya menyatakan {status} dan Settings menyatakan sukses murni,
// jadi peringatan itu hilang senyap: operator diberi tahu restore
// bersih padahal ada kegagalan pendamping yang harus ia tahu.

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

const MOCK_SETTINGS = [
  { key: 'custom:timeout_threshold', value: 5000, description: 'Custom global timeout' },
];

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

const PERINGATAN = 'siraman response cache sesudah restore gagal: redis tidak terjangkau';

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
      settings: vi.fn(async () => ({ items: MOCK_SETTINGS })),
      updateSetting: vi.fn(async () => {}),
      deleteSetting: vi.fn(async () => {}),
      cacheStats: vi.fn(async () => ({ enabled: true, ttl_seconds: 3600, total_entries: 5, hits: 3, misses: 1 })),
      domain: {
        get: vi.fn(async () => MOCK_DOMAIN_CONFIG),
        update: vi.fn(async () => ({ ...MOCK_DOMAIN_CONFIG, message: 'ok' })),
        delete: vi.fn(async () => ({ status: 'ok' })),
      },
      backup: {
        status: vi.fn(async () => MOCK_BACKUP_STATUS),
        download: vi.fn(async () => {}),
        // Bentuk persis BackupRestoreResponse backend dengan peringatan.
        restore: vi.fn(async () => ({
          status: 'restored',
          safety_database: 'routex_safety_pb38',
          schema_version: 28,
          peringatan: PERINGATAN,
        })),
      },
    },
  },
}));

describe('Settings B-1444 — peringatan restore tidak boleh hilang', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('B-1444: restore berhasil DENGAN peringatan pendamping → peringatan tampil ke operator (toast/feedback), bukan sukses murni senyap', async () => {
    render(<QueryClientProvider client={new QueryClient()}><Settings /></QueryClientProvider>);

    fireEvent.click(await screen.findByRole('tab', { name: /Cadangan & Pemulihan/i }));
    expect(await screen.findByText('Pencadangan & Pemulihan Basis Data (SQL)')).toBeInTheDocument();

    const dummyFile = new File(['-- dump'], 'routex_restore_pb38.sql', { type: 'application/sql' });
    const fileInput = document.getElementById('restore-file-input') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [dummyFile] } });

    fireEvent.click(await screen.findByRole('button', { name: /Mulai Pemulihan Basis Data…/i }));
    expect(await screen.findByText('Konfirmasi Pemulihan Basis Data')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ya, Pulihkan Sekarang/i }));

    // Kontrol positif: restore benar-benar terpanggil dan selesai.
    await waitFor(() => {
      expect(api.system.backup.restore).toHaveBeenCalledWith(dummyFile);
    });
    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalled();
    });

    // Perilaku benar: teks peringatan dari backend menjangkau operator —
    // lewat toast peringatan/galat ATAU umpan balik menetap di tab.
    const dariToast = [...mockToast.warn.mock.calls, ...mockToast.error.mock.calls, ...mockToast.info.mock.calls]
      .flat()
      .join(' ');
    const dariLayar = document.body.textContent || '';
    expect(dariToast.includes(PERINGATAN) || dariLayar.includes(PERINGATAN)).toBe(true);
  });
});
