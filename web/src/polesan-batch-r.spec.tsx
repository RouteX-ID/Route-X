import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from './context/ToastContext';
import { TrafficChart } from './components/dashboard/TrafficChart';
import { PerformanceMetricsRibbon } from './components/dashboard/PerformanceMetricsRibbon';
import { LiveRequestsFeed } from './components/dashboard/LiveRequestsFeed';
import { ProviderHealthMatrix } from './components/dashboard/ProviderHealthMatrix';
import { PanelPekerjaLatar } from './components/health/PanelPekerjaLatar';
import { PanelPemeriksaan } from './components/health/PanelPemeriksaan';
import { PEMERIKSAAN_AWAL } from './components/health/pemeriksaan';
import { CLIFilterToolbar } from './components/cli/CLIFilterToolbar';
import { CreateAPIKeyDrawer } from './components/apikeys/CreateAPIKeyDrawer';
import { Client } from './pages/Client';
import { AuditLogs } from './pages/AuditLogs';
import type { APIKey } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber } from './test/mock-bersama';

// Spec pengunci Batch Polesan R (Putaran Polesan UI/UX #3,
// kandidat R-01..R-08). Setiap asersi menarget perilaku BARU:
// di pohon pra-batch asersi-asersi ini GAGAL oleh asersi (kelas/
// teks lama terdeteksi, pola baru belum ada).

const mockAuditLogs = vi.fn();
const mockJobs = vi.fn();
const mockDiagnostics = vi.fn();
const mockCacheStats = vi.fn();
const mockHealth = vi.fn();
const mockKeysList = vi.fn();
const mockModelsList = vi.fn();
const mockBudgetsList = vi.fn();

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
    cli: { detected: vi.fn(async () => ({ tools: [] })) },
      system: {
        auditLogs: (params?: Record<string, string>) => mockAuditLogs(params),
        diagnostics: () => mockDiagnostics(),
        jobs: () => mockJobs(),
        cacheStats: () => mockCacheStats(),
        triggerJob: vi.fn(),
      },
      observability: {
        health: () => mockHealth(),
        breakdown: vi.fn(async () => ({ items: [] })),
      },
      apiKeys: {
        listAll: () => mockKeysList(),
        getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
        setAllowed: vi.fn(async () => ({})),
      },
      models: {
        listAll: () => mockModelsList(),
      },
      budgets: {
        list: () => mockBudgetsList(),
        listAll: () => mockBudgetsList(),
      },
    },
  };
});

const kelas = (el: Element) => el.className.split(/\s+/);

const buatKunci = (i: number): APIKey => ({
  id: `key-${i}`,
  name: `Kunci ${i}`,
  masked_key: `sk-****${1000 + i}`,
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

beforeEach(() => {
  vi.clearAllMocks();
  mockDiagnostics.mockResolvedValue({
    version: 'v-test',
    num_goroutine: 42,
    db_pool: { max_conns: 10, acquired_conns: 2 },
  });
  mockCacheStats.mockResolvedValue({
    enabled: true,
    total_entries: 5,
    hits: 3,
    misses: 1,
    hit_ratio: 0.75,
  });
  mockHealth.mockResolvedValue({ providers: [{ status: 'healthy' }] });
  mockJobs.mockResolvedValue({ items: [] });
  mockAuditLogs.mockResolvedValue({ items: [], next_cursor: undefined });
  mockKeysList.mockResolvedValue({ items: [] });
  mockModelsList.mockResolvedValue({ items: [] });
  mockBudgetsList.mockResolvedValue({ items: [] });
});

// ---------------------------------------------------------------- R-01
describe('R-01 — kontrol grafik Dasbor menumpuk di bawah judul pada lebar menengah', () => {
  // SUPERSESI B-1666 putaran 4-5 (25 Nov 2026): titik sebaris berbasis
  // viewport (lg, lalu 1400px) terbukti rapuh terhadap keadaan grid
  // dan sidebar — kini container query @[745px] atas lebar kartu
  // aktual. Maksud R-01 utuh: kontrol menumpuk di bawah judul pada
  // lebar menengah, bukan sebaris sejak sm.
  it('wadah judul+kontrol memakai @[745px]:flex-row (bukan sm:flex-row/lg:flex-row)', () => {
    render(
      <TrafficChart
        series={[]}
        metricType="requests"
        setMetricType={vi.fn()}
        timeWindow="24h"
        setTimeWindow={vi.fn()}
      />,
    );
    // Audit tahap 2 butir 13: grup metrik/rentang terpisah;
    // wadah judul+kontrol adalah kakek grup metrik.
    const grup = screen.getByRole('group', { name: 'Pilih jenis metrik grafik' });
    const wadah = grup.parentElement!.parentElement!;
    expect(kelas(wadah)).toContain('@[745px]:flex-row');
    expect(kelas(wadah)).not.toContain('sm:flex-row');
    expect(kelas(wadah)).not.toContain('lg:flex-row');
  });
});

// ---------------------------------------------------------------- R-02
// SUPERSESI B-1662 (24 Nov 2026): mekanisme R-02 asli (baris judul
// membungkus/flex-wrap) diganti mekanisme tanpa-bungkus — blok judul
// flex-1 min-w-0 + nama mono truncate + lencana shrink-0. Tujuan
// R-02 tetap sama (lencana tidak terpotong/keluar kartu), ditambah
// syarat baru B-1662: lencana selalu di baris pertama sehingga
// posisinya sejajar antar-kartu (flex-wrap membuat lencana kartu
// berjudul panjang jatuh ke baris kedua = tidak sejajar).
describe('R-02 — lencana status pekerja Observabilitas tidak terpotong pada tablet', () => {
  // Refaktor UI/UX Des 2026: kartu pekerja menjadi BARIS padat
  // PanelPekerjaLatar (Kesehatan Sistem). Tujuan R-02/B-1662 sama:
  // baris tidak membungkus, blok nama menyerap tekanan ruang (flex-1
  // min-w-0), kolom lencana tidak menyusut (shrink-0) sehingga sejajar
  // antar-baris.
  it('baris judul TIDAK membungkus + blok judul flex-1 min-w-0 + lencana shrink-0', async () => {
    render(
      <PanelPekerjaLatar
        jobs={[
          {
            name: 'partition_maintainer',
            interval: 'every 12h',
            last_status: 'ok',
            last_run_at: '2026-11-20T01:00:00Z',
            last_duration_ms: 12,
          },
        ]}
        memuat={false}
        gagal={false}
        sedangDipicu={new Set()}
        onJalankan={vi.fn()}
      />,
    );
    const lencana = await screen.findByText('BERHASIL');
    const baris = lencana.closest('li');
    expect(baris).not.toBeNull();
    expect(kelas(baris!)).not.toContain('flex-wrap');
    expect(kelas(lencana.parentElement!)).toContain('shrink-0');
    const judul = screen.getByText('Pemelihara Partisi');
    const blokJudul = judul.closest('button')!;
    expect(kelas(blokJudul)).toContain('min-w-0');
    expect(kelas(blokJudul)).toContain('flex-1');
  });

  it('R-07: judul seksi memakai "Daftar Periksa Kesehatan"', async () => {
    // Refaktor UI/UX Des 2026: seksi kini berjudul ringkas
    // "Pemeriksaan" (h2) di halaman Kesehatan Sistem; istilah
    // "Checklist" tetap tidak boleh kembali.
    render(
      <PanelPemeriksaan
        checks={PEMERIKSAAN_AWAL}
        ringkasan="belumDiuji"
        sedangMenguji={false}
        terakhirPada={null}
        durasiMs={null}
        gagal={null}
        onJalankan={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Pemeriksaan' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Checklist/)).toBeNull();
  });
});

// ---------------------------------------------------------------- R-03
describe('R-03 — bilah filter katalog CLI membungkus pada desktop sempit', () => {
  it('wadah toolbar memuat flex-wrap', () => {
    const { container } = render(
      <CLIFilterToolbar
        mainTab="all"
        setMainTab={vi.fn()}
        installedCount={3}
        totalCount={11}
        searchQuery=""
        setSearchQuery={vi.fn()}
        selectedCategory="all"
        setSelectedCategory={vi.fn()}
        categories={['all', 'ai']}
        statusCounts={undefined}
      />,
    );
    expect(kelas(container.firstElementChild!)).toContain('flex-wrap');
  });
});

// ---------------------------------------------------------------- R-04
describe('R-04 — judul toast validasi formulir spesifik per formulir', () => {
  it('CreateAPIKeyDrawer: submit kosong → toast "Data Kunci API Tidak Lengkap"', async () => {
    render(
      <ToastProvider>
        <CreateAPIKeyDrawer isOpen onClose={vi.fn()} onSubmit={vi.fn(async () => {})} />
      </ToastProvider>,
    );
    const tombol = screen.getByRole('button', { name: 'Hasilkan Kunci API' });
    fireEvent.click(tombol);
    expect(await screen.findByText('Data Kunci API Tidak Lengkap')).toBeInTheDocument();
  });

  it('CreateProviderModal & Webhooks memakai judul pola yang sama (penjaga sumber)', () => {
    expect(bacaSumber('components/providers/CreateProviderModal.tsx') + bacaSumber('lib/useSubmitProviderBaru.ts')).toContain(
      "t('penyedia.dataPenyediaTidakLengkap')",
    );
    // PR-I5: judul toast webhook kini kunci kamus (pola penyedia di atas).
    expect(bacaSumber('pages/Webhooks.tsx')).toContain("t('webhook.dataTidakLengkapJudul')");
  });
});

// ---------------------------------------------------------------- R-05
describe('R-05 — elipsis satu karakter "…" di semua teks dinamis', () => {
  const situs: Array<[string, string[], string[], Array<[keyof typeof kamusId, string]>?]> = [
    // [berkas, string lama yang harus hilang, string baru yang harus ada,
    //  (PR-I5) kunci kamus + literal id lama bila teks pindah ke kamus]
    ['lib/bahasa/kamus-id.ts', ['Memuat modul {nama}...'], ['Memuat modul {nama}…']],
    ['lib/bahasa/kamus-id.ts', ['Memuat data telemetri...'], ['Memuat data telemetri…']],
    ['lib/bahasa/kamus-id.ts', ['Muat Lebih Banyak...'], ['Muat Lebih Banyak…']],
    ['pages/AuditLogs.tsx', [], ["t('audit.muatLebihBanyak')"], [['audit.muatLebihBanyak', 'Muat Lebih Banyak…']]],
    // B-1904 R7 tahap 2: tombol simpan drawer form pindah ke
    // DrawerFormWebhook.tsx; entri dipecah per berkas, daftar lama
    // penuh di keduanya, assertion sama.
    [
      'pages/Webhooks.tsx',
      ['Menyimpan...', 'Memuat riwayat pengiriman...', 'Memuat detail...'],
      [],
    ],
    // B-1904 R7 tahap 3: teks riwayat pindah ke DrawerPengiriman.
    [
      'components/webhooks/DrawerPengiriman.tsx',
      ['Menyimpan...', 'Memuat riwayat pengiriman...', 'Memuat detail...'],
      ["t('webhook.memuatRiwayat')", "t('webhook.muatLebihBanyak')"],
      [
        ['webhook.memuatRiwayat', 'Memuat riwayat pengiriman…'],
        ['webhook.muatLebihBanyak', 'Muat Lebih Banyak…'],
      ],
    ],
    [
      'components/webhooks/DrawerFormWebhook.tsx',
      ['Menyimpan...', 'Memuat riwayat pengiriman...', 'Memuat detail...'],
      ["t('webhook.menyimpan')"],
      [['webhook.menyimpan', 'Menyimpan…']],
    ],
    ['lib/bahasa/kamus-id.ts', ['Cari cepat...'], ['Cari cepat…']],
    [
      'lib/bahasa/kamus-id.ts',
      ['Cari model atau penyedia AI...', 'Memuat daftar model...'],
      ['Cari model atau penyedia AI…', 'Memuat daftar model…'],
    ],
    [
      'components/settings/BackupTab.tsx',
      ["'Memuat...'", 'Mulai Pemulihan Basis Data...'],
      ["t('pengaturan.memuat')", "t('pengaturan.mulaiPemulihan')"],
      [
        ['pengaturan.memuat', 'Memuat…'],
        ['pengaturan.mulaiPemulihan', 'Mulai Pemulihan Basis Data…'],
      ],
    ],
    // B-1904 R7 Users tahap 3: teks muat detail pindah ke anak.
    ['components/users/DrawerDetailPengguna.tsx', ['Memuat detail...'], ["t('pengguna.memuatDetail')"], [['pengguna.memuatDetail', 'Memuat detail…']]],
    ['pages/ChangePassword.tsx', ['Mengalihkan...'], ["t('kataSandi.berhasilDiperbarui')"], [['kataSandi.berhasilDiperbarui', 'Mengalihkan…']]],
    ['components/cli/CLIExportModal.tsx', ['Memuat skrip...'], ["t('cli.memuatSkrip')"], [['cli.memuatSkrip', 'Memuat skrip…']]],
    [
      'lib/bahasa/kamus-id.ts',
      ['Menguji Gateway...'],
      ['Menguji Gateway…'],
    ],
    // W-02 (Polesan #9): tiga placeholder pencarian di bawah ini
    // dipersingkat teksnya; yang dikunci R-05 tetap pasangan
    // elipsisnya (titik-tiga lama hilang, "…" tunggal tampil).
    [
      'components/cli/CLIFilterToolbar.tsx',
      ['Cari CLI...'],
      ["t('cli.cariCliPlaceholder')"],
      [['cli.cariCliPlaceholder', 'Cari CLI…']],
    ],
    [
      'lib/bahasa/kamus-id.ts',
      ['Ketik untuk memfilter...'],
      ['Ketik untuk memfilter…'],
    ],
    [
      'lib/bahasa/kamus-id.ts',
      ["'Cache')..."],
      ["Cache')…"],
    ],
    [
      'components/client/DaftarKunciKlien.tsx',
      ['Cari kunci API...'],
      ["t('client.cariKunciApiPlaceholder')"],
      [['client.cariKunciApiPlaceholder', 'Cari kunci API…']],
    ],
    [
      'lib/bahasa/kamus-id.ts',
      ['Cari permintaan...'],
      ['Cari permintaan…'],
    ],
  ];

  it.each(situs)('%s: elipsis lama hilang, elipsis tunggal tampil', (berkas, lama, baru, kamus) => {
    const isi = bacaSumber(berkas);
    for (const s of lama) expect(isi).not.toContain(s);
    for (const s of baru) expect(isi).toContain(s);
    for (const [kunci, literal] of kamus ?? []) expect(kamusId[kunci]).toContain(literal);
  });
});

// ---------------------------------------------------------------- R-06
describe('R-06 — bahasa memuat Dasbor: skeleton pulse + teks pendamping', () => {
  it('PerformanceMetricsRibbon saat memuat menampilkan kerangka pulse', () => {
    const { container } = render(
      <PerformanceMetricsRibbon summary={null} isLoading loadError={null} />,
    );
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
    expect(screen.getByText('Memuat data…')).toBeInTheDocument();
  });

  it('LiveRequestsFeed saat memuat menampilkan kerangka pulse', () => {
    const { container } = render(
      <LiveRequestsFeed recentRequests={[]} memuat onNavigate={vi.fn()} />,
    );
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
    expect(screen.getByText('Memuat permintaan terbaru…')).toBeInTheDocument();
  });

  it('ProviderHealthMatrix saat memuat menampilkan kerangka pulse', () => {
    const { container } = render(
      <ProviderHealthMatrix providers={[]} providersTerukur={false} memuat onNavigate={vi.fn()} />,
    );
    expect(container.querySelector('.animate-pulse')).not.toBeNull();
    expect(screen.getByText('Memuat status penyedia…')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- R-07
describe('R-07 — sisa istilah Inggris tombol/label', () => {
  it('halaman Client: tombol "Buat Kunci API" (bukan "Buat API Key")', () => {
    const isi = bacaSumber('pages/Client.tsx');
    expect(isi).toContain("t('client.buatKunciApi')"); expect(kamusId['client.buatKunciApi']).toBe('Buat Kunci API');
    expect(isi).not.toContain('Buat API Key');
  });

  it('kartu penyedia & tab kredensial: "Tambah Kunci" (bukan "Tambah Key")', () => {
    const kartu = bacaSumber('components/providers/ProviderCard.tsx');
    expect(kartu).toContain("t('penyedia.tambahKunci')");
    expect(kartu).not.toContain('Tambah Key');
    const tab = bacaSumber('components/providers/CredentialsTab.tsx');
    expect(tab).toContain("t('penyedia.tambahKunciTombol')");
    expect(tab + bacaSumber('components/providers/FormTambahKredensial.tsx') + bacaSumber('components/providers/KartuSesiOAuth.tsx') + bacaSumber('components/providers/PoolKredensialStandar.tsx')).not.toContain("'Tambah Key'");
  });
});

// ---------------------------------------------------------------- R-08
describe('R-08 — muat bertahap seragam (25) di Kunci API & Log Audit', () => {
  const renderKunci = () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <Client />
        </ToastProvider>
      </QueryClientProvider>,
    );
  };

  it('57 kunci: tampil 25 dulu, tombol memuat sisanya bertahap sampai habis', async () => {
    mockKeysList.mockResolvedValue({
      items: Array.from({ length: 57 }, (_, i) => buatKunci(i + 1)),
    });
    renderKunci();
    expect(await screen.findByText('Kunci 25')).toBeInTheDocument();
    expect(screen.queryByText('Kunci 26')).toBeNull();
    const tombol = screen.getByRole('button', { name: 'Muat Lebih Banyak…' });
    fireEvent.click(tombol);
    expect(await screen.findByText('Kunci 50')).toBeInTheDocument();
    expect(screen.queryByText('Kunci 51')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Muat Lebih Banyak…' }));
    expect(await screen.findByText('Kunci 57')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Muat Lebih Banyak…' })).toBeNull(),
    );
  });

  it('Log Audit meminta limit 25 dan tombolnya berelipsis tunggal', async () => {
    mockAuditLogs.mockResolvedValue({
      items: [
        {
          id: 'a1',
          created_at: '2026-11-20T01:00:00Z',
          actor_email: 'admin@routex.local',
          actor_role: 'admin',
          action: 'auth.login',
          resource_type: 'session',
          resource_id: '',
          ip: '127.0.0.1',
        },
      ],
      next_cursor: 'kursor-berikutnya',
    });
    render(
      <ToastProvider>
        <AuditLogs />
      </ToastProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Muat Lebih Banyak…' })).toBeInTheDocument();
    expect(mockAuditLogs).toHaveBeenCalled();
    const params = mockAuditLogs.mock.calls[0][0] as Record<string, string>;
    expect(params.limit).toBe('25');
  });
});
