import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Observability } from './Observability';
import { ToastProvider } from '../context/ToastContext';

// Spec B-225: halaman Observability harus jujur soal muatan parsial —
// kegagalan statistik cache terlihat sebagai peringatan + KPI
// "tidak tersedia" (bukan 0,0% hijau karangan), dan kegagalan tombol
// Uji Langsung tampil sebagai pesan galat eksplisit.
// Refaktor UI/UX Des 2026: tombol Uji Latensi pindah ke Kesehatan
// Sistem — asersi galat eksplisitnya kini di pages/SystemHealth.spec;
// di sini dikunci ketiadaannya + tautan senyap ke halaman barunya.

const seriesMock = vi.fn();
const breakdownMock = vi.fn();
const summaryMock = vi.fn();
const cacheMock = vi.fn();
const diagMock = vi.fn();
const jobsMock = vi.fn();
const healthMock = vi.fn();

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      observability: {
        series: (...a: unknown[]) => seriesMock(...a),
        breakdown: (...a: unknown[]) => breakdownMock(...a),
        summary: (...a: unknown[]) => summaryMock(...a),
        health: () => healthMock(),
      },
      system: {
        cacheStats: () => cacheMock(),
        diagnostics: () => diagMock(),
        jobs: () => jobsMock(),
        triggerJob: vi.fn(),
      },
    },
  };
});

const diagOk = {
  version: 'v-test',
  num_goroutine: 42,
  db_pool: { max_conns: 10, acquired_conns: 2 },
};

beforeEach(() => {
  seriesMock
    .mockReset()
    .mockResolvedValue({ points: [{ timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1 }] });
  breakdownMock.mockReset().mockResolvedValue({ items: [] });
  summaryMock
    .mockReset()
    .mockResolvedValue({ total_requests: 10, error_requests: 0, error_rate: 0, total_tokens: 100, total_cost_usd: 0.1 });
  cacheMock.mockReset().mockResolvedValue({ enabled: true, total_entries: 5, hits: 3, misses: 1 });
  diagMock.mockReset().mockResolvedValue(diagOk);
  jobsMock.mockReset().mockResolvedValue({ items: [] });
  healthMock.mockReset().mockResolvedValue({ providers: [] });
});

function renderPage() {
  return render(
    <ToastProvider>
      <Observability />
    </ToastProvider>,
  );
}

describe('Observability — kejujuran muatan parsial (B-225)', () => {
  it('statistik cache gagal → peringatan parsial + KPI "tidak tersedia", BUKAN 0.0% hijau', async () => {
    cacheMock.mockRejectedValue(new Error('cache tidak terjangkau'));
    renderPage();

    expect(await screen.findByText(/Sebagian data gagal dimuat: statistik cache/)).toBeInTheDocument();
    expect(await screen.findByText('statistik cache tidak tersedia')).toBeInTheDocument();
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
  });

  it('semua sumber sukses → tidak ada peringatan parsial dan rasio cache terukur tampil', async () => {
    renderPage();

    expect(await screen.findByText('75,0%')).toBeInTheDocument();
    expect(screen.queryByText(/Sebagian data gagal dimuat/)).not.toBeInTheDocument();
  });

  it('Uji Latensi tidak lagi di Analitik; tautan senyap membawa ke Kesehatan Sistem', async () => {
    const onNavigate = vi.fn();
    render(
      <ToastProvider>
        <Observability onNavigate={onNavigate} />
      </ToastProvider>,
    );

    expect(await screen.findByText('75,0%')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /uji latensi gateway/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /ada di Kesehatan Sistem/ }));
    expect(onNavigate).toHaveBeenCalledWith('/system/health');
  });
});

// B-894 (Putaran Bersih UI/UX #8): label metrik cache memakai
// satu-istilah B-886 "Cache Respons" — "Status Cache Respons Hit";
// label lama "Status Response Cache Hit" tidak boleh kembali.
// B-1169 (Putaran Bersih UI/UX #23): judul disamakan dengan tab Cache
// (B-1128) menjadi "Rasio Kena Cache" — "Status Cache Respons Hit"
// tidak boleh kembali.
describe('Observability — label metrik cache respons (B-894)', () => {
  it('label metrik berbunyi "Rasio Kena Cache"', async () => {
    renderPage();

    expect(await screen.findByText('Rasio Kena Cache')).toBeInTheDocument();
    expect(screen.queryByText('Status Cache Respons Hit')).not.toBeInTheDocument();
    expect(screen.queryByText('Status Response Cache Hit')).not.toBeInTheDocument();
  });
});

// B-965 (Putaran #16): kelompok breakdown (provider/model/api_key)
// adalah kelompok pilihan — keadaan aktif wajib aria-pressed pola
// B-876, seperti dua kelompok kembarnya di berkas yang sama.
describe('Observability — aria-pressed kelompok breakdown (B-965)', () => {
  it('breakdown aktif ber-aria-pressed true, lainnya false, dan berganti saat diklik', async () => {
    renderPage();
    // B-991 (Putaran #17): label tombol kini kanonis Indonesia.
    const provider = await screen.findByRole('button', { name: 'Penyedia' });
    const model = screen.getByRole('button', { name: 'Model' });
    const apiKey = screen.getByRole('button', { name: 'Kunci API' });
    expect(provider).toHaveAttribute('aria-pressed', 'true');
    expect(model).toHaveAttribute('aria-pressed', 'false');
    expect(apiKey).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(model);
    expect(model).toHaveAttribute('aria-pressed', 'true');
    expect(provider).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('Observability — label data terakhir saat muat ulang gagal total (B-321)', () => {
  it('angka lama di bawah banner gagal-total dilabeli sebagai data terakhir', async () => {
    renderPage();
    expect(await screen.findByText('75,0%')).toBeInTheDocument();

    seriesMock.mockRejectedValue(new Error('deret tidak terjangkau'));
    breakdownMock.mockRejectedValue(new Error('rincian tidak terjangkau'));
    summaryMock.mockRejectedValue(new Error('ringkasan tidak terjangkau'));
    cacheMock.mockRejectedValue(new Error('cache tidak terjangkau'));
    fireEvent.click(screen.getByRole('button', { name: /segarkan data observabilitas/i }));

    expect(await screen.findByText(/Seluruh layanan observabilitas gagal/)).toBeInTheDocument();
    expect(await screen.findByText(/data terakhir/i)).toBeInTheDocument();
    // Angka lama tetap tampil (ia memang pernah terukur) — yang berubah
    // hanyalah label kejujurannya. (Sel cache memang dikosongkan oleh
    // perilaku B-225; angka ringkasan/seri lama yang dipertahankan.)
    // Polesan P-07: KPI token memakai formatToken bersama tanpa
    // akhiran " tok" (dulu "100 tok").
    expect(screen.getByText('100')).toBeInTheDocument();
  });
});

describe('Observability — label basi menempel pada data tampil apa pun (B-347)', () => {
  it('muat parsial (hanya rincian+cache) lalu gagal total → rincian basi ikut dilabeli', async () => {
    // Muat pertama: ringkasan + deret GAGAL, rincian + cache berhasil.
    // kpiTerukur (ringkasan/deret) false — versi lama menjadikan itu
    // alasan label basi tidak pernah tampil untuk rincian yang basi.
    summaryMock.mockReset().mockRejectedValue(new Error('ringkasan tidak terjangkau'));
    seriesMock.mockReset().mockResolvedValue({ points: [] });
    breakdownMock.mockReset().mockResolvedValue({
      items: [{ id: 'prov-9', name: 'penyedia-basi', requests: 5, tokens: 50, cost_usd: '0.01', percentage: 100 }],
    });
    renderPage();
    expect(await screen.findByText('penyedia-basi')).toBeInTheDocument();

    // Muat ulang: SEMUA sumber gagal — rincian lama dipertahankan.
    seriesMock.mockReset().mockRejectedValue(new Error('deret tidak terjangkau'));
    breakdownMock.mockReset().mockRejectedValue(new Error('rincian tidak terjangkau'));
    cacheMock.mockReset().mockRejectedValue(new Error('cache tidak terjangkau'));
    fireEvent.click(screen.getByRole('button', { name: /segarkan data observabilitas/i }));

    expect(await screen.findByText(/Seluruh layanan observabilitas gagal/)).toBeInTheDocument();
    expect(await screen.findByText(/data terakhir/i)).toBeInTheDocument();
    expect(screen.getByText('penyedia-basi')).toBeInTheDocument();
  });
});

describe('Observability — cap waktu dari keberhasilan rincian saja (tinjauan CodeRabbit PR #281)', () => {
  it('muat pertama hanya breakdown berhasil → refresh gagal berikutnya tetap menyebut umur rincian', async () => {
    // Dulu cap hanya maju dari summary/series: muat pertama yang
    // hanya rincian-nya berhasil meninggalkan dataTerakhirPada null,
    // dan refresh gagal berikutnya menyembunyikan umur rincian basi.
    seriesMock.mockReset().mockRejectedValue(new Error('deret tidak terjangkau'));
    summaryMock.mockReset().mockRejectedValue(new Error('ringkasan tidak terjangkau'));
    cacheMock.mockReset().mockRejectedValue(new Error('cache tidak terjangkau'));
    breakdownMock.mockReset().mockResolvedValue({
      items: [{ id: 'prov-9', name: 'penyedia-rincian-saja', requests: 5, tokens: 50, cost_usd: '0.01', percentage: 100 }],
    });
    renderPage();
    expect(await screen.findByText('penyedia-rincian-saja')).toBeInTheDocument();

    // Muat ulang: breakdown ikut gagal — rincian lama dipertahankan
    // dan wajib dilabeli data terakhir bercap waktu penerimaannya.
    breakdownMock.mockReset().mockRejectedValue(new Error('rincian tidak terjangkau'));
    fireEvent.click(screen.getByRole('button', { name: /segarkan data observabilitas/i }));

    expect(await screen.findByText(/Seluruh layanan observabilitas gagal/)).toBeInTheDocument();
    expect(await screen.findByText(/data terakhir yang diterima/)).toBeInTheDocument();
    expect(screen.getByText('penyedia-rincian-saja')).toBeInTheDocument();
  });
});

describe('Observability — strip KPI saat semua sumber gagal (B-284)', () => {
  it('banner kegagalan total tampil TANPA "0.00%" dan badge "Nominal" karangan', async () => {
    seriesMock.mockRejectedValue(new Error('deret tidak terjangkau'));
    breakdownMock.mockRejectedValue(new Error('rincian tidak terjangkau'));
    summaryMock.mockRejectedValue(new Error('ringkasan tidak terjangkau'));
    cacheMock.mockRejectedValue(new Error('cache tidak terjangkau'));
    renderPage();

    expect(await screen.findByText(/Seluruh layanan observabilitas gagal/)).toBeInTheDocument();
    expect(screen.queryByText('Nominal')).not.toBeInTheDocument();
    expect(screen.queryByText('0.00%')).not.toBeInTheDocument();
    // Ketiga sel KPI utama menyatakan belum terukur, bukan nol.
    expect(screen.getAllByText('belum ada data terukur')).toHaveLength(3);
  });
});

// B-865 (konvensi heading): judul seksi halaman adalah h2 dan urutan
// tingkat mengikuti urutan tampil. Sebelumnya tiga seksi halaman
// memakai h3 dan satu-satunya h2 ("Kesehatan Sistem") tampil paling
// bawah — outline terbalik bagi navigasi heading pembaca layar.
// Refaktor UI/UX Des 2026: "Server Aktif & Pool Koneksi" dan "Kesehatan
// Sistem" pindah ke halaman Kesehatan Sistem; Analitik tinggal dua
// seksi h2 berurutan deret → komposisi.
describe('Observability — tangga heading (B-865)', () => {
  it('judul seksi halaman semuanya h2, tanpa loncatan tingkat, hanya seksi analitik', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { level: 2, name: 'Komposisi Lalu Lintas' })).toBeInTheDocument();

    const kepala = screen
      .getAllByRole('heading')
      .map((el) => ({ tingkat: Number(el.tagName.replace('H', '')), nama: el.textContent || '' }));

    for (const judul of [
      'Deret Waktu Telemetri & Analitik',
      'Komposisi Lalu Lintas',
    ]) {
      expect(kepala.find((k) => k.nama === judul)?.tingkat).toBe(2);
    }
    for (const pindah of ['Server Aktif & Pool Koneksi', 'Kesehatan Sistem']) {
      expect(kepala.find((k) => k.nama === pindah)).toBeUndefined();
    }

    // Tanpa loncatan: tingkat tidak pernah naik lebih dari satu dari
    // heading sebelumnya dalam urutan tampil.
    for (let i = 1; i < kepala.length; i++) {
      expect(kepala[i].tingkat - kepala[i - 1].tingkat).toBeLessThanOrEqual(1);
    }

    // Urutan tampil: deret waktu sebelum komposisi.
    const idxDeret = kepala.findIndex((k) => k.nama === 'Deret Waktu Telemetri & Analitik');
    const idxKomposisi = kepala.findIndex((k) => k.nama === 'Komposisi Lalu Lintas');
    expect(idxKomposisi).toBeGreaterThan(idxDeret);
  });
});

describe('Observability — label bucket tanpa entitas (B-1602)', () => {
  it('bucket tanpa provider berlabel (Tanpa Penyedia), baris berlabel lain utuh', async () => {
    breakdownMock.mockReset().mockResolvedValue({
      items: [
        { id: '', name: '', requests: 10, tokens: 0, cost_usd: '0', percentage: 55.6 },
        { id: 'prov-1', name: 'echo-utama', requests: 8, tokens: 0, cost_usd: '0', percentage: 44.4 },
      ],
    });
    renderPage();
    expect(await screen.findByText('(Tanpa Penyedia)')).toBeInTheDocument();
    expect(screen.getByText('echo-utama')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Pangsa lalu lintas (Tanpa Penyedia)' })
    ).toBeInTheDocument();
  });
});

// D11 (studi zip kedua): ringkasan grafik tidak hanya untuk teknologi
// bantu dan nilainya bersatuan — string labelGrafikObs yang sama tampil
// sebagai teks terlihat di bawah wadah grafik, nilai terakhir/puncak
// diformat formatNilaiTooltipObs (latensi "ms", bukan angka mentah).
describe('Observability — ringkasan grafik terlihat bersatuan (D11)', () => {
  it('metrik Latensi: teks terlihat memuat metrik, rentang, dan satuan ms', async () => {
    seriesMock.mockResolvedValue({
      points: [
        { timestamp: '2026-11-06T00:00:00Z', requests: 10, errors: 0, tokens: 100, cost_usd: 0.1, p95_latency_ms: 120 },
        { timestamp: '2026-11-06T01:00:00Z', requests: 12, errors: 0, tokens: 120, cost_usd: 0.1, p95_latency_ms: 80 },
      ],
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Metrik Latensi' }));

    const ringkasan =
      'Grafik Latensi rentang 24 Jam: nilai terakhir 80,0 ms, puncak 120,0 ms';
    expect(await screen.findByText(ringkasan)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: ringkasan })).toBeInTheDocument();
  });
});
