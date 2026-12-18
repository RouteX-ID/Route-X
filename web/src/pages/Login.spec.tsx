import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Login } from './Login';
import { ToastProvider } from '../context/ToastContext';
import { api, ApiError } from '../api/client';
import { APP_VERSION } from '../lib/version';
import { aturBahasaAktif } from '../lib/bahasa/inti';

const mockLogin = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    principal: null,
    user: null,
    isLoading: false,
    logout: vi.fn(),
  }),
}));

vi.mock('../api/client', async () => {
  const { ApiErrorMock } = await import('../test/mock-bersama');
  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        setupHint: vi.fn(),
      },
    },
    ApiError: ApiErrorMock,
  };
});

// B-1067: Login kini memakai useToast (umpan-balik salin bert-toast) —
// render dibungkus ToastProvider ASLI, sejajar spec halaman lain.
describe('Login Page — Permukaan Publik Calm Console', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.auth.setupHint as ReturnType<typeof vi.fn>).mockResolvedValue({
      has_default_admin: false,
      default_email: null,
    });
  });

  it('merender judul Route-X Gateway, logo vektor, dan input form kredensial', async () => {
    render(<ToastProvider><Login /></ToastProvider>);

    expect(screen.getByRole('heading', { name: /route-x/i })).toBeInTheDocument();
    expect(screen.getByText('Gateway')).toBeInTheDocument();
    // Subjudul jujur berbahasa Indonesia (A05), bukan jargon Inggris.
    expect(screen.getByText('Gateway AI pribadi')).toBeInTheDocument();
    expect(screen.getByLabelText(/Alamat Email/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Kata Sandi/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /masuk ke konsol/i })).toBeInTheDocument();
    expect(screen.getByText(/kata sandi ter-hash aman/i)).toBeInTheDocument();
    expect(screen.queryByText(/argon2id enforced/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/next-gen ai routing fabric/i)).not.toBeInTheDocument();
  });

  it('memakai latar datar token: tanpa lapis dekoratif, tanpa cyan, tanpa titik berdenyut (A03/A04/A08)', () => {
    const { container } = render(<ToastProvider><Login /></ToastProvider>);

    expect(container.querySelector('.bg-grid-tech')).toBeNull();
    expect(container.querySelector('.bg-aurora-radial')).toBeNull();
    expect(container.querySelector('.bg-radial-ambient')).toBeNull();
    expect(container.querySelector('.bg-radial-card')).toBeNull();
    expect(container.querySelector('.animate-ping')).toBeNull();
    expect(container.querySelector('[class*="cyan"]')).toBeNull();
    // Versi tampil sebagai teks mono muted polos.
    expect(screen.getByText(APP_VERSION)).toBeInTheDocument();
  });

  it('memberi fokus pertama pada input email (A06)', () => {
    render(<ToastProvider><Login /></ToastProvider>);

    expect(screen.getByLabelText(/Alamat Email/)).toHaveFocus();
  });

  it('menampilkan kartu setup awal ketika terdapat default admin dan tombol salin mengisi form', async () => {
    (api.auth.setupHint as ReturnType<typeof vi.fn>).mockResolvedValue({
      has_default_admin: true,
      default_email: 'admin@routex.local',
    });

    render(<ToastProvider><Login /></ToastProvider>);

    await waitFor(() => {
      expect(screen.getByText('Setup Awal')).toBeInTheDocument();
    });

    const emailInput = screen.getByLabelText(/Alamat Email/) as HTMLInputElement;
    expect(emailInput.value).toBe('');

    const copyBtn = screen.getByRole('button', { name: /salin dan isi email otomatis/i });
    fireEvent.click(copyBtn);

    expect(emailInput.value).toBe('admin@routex.local');
  });

  it('dapat mengubah visibilitas password saat tombol eye diklik', () => {
    render(<ToastProvider><Login /></ToastProvider>);

    const passwordInput = screen.getByPlaceholderText('••••••••••••') as HTMLInputElement;
    expect(passwordInput.type).toBe('password');

    const toggleBtn = screen.getByLabelText(/lihat sandi/i);
    fireEvent.click(toggleBtn);

    expect(passwordInput.type).toBe('text');
  });

  it('memanggil login handler dengan email dan password yang dimasukkan', async () => {
    mockLogin.mockResolvedValueOnce(undefined);
    render(<ToastProvider><Login /></ToastProvider>);

    const emailInput = screen.getByLabelText(/Alamat Email/);
    const passwordInput = screen.getByPlaceholderText('••••••••••••');
    const submitBtn = screen.getByRole('button', { name: /masuk ke konsol/i });

    fireEvent.change(emailInput, { target: { value: 'operator@routex.io' } });
    fireEvent.change(passwordInput, { target: { value: 'Sup3rS3cr3t!' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('operator@routex.io', 'Sup3rS3cr3t!', false);
    });
  });

  it('menampilkan pesan error jika otentikasi gagal', async () => {
    mockLogin.mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'Kredensial tidak valid'));
    render(<ToastProvider><Login /></ToastProvider>);

    const emailInput = screen.getByLabelText(/Alamat Email/);
    const passwordInput = screen.getByPlaceholderText('••••••••••••');
    const submitBtn = screen.getByRole('button', { name: /masuk ke konsol/i });

    fireEvent.change(emailInput, { target: { value: 'wrong@routex.io' } });
    fireEvent.change(passwordInput, { target: { value: 'wrongpass' } });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Kredensial tidak valid');
    });
  });

  it('validasi per-field: kirim kosong menandai kedua field dan tidak memanggil login (A07)', () => {
    render(<ToastProvider><Login /></ToastProvider>);

    const emailInput = screen.getByLabelText(/Alamat Email/);
    const passwordInput = screen.getByPlaceholderText('••••••••••••');
    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));

    expect(screen.getByText('Alamat email wajib diisi.')).toBeInTheDocument();
    expect(screen.getByText('Kata sandi wajib diisi.')).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput.getAttribute('aria-describedby')).toContain('login-email-error');
    expect(passwordInput.getAttribute('aria-describedby')).toContain('login-password-error');
    expect(document.getElementById('login-email-error')).toHaveTextContent('Alamat email wajib diisi.');
    expect(document.getElementById('login-password-error')).toHaveTextContent('Kata sandi wajib diisi.');
    // Kotak galat global khusus server: tidak muncul untuk galat klien.
    expect(document.getElementById('login-error')).toBeNull();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('validasi per-field: format email tidak valid ditandai hanya pada field email (A07)', () => {
    render(<ToastProvider><Login /></ToastProvider>);

    fireEvent.change(screen.getByLabelText(/Alamat Email/), {
      target: { value: 'bukan-alamat-email' },
    });
    fireEvent.change(screen.getByPlaceholderText('••••••••••••'), {
      target: { value: 'Sup3rS3cr3t!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));

    expect(screen.getByText('Format alamat email tidak valid.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Alamat Email/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Kata sandi wajib diisi.')).not.toBeInTheDocument();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('validasi per-field hilang saat pengguna memperbaiki isian (A07)', () => {
    render(<ToastProvider><Login /></ToastProvider>);

    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));
    expect(screen.getByText('Alamat email wajib diisi.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Alamat Email/), {
      target: { value: 'operator@routex.io' },
    });
    expect(screen.queryByText('Alamat email wajib diisi.')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Alamat Email/)).not.toHaveAttribute('aria-invalid', 'true');
  });
});

describe('Login — penanda wajib kedua kolom (B-916)', () => {
  it('label Alamat Email dan Kata Sandi sama-sama berasterisk', async () => {
    render(<ToastProvider><Login /></ToastProvider>);
    await waitFor(() => {
      expect(screen.getByText('Alamat Email *')).toBeInTheDocument();
      expect(screen.getByText('Kata Sandi *')).toBeInTheDocument();
    });
  });
});

// B-921: salin ulang email dalam <2 dtk mereset hitung mundur umpan-
// balik (pola clear-before-set QuickStartGuide), bukan dibiarkan
// dihapus timer pertama.
describe('Login — timer salin email clear-before-set (B-921)', () => {
  it('salin kedua sebelum 2 dtk mempertahankan umpan-balik penuh 2 dtk dari salin terakhir', async () => {
    vi.useFakeTimers();
    try {
      (api.auth.setupHint as ReturnType<typeof vi.fn>).mockResolvedValue({
        has_default_admin: true,
        default_email: 'admin@routex.local',
      });
      render(<ToastProvider><Login /></ToastProvider>);
      await act(async () => {});
      const tombol = screen.getByRole('button', { name: 'Salin dan isi email otomatis' });
      fireEvent.click(tombol);
      await act(async () => {});
      expect(screen.getByText('Tersalin')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(1500); });
      fireEvent.click(tombol);
      // B-1067: handler salin kini asinkron (klaim menunggu hasil
      // clipboard) — flush microtask dulu agar timer kedua terpasang
      // sebelum waktu dimajukan; assertion B-921 tidak berubah.
      await act(async () => {});
      act(() => { vi.advanceTimersByTime(1500); });
      expect(screen.getByText('Tersalin')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.queryByText('Tersalin')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

// UI07–UI10 (audit Astra): Salin & Isi membiarkan galat email
// kosong; pesan validasi beku bahasa saat submit; fokus tetap di
// tombol sesudah validasi gagal; target sentuh petunjuk email
// di bawah 44px.
describe('Login — audit UI07/UI08/UI09/UI10', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => aturBahasaAktif('id'));
    (api.auth.setupHint as ReturnType<typeof vi.fn>).mockResolvedValue({
      has_default_admin: true,
      default_email: 'admin@routex.local',
    });
  });

  it('UI07+UI09+UI10: submit kosong memfokuskan email; Salin & Isi membersihkan galat email saja; target 44px', async () => {
    render(<ToastProvider><Login /></ToastProvider>);
    const salin = await screen.findByRole('button', { name: /salin dan isi email otomatis/i });
    const emailBtn = screen.getByRole('button', { name: /isi alamat email admin/i });
    // UI10: kotak klik kedua aksi petunjuk minimal 44px.
    expect(salin.className).toContain('min-h-[44px]');
    expect(salin.className).toContain('min-w-[44px]');
    expect(emailBtn.className).toContain('min-h-[44px]');
    expect(emailBtn.className).toContain('min-w-[44px]');

    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));
    const emailInput = screen.getByLabelText(/Alamat Email/);
    // UI09: fokus ke field salah pertama sesudah galat dirender.
    expect(document.activeElement).toBe(emailInput);
    expect(screen.getByText('Alamat email wajib diisi.')).toBeInTheDocument();
    expect(screen.getByText('Kata sandi wajib diisi.')).toBeInTheDocument();

    // UI07: isi programatik membersihkan galat email, sandi tetap.
    fireEvent.click(salin);
    expect((emailInput as HTMLInputElement).value).toBe('admin@routex.local');
    expect(screen.queryByText('Alamat email wajib diisi.')).not.toBeInTheDocument();
    expect(emailInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Kata sandi wajib diisi.')).toBeInTheDocument();
  });

  it('UI07: tombol alamat email juga membersihkan galat email', async () => {
    render(<ToastProvider><Login /></ToastProvider>);
    const emailBtn = await screen.findByRole('button', { name: /isi alamat email admin/i });
    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));
    expect(screen.getByText('Alamat email wajib diisi.')).toBeInTheDocument();
    fireEvent.click(emailBtn);
    expect(screen.queryByText('Alamat email wajib diisi.')).not.toBeInTheDocument();
    expect(screen.getByText('Kata sandi wajib diisi.')).toBeInTheDocument();
  });

  it('UI07 zip kedua: salin sukses lalu gagal <2 detik → label Tersalin basi direset', async () => {
    const tulisClipboard = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('clipboard ditolak'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: tulisClipboard },
      configurable: true,
    });
    render(<ToastProvider><Login /></ToastProvider>);
    const salin = await screen.findByRole('button', { name: /salin dan isi email otomatis/i });
    fireEvent.click(salin);
    expect(await screen.findByText('Tersalin')).toBeInTheDocument();
    const execAsli = document.execCommand;
    document.execCommand = vi.fn(() => false);
    try {
      fireEvent.click(salin);
      // Toast galat membuktikan percobaan kedua selesai; label
      // harus sudah direset SAAT ITU juga, bukan menunggu timer
      // 2 detik dari salin sukses pertama.
      await waitFor(() => expect(screen.getByText(/Gagal menyalin/)).toBeInTheDocument(), { timeout: 1000 });
      expect(screen.queryByText('Tersalin')).not.toBeInTheDocument();
      expect(screen.getByText('Salin & Isi')).toBeInTheDocument();
      expect((screen.getByLabelText(/Alamat Email/) as HTMLInputElement).value).toBe('admin@routex.local');
    } finally {
      document.execCommand = execAsli;
    }
  });

  it('UI09: hanya sandi salah → fokus sandi', async () => {
    render(<ToastProvider><Login /></ToastProvider>);
    await screen.findByRole('button', { name: /salin dan isi email otomatis/i });
    fireEvent.change(screen.getByLabelText(/Alamat Email/), { target: { value: 'operator@routex.io' } });
    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText('••••••••••••'));
  });

  it('UI08: pesan validasi mengikuti pergantian bahasa tanpa mengetik ulang', async () => {
    render(<ToastProvider><Login /></ToastProvider>);
    await screen.findByRole('button', { name: /salin dan isi email otomatis/i });
    fireEvent.click(screen.getByRole('button', { name: /masuk ke konsol/i }));
    expect(screen.getByText('Alamat email wajib diisi.')).toBeInTheDocument();
    act(() => aturBahasaAktif('en'));
    expect(screen.getByText('Email address is required.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();
    expect(screen.queryByText('Alamat email wajib diisi.')).not.toBeInTheDocument();
    act(() => aturBahasaAktif('id'));
    expect(screen.getByText('Alamat email wajib diisi.')).toBeInTheDocument();
    expect(mockLogin).not.toHaveBeenCalled();
  });
});
