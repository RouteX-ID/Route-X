import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AdvancedSettingsTab } from './AdvancedSettingsTab';
import type { RuntimeSettingItem } from './types';

// FASE 31 — B-668 (permukaan AdvancedSettingsTab): penanda
// "data terakhir" standar B-650 harus tampil DI DALAM tab saat
// muat ulang gagal di atas baris lama. Probe W5 Putaran #18:
// baris + nilai lama tampil, Simpan/Hapus aktif, penanda basi
// ABSEN di dalam tab (QueryError induk hidup di atas navigasi
// tab Settings).
const SETTING_LAMA: RuntimeSettingItem = {
  key: 'uji.b668',
  value: 'nilai-lama-b668',
  description: 'Baris uji B-668',
};

const propsDasar = {
  settings: [SETTING_LAMA],
  editValues: { 'uji.b668': 'nilai-lama-b668' },
  isLoading: false,
  savingKey: null,
  onRefresh: vi.fn(),
  onOpenCreateModal: vi.fn(),
  onEditChange: vi.fn(),
  onSaveSetting: vi.fn(),
  onDeleteSetting: vi.fn(),
};

describe('AdvancedSettingsTab — penanda data terakhir (B-668)', () => {
  it('gagalMuat di atas baris lama → penanda data terakhir tampil di dalam tab', () => {
    render(<AdvancedSettingsTab {...propsDasar} gagalMuat={true} />);
    expect(screen.getByRole('status')).toHaveTextContent(/data terakhir yang berhasil dimuat/);
    // Baris lama tetap tampil (penanda mengaitkannya, bukan menyembunyikannya).
    // Tahap 5 Sistem: nilainya dibuka di drawer.
    expect(screen.getByRole('heading', { level: 3, name: 'uji.b668' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ubah parameter uji.b668' }));
    expect(screen.getByDisplayValue('nilai-lama-b668')).toBeInTheDocument();
  });

  it('muat sehat → tanpa penanda', () => {
    render(<AdvancedSettingsTab {...propsDasar} gagalMuat={false} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('gagalMuat tanpa baris lama → tanpa penanda (tidak ada data terakhir yang ditampilkan)', () => {
    render(<AdvancedSettingsTab {...propsDasar} settings={[]} editValues={{}} gagalMuat={true} />);
    expect(screen.queryByText(/data terakhir yang berhasil dimuat/)).not.toBeInTheDocument();
  });

  // Sisa W4-B04 (Tahap Redesain): cap waktu muat-sukses terakhir
  // dicantumkan pada penanda (pola Dashboard W2-11) agar operator
  // dapat menilai seberapa basi baris yang tampil.
  it('dimuatPada diberikan → penanda mencantumkan cap waktu muat-sukses terakhir', () => {
    const pada = new Date(2026, 10, 11, 9, 30, 0).getTime();
    render(<AdvancedSettingsTab {...propsDasar} gagalMuat={true} dimuatPada={pada} />);
    const capWaktu = new Date(pada).toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'medium',
    });
    const el = screen.getByRole('status');
    expect(el).toHaveTextContent(`berhasil dimuat pada ${capWaktu}`);
    expect(el).toHaveTextContent(/bukan keadaan terukur saat ini/);
  });

  // Sisa W4-B03 (Tahap Redesain): akar tab formulir dibatasi
  // ±660px mengikuti patokan mockup Calm Console.
  it('akar tab dibatasi max-w-[660px] (sisa W4-B03)', () => {
    const { container } = render(<AdvancedSettingsTab {...propsDasar} />);
    expect(container.firstElementChild).toHaveClass('max-w-[660px]');
  });
});

// B-865 (konvensi heading): di bawah judul tab (h2), judul blok
// keadaan dan nama parameter adalah h3 — sebelumnya h4/h5 melompat
// dua tingkat dari h2 dan tidak seragam antar-bagian tab ini.
describe('AdvancedSettingsTab — tangga heading (B-865)', () => {
  it('judul keadaan kosong adalah heading tingkat 3', () => {
    render(<AdvancedSettingsTab {...propsDasar} settings={[]} editValues={{}} />);
    expect(
      screen.getByRole('heading', { level: 3, name: 'Belum Ada Parameter Runtime Kustom' }),
    ).toBeInTheDocument();
  });

  it('nama parameter kustom adalah heading tingkat 3', () => {
    render(<AdvancedSettingsTab {...propsDasar} />);
    expect(screen.getByRole('heading', { level: 3, name: 'uji.b668' })).toBeInTheDocument();
  });
});

// B-889: deskripsi pada daftar parameter KUSTOM sebelumnya memakai
// kelas truncate — terpotong tanpa jalur baca. Pembanding seberkas
// (daftar terkelola) merender deskripsi membungkus penuh; deskripsi
// kustom disamakan: block TANPA truncate.
describe('AdvancedSettingsTab — deskripsi parameter kustom membungkus (B-889)', () => {
  it('deskripsi parameter kustom TIDAK memakai kelas truncate', () => {
    render(<AdvancedSettingsTab {...propsDasar} />);
    const deskripsi = screen.getByText('Baris uji B-668');
    expect(deskripsi.classList.contains('truncate')).toBe(false);
    expect(deskripsi.classList.contains('block')).toBe(true);
  });
});

// B-903 (Putaran Bersih UI/UX #10): kontrol "Buka Integrasi CLI" pada
// baris terkelola CLI sebelumnya adalah <a href="#/cli"> yang
// MEMBUNGKUS <Button> asli — interaktif di dalam interaktif: dua
// perhentian Tab dan semantik ganda untuk satu aksi. Kini SATU
// elemen interaktif: tautan bergaya tombol (kelas varian secondary +
// ukuran sm primitif Button) yang menunjuk #/cli-integrations
// (FE-28 PR-F6: #/cli lama adalah rute mati yang jatuh ke Dasbor);
// Refaktor UI/UX Des 2026: rute kanonisnya kini #/access/cli,
// tanpa <button> di dalamnya dan tanpa peran button bernama sama.
const SETTING_CLI: RuntimeSettingItem = {
  key: 'cli:config:uji',
  value: 'nilai-cli-uji',
  description: 'Baris uji CLI B-903',
};

describe('AdvancedSettingsTab — kontrol Buka Integrasi CLI satu elemen (B-903)', () => {
  it('tautan #/access/cli bergaya tombol, tanpa tombol bersarang', () => {
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[SETTING_CLI]}
        editValues={{ 'cli:config:uji': 'nilai-cli-uji' }}
      />,
    );
    const tautan = screen.getByRole('link', { name: 'Buka Integrasi CLI' });
    expect(tautan).toHaveAttribute('href', '#/access/cli');
    expect(tautan.querySelector('button')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Buka Integrasi CLI' }),
    ).not.toBeInTheDocument();
    // Rupa dipertahankan: kelas penanda varian secondary + ukuran sm
    // primitif Button (alas permukaan, radius tombol, target sentuh).
    expect(tautan).toHaveClass('bg-bg-surface-1');
    expect(tautan).toHaveClass('rounded-button');
    expect(tautan).toHaveClass('min-h-[44px]');
    expect(tautan).toHaveClass('sm:pointer-fine:min-h-[30px]');
  });
});

// B-907 (Putaran Bersih UI/UX #11): textarea nilai parameter
// kustom sebelumnya tanpa asosiasi programatik apa pun ke nama
// parameter di kepala kartunya — nama aksesibelnya kosong.
// Textarea kini ber-aria-label dinamis menyebut kunci
// parameternya, tanpa mengubah rupa.
describe('AdvancedSettingsTab — nama aksesibel nilai parameter (B-907)', () => {
  it('textarea nilai bernama "Nilai parameter <kunci>"', () => {
    render(<AdvancedSettingsTab {...propsDasar} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ubah parameter uji.b668' }));
    const area = screen.getByLabelText('Nilai parameter uji.b668');
    expect(area.tagName).toBe('TEXTAREA');
    expect((area as HTMLTextAreaElement).value).toBe('nilai-lama-b668');
  });
});

// B-1893 (menggantikan B-923): tombol kelola setelan terkelola
// menavigasi ke tab pemiliknya — gulir "Kelola di Atas" lama
// adalah no-op (pengelolaan di tab lain). Kunci terkelola tanpa
// tab pemilik dikenal tidak menawarkan tombol kelola.
describe('AdvancedSettingsTab — kelola menavigasi tab pemilik (B-1893)', () => {
  it('system:response_cache → tombol membuka tab Performa & Cache + label tampil', () => {
    const onNavigateTab = vi.fn();
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[{ key: 'system:response_cache', value: 'x', description: 'Cache' }]}
        editValues={{ 'system:response_cache': 'x' }}
        onNavigateTab={onNavigateTab}
      />,
    );
    expect(screen.getByText(/Cache Respons — dikelola tab Performa & Cache/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Buka Tab Performa & Cache/ }));
    expect(onNavigateTab).toHaveBeenCalledWith('cache');
    expect(screen.queryByRole('button', { name: /Kelola di Atas/ })).not.toBeInTheDocument();
  });

  it('system:domain:config → tombol membuka tab Domain', () => {
    const onNavigateTab = vi.fn();
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[{ key: 'system:domain:config', value: 'x', description: 'Domain' }]}
        editValues={{ 'system:domain:config': 'x' }}
        onNavigateTab={onNavigateTab}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Buka Tab Domain/ }));
    expect(onNavigateTab).toHaveBeenCalledWith('domain');
  });

  it('kunci terkelola tak dikenal → tanpa tombol kelola', () => {
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[{ key: 'system:reserved-uji', value: 'x', description: 'Baris terkelola non-CLI' }]}
        editValues={{ 'system:reserved-uji': 'x' }}
        onNavigateTab={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Buka Tab|Kelola/ })).not.toBeInTheDocument();
  });
});

// B-964: kunci parameter (judul h3 kustom & h4 terkelola) terpotong
// `truncate` tanpa jalur baca penuh — yang tampil penuh di berkas ini
// adalah NILAI parameter (textarea/<pre>), bukan kuncinya. Pola
// B-890: title berisi kunci penuh pada ELEMEN KUNCI itu sendiri.
describe('AdvancedSettingsTab — kunci parameter ber-title penuh (B-964)', () => {
  const KUNCI_KUSTOM_PANJANG = 'operasional:eksperimen:flag:jalur-cadangan-wilayah-timur-jauh';
  const KUNCI_TERKELOLA_PANJANG = 'cli:config:penyedia-cadangan:timeout-baca-socket-maksimum';

  it('judul kunci parameter kustom (h3) membawa title kunci penuh, bukan pada nilainya', () => {
    const setting: RuntimeSettingItem = {
      key: KUNCI_KUSTOM_PANJANG,
      value: 'nilai-kustom-b964',
      description: 'Baris uji B-964 kustom',
    };
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[setting]}
        editValues={{ [KUNCI_KUSTOM_PANJANG]: 'nilai-kustom-b964' }}
      />,
    );
    const judul = screen.getByRole('heading', { level: 3, name: KUNCI_KUSTOM_PANJANG });
    expect(judul).toHaveAttribute('title', KUNCI_KUSTOM_PANJANG);
    // Title TIDAK menempel pada textarea nilai:
    fireEvent.click(
      screen.getByRole('button', { name: `Ubah parameter ${KUNCI_KUSTOM_PANJANG}` }),
    );
    expect(screen.getByDisplayValue('nilai-kustom-b964')).not.toHaveAttribute('title');
  });

  it('judul kunci parameter terkelola (h4) membawa title kunci penuh', () => {
    const setting: RuntimeSettingItem = {
      key: KUNCI_TERKELOLA_PANJANG,
      value: 'nilai-terkelola-b964',
      description: 'Baris uji B-964 terkelola',
    };
    render(
      <AdvancedSettingsTab
        {...propsDasar}
        settings={[setting]}
        editValues={{ [KUNCI_TERKELOLA_PANJANG]: 'nilai-terkelola-b964' }}
      />,
    );
    const judul = screen.getByRole('heading', { level: 4, name: KUNCI_TERKELOLA_PANJANG });
    expect(judul).toHaveAttribute('title', KUNCI_TERKELOLA_PANJANG);
  });
});
