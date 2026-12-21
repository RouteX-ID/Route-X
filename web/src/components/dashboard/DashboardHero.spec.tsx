import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { DashboardHero } from './DashboardHero';
import type { SystemOverview } from '../../types';

// Spec B-285: DashboardHero tidak boleh mengklaim "Beroperasi"
// dengan titik emerald — apalagi "0/0 upstream sehat" — selama
// muatan pertama, sebelum satu pun data tiba. Klaim sehat hanya
// sah sesudah data benar-benar dimuat.

const propsDasar = {
  overviewGagal: false,
  healthyProvidersCount: 0,
  totalProvidersCount: 0,
  providersTerukur: false,
  overview: null,
  isRefreshing: false,
  onRefresh: vi.fn(),
  onNavigate: vi.fn(),
};

describe('DashboardHero — kejujuran status selama muatan pertama (B-285)', () => {
  it('isLoading → "Memuat Status…", BUKAN "Beroperasi", dan telemetri belum terukur', () => {
    render(<DashboardHero {...propsDasar} isLoading={true} />);

    expect(screen.getByText('Memuat Status…')).toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
    expect(screen.queryByText('0/0')).not.toBeInTheDocument();
  });

  it('muatan selesai → "Beroperasi" + hitungan upstream nyata tampil', () => {
    render(
      <DashboardHero
        {...propsDasar}
        isLoading={false}
        providersTerukur={true}
        healthyProvidersCount={2}
        totalProvidersCount={3}
        overview={{ in_flight_requests: 4 } as SystemOverview}
      />,
    );

    expect(screen.getByText('Beroperasi')).toBeInTheDocument();
    expect(screen.getByText('2/3')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('overviewGagal → "Gateway Tidak Tersedia" (mengalahkan cabang muat)', () => {
    render(<DashboardHero {...propsDasar} isLoading={false} overviewGagal={true} />);

    expect(screen.getByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
  });
});

// Spec B-1537: sisa B-1532 pada label hero — loadError yang lahir
// dari penolakan izin 403 (non-admin, B-102) BUKAN kegagalan
// koneksi; menyebut gateway "Tidak Tersedia" menyesatkan diagnosis
// karena gateway-nya hidup, akunnya saja yang tidak berizin. Pola
// yang sama dengan strip KPI: penanda loadErrorIzin memilih teks.
describe('DashboardHero — kejujuran sebab overviewGagal izin (B-1537, audit tahap 2 butir 11)', () => {
  it('overviewGagal + overviewGagalIzin → "Akses Ditolak", BUKAN "Gateway Tidak Tersedia"', () => {
    render(
      <DashboardHero {...propsDasar} isLoading={false} overviewGagal={true} overviewGagalIzin={true} />,
    );

    expect(screen.getByText('Akses Ditolak')).toBeInTheDocument();
    expect(screen.queryByText('Gateway Tidak Tersedia')).not.toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
  });

  it('overviewGagal jaringan (overviewGagalIzin false) → tetap "Gateway Tidak Tersedia"', () => {
    render(
      <DashboardHero {...propsDasar} isLoading={false} overviewGagal={true} overviewGagalIzin={false} />,
    );

    expect(screen.getByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    expect(screen.queryByText('Akses Ditolak')).not.toBeInTheDocument();
  });
});

// Spec Putaran Bersih UI/UX (sasaran B-1540): WARNA status hero
// wajib mengikuti sebab yang sama dengan labelnya. Keadaan izin
// 403 yang sama dirender NETRAL muted oleh Header/Sidebar
// (keadaan 'terbatas', keputusan rancangan B-1540: server menjawab,
// jadi bukan kegagalan ketersediaan) — hero versi lama memakai
// rose (keluarga error/ketidaktersediaan) untuk "Akses Ditolak",
// mengklaim makna yang sudah dibuktikan salah oleh data 403.
// Oracle peramban nyata putaran ini mengukurnya: teks #F26D6D +
// titik #E45757 pada keadaan izin, identik dengan keadaan offline.
describe('DashboardHero — warna status mengikuti sebab (Putaran UI/UX B-1540)', () => {
  const wadahStatus = (label: string) =>
    screen.getByText(label).closest('[role="status"]') as HTMLElement;
  const titikStatus = (wadah: HTMLElement) =>
    wadah.querySelector('span[aria-hidden="true"]') as HTMLElement;

  it('overviewGagal izin → netral muted (text/bg-text-muted), BUKAN rose', () => {
    render(
      <DashboardHero {...propsDasar} isLoading={false} overviewGagal={true} overviewGagalIzin={true} />,
    );

    const wadah = wadahStatus('Akses Ditolak');
    expect(wadah.className).toContain('text-text-muted');
    expect(wadah.className).not.toContain('text-rose-400');
    expect(titikStatus(wadah).className).toContain('bg-text-muted');
    expect(titikStatus(wadah).className).not.toContain('bg-rose-500');
  });

  it('overviewGagal jaringan → rose DIPERTAHANKAN (pengunci perilaku sah)', () => {
    render(
      <DashboardHero {...propsDasar} isLoading={false} overviewGagal={true} overviewGagalIzin={false} />,
    );

    const wadah = wadahStatus('Gateway Tidak Tersedia');
    expect(wadah.className).toContain('text-rose-400');
    expect(titikStatus(wadah).className).toContain('bg-rose-500');
  });

  it('sehat → emerald DIPERTAHANKAN (pengunci perilaku sah)', () => {
    render(
      <DashboardHero
        {...propsDasar}
        isLoading={false}
        providersTerukur={true}
        healthyProvidersCount={1}
        totalProvidersCount={1}
        overview={{ in_flight_requests: 0 } as SystemOverview}
      />,
    );

    const wadah = wadahStatus('Beroperasi');
    expect(wadah.className).toContain('text-emerald-400');
    expect(titikStatus(wadah).className).toContain('bg-emerald-500');
  });
});

// Spec B-346: muatan PARSIAL — Dashboard hanya menyetel loadError
// untuk kegagalan ringkasan atau kegagalan total, jadi sumber
// provider/overview yang gagal sendirian mencapai hero dengan
// loadError null dan isLoading false. Hero versi lama mengklaim
// "Beroperasi" + "0/0 upstream sehat" + in-flight 0 dari data yang
// tidak pernah tiba. Kini klaim digerbangi keberadaan datanya:
// hitungan upstream pada providersTerukur, status + in-flight pada
// overview.
// B-898 (Putaran Bersih UI/UX #8): tombol navigasi hero memakai
// nama kanonis halaman "Permintaan" (sama dengan Sidebar/MobileNav/
// Palette) — teks "Request Log" dan aria-label lamanya tidak boleh
// kembali.
describe('DashboardHero — nama kanonis halaman Permintaan (B-898)', () => {
  it('tombol berbunyi "Riwayat Permintaan" dengan aria-label "Buka halaman Permintaan"', () => {
    render(<DashboardHero {...propsDasar} isLoading={false} />);

    const tombol = screen.getByRole('button', { name: 'Buka halaman Permintaan' });
    // B-1662-lanjutan: label terlihat "Riwayat Permintaan" agar tak
    // tertukar dengan tab metrik "Permintaan" pada grafik Dasbor;
    // nama kanonis halaman (aria-label) tidak berubah.
    expect(tombol).toHaveTextContent('Riwayat Permintaan');
    expect(screen.queryByText('Request Log')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buka halaman Request Log' })).not.toBeInTheDocument();
  });
});

describe('DashboardHero — kejujuran muatan parsial (B-346)', () => {
  it('provider belum pernah tiba (overview ada) → hitungan "—", status tetap dari overview', () => {
    render(
      <DashboardHero
        {...propsDasar}
        isLoading={false}
        providersTerukur={false}
        healthyProvidersCount={0}
        totalProvidersCount={0}
        overview={{ in_flight_requests: 7 } as SystemOverview}
      />,
    );

    expect(screen.getByText('Beroperasi')).toBeInTheDocument();
    expect(screen.queryByText('0/0')).not.toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
  });

  it('overview tidak tiba (bukan overviewGagal, bukan loading) → "Status Tidak Diketahui", in-flight "—"', () => {
    render(
      <DashboardHero
        {...propsDasar}
        isLoading={false}
        providersTerukur={true}
        healthyProvidersCount={1}
        totalProvidersCount={2}
        overview={null}
      />,
    );

    expect(screen.getByText('Status Tidak Diketahui')).toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });
});

// Refaktor UI/UX Des 2026: hero menjadi baris status tenang — URL
// dasar klien bertombol salin (klaim "Tersalin" menunggu hasil
// clipboard, pola B-1067/B-1082), tautan ke Kesehatan Sistem, dan
// tepat SATU aksi primer; aksi lain senyap (ghost).
describe('DashboardHero — baris status (Refaktor UI/UX Des 2026)', () => {
  it('URL dasar origin + /v1 tampil dan tombol salin menyalinnya', async () => {
    const tulis = vi.fn(async (_teks: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: tulis }, configurable: true });
    render(<DashboardHero {...propsDasar} isLoading={false} />);

    const url = `${window.location.origin}/v1`;
    expect(screen.getByText(url)).toBeInTheDocument();
    act(() => {
      screen.getByRole('button', { name: 'Salin URL dasar gateway' }).click();
    });
    await screen.findByText('Tersalin');
    expect(tulis).toHaveBeenCalledWith(url);
  });

  it('tautan Kesehatan Sistem menavigasi ke /system/health', () => {
    const onNavigate = vi.fn();
    render(<DashboardHero {...propsDasar} isLoading={false} onNavigate={onNavigate} />);
    act(() => {
      screen.getByRole('button', { name: /Kesehatan Sistem/ }).click();
    });
    expect(onNavigate).toHaveBeenCalledWith('/system/health');
  });

  it('tepat satu tombol primer (Riwayat Permintaan); Segarkan & Panduan senyap; tanpa tombol Integrasi CLI', () => {
    const { container } = render(
      <DashboardHero {...propsDasar} isLoading={false} onShowGuide={vi.fn()} />,
    );
    const primer = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.className.split(/\s+/).includes('bg-accent'),
    );
    expect(primer).toHaveLength(1);
    expect(primer[0]).toHaveTextContent('Riwayat Permintaan');
    expect(screen.getByRole('button', { name: 'Segarkan metrik dashboard' }).className).not.toContain('bg-accent');
    expect(screen.getByRole('button', { name: 'Buka Panduan Cepat' }).className).not.toContain('bg-accent');
    expect(screen.queryByRole('button', { name: 'Buka Integrasi CLI' })).toBeNull();
  });
});

// Audit mandiri tahap 2 butir 11/8: overview basi yang gagal
// berulang tidak hijau; hitungan upstream terpotong berpenanda +.
describe('DashboardHero — audit tahap 2 butir 11/8', () => {
  it('overview ada tetapi overviewGagal → "Gateway Tidak Tersedia", bukan hijau dari potret basi', () => {
    render(
      <DashboardHero
        {...propsDasar}
        isLoading={false}
        overviewGagal={true}
        overview={{ in_flight_requests: 3 } as SystemOverview}
      />,
    );
    expect(screen.getByText('Gateway Tidak Tersedia')).toBeInTheDocument();
    expect(screen.queryByText('Beroperasi')).not.toBeInTheDocument();
  });

  it('providersTerpotong → hitungan "2/3+"', () => {
    render(
      <DashboardHero
        {...propsDasar}
        isLoading={false}
        providersTerukur={true}
        providersTerpotong={true}
        healthyProvidersCount={2}
        totalProvidersCount={3}
        overview={{ in_flight_requests: 0 } as SystemOverview}
      />,
    );
    expect(screen.getByText('2/3+')).toBeInTheDocument();
  });
});
