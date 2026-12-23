import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { SettingsTab } from './SettingsTab';
import type { SettingsTabProps } from './SettingsTab';
import type { Provider, EgressPool } from '../../types';

// B-879 (Putaran Bersih UI/UX #7): ubin pemilih pool egress dulu div
// onClick polos — tak terjangkau keyboard. Spec ini merender primitif
// SettingsTab NYATA langsung dengan props (jalur pilih pool diamati
// lewat mock handleSelectProxyPreset, yaitu handler yang sama persis
// dengan yang dipanggil klik & yang diteruskan Providers ke
// providers.update) — lebih langsung daripada merender halaman
// Providers penuh dengan seluruh mock drawer-nya.

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'provider-uji',
  display_name: 'Provider Uji',
  kind: 'openai',
  base_url: 'https://api.example.com',
  enabled: true,
  priority: 100,
  weight: 100,
  timeout_ms: 5000,
  max_retries: 3,
  consecutive_failures: 0,
  egress_pool_id: 'pool-1',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

const POOLS: EgressPool[] = [
  {
    id: 'pool-1',
    name: 'Pool Jakarta',
    description: '',
    kind: 'proxy',
    enabled: true,
    weight: 1,
    created_at: new Date().toISOString(),
  },
  {
    id: 'pool-2',
    name: 'Pool Singapura',
    description: '',
    kind: 'proxy',
    enabled: true,
    weight: 1,
    created_at: new Date().toISOString(),
  },
];

const mockSelect = vi.fn(async (_poolId: string | null, _poolName: string) => {});

const propsDasar = (): SettingsTabProps => ({
  selectedProvider: PROVIDER,
  isManualProvider: false,
  egressPools: POOLS,
  poolsTerkunci: false,
  handleSelectProxyPreset: mockSelect,
  handleDeleteProvider: vi.fn(async () => {}),
  loadData: vi.fn(async () => {}),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  api: {
    providers: { update: vi.fn(async () => ({})) },
  } as unknown as SettingsTabProps['api'],
});

describe('SettingsTab — ubin pool egress terjangkau keyboard (B-879)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ubin punya role button, tabIndex 0 saat tak terkunci, aria-pressed sesuai pilihan aktif', () => {
    render(<SettingsTab {...propsDasar()} />);
    const ubinDirect = screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ });
    expect(ubinDirect).toHaveAttribute('tabIndex', '0');
    // Provider terikat pool-1, jadi Direct TIDAK terpilih.
    expect(ubinDirect).toHaveAttribute('aria-pressed', 'false');
    const ubinAktif = screen.getByRole('button', { name: /Pool Jakarta/ });
    expect(ubinAktif).toHaveAttribute('tabIndex', '0');
    expect(ubinAktif).toHaveAttribute('aria-pressed', 'true');
    const ubinLain = screen.getByRole('button', { name: /Pool Singapura/ });
    expect(ubinLain).toHaveAttribute('aria-pressed', 'false');
  });

  it('Enter pada ubin pool lain memanggil jalur pilih pool yang sama dengan klik', () => {
    render(<SettingsTab {...propsDasar()} />);
    fireEvent.keyDown(screen.getByRole('button', { name: /Pool Singapura/ }), { key: 'Enter' });
    expect(mockSelect).toHaveBeenCalledWith('pool-2', 'Pool Singapura');
  });

  it('Spasi pada ubin Direct memanggil jalur pilih Direct', () => {
    render(<SettingsTab {...propsDasar()} />);
    fireEvent.keyDown(screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ }), { key: ' ' });
    expect(mockSelect).toHaveBeenCalledWith(null, 'Langsung (Tanpa Proksi)');
  });

  it('saat terkunci: tabIndex -1, aria-disabled dipertahankan, Enter tidak memanggil apa pun', () => {
    render(<SettingsTab {...propsDasar()} poolsTerkunci={true} />);
    const ubin = screen.getByRole('button', { name: /Pool Singapura/ });
    expect(ubin).toHaveAttribute('tabIndex', '-1');
    expect(ubin).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(ubin, { key: 'Enter' });
    fireEvent.keyDown(ubin, { key: ' ' });
    expect(mockSelect).not.toHaveBeenCalled();
  });
});

describe('SettingsTab — sakelar mitigasi Antigravity (B-1267)', () => {
  const providerGoogle = (systemAsUser: boolean): Provider => ({
    ...PROVIDER,
    kind: 'google',
    name: 'antigravity-uji',
    base_url: 'https://daily-cloudcode-pa.googleapis.com',
    system_as_user: systemAsUser,
  });

  const propsGoogle = (systemAsUser: boolean, update: ReturnType<typeof vi.fn>) => ({
    ...propsDasar(),
    selectedProvider: providerGoogle(systemAsUser),
    api: {
      providers: { update },
    } as unknown as SettingsTabProps['api'],
  });

  it('provider google: sakelar tampil dengan aria-checked sesuai keadaan tersimpan', () => {
    const update = vi.fn(async () => ({}));
    render(<SettingsTab {...propsGoogle(false, update)} />);
    const sakelar = screen.getByRole('switch', { name: /System prompt sebagai pesan user/ });
    expect(sakelar).toHaveAttribute('aria-checked', 'false');
  });

  it('klik sakelar mati memanggil providers.update dengan system_as_user true', async () => {
    const update = vi.fn(async () => ({}));
    render(<SettingsTab {...propsGoogle(false, update)} />);
    fireEvent.click(screen.getByRole('switch', { name: /System prompt sebagai pesan user/ }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('prov-1', { system_as_user: true }));
  });

  it('klik sakelar nyala memanggil providers.update dengan system_as_user false', async () => {
    const update = vi.fn(async () => ({}));
    render(<SettingsTab {...propsGoogle(true, update)} />);
    const sakelar = screen.getByRole('switch', { name: /System prompt sebagai pesan user/ });
    expect(sakelar).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sakelar);
    await waitFor(() => expect(update).toHaveBeenCalledWith('prov-1', { system_as_user: false }));
  });

  it('provider non-google: sakelar tidak ditampilkan sama sekali', () => {
    render(<SettingsTab {...propsDasar()} />);
    expect(screen.queryByRole('switch', { name: /System prompt sebagai pesan user/ })).toBeNull();
    expect(screen.queryByText('Mitigasi Antigravity')).toBeNull();
  });
});

// B-1805 (sapuan backlog): saluran validitas FE-21 di konsumen
// SettingsTab — Prioritas/Bobot tak sah menahan Simpan Konfigurasi.
describe('SettingsTab — saluran validitas Prioritas/Bobot (B-1805)', () => {
  it('bobot dikosongkan → simpan tertahan; diperbaiki → providers.update jalan', async () => {
    const update = vi.fn(async () => ({}));
    render(
      <SettingsTab
        {...propsDasar()}
        isManualProvider
        api={{ providers: { update } } as unknown as SettingsTabProps['api']}
      />
    );
    const bobot = screen.getByLabelText('Bobot Penyeimbang Beban');
    fireEvent.change(bobot, { target: { value: '' } });
    expect(bobot).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    expect(update).not.toHaveBeenCalled();
    fireEvent.change(bobot, { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('prov-1', expect.objectContaining({ weight: 50 }))
    );
  });
});

// Neon R1 PR #63: validitas provider A tidak boleh terbawa ke B.
describe('SettingsTab — ganti provider mereset validitas (Neon R1 #63)', () => {
  it('bobot tak sah di A lalu pindah ke B (bobot sama) → simpan tidak tertahan', async () => {
    const update = vi.fn(async () => ({}));
    const providerB: Provider = {
      ...PROVIDER,
      id: 'prov-2',
      name: 'provider-kedua',
      display_name: 'Provider Kedua',
    };
    const { rerender } = render(
      <SettingsTab
        {...propsDasar()}
        isManualProvider
        api={{ providers: { update } } as unknown as SettingsTabProps['api']}
      />
    );
    const bobot = screen.getByLabelText('Bobot Penyeimbang Beban');
    fireEvent.change(bobot, { target: { value: '' } });
    expect(bobot).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    expect(update).not.toHaveBeenCalled();

    rerender(
      <SettingsTab
        {...propsDasar()}
        selectedProvider={providerB}
        isManualProvider
        api={{ providers: { update } } as unknown as SettingsTabProps['api']}
      />
    );
    const bobotB = screen.getByLabelText('Bobot Penyeimbang Beban');
    expect(bobotB).not.toHaveAttribute('aria-invalid', 'true');
    // B-1843: InputBilangan kini type="text", nilai dibaca string.
    expect(bobotB).toHaveValue('100');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('prov-2', {})
    );
  });
});

// B-1836: kartu opsi "Direct (Tanpa Proxy)" + kotak bahaya "Hapus ·
// permanen, ikut kunci + model" di drawer SettingsTab dulu ber-padding
// px-2.5 py-2 (10px horizontal, 8px vertikal). Kini p-3 (12px merata).
// Label "Direct (Tanpa Proxy)" TIDAK diubah (kunci korpus, keputusan
// Arpay 29 Nov 2026; dikunci uiux20-bahasa.spec.tsx + uiux21).
// jsdom tidak menghitung gaya Tailwind, jadi bukti berupa kelas yang
// dirender (preseden B-1704, B-819).
describe('SettingsTab — padding kartu Direct + kotak bahaya p-3 (B-1836)', () => {
  it('kartu opsi "Direct (Tanpa Proxy)" ber-padding p-3, label tidak berubah', () => {
    render(<SettingsTab {...propsDasar()} />);
    const ubin = screen.getByRole('button', { name: /Direct \(Tanpa Proxy\)/ });
    const kelas = ubin.className.split(/\s+/);
    expect(kelas).toContain('p-3');
    expect(kelas).not.toContain('px-2.5');
    expect(kelas).not.toContain('py-2');
    expect(screen.getByText('Direct (Tanpa Proxy)')).toBeInTheDocument();
  });

  it('kotak bahaya "Hapus · permanen, ikut kunci + model" ber-padding p-3', () => {
    render(<SettingsTab {...propsDasar()} />);
    const label = screen.getByText('Hapus · permanen, ikut kunci + model');
    const kotak = label.closest('div');
    expect(kotak).not.toBeNull();
    const kelas = (kotak as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('p-3');
    expect(kelas).not.toContain('px-2.5');
    expect(kelas).not.toContain('py-2');
  });

  it('ubin pool egress saudara ikut p-3 agar satu grid seragam (Neon ronde 1, butir 3)', () => {
    render(<SettingsTab {...propsDasar()} />);
    // propsDasar membawa 2 pool (Pool Jakarta terpilih, Pool Singapura).
    for (const nama of ['Pool Jakarta', 'Pool Singapura']) {
      const ubin = screen.getByRole('button', { name: new RegExp(nama) });
      const kelas = ubin.className.split(/\s+/);
      expect(kelas).toContain('p-3');
      expect(kelas).not.toContain('px-2.5');
      expect(kelas).not.toContain('py-2');
      expect(kelas).toContain('min-h-[44px]');
    }
  });
});

// Blacksmith PR h-black01#1 ronde 7 temuan 1+2.
describe('SettingsTab — kunci penerus + merge field tak-disentuh (ronde 7)', () => {
  it('temuan 1: konfirmasi simpan A selesai sesudah simpan B mulai — simpan C tetap ditolak sampai B selesai', async () => {
    const penyelesaiPut: Array<() => void> = [];
    const update = vi.fn(
      () =>
        new Promise<Record<string, never>>((res) => {
          penyelesaiPut.push(() => res({}));
        }),
    );
    let selesaikanMuatA!: () => void;
    let muatPertama = true;
    const loadData = vi.fn(() => {
      if (muatPertama) {
        muatPertama = false;
        return new Promise<void>((res) => {
          selesaikanMuatA = res;
        });
      }
      return Promise.resolve();
    });
    const elemen = () => (
      <SettingsTab
        {...propsDasar()}
        isManualProvider
        loadData={loadData}
        api={{ providers: { update } } as unknown as SettingsTabProps['api']}
      />
    );
    const simpan = () =>
      fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    const sesiA = render(elemen());
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Nama A' },
    });
    simpan();
    expect(update).toHaveBeenCalledTimes(1);
    // PUT A selesai, GET konfirmasi A tertahan.
    await act(async () => {
      penyelesaiPut[0]();
    });
    expect(loadData).toHaveBeenCalledTimes(1);
    // Sesi Pengaturan baru memulai simpan B selagi
    // konfirmasi A tertahan.
    sesiA.unmount();
    const sesiB = render(elemen());
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Nama B' },
    });
    simpan();
    expect(update).toHaveBeenCalledTimes(2);
    // Konfirmasi A selesai: tidak boleh melepas kunci B.
    await act(async () => {
      selesaikanMuatA();
    });
    sesiB.unmount();
    render(elemen());
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Nama C' },
    });
    simpan();
    expect(update).toHaveBeenCalledTimes(2);
    await act(async () => {
      penyelesaiPut[1]();
    });
  });

  it('temuan 2: URL terbaru dari server mengisi field tak-disentuh, edit nama operator bertahan', async () => {
    const update = vi.fn(async () => ({}));
    const props = {
      ...propsDasar(),
      isManualProvider: true,
      api: { providers: { update } } as unknown as SettingsTabProps['api'],
    };
    const { rerender } = render(<SettingsTab {...props} />);
    // Sesi dibuka ulang sebelum PUT pertama selesai:
    // form membawa URL lama, operator mengedit nama saja.
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Nama Baru Operator' },
    });
    // PUT pertama selesai; daftar segar membawa URL baru.
    rerender(
      <SettingsTab
        {...props}
        selectedProvider={{
          ...PROVIDER,
          base_url: 'https://api-baru.example.com',
        }}
      />,
    );
    expect(screen.getByLabelText(/URL Dasar/)).toHaveValue(
      'https://api-baru.example.com',
    );
    expect(screen.getByLabelText(/Nama Tampilan/)).toHaveValue(
      'Nama Baru Operator',
    );
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        'prov-1',
        // Ronde 18: payload parsial, URL server terbaru
        // tidak ditulis ulang.
        { display_name: 'Nama Baru Operator' },
      ),
    );
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 3+11.
describe('SettingsTab — merge tak menghapus draf angka tak sah + ubin preset registry (ronde 8)', () => {
  it.each([
    ['Bobot Penyeimbang Beban', 'weight', 200],
    ['Prioritas Perutean', 'priority', 7],
  ] as const)(
    'temuan 3: %s dikosongkan, nilai terkonfirmasi tiba — teks kosong + aria-invalid + penahanan simpan bertahan',
    async (label, kunci, nilaiBaru) => {
      const update = vi.fn(async () => ({}));
      const props = {
        ...propsDasar(),
        isManualProvider: true,
        api: { providers: { update } } as unknown as SettingsTabProps['api'],
      };
      const { rerender } = render(<SettingsTab {...props} />);
      const kolom = screen.getByLabelText(label);
      fireEvent.change(kolom, { target: { value: '' } });
      expect(kolom).toHaveAttribute('aria-invalid', 'true');
      // PUT pendahulu selesai: prop membawa nilai baru.
      rerender(
        <SettingsTab
          {...props}
          selectedProvider={{ ...PROVIDER, [kunci]: nilaiBaru }}
        />,
      );
      const kolomSesudah = screen.getByLabelText(label);
      expect(kolomSesudah).toHaveValue('');
      expect(kolomSesudah).toHaveAttribute('aria-invalid', 'true');
      fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
      expect(update).not.toHaveBeenCalled();
      // Operator memperbaiki: simpan jalan dengan nilai perbaikannya.
      fireEvent.change(kolomSesudah, { target: { value: '42' } });
      fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
      await waitFor(() =>
        expect(update).toHaveBeenCalledWith(
          'prov-1',
          expect.objectContaining({ [kunci]: 42 }),
        ),
      );
    },
  );

  it('temuan 11: PUT preset egress berjalan di registry — ubin aria-disabled walau prop per-instance kosong', async () => {
    const { kunciPendingOperasi, usePendingOperasiModul } =
      await import('../../lib/pendingOperasiModul');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { renderHook } = await import('@testing-library/react');
    const { result } = renderHook(() => usePendingOperasiModul());
    const kunci = kunciPendingOperasi(
      'simpanPresetEgress',
      identitasSesiKini(),
      PROVIDER.id,
    );
    act(() => {
      result.current.mulai(kunci);
    });
    try {
      render(<SettingsTab {...propsDasar()} />);
      const ubin = screen.getByRole('button', { name: /Pool Singapura/ });
      expect(ubin).toHaveAttribute('aria-disabled', 'true');
      expect(ubin).toHaveAttribute('tabIndex', '-1');
      fireEvent.click(ubin);
      expect(mockSelect).not.toHaveBeenCalled();
    } finally {
      act(() => {
        result.current.selesai(kunci);
      });
    }
    // Kunci lepas: ubin aktif kembali.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Pool Singapura/ }),
      ).not.toHaveAttribute('aria-disabled', 'true'),
    );
  });
});

// Blacksmith PR h-black01#1 ronde 9 temuan 7.
describe('SettingsTab — koreksi angka ke nilai awal tidak ditimpa (ronde 9)', () => {
  it.each([
    ['Bobot Penyeimbang Beban', 'weight', 200],
    ['Prioritas Perutean', 'priority', 7],
  ] as const)(
    'temuan 7: %s dikosongkan, nilai server tiba, dikoreksi ke 100 — pembaruan berikutnya tidak menimpanya',
    async (label, kunci, nilaiBaru) => {
      const update = vi.fn(async () => ({}));
      const props = {
        ...propsDasar(),
        isManualProvider: true,
        api: { providers: { update } } as unknown as SettingsTabProps['api'],
      };
      const { rerender } = render(<SettingsTab {...props} />);
      const kolom = screen.getByLabelText(label);
      fireEvent.change(kolom, { target: { value: '' } });
      rerender(
        <SettingsTab
          {...props}
          selectedProvider={{ ...PROVIDER, [kunci]: nilaiBaru }}
        />,
      );
      // Koreksi sengaja kembali ke nilai awal sesi.
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: '100' },
      });
      // Pembaruan berikutnya: nilai server sama + field
      // lain berubah (preset egress).
      rerender(
        <SettingsTab
          {...props}
          selectedProvider={{
            ...PROVIDER,
            [kunci]: nilaiBaru,
            egress_pool_id: 'pool-2',
          }}
        />,
      );
      expect(screen.getByLabelText(label)).toHaveValue('100');
      fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
      await waitFor(() =>
        expect(update).toHaveBeenCalledWith(
          'prov-1',
          expect.objectContaining({ [kunci]: 100 }),
        ),
      );
    },
  );
});

// Blacksmith Homebody-z ronde 14 temuan 5.
describe('SettingsTab — reklasifikasi manual ke preset selagi draf kotor (ronde 14)', () => {
  it('draf nama kotor: formulir + Simpan tetap tampil sesudah isManualProvider false', () => {
    const props = propsDasar();
    const { rerender } = render(<SettingsTab {...props} isManualProvider />);
    const nama = screen.getByLabelText(/Nama Tampilan/);
    fireEvent.change(nama, { target: { value: 'Draf Belum Simpan' } });
    rerender(<SettingsTab {...props} isManualProvider={false} />);
    expect(screen.getByLabelText(/Nama Tampilan/)).toHaveValue('Draf Belum Simpan');
    expect(screen.getByRole('button', { name: /Simpan Konfigurasi/ })).toBeInTheDocument();
  });
});

// Blacksmith ronde 17 temuan 10.
describe('SettingsTab — koreksi skema/host kapital (ronde 17)', () => {
  it.each([
    'HTTPS://DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM',
    'Https://daily-cloudcode-pa.googleapis.com',
    'https://DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM',
  ])('form koreksi tampil untuk %s', (base_url) => {
    render(
      <SettingsTab
        {...propsDasar()}
        selectedProvider={{ ...PROVIDER, kind: 'google', name: 'antigravity-uji', base_url }}
      />,
    );
    expect(screen.getByLabelText(/URL Dasar/)).toBeInTheDocument();
  });
  it('URL lowercase bersih tidak memaksa form koreksi', () => {
    render(
      <SettingsTab
        {...propsDasar()}
        selectedProvider={{ ...PROVIDER, kind: 'google', name: 'antigravity-uji', base_url: 'https://daily-cloudcode-pa.googleapis.com' }}
      />,
    );
    expect(screen.queryByLabelText(/URL Dasar/)).toBeNull();
  });
});

// Blacksmith ronde 20 temuan 2.
describe('SettingsTab — URL kapital tak disentuh tidak ikut terkirim (ronde 20)', () => {
  const propsKapital = (update: ReturnType<typeof vi.fn>) => ({
    ...propsDasar(),
    isManualProvider: true,
    selectedProvider: {
      ...PROVIDER,
      kind: 'google',
      name: 'antigravity-uji',
      base_url: 'HTTPS://DAILY-CLOUDCODE-PA.GOOGLEAPIS.COM',
    },
    api: { providers: { update } } as unknown as SettingsTabProps['api'],
  });

  it('edit nama saja menghasilkan tepat { display_name }', async () => {
    const update = vi.fn(async () => ({}));
    render(<SettingsTab {...propsKapital(update)} />);
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Nama Baru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('prov-1', { display_name: 'Nama Baru' }),
    );
  });

  it('koreksi kapital URL saja mengirim URL kanonis', async () => {
    const update = vi.fn(async () => ({}));
    render(<SettingsTab {...propsKapital(update)} />);
    fireEvent.change(screen.getByLabelText(/URL Dasar/), {
      target: { value: 'https://daily-cloudcode-pa.googleapis.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('prov-1', {
        base_url: 'https://daily-cloudcode-pa.googleapis.com',
      }),
    );
  });

  it('koreksi URL bersama nama mengirim keduanya', async () => {
    const update = vi.fn(async () => ({}));
    render(<SettingsTab {...propsKapital(update)} />);
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), {
      target: { value: 'Nama Baru' },
    });
    fireEvent.change(screen.getByLabelText(/URL Dasar/), {
      target: { value: 'https://daily-cloudcode-pa.googleapis.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Konfigurasi/ }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('prov-1', {
        display_name: 'Nama Baru',
        base_url: 'https://daily-cloudcode-pa.googleapis.com',
      }),
    );
  });
});
