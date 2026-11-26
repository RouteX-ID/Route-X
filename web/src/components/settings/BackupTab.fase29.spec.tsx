import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { BackupTab } from './BackupTab';

// B-638 (Fase 29): sel hitungan yang tampil dari backupStatus LAMA
// saat segarkan gagal wajib berpenanda "data terakhir" persisten ala
// B-546 (DomainTab) — angka basi tidak boleh dibaca sebagai keadaan
// terukur saat ini.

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

const statusBasi = {
  database_name: 'routex_prod',
  database_size: '12 MB',
  database_bytes: 12582912,
  total_tables: 42,
  models_count: 3,
  providers_count: 2,
  routing_rules_count: 1,
  api_keys_count: 4,
};

describe('BackupTab — penanda data terakhir saat segarkan gagal (B-638)', () => {
  it('backupStatus basi + error → penanda "data terakhir" tampil, angka lama tetap tampil tetapi berpenanda', () => {
    render(
      <BackupTab
        {...propsDasar}
        backupStatus={statusBasi}
        isBackupLoading={false}
        backupError="jaringan putus"
      />
    );
    expect(screen.getByText(/Gagal memuat status cadangan/)).toBeInTheDocument();
    expect(screen.getByText('42 Tabel')).toBeInTheDocument();
    expect(screen.getByText(/data terakhir yang berhasil dimuat/)).toBeInTheDocument();
  });

  it('data segar tanpa error → penanda "data terakhir" absen', () => {
    render(
      <BackupTab
        {...propsDasar}
        backupStatus={statusBasi}
        isBackupLoading={false}
        backupError={null}
      />
    );
    expect(screen.getByText('42 Tabel')).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });

  it('error tanpa backupStatus (tidak ada data lama) → tidak ada penanda data terakhir', () => {
    render(
      <BackupTab
        {...propsDasar}
        backupStatus={null}
        isBackupLoading={false}
        backupError="jaringan putus"
      />
    );
    expect(screen.getByText(/Gagal memuat status cadangan/)).toBeInTheDocument();
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });
});
