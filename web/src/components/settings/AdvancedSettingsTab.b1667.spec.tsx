import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AdvancedSettingsTab } from './AdvancedSettingsTab';
import type { RuntimeSettingItem } from './types';

// B-1667 (pola B-1665): CTA "Tambah Parameter" tidak boleh ganda —
// uji render empat keadaan gerbang CTA kepala (susulan review
// PR #17 butir 3: uji substring saja tidak membuktikan DOM).
const SETTING: RuntimeSettingItem = {
  key: 'uji.b1667',
  value: 'nilai-uji',
  description: 'Baris uji B-1667',
};

const propsDasar = {
  settings: [] as RuntimeSettingItem[],
  editValues: {} as Record<string, string>,
  isLoading: false,
  savingKey: null,
  gagalMuat: false,
  onRefresh: vi.fn(),
  onOpenCreateModal: vi.fn(),
  onEditChange: vi.fn(),
  onSaveSetting: vi.fn(),
  onDeleteSetting: vi.fn(),
};

const jumlahCTA = () =>
  screen.queryAllByRole('button', { name: /Tambah Parameter/i }).length;

describe('AdvancedSettingsTab — CTA Tambah Parameter tunggal (B-1667)', () => {
  it('memuat: 0 CTA (kepala disembunyikan, blok kosong belum tampil)', () => {
    render(<AdvancedSettingsTab {...propsDasar} isLoading={true} />);
    expect(jumlahCTA()).toBe(0);
  });

  it('kosong: tepat 1 CTA (dari blok keadaan kosong)', () => {
    render(<AdvancedSettingsTab {...propsDasar} />);
    expect(jumlahCTA()).toBe(1);
  });

  it('ada: tepat 1 CTA (dari kepala panel)', () => {
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[SETTING]}
        editValues={{ 'uji.b1667': 'nilai-uji' }}
      />,
    );
    expect(jumlahCTA()).toBe(1);
  });

  it('gagal: tepat 1 CTA (kepala tampil sebagai jalan pemulihan)', () => {
    render(<AdvancedSettingsTab {...propsDasar} gagalMuat={true} />);
    expect(jumlahCTA()).toBe(1);
  });
});
