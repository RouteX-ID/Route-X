import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from './App';

// UI05 (audit e175746): perintah palet "Atur Domain Kustom &
// HTTPS" membawa identitas subtab Domain lewat aksi yang HANYA
// berjalan sesudah persetujuan penjaga navigasi App. Draf kotor +
// batal → tab semula dipertahankan; setuju → berpindah ke Domain.
// Yang dirender App SUNGGUHAN (Shell + CommandPalette asli +
// confirmModal Toast asli); isi halaman Dashboard/Settings
// diganti rintisan — rintisan Settings memakai registri kotor dan
// konsumsi tujuan tab ASLI (perilaku halaman Settings sungguhan
// dikunci di pages/Settings.spec.tsx).

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    principal: {
      user: { id: 'usr-1', email: 'admin@routex.local', display_name: 'Admin Uji' },
      roles: ['Administrator'],
    },
    user: {
      id: 'usr-1',
      email: 'admin@routex.local',
      display_name: 'Admin Uji',
      must_change_password: false,
    },
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('./lib/cliCount', () => ({
  muatJumlahToolCli: () => Promise.resolve(null),
}));

vi.mock('./lib/useGatewayStatus', () => ({
  useGatewayStatus: () => 'online',
}));

vi.mock('./pages/Dashboard', async () => {
  const ReactMod = await import('react');
  const { useDaftarkanPemeriksaKotor } = await import('./lib/useDaftarkanPemeriksaKotor');
  const Dashboard: React.FC = () => {
    const [kotor, setKotor] = ReactMod.useState(false);
    useDaftarkanPemeriksaKotor(true, kotor);
    return (
      <div>
        <p>Dasbor uji</p>
        <button type="button" onClick={() => setKotor(true)}>
          Buat Kotor Dasbor Uji
        </button>
      </div>
    );
  };
  return { Dashboard };
});

vi.mock('./pages/Settings', async () => {
  const ReactMod = await import('react');
  const { useDaftarkanPemeriksaKotor } = await import('./lib/useDaftarkanPemeriksaKotor');
  const { EVENT_TAB_PENGATURAN, ambilTabPengaturanTertunda } = await import(
    './lib/tujuanTabPengaturan'
  );
  const Settings: React.FC = () => {
    // Bawaan rintisan 'bahasa' (bukan 'domain' seperti halaman
    // asli) agar konsumsi identitas tujuan terbukti, bukan
    // kebetulan nilai bawaan.
    const [tab, setTab] = ReactMod.useState<string>(
      () => ambilTabPengaturanTertunda() ?? 'bahasa',
    );
    const [kotor, setKotor] = ReactMod.useState(false);
    useDaftarkanPemeriksaKotor(true, kotor);
    ReactMod.useEffect(() => {
      const konsumsi = () => {
        const tujuan = ambilTabPengaturanTertunda();
        if (tujuan) setTab(tujuan);
      };
      window.addEventListener(EVENT_TAB_PENGATURAN, konsumsi);
      return () => window.removeEventListener(EVENT_TAB_PENGATURAN, konsumsi);
    }, []);
    return (
      <div>
        <p>Tab aktif uji: {tab}</p>
        <button type="button" onClick={() => setKotor(true)}>
          Buat Kotor Uji
        </button>
      </div>
    );
  };
  return { Settings };
});

const bukaPaletDanPilihDomain = async () => {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const perintah = await screen.findByText('Atur Domain Kustom & HTTPS');
  fireEvent.click(perintah);
};

describe('App — perintah domain palet sesudah persetujuan penjaga (UI05)', () => {
  beforeEach(() => {
    window.location.hash = '#/system/settings';
  });

  it('bersih di Pengaturan (tab Bahasa) → langsung pindah ke Domain tanpa dialog', async () => {
    render(<App />);
    await screen.findByText('Tab aktif uji: bahasa');
    await bukaPaletDanPilihDomain();
    await screen.findByText('Tab aktif uji: domain');
    expect(screen.queryByText('Buang Perubahan Belum Tersimpan?')).toBeNull();
  });

  // Zip kedua UI05: konsumsi niat di halaman Pengaturan yang sama
  // lewat penjaga tab Settings (pindahTabBerpenjaga — no-op bila
  // sudah Domain, konfirmasi hanya untuk draf CacheTab), BUKAN
  // penjaga navigasi global App. Draf induk (domain/parameter)
  // tidak terbuang oleh pindah tab, jadi dialog global di sini
  // adalah dialog tak perlu; penjaga CacheTab asli dikunci di
  // pages/Settings.spec.tsx.
  it('draf kotor di Pengaturan → pindah ke Domain tanpa dialog global', async () => {
    render(<App />);
    await screen.findByText('Tab aktif uji: bahasa');
    fireEvent.click(screen.getByRole('button', { name: 'Buat Kotor Uji' }));

    await bukaPaletDanPilihDomain();
    await screen.findByText('Tab aktif uji: domain');
    expect(screen.queryByText('Buang Perubahan Belum Tersimpan?')).toBeNull();
  });

  it('sudah di Domain + draf kotor → klik ulang perintah Domain tanpa dialog, tab tetap Domain', async () => {
    render(<App />);
    await screen.findByText('Tab aktif uji: bahasa');
    await bukaPaletDanPilihDomain();
    await screen.findByText('Tab aktif uji: domain');
    fireEvent.click(screen.getByRole('button', { name: 'Buat Kotor Uji' }));

    await bukaPaletDanPilihDomain();
    // Beri kesempatan dialog (bila muncul) untuk tampil.
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Palet Perintah Cepat' })).toBeNull(),
    );
    expect(screen.queryByText('Buang Perubahan Belum Tersimpan?')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tetap di Sini' })).toBeNull();
    expect(screen.getByText('Tab aktif uji: domain')).toBeInTheDocument();
  });

  it('dari halaman lain → Pengaturan terbuka pada tab Domain', async () => {
    window.location.hash = '#/';
    render(<App />);
    await screen.findByText('Dasbor uji');
    await bukaPaletDanPilihDomain();
    await screen.findByText('Tab aktif uji: domain');
    expect(window.location.hash).toBe('#/system/settings');
  });

  it('draf kotor di halaman lain + batal → tetap di halaman asal; setuju → tab Domain', async () => {
    window.location.hash = '#/';
    render(<App />);
    await screen.findByText('Dasbor uji');
    fireEvent.click(screen.getByRole('button', { name: 'Buat Kotor Dasbor Uji' }));

    await bukaPaletDanPilihDomain();
    const batal = await screen.findByRole('button', { name: 'Tetap di Sini' });
    fireEvent.click(batal);
    await waitFor(() =>
      expect(screen.queryByText('Buang Perubahan Belum Tersimpan?')).toBeNull(),
    );
    expect(screen.getByText('Dasbor uji')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/');

    await bukaPaletDanPilihDomain();
    const setuju = await screen.findByRole('button', {
      name: 'Buang Perubahan & Pindah',
    });
    fireEvent.click(setuju);
    await screen.findByText('Tab aktif uji: domain');
    expect(window.location.hash).toBe('#/system/settings');
  });
});
