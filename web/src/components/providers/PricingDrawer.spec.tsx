import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { PricingDrawer, hargaEfektifSekarang, normalisasiDesimal } from './PricingDrawer';
import type { Price, Provider, ProviderModel, ReferencePrice } from '../../types';

// Drawer memakai focus-trap-react; di jsdom trap dimatikan seperti spec lain.
vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

const mockToastSuccess = vi.fn();
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: mockToastSuccess, confirmModal: vi.fn() })) };
});

const mockHistory = vi.fn();
const mockReference = vi.fn();
const mockSetPrice = vi.fn();
vi.mock('../../api/client', async () => {
  const { ApiErrorMock } = await import('../../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      models: {
        pricingHistory: (...args: unknown[]) => mockHistory(...args),
        pricingReference: (...args: unknown[]) => mockReference(...args),
        setPrice: (...args: unknown[]) => mockSetPrice(...args),
      },
    },
  };
});

const MAPPING: ProviderModel = {
  id: 'pm-1',
  model_id: 'model-uuid-1',
  provider_id: 'prov-1',
  upstream_model_name: 'claude-sonnet-5',
  enabled: true,
  created_at: '2026-09-01T00:00:00Z',
};

const PROVIDER: Provider = {
  id: 'prov-1',
  name: 'anthropic-utama',
  display_name: 'Anthropic Utama',
  kind: 'anthropic',
  base_url: 'https://api.anthropic.com',
  enabled: true,
  priority: 1,
  weight: 1,
  timeout_ms: 30000,
  max_retries: 2,
  consecutive_failures: 0,
  created_at: '2026-09-01T00:00:00Z',
  updated_at: '2026-09-01T00:00:00Z',
};

// Harga efektif contoh: sama persis dengan acuan katalog seed Anthropic
// untuk claude-sonnet-5 (input 2, output 10, cached 0.20).
const HARGA_BERLAKU: Price = {
  id: 'price-2',
  provider_model_id: 'pm-1',
  input_per_1m_usd: '2',
  output_per_1m_usd: '10',
  cached_input_per_1m_usd: '0.2',
  reasoning_per_1m_usd: null,
  currency: 'USD',
  effective_from: '2026-09-02T00:00:00Z',
  effective_to: null,
  source: 'manual',
  created_at: '2026-09-02T00:00:00Z',
};

const HARGA_LAMA: Price = {
  ...HARGA_BERLAKU,
  id: 'price-1',
  input_per_1m_usd: '3',
  output_per_1m_usd: '15',
  effective_from: '2026-09-01T00:00:00Z',
  effective_to: '2026-09-02T00:00:00Z',
};

const ACUAN_TERSEDIA: ReferencePrice = {
  available: true,
  provider_kind: 'anthropic',
  upstream_model: 'claude-sonnet-5',
  input_per_1m_usd: '2',
  output_per_1m_usd: '10',
  cached_input_per_1m_usd: '0.2',
  source: 'platform.claude.com/docs/en/about-claude/pricing',
  fetched_on: '2026-09-02',
};

const ACUAN_KOSONG: ReferencePrice = {
  available: false,
  provider_kind: 'anthropic',
  upstream_model: 'claude-sonnet-5',
};

function renderDrawer() {
  return render(<PricingDrawer mapping={MAPPING} provider={PROVIDER} onClose={vi.fn()} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockHistory.mockResolvedValue({ items: [HARGA_BERLAKU, HARGA_LAMA] });
  mockReference.mockResolvedValue(ACUAN_TERSEDIA);
  mockSetPrice.mockResolvedValue(HARGA_BERLAKU);
});

describe('hargaEfektifSekarang', () => {
  const sekarang = new Date('2026-09-03T00:00:00Z');
  it('memilih baris yang rentang efektifnya memuat sekarang, bukan sekadar baris terbuka', () => {
    expect(hargaEfektifSekarang([HARGA_LAMA, HARGA_BERLAKU], sekarang)?.id).toBe('price-2');
  });
  it('mengabaikan baris terbuka yang effective_from-nya masih di masa depan', () => {
    const masaDepan: Price = { ...HARGA_BERLAKU, id: 'price-3', effective_from: '2027-01-01T00:00:00Z' };
    expect(hargaEfektifSekarang([masaDepan], sekarang)).toBeUndefined();
  });
  it('mengembalikan undefined untuk riwayat kosong', () => {
    expect(hargaEfektifSekarang([], sekarang)).toBeUndefined();
  });
});

describe('PricingDrawer', () => {
  it('menampilkan harga acuan dari endpoint reference beserta sumbernya', async () => {
    renderDrawer();
    expect(await screen.findByText(/platform\.claude\.com\/docs\/en\/about-claude\/pricing/)).toBeTruthy();
    expect(mockReference).toHaveBeenCalledWith('pm-1');
    // Nilai acuan tampil di seksi acuan DAN (karena sama) di seksi efektif.
    expect(screen.getAllByText('$2 / 1M token').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/hanya tawaran awal/)).toBeTruthy();
  });

  it('menampilkan harga efektif dari riwayat dan riwayat lamanya', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    expect(mockHistory).toHaveBeenCalledWith('pm-1');
    // Baris riwayat lama tampil sebagai riwayat, bukan sebagai harga efektif.
    expect(screen.getByText(/\$3 in · \$15 out/)).toBeTruthy();
    expect(screen.getByText(/masih terbuka/)).toBeTruthy();
  });

  it('menyatakan belum ada harga efektif dan acuan kosong secara jujur', async () => {
    mockHistory.mockResolvedValue({ items: [] });
    mockReference.mockResolvedValue(ACUAN_KOSONG);
    renderDrawer();
    expect(await screen.findByText(/tanpa biaya/)).toBeTruthy();
    expect(screen.queryByText(/\(unpriced\)/)).toBeNull();
    expect(screen.getByText(/tidak punya harga yang bisa dipertanggungjawabkan/)).toBeTruthy();
    expect(screen.getByText(/Belum ada riwayat harga/)).toBeTruthy();
  });

  it('menampilkan galat yang jujur dan tombol coba lagi saat endpoint gagal', async () => {
    mockHistory.mockRejectedValue(new Error('jaringan putus'));
    renderDrawer();
    expect(await screen.findByText(/Data gagal dimuat/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Coba Lagi/ })).toBeTruthy();
  });

  it('mengisi formulir dari acuan tanpa langsung memasang, lalu menulis lewat endpoint tulis', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    fireEvent.click(screen.getByRole('button', { name: /Pakai harga acuan sebagai isian/ }));
    expect((screen.getByLabelText(/Input \(USD/) as HTMLInputElement).value).toBe('2');
    expect((screen.getByLabelText(/Output \(USD/) as HTMLInputElement).value).toBe('10');
    // Mengisi dari acuan TIDAK boleh memasang harga dengan sendirinya.
    expect(mockSetPrice).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
    await waitFor(() => expect(mockSetPrice).toHaveBeenCalledTimes(1));
    expect(mockSetPrice).toHaveBeenCalledWith('pm-1', {
      input_per_1m_usd: '2',
      output_per_1m_usd: '10',
      cached_input_per_1m_usd: '0.2',
    });
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalled());
    // Sesudah menulis, riwayat dimuat ulang agar harga efektif terbaru tampil.
    expect(mockHistory).toHaveBeenCalledTimes(2);
  });

  it('menolak submit kosong tanpa memanggil endpoint tulis', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
    expect(await screen.findByText(/wajib diisi/)).toBeTruthy();
    expect(mockSetPrice).not.toHaveBeenCalled();
  });

  // B-812: pola field-error bersama — galat validasi terhubung ke field
  // input/output (aria-invalid + aria-describedby ke pesan ber-id);
  // galat API tetap terhubung lewat describedby TANPA aria-invalid.
  it('B-812: galat validasi terhubung ke field harga; galat API tidak menandai field tidak valid', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    const input = screen.getByLabelText(/Input \(USD/);
    const output = screen.getByLabelText(/Output \(USD/);
    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
    const pesan = await screen.findByRole('alert');
    expect(pesan.id).toBe('harga-form-galat');
    expect(pesan.textContent).toMatch(/wajib diisi/);
    for (const field of [input, output]) {
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(field.getAttribute('aria-describedby')).toBe('harga-form-galat');
    }
    // Isi sah tetapi API menolak: pesan tetap terhubung, field TIDAK
    // ditandai tidak valid (yang gagal server, bukan isian operator).
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.change(output, { target: { value: '10' } });
    mockSetPrice.mockRejectedValueOnce(new Error('server menolak'));
    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
    expect(await screen.findByText(/server menolak/)).toBeTruthy();
    for (const field of [input, output]) {
      expect(field.getAttribute('aria-invalid')).toBeNull();
      expect(field.getAttribute('aria-describedby')).toBe('harga-form-galat');
    }
  });
});

describe('PricingDrawer — penjaga urutan muat (B-486)', () => {
  it('respons basi pemetaan sebelumnya tidak menimpa acuan pemetaan yang sedang dibuka', async () => {
    let resolveHistA!: (v: { items: Price[] }) => void;
    let resolveRefA!: (v: ReferencePrice) => void;
    const janjiHistA = new Promise<{ items: Price[] }>((r) => {
      resolveHistA = r;
    });
    const janjiRefA = new Promise<ReferencePrice>((r) => {
      resolveRefA = r;
    });
    mockHistory.mockImplementation((id: string) =>
      id === 'pm-1' ? janjiHistA : Promise.resolve({ items: [] as Price[] })
    );
    mockReference.mockImplementation((id: string) =>
      id === 'pm-1'
        ? janjiRefA
        : Promise.resolve({
            ...ACUAN_TERSEDIA,
            input_per_1m_usd: '7',
            output_per_1m_usd: '70',
            cached_input_per_1m_usd: '0.7',
            source: 'sumber-b.example',
          } as ReferencePrice)
    );

    const { rerender } = render(
      <PricingDrawer mapping={MAPPING} provider={PROVIDER} onClose={vi.fn()} />
    );
    // Berpindah ke pemetaan B selagi muatan A tertahan.
    rerender(
      <PricingDrawer mapping={{ ...MAPPING, id: 'pm-2' }} provider={PROVIDER} onClose={vi.fn()} />
    );
    expect(await screen.findByText(/sumber-b\.example/)).toBeTruthy();

    // Respons A tiba terakhir — wajib diabaikan.
    await act(async () => {
      resolveHistA({ items: [] });
      resolveRefA(ACUAN_TERSEDIA);
    });
    expect(screen.queryByText(/platform\.claude\.com/)).toBeNull();

    // "Pakai acuan" mengisi harga MILIK B (7), bukan milik A (2).
    fireEvent.click(screen.getByRole('button', { name: /Pakai harga acuan sebagai isian/ }));
    expect((screen.getByLabelText(/Input \(USD/) as HTMLInputElement).value).toBe('7');
  });
});

// B-905 (Putaran Bersih UI/UX #11): harga input/output SUNGGUH
// wajib (handler simpan menolak kosong) tetapi sebelumnya tanpa
// penanda kewajiban apa pun — tanpa asterisk di label dan tanpa
// required — sementara kolom ketiga di formulir yang sama justru
// berlabel eksplisit "opsional". Pola dominan formulir aplikasi
// (P1): label ber-asterisk + atribut required natif pada kolom,
// di dalam form noValidate agar validasi tetap milik handler
// aplikasi (pesan GalatField B-812), bukan gelembung native.
describe('PricingDrawer — penanda wajib harga input/output (B-905)', () => {
  it('kedua kolom harga ber-required dan labelnya ber-asterisk; kolom cache tetap opsional', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);

    const input = screen.getByLabelText(/Input \(USD/) as HTMLInputElement;
    const output = screen.getByLabelText(/Output \(USD/) as HTMLInputElement;
    expect(input).toBeRequired();
    expect(output).toBeRequired();
    expect(
      document.querySelector('label[for="harga-input"]')?.textContent,
    ).toContain('*');
    expect(
      document.querySelector('label[for="harga-output"]')?.textContent,
    ).toContain('*');

    const cached = screen.getByLabelText(/Input cache/) as HTMLInputElement;
    expect(cached).not.toBeRequired();
  });

  it('form ber-noValidate: validasi kosong tetap pesan aplikasi, bukan native', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    // W-01 (Polesan #9): Drawer kini dirender lewat portal ke
    // document.body, jadi formulir dicari di document (pola yang sama
    // dengan pencarian label di uji sebelumnya), bukan di wadah render.
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    expect(form?.noValidate).toBe(true);
  });
});

// PR-F6 — FE-19 (issue #49): placeholder menganjurkan koma desimal
// id-ID ("mis. 0,25") tetapi ParseUSD backend hanya menerima titik.
// Koma desimal tunggal wajib dinormalisasi ke titik sebelum kirim;
// nilai dengan titik+koma dibiarkan agar backend menolak jujur.
describe('PricingDrawer — normalisasi koma desimal (FE-19, PR-F6)', () => {
  it('koma desimal tunggal dinormalisasi ke titik sebelum kirim', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    fireEvent.change(screen.getByLabelText(/Input \(USD/), {
      target: { value: '0,25' },
    });
    fireEvent.change(screen.getByLabelText(/Output \(USD/), {
      target: { value: '1,5' },
    });
    // Temuan Neon ronde 1: kolom Input cache adalah pemicu langsung
    // FE-19 (placeholder "mis. 0,25") dan memakai cabang kondisional
    // tersendiri — wajib ikut diisi berkoma dan dinormalisasi.
    fireEvent.change(screen.getByLabelText(/Input cache/), {
      target: { value: '0,25' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
    await waitFor(() => expect(mockSetPrice).toHaveBeenCalledTimes(1));
    expect(mockSetPrice).toHaveBeenCalledWith('pm-1', {
      input_per_1m_usd: '0.25',
      output_per_1m_usd: '1.5',
      cached_input_per_1m_usd: '0.25',
    });
  });

  it('normalisasiDesimal: hanya satu koma antar angka yang diubah', () => {
    expect(normalisasiDesimal('0,25')).toBe('0.25');
    expect(normalisasiDesimal('  12,5  ')).toBe('12.5');
    expect(normalisasiDesimal('0.25')).toBe('0.25');
    expect(normalisasiDesimal('1.000,25')).toBe('1.000,25');
    expect(normalisasiDesimal('0,2,5')).toBe('0,2,5');
  });

  // Temuan UI Neon ronde 1: ketiga input harga terukur 30px desktop /
  // 35,3px ponsel — di bawah lantai formulir 44px ponsel / 38px
  // desktop (standar tata letak baris 12). Lantai kini di inputKelas.
  it('ketiga input harga memenuhi lantai formulir 44px ponsel / 38px desktop', async () => {
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    for (const label of [/Input \(USD/, /Output \(USD/, /Input cache/]) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.classList.contains('min-h-[44px]')).toBe(true);
      expect(input.classList.contains('sm:min-h-[38px]')).toBe(true);
    }
  });
});

// Ronde 6 temuan 6: harga pemetaan yang DELETE
// penyedia/pemetaannya berjalan tidak dipasang lewat
// pintu katalog; DELETE batal membuka kembali.
describe('PricingDrawer — penjaga DELETE (ronde 6)', () => {
  it('hapusPemetaan berjalan: tombol nonaktif, nol POST; lepas membuka', async () => {
    const { kunciPendingOperasi, usePendingOperasiModul } =
      await import('../../lib/pendingOperasiModul');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { renderHook } = await import('@testing-library/react');
    const { result } = renderHook(() => usePendingOperasiModul());
    const kunci = kunciPendingOperasi(
      'hapusPemetaan', identitasSesiKini(), MAPPING.provider_id, MAPPING.id,
    );
    act(() => { result.current.mulai(kunci); });
    try {
      renderDrawer();
      await screen.findByText(/platform\.claude\.com/);
      fireEvent.change(screen.getByLabelText(/Input \(USD/), { target: { value: '2' } });
      fireEvent.change(screen.getByLabelText(/Output \(USD/), { target: { value: '10' } });
      const tombol = screen.getByRole('button', { name: /Pasang harga/ });
      expect(tombol).toBeDisabled();
      fireEvent.click(tombol);
      expect(mockSetPrice).not.toHaveBeenCalled();
      act(() => { result.current.selesai(kunci); });
      expect(tombol).not.toBeDisabled();
    } finally {
      act(() => { result.current.selesai(kunci); });
    }
  });
});

// Blacksmith PR h-black01#1 ronde 7 temuan 1+7+8.
describe('PricingDrawer — kunci penerus, draf beku, harga efektif dibuka ulang (ronde 7)', () => {
  const isiHarga = (input: string, output: string) => {
    fireEvent.change(screen.getByLabelText(/Input \(USD/), {
      target: { value: input },
    });
    fireEvent.change(screen.getByLabelText(/Output \(USD/), {
      target: { value: output },
    });
  };
  const klikPasang = () =>
    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));

  it('temuan 7: draf beku selama POST sesi drawer ini, aktif lagi sesudah galat', async () => {
    let tolak!: (e: Error) => void;
    mockSetPrice.mockImplementation(
      () =>
        new Promise((_res, rej) => {
          tolak = rej;
        }),
    );
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    isiHarga('5', '25');
    klikPasang();
    expect(mockSetPrice).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/Input \(USD/)).toBeDisabled();
    expect(screen.getByLabelText(/Output \(USD/)).toBeDisabled();
    // Tombol Pakai acuan tidak dapat dipakai selama
    // penyegaran (panel acuan menampilkan status memuat).
    const tombolPakai = screen.queryByRole('button', {
      name: /Pakai harga acuan/,
    });
    expect(tombolPakai === null || tombolPakai.hasAttribute('disabled')).toBe(
      true,
    );
    await act(async () => {
      tolak(new Error('gagal'));
    });
    expect(screen.getByLabelText(/Input \(USD/)).not.toBeDisabled();
    expect(screen.getByLabelText(/Input \(USD/)).toHaveValue('5');
  });

  it('temuan 8: drawer dibuka ulang selagi POST berjalan — harga efektif terbarui, draf baru bertahan', async () => {
    let selesaikanPost!: () => void;
    mockSetPrice.mockImplementation(
      () =>
        new Promise<Price>((res) => {
          selesaikanPost = () => res(HARGA_BERLAKU);
        }),
    );
    const hargaBaru: Price = {
      ...HARGA_BERLAKU,
      id: 'price-3',
      input_per_1m_usd: '7',
      output_per_1m_usd: '35',
      effective_from: '2026-09-03T00:00:00Z',
    };
    let riwayatBaru = false;
    mockHistory.mockImplementation(async () => ({
      items: riwayatBaru
        ? [hargaBaru, HARGA_BERLAKU]
        : [HARGA_BERLAKU, HARGA_LAMA],
    }));
    const pertama = renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    isiHarga('7', '35');
    klikPasang();
    expect(mockSetPrice).toHaveBeenCalledTimes(1);
    // Tutup + buka lagi (instance baru) selagi POST tertahan;
    // GET riwayat sesi baru selesai dengan harga lama.
    pertama.unmount();
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    isiHarga('9', '45');
    riwayatBaru = true;
    await act(async () => {
      selesaikanPost();
    });
    // Harga efektif sesi aktif terbarui dari POST pendahulu…
    expect(await screen.findByText('$7 / 1M token')).toBeTruthy();
    // …tanpa menghapus draf baru sesi ini.
    expect(screen.getByLabelText(/Input \(USD/)).toHaveValue('9');
    expect(screen.getByLabelText(/Output \(USD/)).toHaveValue('45');
  });

  it('temuan 1: muat konfirmasi simpan A selesai sesudah simpan B mulai — simpan C ditolak sampai B selesai', async () => {
    const penyelesaiPost: Array<() => void> = [];
    mockSetPrice.mockImplementation(
      () =>
        new Promise<Price>((res) => {
          penyelesaiPost.push(() => res(HARGA_BERLAKU));
        }),
    );
    let selesaikanMuatA!: () => void;
    let jumlahMuat = 0;
    mockHistory.mockImplementation(() => {
      jumlahMuat += 1;
      if (jumlahMuat === 2) {
        return new Promise((res) => {
          selesaikanMuatA = () =>
            res({ items: [HARGA_BERLAKU, HARGA_LAMA] });
        });
      }
      return Promise.resolve({ items: [HARGA_BERLAKU, HARGA_LAMA] });
    });
    const sesiA = renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    isiHarga('5', '25');
    klikPasang();
    await act(async () => {
      penyelesaiPost[0]();
    });
    // Muat konfirmasi A tertahan; sesi drawer baru
    // memulai simpan B.
    sesiA.unmount();
    const sesiB = renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    isiHarga('6', '30');
    klikPasang();
    expect(mockSetPrice).toHaveBeenCalledTimes(2);
    await act(async () => {
      selesaikanMuatA();
    });
    // Konfirmasi A selesai tidak melepas kunci B:
    // sesi ketiga tetap ditolak.
    sesiB.unmount();
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    isiHarga('8', '40');
    klikPasang();
    expect(mockSetPrice).toHaveBeenCalledTimes(2);
    await act(async () => {
      penyelesaiPost[1]();
    });
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 4.
describe('PricingDrawer — harga lama tak dinyatakan efektif selama penyegaran (ronde 8)', () => {
  it('temuan 4: POST berhasil, GET riwayat+acuan tertahan — tak ada klaim harga lama/tanpa biaya; harga baru tampil, draf penerus utuh', async () => {
    const hargaBaru: Price = {
      ...HARGA_BERLAKU,
      id: 'price-9',
      input_per_1m_usd: '7',
      output_per_1m_usd: '35',
      effective_from: '2026-09-03T00:00:00Z',
    };
    let jumlahRiwayat = 0;
    let selesaikanRiwayat!: (v: { items: Price[] }) => void;
    let selesaikanAcuan!: (v: ReferencePrice) => void;
    mockHistory.mockImplementation(() => {
      jumlahRiwayat += 1;
      if (jumlahRiwayat === 1) {
        return Promise.resolve({ items: [HARGA_BERLAKU, HARGA_LAMA] });
      }
      return new Promise<{ items: Price[] }>((res) => {
        selesaikanRiwayat = res;
      });
    });
    let jumlahAcuan = 0;
    mockReference.mockImplementation(() => {
      jumlahAcuan += 1;
      if (jumlahAcuan === 1) return Promise.resolve(ACUAN_TERSEDIA);
      return new Promise<ReferencePrice>((res) => {
        selesaikanAcuan = res;
      });
    });
    mockSetPrice.mockResolvedValue(hargaBaru);
    renderDrawer();
    await screen.findByText(/platform\.claude\.com/);
    expect(screen.getAllByText('$2 / 1M token').length).toBeGreaterThanOrEqual(1);
    fireEvent.change(screen.getByLabelText(/Input \(USD/), {
      target: { value: '7' },
    });
    fireEvent.change(screen.getByLabelText(/Output \(USD/), {
      target: { value: '35' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Pasang harga/ }));
    // POST selesai, penyegaran tertahan: panel tidak
    // mengklaim harga lama $2 sebagai efektif.
    await waitFor(() => expect(jumlahRiwayat).toBe(2));
    expect(screen.queryByText('$2 / 1M token')).toBeNull();
    expect(screen.queryByText(/tanpa biaya/i)).toBeNull();
    // Tombol Pakai acuan tidak dapat dipakai selama
    // penyegaran (panel acuan menampilkan status memuat).
    const tombolPakai = screen.queryByRole('button', {
      name: /Pakai harga acuan/,
    });
    expect(tombolPakai === null || tombolPakai.hasAttribute('disabled')).toBe(
      true,
    );
    // Draf penerus tetap bisa disunting selama penyegaran.
    fireEvent.change(screen.getByLabelText(/Input \(USD/), {
      target: { value: '9' },
    });
    await act(async () => {
      selesaikanRiwayat({ items: [hargaBaru, HARGA_BERLAKU] });
      selesaikanAcuan(ACUAN_TERSEDIA);
    });
    expect(await screen.findByText('$7 / 1M token')).toBeTruthy();
    expect(screen.getByLabelText(/Input \(USD/)).toHaveValue('9');
  });
});
