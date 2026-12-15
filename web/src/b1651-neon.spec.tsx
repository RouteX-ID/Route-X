/**
 * b1651-neon.spec.tsx — spesifikasi pengunci paket perbaikan dari
 * review Gemini 4 Neon atas PR #10 (B-1651 s.d. B-1655, persetujuan
 * Arpay 24 Nov 2026). Yang dikunci sebagai PERILAKU:
 *  B-1651 — tempelan string ISO ke input Tanggal tidak lagi membuat
 *    simpan kedaluwarsa crash (auto-format digit + rakit Date lokal
 *    berjaga isNaN); tanggal mustahil & isian parsial berakhir toast.
 *  B-1652 — semai form Ubah menampilkan tanggal/jam LOKAL dari
 *    expires_at UTC (bukan potongan string UTC).
 *  B-1654 — bottom sheet Select di ponsel berjudul placeholder
 *    deskriptif; opsi galat provider tampil nonaktif di dalam daftar;
 *    filter Rentang Waktu memilih lewat listbox aplikasi.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Client } from './pages/Client';
import { RequestFilterBar } from './components/requests/RequestFilterBar';
import type { APIKey, CLITool, Model, Provider, User } from './types';

const { updateMock, toastErrorMock, confirmModalMock } = vi.hoisted(() => ({
  updateMock: vi.fn(async () => ({}) as APIKey),
  toastErrorMock: vi.fn(),
  confirmModalMock: vi.fn(async () => true),
}));

const HARI = 86_400_000;
const hariLalu = (n: number) => new Date(Date.now() - n * HARI).toISOString();

const PEMILIK: User = {
  id: 'u-1',
  email: 'pemilik@routex.local',
  display_name: 'Pemilik Uji',
  status: 'active',
  must_change_password: false,
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
} as unknown as User;

const PENYEDIA_UJI = {
  id: 'p-1',
  name: 'Penyedia Uji',
  kind: 'openai',
  base_url: 'https://penyedia.uji',
  enabled: true,
  created_at: hariLalu(90),
  updated_at: hariLalu(90),
} as unknown as Provider;

const MODEL_UJI = { id: 'm-1', name: 'model-uji', provider_id: 'p-1' } as unknown as Model;
const TOOL_UJI = { id: 't-1', name: 'Alat Uji' } as unknown as CLITool;

// Kedaluwarsa tetap: 1 Des 2026 02:00 UTC — di zona non-UTC jam
// lokalnya bergeser, itulah yang diuji B-1652.
const KEDALUWARSA_ISO = '2026-12-01T02:00:00.000Z';

const KUNCI_UJI: APIKey = {
  id: 'k-uji',
  name: 'Laptop Uji',
  masked_key: 'sk_test_••••1111',
  prefix: 'sk_test_',
  owner_user_id: 'u-1',
  status: 'active',
  scopes: ['inference'],
  allowed_models: [],
  allowed_providers: [],
  ip_allowlist: [],
  created_at: hariLalu(10),
  last_used_at: hariLalu(1),
  expires_at: KEDALUWARSA_ISO,
} as unknown as APIKey;

vi.mock('./api/client', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    budgets: { listAll: vi.fn(async () => ({ items: [] })), list: vi.fn(async () => ({ items: [] })) },
    cli: {
      detected: vi.fn(async () => ({ tools: [TOOL_UJI] })),
      exportScript: vi.fn(async () => ({ content: '# skrip uji' })),
    },
    models: { listAll: vi.fn(async () => ({ items: [MODEL_UJI] })) },
    users: { listAll: vi.fn(async () => ({ items: [PEMILIK] })) },
    providers: { listAll: vi.fn(async () => ({ items: [PENYEDIA_UJI] })) },
    observability: { breakdown: vi.fn(async () => ({ items: [] })) },
    apiKeys: {
      listAll: vi.fn(async () => ({ items: [KUNCI_UJI] })),
      create: vi.fn(async () => ({ key: KUNCI_UJI, masked: 'x', raw_key: 'sk_test_RAW' })),
      update: updateMock,
      remove: vi.fn(async () => ({ status: 'ok' })),
      getAllowed: vi.fn(async () => ({ model_ids: [], provider_ids: [] })),
      setAllowed: vi.fn(async () => KUNCI_UJI),
      toggle: vi.fn(async () => KUNCI_UJI),
      rotate: vi.fn(async () => ({ key: KUNCI_UJI, masked: 'x', raw_key: 'sk_test_RAW2' })),
    },
  },
}));

vi.mock('./context/ToastContext', async () => {
  const { buatUseToastMock } = await import('./test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ error: toastErrorMock, confirmModal: confirmModalMock })) };
});

const bukaModalUbah = async () => {
  render(<Client />);
  const judul = await screen.findByRole('heading', { name: 'Laptop Uji' });
  const kartu = judul.closest('article');
  if (!kartu) throw new Error('kartu tidak ditemukan');
  fireEvent.click(within(kartu as HTMLElement).getByRole('button', { name: /Ubah/ }));
  const dialog = await screen.findByRole('dialog');
  return within(dialog);
};

const pad = (n: number) => String(n).padStart(2, '0');
const bagianLokal = (iso: string) => {
  const d = new Date(iso);
  return {
    tgl: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    jam: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
};

describe('B-1651/B-1652 (perilaku): kedaluwarsa modal Ubah Client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('B-1652: form tersemai tanggal + jam LOKAL dari expires_at UTC', async () => {
    const modal = await bukaModalUbah();
    const harap = bagianLokal(KEDALUWARSA_ISO);
    expect((modal.getByLabelText('Tanggal kedaluwarsa') as HTMLInputElement).value).toBe(harap.tgl);
    expect((modal.getByLabelText('Jam kedaluwarsa') as HTMLInputElement).value).toBe(harap.jam);
    // Blok kedaluwarsa terkelompok fieldset ber-legend (B-1654c).
    expect(screen.getByRole('group', { name: 'Kedaluwarsa' })).toBeTruthy();
  });

  it('B-1651: menempel string ISO tidak crash; simpan merakit Date lokal yang benar', async () => {
    const modal = await bukaModalUbah();
    const tgl = modal.getByLabelText('Tanggal kedaluwarsa') as HTMLInputElement;
    const jam = modal.getByLabelText('Jam kedaluwarsa') as HTMLInputElement;
    fireEvent.change(tgl, { target: { value: '2026-12-01T10:00' } });
    // Auto-format digit: hanya 8 digit pertama tanggal yang tinggal.
    expect(tgl.value).toBe('2026-12-01');
    fireEvent.change(jam, { target: { value: '1200' } });
    expect(jam.value).toBe('12:00');
    fireEvent.click(modal.getByRole('button', { name: /Simpan Perubahan/ }));
    const harapIso = new Date(2026, 11, 1, 12, 0).toISOString();
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith(
        'k-uji',
        expect.objectContaining({ expires_at: harapIso }),
      ),
    );
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('B-1651: tanggal mustahil (30 Feb) berakhir toast, bukan simpan', async () => {
    const modal = await bukaModalUbah();
    fireEvent.change(modal.getByLabelText('Tanggal kedaluwarsa'), {
      target: { value: '20260230' },
    });
    fireEvent.change(modal.getByLabelText('Jam kedaluwarsa'), { target: { value: '1000' } });
    fireEvent.click(modal.getByRole('button', { name: /Simpan Perubahan/ }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('B-1651: isian parsial (jam dikosongkan) berakhir toast, bukan simpan', async () => {
    const modal = await bukaModalUbah();
    fireEvent.change(modal.getByLabelText('Jam kedaluwarsa'), { target: { value: '' } });
    fireEvent.click(modal.getByRole('button', { name: /Simpan Perubahan/ }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('mengosongkan kedua input menghapus kedaluwarsa (expires_at null)', async () => {
    const modal = await bukaModalUbah();
    fireEvent.change(modal.getByLabelText('Tanggal kedaluwarsa'), { target: { value: '' } });
    fireEvent.change(modal.getByLabelText('Jam kedaluwarsa'), { target: { value: '' } });
    fireEvent.click(modal.getByRole('button', { name: /Simpan Perubahan/ }));
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith(
        'k-uji',
        expect.objectContaining({ expires_at: null }),
      ),
    );
  });
});

describe('B-1654/B-1655 (perilaku): RequestFilterBar', () => {
  const propsDasar = {
    activeTab: 'all' as const,
    onTabChange: vi.fn(),
    search: '',
    onSearchChange: vi.fn(),
    providerFilter: '',
    onProviderFilterChange: vi.fn(),
    providers: [{ id: 'p-1', name: 'antigravity-deepmind' }],
    statusFilter: '',
    onStatusFilterChange: vi.fn(),
    timeRangeFilter: '',
    onTimeRangeFilterChange: vi.fn(),
  };

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
    fireEvent(window, new Event('resize'));
  });

  it('ponsel 390: membuka filter Provider menampilkan bottom sheet ber-aria-label eksplisit pemicu (B-1714)', () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    render(<RequestFilterBar {...propsDasar} />);
    fireEvent.click(screen.getByLabelText('Filter berdasarkan penyedia upstream'));
    const dialog = screen.getByRole('dialog');
    // B-1714: dialog sheet meneruskan aria-label eksplisit pemicu
    // ('Filter berdasarkan penyedia upstream'), bukan placeholder —
    // asersi lama ('Pilih penyedia') mengunci perilaku cacat itu.
    expect(dialog.getAttribute('aria-label')).toBe('Filter berdasarkan penyedia upstream');
    expect(within(dialog).getByText('Pilih penyedia')).toBeTruthy();
    expect(within(dialog).getByRole('listbox')).toBeTruthy();
  });

  it('providersError: opsi galat tampil nonaktif di dalam daftar dan tidak bisa dipilih', () => {
    const onProviderFilterChange = vi.fn();
    render(
      <RequestFilterBar
        {...propsDasar}
        providersError="gagal"
        onProviderFilterChange={onProviderFilterChange}
      />,
    );
    fireEvent.click(screen.getByLabelText('Filter berdasarkan penyedia upstream'));
    const opsiGalat = screen.getByRole('option', { name: 'Daftar penyedia gagal dimuat' });
    expect(opsiGalat).toBeTruthy();
    fireEvent.click(opsiGalat);
    expect(onProviderFilterChange).not.toHaveBeenCalled();
  });

  it('filter Rentang Waktu memilih lewat listbox aplikasi', () => {
    const onTimeRangeFilterChange = vi.fn();
    render(<RequestFilterBar {...propsDasar} onTimeRangeFilterChange={onTimeRangeFilterChange} />);
    fireEvent.click(screen.getByLabelText('Filter berdasarkan rentang waktu'));
    fireEvent.click(screen.getByRole('option', { name: '24 Jam Terakhir' }));
    expect(onTimeRangeFilterChange).toHaveBeenCalledWith('24h');
  });
});
