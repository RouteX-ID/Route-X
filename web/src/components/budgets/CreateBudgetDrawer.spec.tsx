import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CreateBudgetDrawer } from './CreateBudgetDrawer';
import type { APIKey, Model } from '../../types';

// B-1053 (Putaran #19): CreateBudgetDrawer kini memakai useToast
// untuk confirmModal penjaga perubahan belum tersimpan — spec lama
// merender drawer tanpa ToastProvider, jadi konteks toast di-mock
// di sini (assertions B-856/B-904/B-948 tidak berubah).
// Ronde 1 Neon PR #71 (5): mock toast/confirmModal di-hoist agar uji
// FE-25 dapat menegaskan toast.error saat submit ditahan dan
// confirmModal saat drawer ditutup dengan kolom tak sah.
const mockToast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));
const mockConfirmModal = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ toast: mockToast, confirmModal: mockConfirmModal })) };
});

// Ronde 2 Neon PR #71 (2): mock ter-hoist adalah singleton seberkas —
// tanpa pembersihan antar-uji, riwayat panggilan uji sebelumnya
// membuat asersi uji berikutnya lulus semu.
beforeEach(() => {
  vi.clearAllMocks();
});

// B-856 (Putaran Bersih UI/UX #5): placeholder nama anggaran memakai
// text-muted/50 = 2,28:1 — menyimpang dari 27 placeholder lain yang
// memakai muted penuh (4,85:1 di surface-2). Placeholder disamakan
// penuh; rasio standarnya dikunci di kontras-token.spec.ts.

// B-1706: panel preset di drawer ini memakai p-4 (16px), menyimpang
// dari skala panel yang berlaku — ponsel 12px (p-3), desktop 20px
// (sm:p-5) — mengikuti pola Card / ProviderCard.tsx:89. Skala itu
// dikunci di sini: kelas padding panel preset harus p-3 sm:p-5.
describe('CreateBudgetDrawer — panel preset mengikuti skala panel p-3 sm:p-5 (B-1706)', () => {
  it('panel preset memakai p-3 sm:p-5, bukan p-4', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={[]}
        models={[]}
      />,
    );
    const label = screen.getByText('Preset 1-Klik Anggaran Moneter');
    const panel = label.closest('div');
    expect(panel).not.toBeNull();
    const kelas = (panel as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('p-3');
    expect(kelas).toContain('sm:p-5');
    expect(kelas).not.toContain('p-4');
  });

  // Disposisi Neon ronde 1 PR #36: grid 4 kolom di drawer 372px
  // menjepit tombol preset — "$100/bln" meluber 7px di desktop
  // (scrollWidth 53px > clientWidth 46px, terukur Playwright
  // 1440px) dan keempat sublabel membungkus 2 baris. Grid kini
  // 2 kolom di semua lebar supaya tiap tombol lega.
  it('grid preset memakai grid-cols-2 di semua lebar, bukan sm:grid-cols-4', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={[]}
        models={[]}
      />,
    );
    const label = screen.getByText('Preset 1-Klik Anggaran Moneter');
    const panel = label.closest('div');
    expect(panel).not.toBeNull();
    const grid = (panel as HTMLElement).querySelector('div.grid');
    expect(grid).not.toBeNull();
    const kelas = (grid as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('grid-cols-2');
    expect(kelas).not.toContain('sm:grid-cols-4');
  });

  // Disposisi Neon ronde 1 PR #36: space-y-2.5 (10px) di luar
  // skala grid 4px docs/standar-tata-letak.md baris 1 — spasi
  // antar-blok wajib 2/4/8/12/16/24/32/40/48/64. Kini space-y-2 (8px).
  it('panel preset memakai space-y-2 skala 4px, bukan space-y-2.5', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={[]}
        models={[]}
      />,
    );
    const label = screen.getByText('Preset 1-Klik Anggaran Moneter');
    const panel = label.closest('div');
    expect(panel).not.toBeNull();
    const kelas = (panel as HTMLElement).className.split(/\s+/);
    expect(kelas).toContain('space-y-2');
    expect(kelas).not.toContain('space-y-2.5');
  });
});

describe('CreateBudgetDrawer — placeholder nama anggaran (B-856)', () => {
  it('input nama memakai placeholder:text-text-muted penuh tanpa pecahan opasitas', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={[]}
        models={[]}
      />,
    );
    const input = screen.getByPlaceholderText('Anggaran Bulanan Tim Internal');
    expect(input.className).toContain('placeholder:text-text-muted');
    expect(input.className).not.toContain('placeholder:text-text-muted/');
  });
});

// B-904 (Putaran Bersih UI/UX #11): Select target pada drawer ini
// sebelumnya hanya ditandai asterisk yang DIBAKAR ke string label
// ("Target Kunci API *") tanpa prop required — pemicu primitif
// merender aria-required={false} dan asterisk primitif tidak
// pernah terbit. Pola benar P2 hidup di CreateRuleDrawer /
// EditRuleDrawer: label polos + prop required; asterisk
// diterbitkan primitif dan pemicu mengumumkan aria-required.
const KUNCI_UJI = [
  {
    id: 'key-uji-1',
    name: 'Kunci Uji',
    masked_key: 'sk-****9999',
    scopes: [],
    allowed_models: [],
    allowed_providers: [],
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as APIKey[];

const MODEL_UJI = [
  {
    id: 'model-uji-1',
    model_id: 'model-uji',
    display_name: 'Model Uji',
    capabilities: [],
    enabled: true,
    routing_priority: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
] as unknown as Model[];

describe('CreateBudgetDrawer — Select target wajib ber-required (B-904)', () => {
  it('Select Target Kunci API: pemicu ber-aria-required=true', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
        models={MODEL_UJI}
        initialValues={{ scope: 'api_key', name: 'Anggaran Uji' }}
      />,
    );
    const pemicu = screen.getByLabelText(/Target Kunci API/);
    expect(pemicu).toHaveAttribute('aria-required', 'true');
  });

  it('Select Target Model: pemicu ber-aria-required=true', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={KUNCI_UJI}
        models={MODEL_UJI}
        initialValues={{ scope: 'model' }}
      />,
    );
    const pemicu = screen.getByLabelText(/Target Model/);
    expect(pemicu).toHaveAttribute('aria-required', 'true');
  });
});

// B-948 (Putaran Bersih UI/UX #16): validasi induk Budgets.tsx wajib
// tampil sebagai galat inline terasosiasi ke field-nya di dalam drawer
// — sebelumnya hanya toast. Validasi tetap satu sumber di induk: induk
// mengembalikan deskriptor {field, kunci} dari onSubmit (toast induk
// tetap terpicu persis seperti sebelumnya, dikunci Budgets.b848.spec),
// drawer menampilkannya lewat GalatField / prop error Select pola
// B-926. Pesan persis pesan toast induk.
// Penyesuaian Putaran #19 (B-1042): ketiga render kini memberi nama
// sah lewat initialValues — validasi nama drawer berjalan lebih dulu,
// jadi tanpa nama sah submit tidak pernah mencapai deskriptor induk.
// Asersi pemetaan deskriptor di bawah tidak berubah.
describe('CreateBudgetDrawer — galat inline dari deskriptor induk (B-948)', () => {
  it('field batas → galat terhubung ke budget-batas-usd', async () => {
    const onSubmit = vi.fn(async () => ({
      field: 'batas' as const,
      kunci: 'anggaran.batasWajibPositif' as const,
    }));
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );
    const batas = screen.getByLabelText(/Batas Maksimal/);
    fireEvent.change(batas, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    const galat = await screen.findByText('Batas maksimal wajib angka lebih dari 0 USD.');
    expect(galat.id).toBe('budget-batas-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(batas).toHaveAttribute('aria-invalid', 'true');
    expect(batas.getAttribute('aria-describedby')).toContain('budget-batas-galat');
    expect(onSubmit).toHaveBeenCalled();
  });

  it('field ambang → galat terhubung ke budget-ambang', async () => {
    const onSubmit = vi.fn(async () => ({
      field: 'ambang' as const,
      kunci: 'anggaran.ambangWajib' as const,
    }));
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );
    const ambang = screen.getByLabelText(/Ambang Peringatan/);
    // FE-25: nilai 150 kini ditolak per-field oleh InputBilangan
    // (maks 100) dan submit ditahan — galat induk untuk 'ambang'
    // diuji lewat nilai sah yang dikembalikan induk sebagai galat.
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    const galat = await screen.findByText('Ambang peringatan wajib 1-100 persen.');
    expect(galat.id).toBe('budget-ambang-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(ambang).toHaveAttribute('aria-invalid', 'true');
    expect(ambang.getAttribute('aria-describedby')).toContain('budget-ambang-galat');
  });

  it('field target → galat terhubung ke field target (input teks)', async () => {
    const onSubmit = vi.fn(async () => ({
      field: 'target' as const,
      kunci: 'anggaran.pilihTargetKunci' as const,
    }));
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={[]}
        models={[]}
        initialValues={{ scope: 'api_key', name: 'Anggaran Uji' }}
      />,
    );
    const target = screen.getByLabelText(/Target Kunci API/);
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    const galat = await screen.findByText('Pilih target Kunci API.');
    expect(galat.id).toBe('budget-target-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(target).toHaveAttribute('aria-invalid', 'true');
    expect(target.getAttribute('aria-describedby')).toContain('budget-target-galat');
  });
});

describe('CreateBudgetDrawer — ambang jujur (FE-25)', () => {
  it('mengosongkan ambang TIDAK melompat ke 80: kolom tetap kosong + galat, lalu 50 tersimpan sebagai 50', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );
    const ambang = screen.getByLabelText(/Ambang Peringatan/) as HTMLInputElement;
    expect(ambang.value).toBe('80');
    fireEvent.change(ambang, { target: { value: '' } });
    // Bug FE-25: nilai kosong langsung diganti 80 (ketik 50 → "8050").
    expect(ambang.value).toBe('');
    expect(await screen.findByText('Kolom angka tidak boleh kosong.')).toBeInTheDocument();
    fireEvent.change(ambang, { target: { value: '50' } });
    expect(ambang.value).toBe('50');
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ alert_threshold: 50 }));
  });

  it('ambang di luar rentang (150) ditolak per-field dan submit ditahan — onSubmit tidak dipanggil', async () => {
    const onSubmit = vi.fn(async () => undefined);
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );
    const ambang = screen.getByLabelText(/Ambang Peringatan/) as HTMLInputElement;
    fireEvent.change(ambang, { target: { value: '150' } });
    expect(await screen.findByText('Nilai maksimal 100.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await new Promise((r) => setTimeout(r, 50));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('CreateBudgetDrawer — ronde 1 Neon PR #71', () => {
  type OnSubmit = React.ComponentProps<typeof CreateBudgetDrawer>['onSubmit'];
  const buka = (onSubmit: OnSubmit) =>
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );

  it('(1) preset $10/bln sesudah ambang dikosongkan → input menampilkan 80, galat hilang, submit jalan', async () => {
    const onSubmit = vi.fn(async () => undefined);
    buka(onSubmit);
    const ambang = screen.getByLabelText(/Ambang Peringatan/) as HTMLInputElement;
    fireEvent.change(ambang, { target: { value: '' } });
    expect(await screen.findByText('Kolom angka tidak boleh kosong.')).toBeInTheDocument();
    // $10/bln memakai ambang 80 — sama dengan nilai sah terakhir.
    fireEvent.click(screen.getByRole('button', { name: /\$10\/bln/ }));
    // key={presetRev} me-remount InputBilangan: node lama terlepas,
    // ambil ulang node input sesudah preset.
    const ambangSesudah = screen.getByLabelText(/Ambang Peringatan/) as HTMLInputElement;
    expect(ambangSesudah.value).toBe('80');
    expect(screen.queryByText('Kolom angka tidak boleh kosong.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ alert_threshold: 80 }));
  });

  it('(2) submit ditahan saat ambang tak sah → toast.error dipanggil, onSubmit tidak', async () => {
    const onSubmit = vi.fn(async () => undefined);
    buka(onSubmit);
    const ambang = screen.getByLabelText(/Ambang Peringatan/) as HTMLInputElement;
    fireEvent.change(ambang, { target: { value: '150' } });
    expect(await screen.findByText('Nilai maksimal 100.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Simpan Anggaran/ }));
    await vi.waitFor(() =>
      expect(mockToast.error).toHaveBeenCalledWith(
        expect.stringContaining('Masih ada kolom angka yang tidak sah'),
        expect.anything(),
      ),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('(5) menutup drawer saat ambang tak sah → confirmModal penjaga perubahan dipanggil', async () => {
    const onClose = vi.fn();
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={onClose}
        onSubmit={vi.fn()}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );
    const ambang = screen.getByLabelText(/Ambang Peringatan/) as HTMLInputElement;
    fireEvent.change(ambang, { target: { value: '' } });
    expect(await screen.findByText('Kolom angka tidak boleh kosong.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Batal$/ }));
    await vi.waitFor(() => expect(mockConfirmModal).toHaveBeenCalled());
  });
});

// B-1846: batas USD memakai type="text" + inputMode="decimal" (pola
// B-1843) — InputBilangan tidak cocok karena nilai ini desimal.
// Peramban tidak lagi membersihkan ketikan "1e3" menjadi ''.
describe('CreateBudgetDrawer — batas USD type text + inputMode decimal (B-1846)', () => {
  it('field batas memakai type="text" + inputMode="decimal", ketikan "1e3" tidak dibersihkan', () => {
    render(
      <CreateBudgetDrawer
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        apiKeys={[]}
        models={[]}
        initialValues={{ name: 'Anggaran Uji' }}
      />,
    );
    const batas = screen.getByLabelText(/Batas Maksimal/) as HTMLInputElement;
    expect(batas.type).toBe('text');
    expect(batas.getAttribute('inputmode')).toBe('decimal');
    fireEvent.change(batas, { target: { value: '1e3' } });
    expect(batas.value).toBe('1e3');
  });
});
