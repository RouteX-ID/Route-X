import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ChangePassword } from './ChangePassword';

const mockRefresh = vi.fn();
const mockLogout = vi.fn();
const mockChangePassword = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    refresh: mockRefresh,
    logout: mockLogout,
    principal: null,
    user: null,
    isLoading: false,
    login: vi.fn(),
  }),
}));

vi.mock('../api/client', () => {
  class MockApiError extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
      public param?: string
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }

  return {
    // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
    // binding yang hilang di factory mock melempar saat diakses kode bersama.
    setCsrfToken: vi.fn(),
    getCsrfToken: vi.fn(() => ''),
    api: {
      auth: {
        changePassword: (...args: unknown[]) => mockChangePassword(...args),
      },
    },
    ApiError: MockApiError,
  };
});

const LABEL_PANJANG = 'Minimal 12 karakter';
const LABEL_KELAS = /Minimal 2 dari 3 jenis karakter/;
const LABEL_UMUM = 'Bukan kata sandi umum yang mudah ditebak';

function butirDaftarPeriksa(label: string | RegExp): HTMLElement {
  const el = screen.getByText(label);
  const li = el.closest('li');
  if (!li) throw new Error('Butir daftar periksa tidak ditemukan');
  return li as HTMLElement;
}

describe('ChangePassword — Permukaan Wajib Pra-Konsol', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefresh.mockResolvedValue(undefined);
    mockChangePassword.mockResolvedValue(undefined);
  });

  it('menampilkan masthead Route-X, judul <h1>, dan kalimat konteks wajib (A09)', () => {
    render(<ChangePassword />);

    expect(screen.getByText('Route-X')).toBeInTheDocument();
    expect(screen.getByText('Gateway AI pribadi')).toBeInTheDocument();
    const judul = screen.getByRole('heading', { level: 1, name: /perbarui kata sandi/i });
    expect(judul).toBeInTheDocument();
    expect(
      screen.getByText('Kata sandi awal wajib diganti sebelum konsol dapat dipakai.')
    ).toBeInTheDocument();
  });

  // B-868: halaman berakar <main> sejajar Login — sebelumnya satu-satunya
  // halaman tanpa landmark main (berakar <div>), sehingga navigasi
  // landmark pembaca layar melewatkannya.
  it('halaman berakar pada landmark <main> sejajar Login (B-868)', () => {
    render(<ChangePassword />);

    const utama = screen.getByRole('main');
    expect(utama).toBeInTheDocument();
    expect(utama.tagName).toBe('MAIN');
  });

  it('ketiga input memakai tinggi minimum 44px yang sama dengan Login (A10)', () => {
    render(<ChangePassword />);

    for (const label of [/^Kata Sandi Saat Ini/, /^Kata Sandi Baru/, /Ulangi Kata Sandi Baru/]) {
      expect(screen.getByLabelText(label).className).toContain('min-h-[44px]');
    }
  });

  it('daftar periksa sandi tampil dengan ketiga butir belum terpenuhi saat kosong (A11)', () => {
    render(<ChangePassword />);

    for (const label of [LABEL_PANJANG, LABEL_KELAS, LABEL_UMUM]) {
      const li = butirDaftarPeriksa(label);
      expect(li.textContent).toContain('(belum terpenuhi)');
      expect(li.className).toContain('text-text-muted');
    }
  });

  it('daftar periksa tercentang live saat sandi kuat diketik (A11)', () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });

    for (const label of [LABEL_PANJANG, LABEL_KELAS, LABEL_UMUM]) {
      const li = butirDaftarPeriksa(label);
      expect(li.textContent).toContain('(terpenuhi)');
      expect(li.textContent).not.toContain('(belum terpenuhi)');
      expect(li.className).toContain('text-status-success');
    }
  });

  it('sandi umum: panjang & kelas terpenuhi tetapi butir "bukan sandi umum" tetap kosong (A11)', () => {
    render(<ChangePassword />);

    // 'password1234' ada persis di daftar umum utils/password.ts:
    // 12 karakter dan 2 kelas (huruf+angka), jadi hanya butir ketiga
    // yang boleh tetap belum terpenuhi.
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'password1234' },
    });

    expect(butirDaftarPeriksa(LABEL_PANJANG).textContent).toContain('(terpenuhi)');
    expect(butirDaftarPeriksa(LABEL_KELAS).textContent).toContain('(terpenuhi)');
    expect(butirDaftarPeriksa(LABEL_UMUM).textContent).toContain('(belum terpenuhi)');
  });

  it('sandi satu kelas: butir kelas belum terpenuhi walau panjang cukup (A11)', () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'abcdefghijkl' },
    });

    expect(butirDaftarPeriksa(LABEL_PANJANG).textContent).toContain('(terpenuhi)');
    expect(butirDaftarPeriksa(LABEL_KELAS).textContent).toContain('(belum terpenuhi)');
    expect(butirDaftarPeriksa(LABEL_UMUM).textContent).toContain('(terpenuhi)');
  });

  it('konfirmasi tidak cocok tetap menggagalkan kirim tanpa memanggil API', async () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
      target: { value: 'sandi-awal-123' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
      target: { value: 'KucingTerbang43!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Konfirmasi kata sandi baru tidak cocok.');
    });
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  // B-812: banner galat ber-id 'galat-ganti-sandi'; field sasaran
  // validasi merujuknya lewat aria-describedby + aria-invalid —
  // konfirmasi untuk ketidakcocokan, sandi baru untuk kebijakan
  // (describedby sandi baru tetap memuat daftar syaratnya).
  it('B-812: konfirmasi tidak cocok terhubung ke field konfirmasi saja', async () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
      target: { value: 'sandi-awal-123' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
      target: { value: 'KucingTerbang43!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').id).toBe('galat-ganti-sandi');
    });
    const konfirmasi = screen.getByLabelText(/Ulangi Kata Sandi Baru/);
    expect(konfirmasi.getAttribute('aria-invalid')).toBe('true');
    expect(konfirmasi.getAttribute('aria-describedby')).toBe('galat-ganti-sandi');
    const baru = screen.getByLabelText(/^Kata Sandi Baru/);
    expect(baru.getAttribute('aria-invalid')).toBeNull();
    expect(baru.getAttribute('aria-describedby')).toBe('syarat-sandi-baru');
  });

  it('B-812: sandi lemah terhubung ke field sandi baru dengan syarat + galat pada describedby', async () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
      target: { value: 'sandi-awal-123' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'pendek' },
    });
    fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
      target: { value: 'pendek' },
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').id).toBe('galat-ganti-sandi');
    });
    const baru = screen.getByLabelText(/^Kata Sandi Baru/);
    expect(baru.getAttribute('aria-invalid')).toBe('true');
    expect(baru.getAttribute('aria-describedby')).toBe('syarat-sandi-baru galat-ganti-sandi');
    const konfirmasi = screen.getByLabelText(/Ulangi Kata Sandi Baru/);
    expect(konfirmasi.getAttribute('aria-invalid')).toBeNull();
    expect(konfirmasi.getAttribute('aria-describedby')).toBeNull();
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it('kirim yang sah memanggil API ganti sandi dan menampilkan keadaan sukses', async () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
      target: { value: 'sandi-awal-123' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    await waitFor(() => {
      expect(mockChangePassword).toHaveBeenCalledWith({
        current_password: 'sandi-awal-123',
        new_password: 'KucingTerbang42!',
      });
    });
    await waitFor(() => {
      expect(screen.getByText(/kata sandi berhasil diperbarui/i)).toBeInTheDocument();
    });
  });
});

describe('ChangePassword — penanda wajib ketiga kolom (B-916)', () => {
  it('ketiga label sandi berasterisk', () => {
    render(<ChangePassword />);
    expect(screen.getByText('Kata Sandi Saat Ini *')).toBeInTheDocument();
    expect(screen.getByText('Kata Sandi Baru *')).toBeInTheDocument();
    expect(screen.getByText('Ulangi Kata Sandi Baru *')).toBeInTheDocument();
  });
});

// B-1010 (Putaran Bersih UI/UX #17, Lane 5 K-10): banner sukses
// ganti kata sandi wajib live region sopan (role="status" +
// aria-live="polite") — asimetri lama: banner galat di halaman yang
// sama sudah role="alert", banner sukses div polos.
describe('ChangePassword — live region banner sukses (B-1010)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefresh.mockResolvedValue(undefined);
    mockChangePassword.mockResolvedValue(undefined);
  });

  it('banner sukses berada di role=status aria-live=polite', async () => {
    render(<ChangePassword />);

    fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
      target: { value: 'sandi-awal-123' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
      target: { value: 'KucingTerbang42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

    const sukses = await screen.findByText(/kata sandi berhasil diperbarui/i);
    const banner = sukses.closest('[role="status"]');
    expect(banner).not.toBeNull();
    expect(banner).toHaveAttribute('aria-live', 'polite');
  });
});

// PR-F1 — FE-40 (issue #49): redirect sesudah ganti sandi sukses tidak
// boleh mati. Versi lama menjalankan await refresh() SEBELUM memasang
// timer — refresh membalik must_change_password, App meng-unmount
// halaman, cleanup menghapus timer, navigasi tidak pernah terjadi.
// Kini hash + refresh dipasang bersamaan di dalam timer 1500ms.
describe('ChangePassword — redirect sesudah sukses (FE-40, PR-F1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRefresh.mockResolvedValue(undefined);
    mockChangePassword.mockResolvedValue(undefined);
  });

  it('refresh belum berjalan sebelum timer; hash + refresh berjalan bersamaan saat timer menembak', async () => {
    vi.useFakeTimers();
    try {
      window.location.hash = '#/change-password';
      render(<ChangePassword />);

      fireEvent.change(screen.getByLabelText(/^Kata Sandi Saat Ini/), {
        target: { value: 'sandi-awal-123' },
      });
      fireEvent.change(screen.getByLabelText(/^Kata Sandi Baru/), {
        target: { value: 'KucingTerbang42!' },
      });
      fireEvent.change(screen.getByLabelText(/Ulangi Kata Sandi Baru/), {
        target: { value: 'KucingTerbang42!' },
      });
      fireEvent.click(screen.getByRole('button', { name: /simpan kata sandi baru/i }));

      // Tuntaskan janji changePassword: pesan sukses tampil, tetapi
      // refresh BELUM dipanggil dan hash BELUM berpindah.
      await act(async () => {});
      expect(screen.getByText(/kata sandi berhasil diperbarui/i)).toBeInTheDocument();
      expect(mockRefresh).not.toHaveBeenCalled();
      expect(window.location.hash).toBe('#/change-password');

      // Selama jeda redirect, formulir terkunci (ronde 1 Neon):
      // tombol submit nonaktif dan klik ulang tidak mengirim
      // changePassword kedua dengan sandi saat-ini yang sudah usang.
      const tombolSimpan = screen.getByRole('button', { name: /simpan kata sandi baru/i });
      expect(tombolSimpan).toBeDisabled();
      fireEvent.click(tombolSimpan);
      await act(async () => {});
      expect(mockChangePassword).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(window.location.hash).toBe('#/');
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
