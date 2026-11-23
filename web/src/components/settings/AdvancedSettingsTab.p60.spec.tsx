import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AdvancedSettingsTab } from './AdvancedSettingsTab';
import { CreateSettingModal } from './CreateSettingModal';
import type { RuntimeSettingItem } from './types';

// Putaran #60 (K-1): tab Parameter Runtime dulu menyajikan kunci
// kustom sebagai parameter operasional yang bekerja — lencana
// "Operasional Dinamis", janji keadaan kosong "menyimpan nilai
// operasional dinamis (seperti flag fitur, batas jeda timeout, atau
// konfigurasi eksperimental)", dan placeholder modal
// "gateway:maintenance_mode atau timeout_ms". Enumerasi konsumen
// kode + bukti live Putaran #60 membuktikan kunci kustom TIDAK
// dibaca logika mana pun: hanya system:response_cache,
// system:domain:*, dan cli:config:* yang hidup, dan ketiganya
// justru terlarang di endpoint generik. Spec ini mengunci teks
// yang sudah diluruskan: catatan operator yang jujur, bukan janji
// fungsi yang tidak ada.
const SETTING_KUSTOM: RuntimeSettingItem = {
  key: 'catatan:uji-p60',
  value: 'nilai-catatan',
  description: 'Baris uji P60',
};

const propsDasar = {
  settings: [SETTING_KUSTOM],
  editValues: { 'catatan:uji-p60': 'nilai-catatan' },
  isLoading: false,
  savingKey: null,
  onRefresh: vi.fn(),
  onOpenCreateModal: vi.fn(),
  onEditChange: vi.fn(),
  onSaveSetting: vi.fn(),
  onDeleteSetting: vi.fn(),
};

describe('AdvancedSettingsTab — kejujuran parameter kustom (P60 K-1)', () => {
  it('catatan kejujuran menetap tampil: kunci kustom tidak diterapkan sistem', () => {
    render(<AdvancedSettingsTab {...propsDasar} />);
    expect(screen.getByText(/tidak diterapkan oleh sistem/)).toBeInTheDocument();
    expect(screen.getByText(/Perilaku hanya berubah lewat setelan terkelola/)).toBeInTheDocument();
  });

  it('lencana bukan lagi "Operasional Dinamis"', () => {
    render(<AdvancedSettingsTab {...propsDasar} />);
    expect(screen.queryByText('Operasional Dinamis')).not.toBeInTheDocument();
    expect(screen.getByText('Catatan Operator')).toBeInTheDocument();
  });

  it('keadaan kosong tidak lagi menjanjikan flag fitur / batas timeout / konfigurasi eksperimental', () => {
    render(<AdvancedSettingsTab {...propsDasar} settings={[]} editValues={{}} />);
    expect(screen.queryByText(/nilai operasional dinamis/)).not.toBeInTheDocument();
    expect(screen.queryByText(/konfigurasi eksperimental/)).not.toBeInTheDocument();
    expect(screen.getByText(/Sistem tidak membaca kunci kustom/)).toBeInTheDocument();
  });

  it('placeholder modal memakai contoh catatan netral, bukan kunci fungsional', () => {
    render(
      <CreateSettingModal
        isOpen={true}
        isCreating={false}
        newSetting={{ key: '', description: '', value: '' }}
        galatKunci={undefined}
        galatNilai={undefined}
        onClose={vi.fn()}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    const input = screen.getByLabelText(/Kunci Parameter/);
    expect(input).toHaveAttribute(
      'placeholder',
      // W11-01 (B-1621): placeholder dipersingkat — contoh kedua dibuang.
      'catatan:jadwal-pemeliharaan',
    );
  });
});
