import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { BackupTab } from './BackupTab';

// Spec pengunci zona bahaya Reset Data (B-1676) pada BackupTab: kedua
// lingkup tampil dengan tombolnya masing-masing dan klik hanya
// MEMBUKA modal konfirmasi di induk dengan lingkup yang benar —
// tidak ada eksekusi langsung dari tab.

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
};

describe('BackupTab — zona bahaya Reset Data (B-1676)', () => {
  it('kedua lingkup tampil dan klik membuka modal dengan lingkup yang benar', () => {
    const onOpenResetModal = vi.fn();
    render(
      <BackupTab
        {...propsDasar}
        onOpenResetModal={onOpenResetModal}
        backupStatus={null}
        isBackupLoading={false}
        backupError={null}
      />,
    );
    expect(screen.getByText('Zona Bahaya — Reset Data')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset Operasional…' }));
    expect(onOpenResetModal).toHaveBeenCalledWith('operasional');

    fireEvent.click(screen.getByRole('button', { name: 'Reset Pabrik…' }));
    expect(onOpenResetModal).toHaveBeenCalledWith('pabrik');
    expect(onOpenResetModal).toHaveBeenCalledTimes(2);
  });

  it('zona bahaya menyebut cadangan otomatis + catatan audit', () => {
    render(
      <BackupTab
        {...propsDasar}
        onOpenResetModal={vi.fn()}
        backupStatus={null}
        isBackupLoading={false}
        backupError={null}
      />,
    );
    expect(screen.getByText(/menulis cadangan basis data ke direktori cadangan server/)).toBeInTheDocument();
    expect(screen.getByText(/tercatat di Log\s+Audit/)).toBeInTheDocument();
  });
});
