/**
 * b1639-client.spec.tsx — spesifikasi pengunci B-1639 (keputusan Arpay
 * 23 Nov 2026): pisah menu "Client" dari Integrasi CLI.
 *
 * Yang dikunci:
 *  LAMA HILANG — Integrasi CLI murni Server Host: tidak ada state
 *    envContext, tidak ada sakelar/teks "Laptop/PC"/"Klien Remote"/
 *    "Ekspor Cepat" di CLIIntegrations.tsx maupun CLIEnvBanner.tsx.
 *  BARU ADA — menu Client di grup "Penyedia AI & Perutean" tepat
 *    sesudah Integrasi CLI; rute + judul di App; halaman Client dengan
 *    alur kunci khusus perangkat (bawaan buat-baru scope inference,
 *    kunci lama hanya pilihan eksplisit), kotak peringatan kunci
 *    meninggalkan server + tautan cabut ke Kunci API, dan paket setup
 *    (perintah satu-baris + modal konteks klien + cuplikan per tool).
 *  PAGAR — halaman Client TIDAK memakai toolbar kunci global bersama
 *    (CLIApiKeyToolbar) dan TIDAK membaca kunci sesi Server Host
 *    (sessionStorage routex_cli_apikey); tidak ada daftar "perangkat
 *    terhubung" karangan.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Client } from './pages/Client';
import { api } from './api/client';
import type { APIKey, CLITool, Model } from './types';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

const KUNCI_LAMA: APIKey = {
  id: 'k-lama',
  name: 'Kunci Lama Uji',
  masked_key: 'sk_test_••••1234',
  prefix: 'sk_test_',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  enabled: true,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
  last_used_at: '2026-11-20T00:00:00Z',
};

const TOOL_UJI: CLITool = {
  id: 'claude',
  name: 'Claude Code',
  description: 'Tool uji.',
  category: 'Coding Agent',
  installed: false,
  supported_modes: ['model_only'],
  active_mode: 'model_only',
  active_target: '',
  env_vars: { ANTHROPIC_BASE_URL: 'https://api.anthropic.com' },
  env_var_api_key: 'ANTHROPIC_API_KEY',
  export_snippet: '',
  gateway_supported: true,
};

const MODEL_UJI: Model = {
  id: 'm-1',
  model_id: 'model-uji',
  display_name: 'Model Uji',
  capabilities: [],
  enabled: true,
  routing_priority: 0,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
};

vi.mock('./api/client', async () => {
  const { ApiErrorMock } = await import('./test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      budgets: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
      cli: {
        detected: vi.fn(async () => ({ tools: [TOOL_UJI] })),
        exportScript: vi.fn(async () => ({ content: '# skrip uji' })),
      },
      models: {
        listAll: vi.fn(async () => ({ items: [MODEL_UJI] })),
      },
      apiKeys: {
        listAll: vi.fn(async () => ({ items: [KUNCI_LAMA] })),
        create: vi.fn(async (data: { name: string; scopes: string[] }) => ({
          key: { ...KUNCI_LAMA, id: 'k-baru', name: data.name, scopes: data.scopes },
          masked: 'sk_test_••••9999',
          raw_key: 'sk_test_RAWBARU123',
        })),
        // B-1640: loadData v2 juga memanggil sumber-sumber ini.
        update: vi.fn(async () => KUNCI_LAMA),
        remove: vi.fn(async () => ({ status: 'ok' })),
        getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
        setAllowed: vi.fn(async () => KUNCI_LAMA),
      },
      users: {
        listAll: vi.fn(async () => ({ items: [] })),
      },
      providers: {
        listAll: vi.fn(async () => ({ items: [] })),
      },
      observability: {
        breakdown: vi.fn(async () => ({ items: [] })),
      },
    },
  };
});

// Spy bersama (putaran review PR #21 keempat): factory mock
// merujuk vi.fn tingkat modul agar tes dapat membuktikan argumen
// confirmModal/toast yang benar-benar diterima saat runtime.
const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();
const confirmModalMock = vi.fn(async () => true);
vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ success: toastSuccessMock, error: toastErrorMock, confirmModal: confirmModalMock })) };
});

describe('B-1639: perilaku LAMA hilang dari Integrasi CLI', () => {
  it('CLIIntegrations.tsx: tidak ada envContext / konteks remote', () => {
    const src = baca('pages/CLIIntegrations.tsx');
    expect(src).not.toContain('envContext');
    expect(src).not.toContain("'remote'");
    expect(src).not.toContain('isLocalGateway');
    // Toolbar kunci Server Host TETAP di halaman ini (konteks server).
    expect(src).toContain('CLIApiKeyToolbar');
    expect(src).toContain("t('cli.deskripsiHalaman')"); expect(kamusId['cli.deskripsiHalaman']).toContain('di server ini dan kelola konfigurasinya');
  });

  it('CLIEnvBanner.tsx: murni server — tanpa sakelar, tanpa cabang remote', () => {
    const src = baca('components/cli/CLIEnvBanner.tsx');
    expect(src).not.toContain('envContext');
    expect(src).not.toContain('setEnvContext');
    expect(src).not.toContain('Laptop/PC');
    expect(src).not.toContain('Klien Remote');
    expect(src).not.toContain('Ekspor Cepat');
    expect(src).not.toContain('laptop-snippet');
    expect(src).toContain("t('cli.modeHostServerLabel')"); expect(kamusId['cli.modeHostServerLabel']).toBe('Mode Host Server:');
    expect(src).toContain("t('cli.pemuatanOtomatisShellHost')"); expect(kamusId['cli.pemuatanOtomatisShellHost']).toBe('Pemuatan-Otomatis Shell Host');
    expect(src).toContain('source ~/.routex/cli-env.sh');
  });
});

describe('B-1639: perilaku BARU — menu, rute, halaman Client', () => {
  it('Sidebar: Client (kini "Kunci API") di grup Akses urutan pertama (Konsolidasi Client)', () => {
    // Konsolidasi Client (6 Des 2026, keputusan Opsi A): Client
    // pindah dari grup Penyedia AI & Perutean ke Akses & Anggaran
    // sebagai entri pertama; menu Kunci API dilebur (tidak ada
    // lagi entri rute api-keys di bilah sisi).
    // Refaktor UI/UX Des 2026: grup & item kini diturunkan dari peta
    // navigasi tunggal lib/navigasi.ts; halaman Client bernama
    // "Kunci API" (label navigasi.kunciApi) di rute /access/keys dan
    // tetap entri pertama grup Akses; Pengguna pindah ke grup Sistem.
    const src = baca('lib/navigasi.ts');
    const grup = src.indexOf("label: 'navigasi.grupAkses'");
    const klien = src.indexOf("id: 'kunciApi', path: RUTE.kunciApi", grup);
    const cli = src.indexOf("id: 'cli'", grup);
    const grupSistem = src.indexOf("label: 'navigasi.grupSistem'");
    expect(grup).toBeGreaterThanOrEqual(0);
    expect(klien).toBeGreaterThan(grup);
    expect(cli).toBeGreaterThan(klien);
    expect(src.indexOf("id: 'pengguna'")).toBeGreaterThan(grupSistem);
    expect(src).toContain("kunciApi: '/access/keys'");
    expect(src).not.toContain("'/access/api-keys': '");
    expect(baca('components/layout/Sidebar.tsx')).toContain('GRUP_NAVIGASI.map((group) => (');
  });

  it('App: rute /access/keys merender Client; /client lama dialihkan ke sana', () => {
    const src = baca('App.tsx');
    expect(src).toContain('case RUTE.kunciApi:');
    expect(src).toContain('<Client />');
    expect(baca('lib/navigasi.ts')).toContain("'/client': RUTE.kunciApi,");
  });

  it('Client.tsx: alur kunci khusus + peringatan + paket setup; tanpa toolbar bersama', () => {
    const src = baca('pages/Client.tsx');
    // B-1904 R7 Client tahap 3: wizard pindah ke SeksiHubungkanPerangkat.
    const anak = baca('components/client/SeksiHubungkanPerangkat.tsx');
    // Alur kunci khusus perangkat.
    expect(anak).toContain("t('client.kunciKhususPerangkat')"); expect(kamusId['client.kunciKhususPerangkat']).toBe('Kunci Khusus Perangkat');
    expect(anak).toContain("t('client.buatKunciPerangkat')"); expect(kamusId['client.buatKunciPerangkat']).toBe('Buat Kunci Perangkat');
    expect(src).toContain("'inference'");
    expect(anak).toContain("t('client.pakaiKunciSudahAda')"); expect(kamusId['client.pakaiKunciSudahAda']).toBe('Pakai Kunci yang Sudah Ada');
    // Peringatan + rujukan cabut — Konsolidasi Client: tujuannya
    // kini daftar di halaman ini sendiri (menu Kunci API dilebur),
    // bukan lagi rute #/access/api-keys.
    expect(anak).toContain("t('client.tersalinKeMesinLain')"); expect(kamusId['client.tersalinKeMesinLain']).toBe('tersalin ke mesin lain');
    expect(anak).toContain("t('client.daftarKlienDiBawah')"); expect(kamusId['client.daftarKlienDiBawah']).toBe('daftar klien di bawah');
    expect(src + anak).not.toContain('#/access/api-keys');
    // Paket setup: perintah satu-baris yang dipindah dari banner lama,
    // modal konteks klien, cuplikan per tool.
    expect(anak).toContain("t('client.eksporCepatTerminalLaptop')"); expect(kamusId['client.eksporCepatTerminalLaptop']).toBe('Ekspor Cepat Terminal Laptop');
    expect(anak).toContain("'laptop-snippet'");
    expect(src).toContain('konteks="klien"');
    // Tahap 2 Pantau: Kunci API (Akses) belum migrasi — asersi perilaku saat ini;
    // bentuk final refaktor menyusul pada tahapnya.
    expect(anak).toContain("t('client.salinCuplikan')"); expect(kamusId['client.salinCuplikan']).toBe('Salin Cuplikan');
    expect(anak).toContain('getToolCompleteSnippet');
    // Pagar keamanan & kejujuran.
    expect(src + anak).not.toContain('CLIApiKeyToolbar');
    expect(src + anak).not.toContain('routex_cli_apikey');
    expect(src + anak).not.toContain('Terapkan ke CLI');
    expect(src + anak).not.toContain('Perangkat Terhubung');
    // B-1640: panel penjelasan lama DIBUANG atas permintaan Arpay —
    // kalimat kejujuran itu hanya hidup di panel itu, jadi kini
    // dikunci TIDAK ada (dibalik dari assertion B-1639).
    expect(src + anak).not.toContain('Untuk Perangkat di Luar Server');
    expect(src + anak).not.toContain('tidak dapat mengetahui perangkat mana yang sudah terhubung');
    // Kunci yang dapat dipakai klien dibingkai apa adanya + last_used.
    expect(anak).toContain("t('client.kunciDapatDipakaiKlien')"); expect(kamusId['client.kunciDapatDipakaiKlien']).toBe('Kunci yang dapat dipakai klien');
    expect(anak).toContain('last_used_at');
  });

  it('CLIExportModal: konteks klien membingkai skrip sebagai bahan salin ke laptop', () => {
    const src = baca('components/cli/CLIExportModal.tsx');
    expect(src).toContain("konteks?: 'server' | 'klien'");
    expect(src).toContain("t('cli.salinSkripKlien')"); expect(kamusId['cli.salinSkripKlien']).toContain('Salin skrip ini ke laptop Anda');
  });
});

describe('B-1639 (render): halaman Client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('peringatan tampil; paket setup BELUM tampil sebelum kunci dipilih', async () => {
    render(<Client />);
    // B-1640: wizard kini lipatan — buka lebih dulu.
    fireEvent.click(await screen.findByRole('button', { name: /Hubungkan Perangkat Baru/ }));
    expect(await screen.findByText(/tersalin ke mesin lain/)).toBeInTheDocument();
    expect(screen.getByText('Kunci Khusus Perangkat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Buat Kunci Baru/ })).toBeInTheDocument();
    expect(screen.queryByText(/Paket Penyiapan untuk/)).not.toBeInTheDocument();
  });

  it('buat kunci baru: create terpanggil scope inference; paket setup memakai raw_key', async () => {
    render(<Client />);
    // B-1640: wizard kini lipatan — buka lebih dulu.
    fireEvent.click(await screen.findByRole('button', { name: /Hubungkan Perangkat Baru/ }));
    const input = await screen.findByPlaceholderText(/misalnya "Laptop Pribadi"/);
    fireEvent.change(input, { target: { value: 'Laptop Arpay' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buat Kunci Perangkat' }));

    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.create)).toHaveBeenCalledWith({
        name: 'Laptop Arpay',
        scopes: ['inference'],
      });
    });
    expect(await screen.findByText(/Paket Penyiapan untuk "Laptop Arpay"/)).toBeInTheDocument();
    expect(screen.getByText('Ekspor Cepat Terminal Laptop')).toBeInTheDocument();
    // Perintah satu-baris membawa nilai mentah kunci yang baru dibuat.
    // B-1747: variabel yang diekspor kini yang benar-benar dibaca
    // perkakas (ANTHROPIC_API_KEY + OPENAI_API_KEY); pengunci lama
    // atas ROUTEX_API_KEY diperbarui mengikuti perubahan itu —
    // variabel lama tidak dibaca perkakas mana pun.
    // Ronde 2 PR #55 temuan #7: OPENAI_BASE_URL ikut diekspor
    // (Qwen Code, SDK resmi OpenAI, QuickStartGuide).
    expect(screen.getByText(/ANTHROPIC_API_KEY="sk_test_RAWBARU123"/)).toBeInTheDocument();
    expect(screen.getByText(/OPENAI_API_KEY="sk_test_RAWBARU123"/)).toBeInTheDocument();
    expect(screen.getByText(/OPENAI_BASE_URL="[^"]+\/v1"/)).toBeInTheDocument();
    expect(screen.queryByText(/ROUTEX_API_KEY/)).not.toBeInTheDocument();
    // Cuplikan per tool tampil untuk tool katalog.
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
  });
});

describe('B-1673 (render): kartu Client berstatus Dicabut', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hanya "Hapus" yang tampil — Paket Penyiapan/Rotasi/Ubah/Cakupan hilang', async () => {
    const kunciCabut: APIKey = {
      ...KUNCI_LAMA,
      id: 'k-cabut',
      name: 'Kunci Cabut Uji',
      status: 'revoked',
      revoked_at: '2026-11-20T00:00:00Z',
    } as APIKey;
    vi.mocked(api.apiKeys.listAll).mockResolvedValue({ items: [kunciCabut] });
    render(<Client />);
    expect(await screen.findByText('Kunci Cabut Uji')).toBeInTheDocument();
    // Konsolidasi Client: kartu kini APIKeyCard — tombol hapusnya
    // berlabel "Hapus" (aria-label lengkap di bawah); aksi hidup
    // (Paket Penyiapan, Rotasi, Ubah, Cakupan) tetap disembunyikan
    // pada kunci Dicabut (B-1646/B-1673).
    expect(
      screen.getByRole('button', { name: 'Hapus kunci API Kunci Cabut Uji secara permanen' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Paket Penyiapan/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rotasi/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ubah/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Konfigurasi cakupan/ })).toBeNull();
  });
});

describe('B-1673 (render): klik Hapus Permanen pada kartu Dicabut', () => {
  // Isolasi mock tingkat modul antar-tes (putaran review PR #21
  // kelima): tanpa ini riwayat panggilan tes sukses dapat membuat
  // asersi tes gagal lulus palsu.
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModalMock.mockResolvedValue(true);
  });

  const kunciCabut: APIKey = {
    ...KUNCI_LAMA,
    id: 'k-cabut',
    name: 'Kunci Cabut Uji',
    status: 'revoked',
    revoked_at: '2026-11-20T00:00:00Z',
  } as APIKey;

  it('jalur sukses: remove terpanggil untuk kunci itu, kartu hilang sesudah muat ulang', async () => {
    vi.mocked(api.apiKeys.listAll)
      .mockResolvedValueOnce({ items: [kunciCabut] })
      .mockResolvedValue({ items: [] });
    render(<Client />);
    expect(await screen.findByText('Kunci Cabut Uji')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hapus kunci API Kunci Cabut Uji secara permanen' }));
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.remove)).toHaveBeenCalledWith('k-cabut');
    });
    // Dialog konfirmasi jalur hapus + toast sukses terbukti di runtime.
    expect(confirmModalMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Hapus Permanen Kunci Klien?',
        confirmText: 'Ya, Hapus Permanen',
      }),
    );
    expect(toastSuccessMock).toHaveBeenCalledWith(
      expect.stringContaining('berhasil dihapus permanen'),
      'Catatan Dihapus',
    );
    await waitFor(() => {
      expect(screen.queryByText('Kunci Cabut Uji')).toBeNull();
    });
  });

  it('jalur gagal: remove menolak -> kartu tetap tampil (pesan galat jalur hapus)', async () => {
    vi.mocked(api.apiKeys.listAll).mockResolvedValue({ items: [kunciCabut] });
    vi.mocked(api.apiKeys.remove).mockRejectedValueOnce(new Error('server sibuk'));
    render(<Client />);
    expect(await screen.findByText('Kunci Cabut Uji')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hapus kunci API Kunci Cabut Uji secara permanen' }));
    await waitFor(() => {
      expect(vi.mocked(api.apiKeys.remove)).toHaveBeenCalledWith('k-cabut');
    });
    // Toast galat jalur hapus (bukan "Gagal mencabut").
    expect(toastErrorMock).toHaveBeenCalledWith(
      'Gagal menghapus catatan kunci: server sibuk',
      'Gagal Menghapus',
    );
    expect(screen.getByText('Kunci Cabut Uji')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Hapus kunci API Kunci Cabut Uji secara permanen' }),
    ).toBeInTheDocument();
  });
});
