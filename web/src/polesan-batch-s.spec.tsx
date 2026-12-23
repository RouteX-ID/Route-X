import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { bukaDetailKunci } from './test/detail-kunci';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ToastProvider } from './context/ToastContext';
import { RequestTableRow } from './components/requests/RequestTableRow';
import { RequestCardMobile } from './components/requests/RequestCardMobile';
import { RequestInspectorModal } from './components/requests/RequestInspectorModal';
import { ProviderCard } from './components/providers/ProviderCard';
import { CreateRuleDrawer } from './components/routing/CreateRuleDrawer';
import { Client } from './pages/Client';
import { formatTanggal, formatTanggalWaktu, formatWaktu } from './lib/formatWaktu';
import type { APIKey, Provider, RequestLog } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber } from './test/mock-bersama';

// Spec pengunci Batch Polesan S (Putaran Polesan UI/UX #4,
// kandidat S-01..S-08). Setiap asersi menarget perilaku BARU:
// di pohon pra-batch asersi-asersi ini GAGAL oleh asersi.

const mockKeysList = vi.fn();
const mockToggle = vi.fn();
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
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
      apiKeys: {
        listAll: () => mockKeysList(),
        toggle: (id: string, enabled: boolean) => mockToggle(id, enabled),
        getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
        setAllowed: vi.fn(async () => ({})),
        create: vi.fn(async () => ({})),
        delete: vi.fn(async () => ({})),
        rotate: vi.fn(async () => ({})),
      },
      models: { listAll: () => mockModelsList() },
      budgets: { list: () => mockBudgetsList(), listAll: () => mockBudgetsList() },
      providers: { listAll: vi.fn(async () => ({ items: [] })) },
    },
  };
});

function semuaSumberNonSpec(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) hasil.push(...semuaSumberNonSpec(p));
    else if (/\.(tsx?|ts)$/.test(nama) && !nama.includes('.spec.')) hasil.push(p);
  }
  return hasil;
}

// Fixture waktu RELATIF terhadap waktu jalan uji (S-01): hari ini
// pukul 08.15.00 lokal dan 7 hari lalu pukul yang sama.
function pukul815(d: Date): string {
  const x = new Date(d);
  x.setHours(8, 15, 0, 0);
  return x.toISOString();
}
const hariIni815 = pukul815(new Date());
const tujuhHariLalu = new Date();
tujuhHariLalu.setDate(tujuhHariLalu.getDate() - 7);
const lama815 = pukul815(tujuhHariLalu);

const buatRequest = (overrides: Partial<RequestLog>): RequestLog => ({
  id: 'req-1',
  request_id: 'req-uuid-1',
  provider_id: 'openai-main',
  provider_name: 'OpenAI Production',
  model_id: 'gpt-4o',
  requested_model: 'gpt-4o',
  status_code: 200,
  duration_ms: 180,
  prompt_tokens: 150,
  completion_tokens: 200,
  total_tokens: 350,
  cost_usd: '0.000700',
  client_ip: '192.168.1.10',
  is_stream: false,
  created_at: lama815,
  ...overrides,
});

// ---------------------------------------------------------------- S-01
describe('S-01 — Permintaan menampilkan tanggal', () => {
  it('baris tabel 7 hari lalu menampilkan tanggal penuh (formatter Log Audit)', () => {
    render(
      <table>
        <tbody>
          <RequestTableRow request={buatRequest({})} onInspect={() => {}} />
        </tbody>
      </table>,
    );
    expect(screen.getByText(formatTanggalWaktu(lama815))).toBeTruthy();
  });

  it('baris tabel hari ini tetap jam saja', () => {
    render(
      <table>
        <tbody>
          <RequestTableRow
            request={buatRequest({ created_at: hariIni815 })}
            onInspect={() => {}}
          />
        </tbody>
      </table>,
    );
    expect(screen.getByText(formatWaktu(hariIni815))).toBeTruthy();
    expect(screen.queryByText(formatTanggalWaktu(hariIni815))).toBeNull();
  });

  it('modal inspektur memuat bidang Waktu bertanggal penuh berdetik', () => {
    render(
      <ToastProvider>
        <RequestInspectorModal
          isOpen
          onClose={() => {}}
          request={buatRequest({})}
          events={[]}
          payload={null}
          error={null}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Waktu')).toBeTruthy();
    expect(
      screen.getByText(`${formatTanggal(lama815)}, ${formatWaktu(lama815)}`),
    ).toBeTruthy();
  });

  it('kartu ponsel memakai formatter terpusat (bertahun)', () => {
    render(<RequestCardMobile request={buatRequest({})} onInspect={() => {}} />);
    expect(
      screen.getByText(`${formatTanggal(lama815)}, ${formatWaktu(lama815)}`),
    ).toBeTruthy();
  });
});

// ---------------------------------------------------------------- S-02 (sapuan sumber)
describe('S-02 — pola teks dialog konfirmasi', () => {
  it('dialog hapus anggaran menyebut nama + batas laju berjudul tanya bernama cakupan', () => {
    const isi = bacaSumber('pages/Budgets.tsx');
    expect(isi).toContain("t('anggaran.hapusPesanNama', { nama: target.name })"); expect(kamusId['anggaran.hapusPesanNama']).toContain('menghapus alokasi anggaran "{nama}"');
    expect(isi).toContain("title: t('anggaran.hapusBatasJudul')"); expect(kamusId['anggaran.hapusBatasJudul']).toBe('Hapus Aturan Batas Laju?');
    expect(isi).toContain("t('anggaran.hapusBatasPesanLabel', { label: labelTarget })"); expect(kamusId['anggaran.hapusBatasPesanLabel']).toContain('menghapus aturan batas laju untuk {label}');
  });

  it('dialog hapus aturan berjudul tanya dan menyebut nama aturan', () => {
    const isi = bacaSumber('pages/RoutingRules.tsx');
    expect(isi).toContain('perutean.hapusAturanJudul'); expect(kamusId['perutean.hapusAturanJudul']).toContain('Hapus Aturan Perutean?');
    expect(isi).toContain("t('perutean.hapusAturanPesanNama', { nama: target.name })"); expect(kamusId['perutean.hapusAturanPesanNama']).toContain('menghapus aturan perutean "{nama}"');
  });

  it('label konfirmasi pengguna/webhook/penyedia berawalan Ya', () => {
    // PR-I5: label konfirmasi kini kunci kamus; nilai id-nya tetap
    // berawalan Ya (dikunci lewat kamusId, pola perutean di atas).
    expect(bacaSumber('pages/Users.tsx')).toContain(
      "status === 'active' ? t('pengguna.yaAktifkan') : t('pengguna.yaNonaktifkan')",
    );
    expect(kamusId['pengguna.yaAktifkan']).toBe('Ya, Aktifkan');
    expect(kamusId['pengguna.yaNonaktifkan']).toBe('Ya, Nonaktifkan');
    expect(bacaSumber('pages/Webhooks.tsx')).toContain("confirmText: t('webhook.yaHapus')");
    expect(kamusId['webhook.yaHapus']).toBe('Ya, Hapus');
    // B-1904 R7 tahap 3: handler hapus pindah ke hook useDataProviders.
    expect(bacaSumber('lib/useDataProviders.ts')).toContain(
      "confirmText: t('penyedia.hapusPermanenKonfirmasi')",
    );
  });
});

// ---------------------------------------------------------------- S-03
const buatKunci = (overrides: Partial<APIKey>): APIKey => ({
  id: 'key-1',
  name: 'Kunci Uji',
  masked_key: 'sk-****1234',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  ...overrides,
});

function renderKunci() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <Client />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('S-03 — Nonaktifkan Kunci API memakai dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockToggle.mockResolvedValue({});
    mockModelsList.mockResolvedValue({ items: [] });
    mockBudgetsList.mockResolvedValue({ items: [] });
  });

  it('menonaktifkan meminta konfirmasi SEBELUM PUT; Ya -> PUT terkirim', async () => {
    mockKeysList.mockResolvedValue({ items: [buatKunci({})] });
    renderKunci();
    await bukaDetailKunci();
    fireEvent.click(await screen.findByRole('button', { name: 'Nonaktifkan kunci API Kunci Uji' }));
    expect(await screen.findByText('Nonaktifkan Klien?')).toBeTruthy();
    expect(mockToggle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ya, Nonaktifkan' }));
    await waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    expect(mockToggle).toHaveBeenCalledWith('key-1', false);
  });

  it('membatalkan dialog tidak mengirim PUT', async () => {
    mockKeysList.mockResolvedValue({ items: [buatKunci({})] });
    renderKunci();
    await bukaDetailKunci();
    fireEvent.click(await screen.findByRole('button', { name: 'Nonaktifkan kunci API Kunci Uji' }));
    expect(await screen.findByText('Nonaktifkan Klien?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await waitFor(() =>
      expect(screen.queryByText('Nonaktifkan Klien?')).toBeNull(),
    );
    expect(mockToggle).not.toHaveBeenCalled();
  });

  it('mengaktifkan kembali tetap langsung tanpa dialog', async () => {
    mockKeysList.mockResolvedValue({ items: [buatKunci({ enabled: false })] });
    renderKunci();
    await bukaDetailKunci();
    fireEvent.click(await screen.findByRole('button', { name: 'Aktifkan kunci API Kunci Uji' }));
    await waitFor(() => expect(mockToggle).toHaveBeenCalledTimes(1));
    expect(mockToggle).toHaveBeenCalledWith('key-1', true);
    expect(screen.queryByText('Nonaktifkan Klien?')).toBeNull();
  });
});

// ---------------------------------------------------------------- S-04 (sapuan sumber)
describe('S-04 — toast sukses satu struktur berjudul', () => {
  it('judul Kelas A/B hadir di berkasnya; judul Inggris hilang', () => {
    const pasangan: Array<[string, string]> = [
      ['pages/Users.tsx', "t('pengguna.dibuatJudul')"],
      ['pages/Users.tsx', "t('pengguna.dihapusJudul')"],
      ['pages/Users.tsx', "t('pengguna.sandiDisetelUlangJudul')"],
      ['lib/useDataProviders.ts', "t('penyedia.penyediaDihapus')"], // B-1904 R7 tahap 3
      ['pages/Providers.tsx', "t('penyedia.disalin')"],
      ['pages/Providers.tsx', "t('penyedia.probeSelesai')"],
      ['components/providers/CredentialsTab.tsx', "t('penyedia.tokenDiperbarui')"],
      ['components/providers/AddModelModal.tsx', "t('penyedia.modelDitambahkan')"],
      ['pages/Webhooks.tsx', "t('webhook.dibuatJudul')"],
      ['pages/Webhooks.tsx', "t('webhook.ujiTerkirimJudul')"],
      ['components/routing/CreateRuleDrawer.tsx', "t('perutean.aturanDibuatJudul')"],
      ['pages/RoutingRules.tsx', "t('perutean.aturanDihapusJudul')"],
      ['pages/Budgets.tsx', "t('anggaran.batasDibuat')"],
      // B-1904 R7 Client tahap 4: simpan cakupan pindah ke hook kelola.
      ['lib/useKelolaKunciKlien.ts', "t('client.cakupanDiperbaruiJudul')"],
      ['pages/Settings.tsx', "t('pengaturan.basisDataDipulihkan')"],
      ['components/apikeys/APIKeyCard.tsx', "t('kunciApi.disalin')"],
      ['pages/Login.tsx', "t('palet.disalin')"],
    ];
    for (const [berkas, judul] of pasangan) {
      expect(bacaSumber(berkas), `${berkas} memuat ${judul}`).toContain(judul);
    }
    expect(bacaSumber('pages/Client.tsx')).not.toContain("'API Key Dibuat'");
    expect(bacaSumber('pages/Client.tsx')).toContain("t('client.kunciApiDibuatJudul')");
    // PR-I5: judul di atas bernilai id literal lama di kamus.
    expect(kamusId['pengguna.dibuatJudul']).toBe('Pengguna Dibuat');
    expect(kamusId['pengguna.dihapusJudul']).toBe('Pengguna Dihapus');
    expect(kamusId['pengguna.sandiDisetelUlangJudul']).toBe('Kata Sandi Disetel Ulang');
    expect(kamusId['webhook.dibuatJudul']).toBe('Webhook Dibuat');
    expect(kamusId['webhook.ujiTerkirimJudul']).toBe('Uji Webhook Terkirim');
    expect(kamusId['anggaran.batasDibuat']).toBe('Batas Laju Dibuat');
    expect(kamusId['client.cakupanDiperbaruiJudul']).toBe('Cakupan Kunci Diperbarui');
    expect(kamusId['pengaturan.basisDataDipulihkan']).toBe('Basis Data Dipulihkan');
    expect(kamusId['client.kunciApiDibuatJudul']).toBe('Kunci API Dibuat');
  });
});

// ---------------------------------------------------------------- S-05
describe('S-05 — title teks penuh pada nama terpotong', () => {
  it('nama panjang kartu penyedia membawa title = nama penuh', () => {
    const namaPanjang = 'Penyedia ' + 'X'.repeat(58);
    const provider = {
      id: 'p1',
      name: namaPanjang,
      display_name: namaPanjang,
      kind: 'custom',
      base_url: 'https://example.com',
      enabled: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as unknown as Provider;
    render(
      <ProviderCard
        provider={provider}
        isCustom
        onOpenDrawer={() => {}}
        onProbe={() => {}}
        onQuickAddAccount={() => {}}
        onCopyBaseUrl={() => {}}
        onToggle={() => {}}
      />,
    );
    const judul = screen.getByRole('heading', { name: namaPanjang });
    expect(judul.getAttribute('title')).toBe(namaPanjang);
  });

  it('nama model dan banner penyedia membawa title (sapuan sumber)', () => {
    expect(bacaSumber('components/providers/ModelsTab.tsx')).toContain(
      'title={model.upstream_model_name}',
    );
    // B-1904 R7 tahap 2: pemilih preset + banner pindah ke
    // PemilihPresetProvider.tsx — penjaga membaca induk + anak,
    // assertion sama (negatif tetap menjangkau keduanya).
    const modal = bacaSumber('components/providers/CreateProviderModal.tsx') + bacaSumber('components/providers/PemilihPresetProvider.tsx');
    expect(modal).toContain("title={t('penyedia.penyediaSudahTerdaftar'");
    expect(modal).toContain("title={t('penyedia.penyediaSudahAda'");
  });
});

// ---------------------------------------------------------------- S-06
describe('S-06 — fokus awal drawer Aturan pada tombol tutup', () => {
  it('fokus awal = tombol Tutup panel; urutan DOM mengikuti urutan visual', async () => {
    render(
      <ToastProvider>
        <CreateRuleDrawer
          isOpen
          onClose={() => {}}
          models={[]}
          providers={[]}
          onReconcile={() => {}}
        />
      </ToastProvider>,
    );
    const tutup = await screen.findByRole('button', { name: 'Tutup panel' });
    await waitFor(() => expect(document.activeElement).toBe(tutup));
    const mode = screen.getByRole('button', { name: /Model Saja/ });
    const nama = screen.getByLabelText(/Nama Aturan/);
    const simpan = screen.getByRole('button', { name: 'Simpan Aturan' });
    const posisi = (a: Node, b: Node) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(posisi(tutup, mode)).toBeTruthy();
    expect(posisi(mode, nama)).toBeTruthy();
    expect(posisi(nama, simpan)).toBeTruthy();
  });

  it('Drawer membawa prop opt-in dan kedua drawer Aturan mengaktifkannya', () => {
    expect(bacaSumber('components/common/Drawer.tsx')).toContain(
      'fokusAwalPadaTutup',
    );
    expect(bacaSumber('components/routing/CreateRuleDrawer.tsx')).toContain(
      'fokusAwalPadaTutup',
    );
    expect(bacaSumber('components/routing/EditRuleDrawer.tsx')).toContain(
      'fokusAwalPadaTutup',
    );
  });
});

// ---------------------------------------------------------------- S-07 + S-08 (sapuan sumber global)
describe('S-07/S-08 — sapuan sumber global', () => {
  it('tidak ada sisa label "Coba lagi" huruf kecil di sumber non-spec', () => {
    const berkas = semuaSumberNonSpec(join(process.cwd(), 'src'));
    const pelanggar = berkas.filter((p) =>
      readFileSync(p, 'utf8').includes('Coba lagi'),
    );
    expect(pelanggar).toEqual([]);
  });

  it('tidak ada glif ⚙️ tersisa; toggle Aturan memakai ikon Settings', () => {
    const berkas = semuaSumberNonSpec(join(process.cwd(), 'src'));
    const pelanggar = berkas.filter((p) =>
      readFileSync(p, 'utf8').includes('\u2699'),
    );
    expect(pelanggar).toEqual([]);
    const buat = bacaSumber('components/routing/CreateRuleDrawer.tsx');
    expect(buat).toContain('Settings,');
    expect(buat).toContain(
      'Pengaturan Lanjutan (Coba Lagi, Prioritas & Pemutus Sirkuit)',
    );
  });
});
