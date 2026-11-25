import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

  it('hanya setelan terkelola (reserved): tepat 1 CTA dari blok kosong kustom', () => {
    const reserved: RuntimeSettingItem = {
      key: 'system:response_cache',
      value: 'aktif',
      description: 'Setelan terkelola sistem',
    };
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[reserved]}
        editValues={{ 'system:response_cache': 'aktif' }}
      />,
    );
    expect(jumlahCTA()).toBe(1);
  });

  it('basi di atas baris lama (gagalMuat / memuat ulang): tetap tepat 1 CTA', () => {
    const { rerender } = render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[SETTING]}
        editValues={{ 'uji.b1667': 'nilai-uji' }}
        gagalMuat={true}
      />,
    );
    expect(jumlahCTA()).toBe(1);
    rerender(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[SETTING]}
        editValues={{ 'uji.b1667': 'nilai-uji' }}
        isLoading={true}
      />,
    );
    expect(jumlahCTA()).toBe(1);
  });

  it('klik CTA memanggil onOpenCreateModal tepat sekali', () => {
    const onOpenCreateModal = vi.fn();
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[SETTING]}
        editValues={{ 'uji.b1667': 'nilai-uji' }}
        onOpenCreateModal={onOpenCreateModal}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Tambah Parameter/i }),
    );
    expect(onOpenCreateModal).toHaveBeenCalledTimes(1);
  });
});

// B-1673 (putaran review PR #21 butir 4): rujukan "di bagian
// Setelan Terkelola di bawah" pada paragraf pembuka hanya tampil
// bila seksi itu benar-benar dirender (managedSettings > 0).
describe('AdvancedSettingsTab — rujukan Setelan Terkelola kondisional (B-1673)', () => {
  it('tanpa setelan terkelola: rujukan TIDAK tampil', () => {
    render(<AdvancedSettingsTab {...propsDasar} settings={[SETTING]} />);
    expect(screen.queryByText(/di bagian Setelan Terkelola di bawah/)).toBeNull();
  });

  it('dengan setelan terkelola: rujukan tampil', () => {
    const terkelola: RuntimeSettingItem = {
      key: 'system:response_cache',
      value: 'aktif',
      description: 'Setelan terkelola uji',
    };
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[SETTING, terkelola]}
        editValues={{ 'uji.b1667': 'nilai-uji', 'system:response_cache': 'aktif' }}
      />,
    );
    expect(screen.getByText(/di bagian Setelan Terkelola di bawah/)).toBeInTheDocument();
  });
});
