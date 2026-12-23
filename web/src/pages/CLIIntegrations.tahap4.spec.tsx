import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CLIIntegrations } from './CLIIntegrations';
import { CLIApiKeyToolbar } from '../components/cli/CLIApiKeyToolbar';
import type { APIKey, CLIDetectedResponse, CLITool } from '../types';

// Tahap 4 refaktor UI/UX (Akses → Integrasi CLI): strip KPI, baris
// ringkas + drawer pengaturan, dan cacat keadaan yang ikut dibereskan.
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  confirmModal: vi.fn(),
}));
const cli = vi.hoisted(() => ({ detected: vi.fn(), configure: vi.fn() }));
const daftar = vi.hoisted(() => ({ models: vi.fn(), rules: vi.fn(), keys: vi.fn() }));

vi.mock('../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../test/mock-bersama');
  return { useToast: buatUseToastMock(() => toast) };
});

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    ApiError: ApiErrorMock,
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      cli: { ...cli, exportScript: vi.fn(async () => ({ content: '#' })) },
      models: { listAll: daftar.models },
      routing: { listAll: daftar.rules },
      apiKeys: { listAll: daftar.keys },
    },
  };
});

const alat = (sebagian: Partial<CLITool>): CLITool => ({
  id: 'goose',
  name: 'Goose',
  category: 'Coding Agent',
  installed: true,
  description: 'Agen koding.',
  supported_modes: ['model_only', 'routing', 'combo'],
  active_mode: 'model_only',
  active_target: 'model-a',
  env_vars: { OPENAI_HOST: '' },
  env_var_api_key: 'OPENAI_API_KEY',
  export_snippet: '',
  ...sebagian,
});
const pindaian = (...tools: CLITool[]): CLIDetectedResponse => ({
  tools,
  total_detected: tools.filter((t) => t.installed).length,
  total_available: tools.length,
  gateway_url: 'https://gateway.contoh.test',
  default_env_file: '~/.routex/cli-env.sh',
});

const model = (id: string) => ({ id, model_id: id, display_name: id, capabilities: [], enabled: true, routing_priority: 0, created_at: '', updated_at: '' });

const tampilkan = async (nama = 'Goose') => {
  render(<CLIIntegrations />);
  await screen.findByRole('heading', { name: nama });
};
const bukaDrawer = (nama = 'Goose') => {
  fireEvent.click(screen.getByRole('button', { name: `Ubah target ${nama}` }));
  return within(screen.getByRole('dialog'));
};

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  cli.detected.mockResolvedValue(
    pindaian(
      alat({ updated_at: '2026-12-01T00:00:00Z' }),
      alat({ id: 'aider', name: 'Aider' }),
      alat({ id: 'opencode', name: 'OpenCode', installed: false }),
    ),
  );
  daftar.models.mockResolvedValue({ items: [model('model-a'), model('model-b')] });
  daftar.rules.mockResolvedValue({ items: [] });
  daftar.keys.mockResolvedValue({ items: [] });
});
afterEach(() => vi.unstubAllGlobals());

describe('strip KPI', () => {
  it('menghitung terpasang, terarah, dan belum dikonfigurasi satu kali; tab tanpa hitungan', async () => {
    await tampilkan();
    const strip = screen.getByTestId('ringkasan-cli');
    expect(strip).toHaveTextContent('Terpasang2 dari 3');
    expect(strip).toHaveTextContent('Terarah ke Route-X1');
    expect(strip).toHaveTextContent('Belum Dikonfigurasi1');
    expect(strip).toHaveTextContent('https://gateway.contoh.test/v1');
    expect(screen.getByRole('button', { name: 'Katalog Lengkap' })).toBeInTheDocument();
  });

  it('muat pertama gagal: "—", bukan 0; kepala halaman tetap di atas galat', async () => {
    cli.detected.mockRejectedValue(new Error('server mati'));
    render(<CLIIntegrations />);
    const galat = await screen.findByText(/server mati/);
    const strip = screen.getByTestId('ringkasan-cli');
    expect(within(strip).getAllByText('—')).toHaveLength(4);
    const kepala = screen.getByRole('button', { name: 'Pindai Ulang' });
    expect(kepala.compareDocumentPosition(galat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('keadaan kosong', () => {
  const cari = (teks: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Cari alat CLI' }), { target: { value: teks } });

  it('pencarian tanpa hasil di tab terpasang tidak mengklaim "belum terpasang"', async () => {
    await tampilkan();
    cari('opencode');
    expect(screen.getByText('Tidak ada perkakas CLI yang cocok dengan pencarian')).toBeInTheDocument();
    expect(screen.queryByText(/Belum ada perkakas CLI/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lihat di Katalog Lengkap' }));
    expect(screen.getByRole('heading', { name: 'OpenCode' })).toBeInTheDocument();
  });

  it('tanpa kecocokan di mana pun: tombol Hapus filter memulihkan daftar', async () => {
    await tampilkan();
    cari('tidak-ada');
    fireEvent.click(screen.getByRole('button', { name: 'Hapus filter' }));
    expect(screen.getByRole('heading', { name: 'Goose' })).toBeInTheDocument();
  });
});

describe('Terapkan', () => {
  it('jawaban success:false tidak didiamkan', async () => {
    cli.configure.mockResolvedValue({ success: false, message: 'berkas terkunci' });
    await tampilkan();
    fireEvent.click(screen.getAllByRole('button', { name: 'Terapkan ke CLI' })[0]);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Gagal menerapkan konfigurasi: berkas terkunci', 'Gagal Konfigurasi'),
    );
  });

  it('target kosong: tombol nonaktif dengan alasan berupa teks', async () => {
    cli.detected.mockResolvedValue(pindaian(alat({ active_target: '' })));
    daftar.models.mockResolvedValue({ items: [] });
    await tampilkan();
    expect(screen.getByRole('button', { name: 'Terapkan ke CLI' })).toBeDisabled();
    expect(screen.getByText('Pilih target dulu sebelum menerapkan.')).toBeInTheDocument();
  });

  it('warna aksi utama hanya saat ada draf belum diterapkan', async () => {
    cli.detected.mockResolvedValue(pindaian(alat({})));
    await tampilkan();
    const tombol = screen.getByRole('button', { name: 'Terapkan ke CLI' });
    expect(tombol.className).not.toContain('bg-accent');
    fireEvent.change(bukaDrawer().getByLabelText(/Kunci API Khusus/), { target: { value: 'sk_uji' } });
    expect(tombol.className).toContain('bg-accent');
  });

  it('pindai lama yang tiba belakangan tidak menimpa pindai verifikasi', async () => {
    cli.detected.mockResolvedValue(pindaian(alat({})));
    await tampilkan();
    let lepas!: (v: CLIDetectedResponse) => void;
    cli.detected.mockImplementationOnce(() => new Promise((r) => (lepas = r)));
    fireEvent.click(screen.getByRole('button', { name: 'Pindai Ulang' }));
    // Pindai ulang masih berjalan; Terapkan selesai lebih dulu.
    const segar = alat({ updated_at: '2026-12-02T00:00:00Z' });
    cli.detected.mockResolvedValue(pindaian(segar));
    cli.configure.mockResolvedValue({ success: true, tool: segar });
    fireEvent.click(screen.getByRole('button', { name: 'Terapkan ke CLI' }));
    const strip = screen.getByTestId('ringkasan-cli');
    await waitFor(() => expect(strip).toHaveTextContent('Terarah ke Route-X1'));
    await act(async () => lepas(pindaian(alat({}))));
    expect(strip).toHaveTextContent('Terarah ke Route-X1');
    expect(screen.getByRole('button', { name: 'Pindai Ulang' })).not.toBeDisabled();
  });
});

describe('Uji sambungan', () => {
  it('hasil uji dibuang begitu mode berubah, termasuk uji yang masih berjalan', async () => {
    let lepas!: (v: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => (lepas = r))));
    cli.detected.mockResolvedValue(pindaian(alat({})));
    await tampilkan();
    fireEvent.click(screen.getByRole('button', { name: 'Uji sambungan Goose' }));
    expect(screen.getByText('Menguji sambungan inferensi…')).toBeInTheDocument();
    fireEvent.click(bukaDrawer().getByRole('button', { name: '2. Perutean' }));
    expect(screen.queryByText('Menguji sambungan inferensi…')).toBeNull();
    await act(async () => lepas(new Response('{}', { status: 401 })));
    expect(screen.queryByText(/HTTP 401/)).toBeNull();
  });
});

describe('drawer pengaturan', () => {
  it('kunci di cuplikan tersamar sampai tombol mata ditekan', async () => {
    cli.detected.mockResolvedValue(pindaian(alat({})));
    await tampilkan();
    const drawer = bukaDrawer();
    fireEvent.change(drawer.getByLabelText(/Kunci API Khusus/), { target: { value: 'sk_rahasia' } });
    expect(drawer.queryByText(/sk_rahasia/)).toBeNull();
    fireEvent.click(drawer.getByRole('button', { name: 'Tampilkan kunci API' }));
    expect(drawer.getByText(/export OPENAI_API_KEY='sk_rahasia'/)).toBeInTheDocument();
  });
});

describe('panel kunci', () => {
  it('kunci aktif lebih dulu, enam tampil, sisanya di balik satu tombol', () => {
    const kunci = Array.from({ length: 9 }, (_, i) => ({
      id: `k${i}`,
      name: `Kunci ${i}`,
      masked_key: 'sk_…',
      enabled: i > 3,
      created_at: '2026-12-01T00:00:00Z',
    })) as APIKey[];
    render(
      <CLIApiKeyToolbar userApiKey="" setUserApiKey={vi.fn()} showGlobalKey={false} setShowGlobalKey={vi.fn()} registeredKeys={kunci} />,
    );
    // Nama panjang + label status membungkus di dalam panel, tidak keluar
    // tepinya pada lebar 320px.
    expect(screen.getAllByRole('button', { name: /^Kunci \d/ })[0]).toHaveClass('flex-wrap', 'max-w-full');
    const chip = () => screen.getAllByRole('button', { name: /^Kunci \d/ }).map((b) => b.textContent);
    expect(chip()).toHaveLength(6);
    expect(chip()[0]).toContain('Kunci 4');
    fireEvent.click(screen.getByRole('button', { name: '+3 kunci lainnya' }));
    expect(chip()).toHaveLength(9);
  });
});

it('komponen CLI tidak memakai tooltip bawaan browser (title pada elemen)', () => {
  for (const f of ['CLIToolCard', 'CLIApiKeyToolbar', 'CLIFilterToolbar', 'CLIExportModal', 'PanduanShellCli', 'RingkasanCli']) {
    const src = readFileSync(resolve(__dirname, `../components/cli/${f}.tsx`), 'utf8');
    // title= yang sah hanya prop judul Drawer/Modal.
    const sisa = src.replace(/<(Drawer|Modal)\n[\s\S]*?\n\s+title=/g, '');
    expect(sisa, f).not.toMatch(/\stitle=/);
  }
});
