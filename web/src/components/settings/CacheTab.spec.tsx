import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CacheTab } from './CacheTab';
import { ApiError } from '../../api/client';

// CacheTab (Fase 2 R3): kontrol cache respons tinggal di Settings.
// Uji ini mengunci perilaku sesudah Batch C1: aktivasi DITERIMA server
// (kebijakan sidik kunci sudah diterapkan), jadi tombol Aktifkan ada dan
// berfungsi; TTL tersimpan dengan enabled apa adanya; menonaktifkan
// memanggil update dengan enabled=false.

const mockStatsFn = vi.fn();
const mockUpdateFn = vi.fn();
const mockFlushFn = vi.fn();
const mockConfirmModal = vi.fn(async () => true);
const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastInfo = vi.fn();
const mockToastWarn = vi.fn();

vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client');
  return {
    ...actual,
    api: {
      system: {
        cacheStats: () => mockStatsFn(),
        updateCacheSettings: (enabled: boolean, ttl: number) => mockUpdateFn(enabled, ttl),
        flushCache: () => mockFlushFn(),
      },
    },
  };
});

vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, error: mockToastError, info: mockToastInfo, warn: mockToastWarn, confirmModal: mockConfirmModal })) };
});

const STATS_NONAKTIF = {
  enabled: false,
  ttl_seconds: 3600,
  hits: 12,
  misses: 8,
  total_entries: 5,
};

describe('CacheTab — Performa & Cache (Settings)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStatsFn.mockResolvedValue(STATS_NONAKTIF);
    mockUpdateFn.mockResolvedValue(undefined);
    mockFlushFn.mockResolvedValue({ deleted: 5, message: 'Berhasil menghapus 5 entri' });
  });

  it('menampilkan statistik, banner batas tahap awal, dan tombol aktifkan saat nonaktif', async () => {
    render(<CacheTab />);

    // B-455: tunggu BADGE dan RASIO async itu sendiri — versi lama
    // hanya menunggu judul statis 'Cache Respons Redis' (selalu ada
    // sejak render pertama) lalu mengassert badge/rasio secara
    // sinkron, sehingga lari paralel berbeban bisa mengassert
    // sebelum mock statistik selesai.
    expect(await screen.findByText('NONAKTIF')).toBeInTheDocument();
    // Rasio hit: 12/(12+8) = 60,0% (desimal id-ID sejak B-1673)
    expect(await screen.findByText('60,0%')).toBeInTheDocument();
    expect(screen.getByText(/Cache nonaktif — aktifkan/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /aktifkan cache/i })).toBeInTheDocument();
  });

  it('rasio terukur-nol (penyebut nol) tampil netral —, bukan 0.0% emerald (B-453)', async () => {
    mockStatsFn.mockResolvedValue({ ...STATS_NONAKTIF, hits: 0, misses: 0 });
    render(<CacheTab />);

    expect(await screen.findByText('NONAKTIF')).toBeInTheDocument();
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
    expect(screen.getByText('0 kena / 0 total')).toBeInTheDocument();
  });

  it('muatan statistik GAGAL → badge dan angka netral, bukan NONAKTIF/0.0% (B-405)', async () => {
    mockStatsFn.mockRejectedValue(new Error('jaringan putus'));
    render(<CacheTab />);

    expect(await screen.findByText('BELUM TERUKUR')).toBeInTheDocument();
    expect(screen.queryByText('NONAKTIF')).not.toBeInTheDocument();
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
    expect(screen.getByText(/Statistik cache belum dapat dimuat/)).toBeInTheDocument();
    expect(screen.getByText(/Gagal memuat statistik cache/)).toBeInTheDocument();
  });

  it('mengaktifkan cache dengan TTL dari kolom (menit -> detik)', async () => {
    render(<CacheTab />);

    fireEvent.click(await screen.findByRole('button', { name: /aktifkan cache/i }));

    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith(true, 3600);
    });
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  it('menampilkan tombol nonaktifkan dan banner aktif saat cache menyala', async () => {
    mockStatsFn.mockResolvedValue({ ...STATS_NONAKTIF, enabled: true });
    render(<CacheTab />);

    fireEvent.click(await screen.findByRole('button', { name: /nonaktifkan cache/i }));

    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith(false, 3600);
    });
    expect(screen.getByText(/Cache aktif — hanya respons sukses non-streaming/i)).toBeInTheDocument();
  });

  it('menyimpan TTL dengan enabled apa adanya (nonaktif) dalam detik', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));

    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith(false, 1800);
    });
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  // Audit3 V-FF-18: TTL di luar rentang dulu dijepit diam-diam saat simpan
  // (ketik 2000 -> tersimpan 1440). Kini ditolak: galat per-field
  // InputBilangan tampil seketika saat mengetik (B-1782), dan klik
  // Simpan ditahan dengan galat tingkat tab — API tidak dipanggil
  // sama sekali dan nilai lama tidak tertulis diam-diam.
  it('menolak TTL di atas 1440 menit tanpa memanggil API', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '2000' } });
    // B-1782: galat per-field tampil seketika saat mengetik.
    expect(await screen.findByText('Nilai maksimal 1440.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));

    // Galat tingkat tab menegaskan nilai tidak disimpan.
    await waitFor(() => {
      expect(document.getElementById('cache-ttl-galat')).toHaveTextContent(/tidak sah/);
    });
    expect(mockUpdateFn).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalled();
  });

  // B-840: setengah pola lama (aria-invalid + alert tanpa id) dilengkapi —
  // pesan kini GalatField ber-id dan input merujuknya. B-1782: dua pesan
  // galat kini terhubung — galat per-field InputBilangan
  // (id cache-ttl-minutes-galat) + galat tingkat tab (id cache-ttl-galat);
  // keduanya dirujuk aria-describedby input.
  it('galat TTL terhubung ke field lewat id pesan + aria-describedby (B-840)', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '2000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));

    const alertTab = await screen.findByText(/tidak sah — perbaiki isian/i);
    expect(alertTab).toHaveAttribute('id', 'cache-ttl-galat');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'cache-ttl-minutes-galat cache-ttl-galat');
  });

  it('kegagalan simpan tampil sebagai toast, bukan penjelasan kebijakan menetap', async () => {
    mockUpdateFn.mockRejectedValue(new ApiError(500, 'internal_error', 'server bermasalah'));

    render(<CacheTab />);

    fireEvent.click(await screen.findByRole('button', { name: 'Simpan TTL' }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalled();
    });
    expect(screen.queryByText(/Server menolak perubahan ini/i)).not.toBeInTheDocument();
  });
});

describe('CacheTab — keadaan basi (B-650)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStatsFn.mockResolvedValue({ ...STATS_NONAKTIF, enabled: true });
    mockUpdateFn.mockResolvedValue(undefined);
    mockFlushFn.mockResolvedValue({ deleted: 5, message: 'Berhasil menghapus 5 entri' });
  });

  it('muat ulang gagal sesudah sukses → penanda data-terakhir tampil dan aksi atas keadaan basi digerbang', async () => {
    render(<CacheTab />);
    expect(await screen.findByText('AKTIF')).toBeInTheDocument();

    // Muat ulang otomatis sesudah flush: statistik berikutnya GAGAL,
    // sementara data lama masih tampil.
    mockStatsFn.mockRejectedValue(new Error('jaringan putus'));
    fireEvent.click(screen.getByRole('button', { name: /kosongkan cache/i }));
    expect(await screen.findByText(/Gagal memuat statistik cache/)).toBeInTheDocument();

    // Penanda basi persisten ala B-638/B-546 mengaitkan angka lama.
    expect(
      screen.getByText(/data terakhir yang berhasil dimuat, bukan keadaan terukur saat ini/i),
    ).toBeInTheDocument();

    // Tombol yang bertindak atas keadaan basi digerbang selama basi.
    expect(screen.getByRole('button', { name: /nonaktifkan cache/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /simpan ttl/i })).toBeDisabled();
  });

  // B-886: judul konfirmasi pengosongan menyelaraskan istilah tab
  // seberkas ("Cache Respons Redis") — "Response Cache" adalah sisa
  // istilah Inggris polos pada permukaan yang sama.
  it('konfirmasi pengosongan memakai judul "Kosongkan Cache Respons?" (B-886)', async () => {
    render(<CacheTab />);
    expect(await screen.findByText('AKTIF')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /kosongkan cache/i }));

    await waitFor(() => {
      expect(mockConfirmModal).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Kosongkan Cache Respons?' }),
      );
    });
  });

  // B-897 (Putaran Bersih UI/UX #8) diperbarui Blacksmith ronde 1
  // PR #170 temuan 2: toast flush tidak lagi menggemakan pesan
  // backend (selalu Indonesia) — dirumuskan dari kamus + jumlah
  // terhapus; rumusan id identik kata pesan backend lama.
  it('toast flush menyebut jumlah terhapus dari kamus, bukan pesan backend (B-897)', async () => {
    mockFlushFn.mockResolvedValueOnce({
      deleted: 5,
      engine_available: true,
      message: 'Pesan backend yang tidak boleh tampil',
    });
    render(<CacheTab />);
    expect(await screen.findByText('AKTIF')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /kosongkan cache/i }));

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith(
        'Berhasil menghapus 5 entri response cache',
        'Cache Dikosongkan',
      );
    });
    expect(mockToastSuccess).not.toHaveBeenCalledWith(
      expect.stringContaining('Pesan backend'),
      expect.anything(),
    );
  });

  // Blacksmith ronde 1 PR #170 temuan 2: engine tak terpasang
  // (deleted 0, engine_available false) adalah peringatan, bukan
  // sukses mengosongkan cache kosong.
  it('flush engine tak terpasang → toast peringatan, bukan sukses', async () => {
    mockFlushFn.mockResolvedValueOnce({
      deleted: 0,
      engine_available: false,
      message: 'Response cache engine tidak terpasang',
    });
    render(<CacheTab />);
    expect(await screen.findByText('AKTIF')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /kosongkan cache/i }));

    await waitFor(() => {
      expect(mockToastWarn).toHaveBeenCalledWith('Response cache engine tidak terpasang');
    });
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  // B-865 (konvensi heading): judul tab Pengaturan = h2. CacheTab
  // sebelumnya h3 sendiri di antara saudara-saudara tabnya yang h2
  // (DomainTab, BackupTab, AdvancedSettingsTab).
  it('judul tab adalah heading tingkat 2 sejajar tab Pengaturan lain (B-865)', async () => {
    render(<CacheTab />);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Cache Respons Redis' }),
    ).toBeInTheDocument();
  });
});

// B-1031 (Putaran Bersih UI/UX #18, L5-K01): galat muat statistik
// cache dulu berupa <p> polos tanpa role/aria-live dan tanpa toast
// pendamping — satu-satunya permukaan galat muat asinkron yang tidak
// memakai pola QueryError/role="alert", sehingga pengguna AT tidak
// pernah diumumkan kegagalan muat awal maupun muat-ulang.
describe('CacheTab — galat muat diumumkan sebagai alert (B-1031)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStatsFn.mockResolvedValue(STATS_NONAKTIF);
    mockUpdateFn.mockResolvedValue(undefined);
    mockFlushFn.mockResolvedValue({ deleted: 5, message: 'Berhasil menghapus 5 entri' });
  });

  it('B-1031: muat awal gagal → galat tampil sebagai role=alert dengan tombol Coba Lagi', async () => {
    mockStatsFn.mockRejectedValue(new Error('jaringan putus'));
    render(<CacheTab />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Gagal memuat statistik cache/);
    expect(alert).toHaveTextContent(/jaringan putus/);
    expect(screen.getByRole('button', { name: /coba lagi/i })).toBeInTheDocument();
  });

  it('B-1031: muat ulang gagal sesudah sukses → galat juga role=alert (penanda basi tetap role=status)', async () => {
    mockStatsFn.mockResolvedValue({ ...STATS_NONAKTIF, enabled: true });
    render(<CacheTab />);
    expect(await screen.findByText('AKTIF')).toBeInTheDocument();

    mockStatsFn.mockRejectedValue(new Error('jaringan putus'));
    fireEvent.click(screen.getByRole('button', { name: /kosongkan cache/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Gagal memuat statistik cache/);
    expect(
      screen.getByText(/data terakhir yang berhasil dimuat, bukan keadaan terukur saat ini/i),
    ).toBeInTheDocument();
  });

  it('B-1031: klik Coba Lagi pada alert memuat ulang statistik', async () => {
    mockStatsFn.mockRejectedValueOnce(new Error('jaringan putus'));
    render(<CacheTab />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Gagal memuat statistik cache/);
    fireEvent.click(screen.getByRole('button', { name: /coba lagi/i }));

    expect(await screen.findByText('NONAKTIF')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// B-1782: kolom TTL memakai komponen bersama InputBilangan (pola
// ComboBuilder) — inputMode="numeric", galat per-field seketika saat
// mengetik, dan submit ditahan selama kolom tak sah supaya simpan
// tidak menulis nilai lama diam-diam (pola validitas FE-21).
describe('CacheTab — kolom TTL InputBilangan (B-1782)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStatsFn.mockResolvedValue(STATS_NONAKTIF);
    mockUpdateFn.mockResolvedValue(undefined);
    mockFlushFn.mockResolvedValue({ deleted: 5, message: 'Berhasil menghapus 5 entri' });
  });

  it('kolom memakai inputMode numeric dan meneruskan nilai sah ke simpan (menit -> detik)', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    expect(input).toHaveAttribute('inputmode', 'numeric');
    // B-1843: InputBilangan memakai type="text" + inputMode="numeric",
    // bukan type="number" native (yang membersihkan teks 'e'/'.' dan
    // menampilkan spinner).
    expect(input).toHaveAttribute('type', 'text');
    fireEvent.change(input, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));

    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith(false, 5400);
    });
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  it('kolom dikosongkan → galat per-field tampil dan simpan ditahan (nilai lama tidak tertulis)', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '' } });
    expect(await screen.findByText('Kolom angka tidak boleh kosong.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));

    await waitFor(() => {
      expect(document.getElementById('cache-ttl-galat')).toHaveTextContent(/tidak sah/);
    });
    expect(mockUpdateFn).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalled();
  });

  it('aktivasi ditahan selama kolom tak sah, jalan sesudah kolom diperbaiki', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '2000' } });
    fireEvent.click(await screen.findByRole('button', { name: /aktifkan cache/i }));

    await waitFor(() => {
      expect(document.getElementById('cache-ttl-galat')).toHaveTextContent(/tidak sah/);
    });
    expect(mockUpdateFn).not.toHaveBeenCalled();

    // Perbaiki ke nilai sah → galat tingkat tab bersih, aktivasi jalan.
    fireEvent.change(input, { target: { value: '120' } });
    expect(document.getElementById('cache-ttl-galat')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /aktifkan cache/i }));

    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith(true, 7200);
    });
  });

  it('petunjuk masa berlaku mengikuti menit sah, rentang sah saat kolom tak sah', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    expect(await screen.findByText(/Sekitar 1,0 jam masa berlaku/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '30' } });
    expect(await screen.findByText(/Sekitar 30 menit masa berlaku/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '2000' } });
    expect(await screen.findByText(/Rentang sah 1–1440 menit \(maks 24 jam\)/)).toBeInTheDocument();
  });

  // Neon ronde 1 PR #75 (temuan 3): transisi onKotorChange untuk draf
  // tak sah — penjaga pindah tab B-1188 wajib menahan draf tak sah
  // walau nilai induk belum berubah (ttlMenit === ttlAwal).
  it('onKotorChange: draf tak sah menandai kotor, pulih ke nilai awal membersihkan', async () => {
    const mockKotor = vi.fn();
    render(<CacheTab onKotorChange={mockKotor} />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    await waitFor(() => expect(mockKotor).toHaveBeenLastCalledWith(false));
    // Di atas batas — nilai induk tetap 60, tapi draf kotor.
    fireEvent.change(input, { target: { value: '2000' } });
    await waitFor(() => expect(mockKotor).toHaveBeenLastCalledWith(true));
    // Dikosongkan — tetap kotor.
    fireEvent.change(input, { target: { value: '' } });
    await waitFor(() => expect(mockKotor).toHaveBeenLastCalledWith(true));
    // Dipulihkan ke nilai server (60) — bersih kembali.
    fireEvent.change(input, { target: { value: '60' } });
    await waitFor(() => expect(mockKotor).toHaveBeenLastCalledWith(false));
  });

  it('batas bawah (0) dan desimal (1.5) ditolak per-field dan simpan ditahan', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '0' } });
    expect(await screen.findByText('Nilai minimal 1.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));
    await waitFor(() => {
      expect(document.getElementById('cache-ttl-galat')).toHaveTextContent(/tidak sah/);
    });
    expect(mockUpdateFn).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '1.5' } });
    expect(await screen.findByText('Masukkan bilangan bulat yang sah (tanpa desimal).')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));
    expect(mockUpdateFn).not.toHaveBeenCalled();
  });

  // Neon ronde 1 PR #75 (temuan 1): muat ulang sesudah draf tak sah
  // membersihkan kolom walau TTL server sama dengan nilai sah terakhir
  // — regresi yang dulu tertinggal karena InputBilangan hanya sinkron
  // ulang saat prop value berubah (kini dipaksa remount lewat muatRev).
  it('muat ulang sesudah draf tak sah membersihkan kolom (TTL server sama)', async () => {
    render(<CacheTab />);

    // Neon ronde 1 PR #75: key={muatRev} me-remount InputBilangan saat
    // muat berhasil — pegang referensi input HANYA sesudah muat selesai.
    await screen.findByText('NONAKTIF');
    const input = await screen.findByLabelText(/durasi simpan cache dalam menit/i);
    fireEvent.change(input, { target: { value: '2000' } });
    expect(await screen.findByText('Nilai maksimal 1440.')).toBeInTheDocument();

    // Kosongkan Cache memicu muat ulang; server tetap 3600 dtk = 60 menit.
    fireEvent.click(screen.getByRole('button', { name: /kosongkan cache/i }));
    await waitFor(() => {
      expect(
        (screen.getByLabelText(/durasi simpan cache dalam menit/i) as HTMLInputElement).value,
      ).toBe('60');
    });
    expect(screen.queryByText('Nilai maksimal 1440.')).toBeNull();
    expect(document.getElementById('cache-ttl-galat')).toBeNull();

    // Simpan kini jalan dengan nilai server.
    fireEvent.click(screen.getByRole('button', { name: 'Simpan TTL' }));
    await waitFor(() => {
      expect(mockUpdateFn).toHaveBeenCalledWith(false, 3600);
    });
  });
});
