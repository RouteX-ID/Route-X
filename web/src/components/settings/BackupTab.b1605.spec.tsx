import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { BackupTab } from './BackupTab';

// Spek pengunci B-1605: ukuran berkas cadangan server ditampilkan dari
// byte mentah DTO (file_size_bytes) lewat formatByte id-ID — bukan lagi
// string terformat server berdesimal titik ("273.5 KB"). 280064 byte =
// tepat 273,5 KB, angka yang sama dengan contoh cacatnya.

const propsDasar = {
  exportFormat: 'sql.gz' as const,
  selectedBackupFile: null,
  isRestoring: false,
  backupFeedback: null,
  fileInputRef: createRef<HTMLInputElement>(),
  setExportFormat: vi.fn(),
  onRefresh: vi.fn(),
  onFileChange: vi.fn(),
  onOpenRestoreModal: vi.fn(),
  onExport: vi.fn(),
  isExporting: false,
  onOpenResetModal: vi.fn(),
};

describe('BackupTab — ukuran cadangan server dari byte mentah (B-1605)', () => {
  it('file_size_bytes 280064 tampil "273,5 KB" id-ID, bukan "273.5 KB"', () => {
    render(
      <BackupTab
        {...propsDasar}
        backupStatus={{
          database_name: 'routex_prod',
          database_size: '12 MB',
          database_bytes: 12582912,
          total_tables: 40,
          models_count: 3,
          providers_count: 2,
          routing_rules_count: 1,
          api_keys_count: 4,
          last_server_backup: {
            file_name: 'routex_backup_20261121_000000.sql.gz',
            file_size_bytes: 280064,
            created_at: '2026-11-21T00:00:00Z',
          },
        }}
        isBackupLoading={false}
        backupError={null}
      />
    );
    expect(screen.getByText('273,5 KB')).toBeInTheDocument();
    expect(screen.queryByText('273.5 KB')).toBeNull();
  });
});
