import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AdvancedSettingsTab } from './AdvancedSettingsTab';
import type { RuntimeSettingItem } from './types';

// Tahap 5 Sistem: daftar parameter runtime berupa baris ringkas; nilai
// dan aksinya (Simpan, Hapus) hanya ada di drawer per parameter.

const KUSTOM: RuntimeSettingItem = { key: 'uji.satu', value: 'awal', description: 'Baris uji' };
const TERKELOLA: RuntimeSettingItem = { key: 'system:uji', value: 'nilai-terkelola' };

const props = {
  settings: [KUSTOM, TERKELOLA],
  editValues: { 'uji.satu': 'awal', 'system:uji': 'nilai-terkelola' },
  isLoading: false,
  savingKey: null,
  onRefresh: vi.fn(),
  onOpenCreateModal: vi.fn(),
  onEditChange: vi.fn(),
  onSaveSetting: vi.fn(),
  onDeleteSetting: vi.fn(),
};

const buka = () => fireEvent.click(screen.getByRole('button', { name: 'Ubah parameter uji.satu' }));

describe('AdvancedSettingsTab — nilai parameter di drawer (tahap 5)', () => {
  it('baris tanpa textarea maupun aksi hapus; drawer memuat nilai, Simpan, dan Hapus', () => {
    render(<AdvancedSettingsTab {...props} />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hapus' })).not.toBeInTheDocument();

    buka();
    expect(screen.getByLabelText('Nilai parameter uji.satu')).toHaveValue('awal');
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    expect(props.onSaveSetting).toHaveBeenCalledWith('uji.satu');
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }));
    expect(props.onDeleteSetting).toHaveBeenCalledWith('uji.satu');
  });

  it('draf yang berbeda dari nilai tersimpan ditandai "Belum disimpan" di barisnya', () => {
    const { rerender } = render(<AdvancedSettingsTab {...props} />);
    expect(screen.queryByText('Belum disimpan')).not.toBeInTheDocument();
    rerender(<AdvancedSettingsTab {...props} editValues={{ ...props.editValues, 'uji.satu': 'draf' }} />);
    expect(screen.getByText('Belum disimpan')).toBeInTheDocument();
  });

  it('parameter terhapus dari daftar: drawernya ikut tertutup', async () => {
    const { rerender } = render(<AdvancedSettingsTab {...props} />);
    buka();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    rerender(<AdvancedSettingsTab {...props} settings={[TERKELOLA]} />);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('setelan terkelola hanya dapat dibaca: drawer tanpa kolom isian, Simpan, atau Hapus', () => {
    render(<AdvancedSettingsTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lihat Nilai system:uji' }));
    expect(screen.getByText('nilai-terkelola')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Simpan Perubahan|Hapus/ })).not.toBeInTheDocument();
  });
});
