import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { BackupTab } from './BackupTab';

// B-447: sel Basis Data tidak lagi mengklaim 'Memuat...' selamanya
// saat status cadangan GAGAL dimuat — penanda netral '—' seperti
// sel lain (keadaanMuat bersama).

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

describe('BackupTab — sel Basis Data (B-447)', () => {
  it('status gagal dimuat → tidak ada klaim Memuat... permanen', () => {
    render(
      <BackupTab
        {...propsDasar}
        backupStatus={null}
        isBackupLoading={false}
        backupError="jaringan putus"
      />
    );
    expect(screen.queryByText('Memuat...')).toBeNull();
    expect(screen.getByText(/Gagal memuat status cadangan/)).toBeInTheDocument();
  });
});

describe('BackupTab — pilih berkas terjangkau keyboard (B-901)', () => {
  // Pola B-878/B-879: zona pilih-berkas adalah label htmlFor di atas
  // input display:none — tanpa peran/tabIndex/handler ia tak pernah
  // menerima fokus dan alur Pulihkan tak dapat dimulai lewat keyboard.
  // Spec ini menjalankan JALUR NYATA: fokus sungguhan pada zona →
  // keydown Enter/Spasi → klik programatis pada input berkas yang
  // dirujuk fileInputRef (bukan pengambilan input via getElementById).
  const renderDenganRef = () => {
    const fileInputRef = createRef<HTMLInputElement>();
    render(
      <BackupTab
        {...propsDasar}
        fileInputRef={fileInputRef}
        backupStatus={null}
        isBackupLoading={false}
        backupError={null}
      />
    );
    return fileInputRef;
  };

  it('zona pilih-berkas berperan button dan terfokuskan', () => {
    renderDenganRef();
    const zona = screen.getByRole('button', { name: /Pilih Berkas Cadangan/ });
    expect(zona).toHaveAttribute('tabindex', '0');
    zona.focus();
    expect(document.activeElement).toBe(zona);
  });

  it('Enter pada zona memicu pemilih berkas (klik input)', () => {
    const fileInputRef = renderDenganRef();
    const zona = screen.getByRole('button', { name: /Pilih Berkas Cadangan/ });
    const klik = vi.spyOn(fileInputRef.current!, 'click');
    zona.focus();
    fireEvent.keyDown(zona, { key: 'Enter' });
    expect(klik).toHaveBeenCalledTimes(1);
  });

  it('Spasi pada zona memicu pemilih berkas (klik input)', () => {
    const fileInputRef = renderDenganRef();
    const zona = screen.getByRole('button', { name: /Pilih Berkas Cadangan/ });
    const klik = vi.spyOn(fileInputRef.current!, 'click');
    zona.focus();
    fireEvent.keyDown(zona, { key: ' ' });
    expect(klik).toHaveBeenCalledTimes(1);
  });

  it('tombol lain pada zona tidak memicu pemilih berkas', () => {
    const fileInputRef = renderDenganRef();
    const zona = screen.getByRole('button', { name: /Pilih Berkas Cadangan/ });
    const klik = vi.spyOn(fileInputRef.current!, 'click');
    zona.focus();
    fireEvent.keyDown(zona, { key: 'a' });
    expect(klik).not.toHaveBeenCalled();
  });
});

describe('BackupTab — judul grup format bukan label yatim (B-939)', () => {
  it('"Pilih Format Berkas:" bukan elemen <label> tanpa target (pola B-831: <span>)', () => {
    render(
      <BackupTab {...propsDasar} backupStatus={null} isBackupLoading={false} backupError={null} />
    );
    const judul = screen.getByText('Pilih Format Berkas:');
    expect(judul.tagName).not.toBe('LABEL');
    expect(judul.tagName).toBe('SPAN');
  });
});

describe('BackupTab — sel Basis Data (B-447)', () => {
  it('status terukur → nama basis data tampil', () => {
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
        }}
        isBackupLoading={false}
        backupError={null}
      />
    );
    expect(screen.getByText('routex_prod')).toBeInTheDocument();
  });
});
