import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { UsersPage } from './Users';
import { ToastProvider } from '../context/ToastContext';
import type { User } from '../types';
import { ApiError } from '../api/client';
import { aturBahasaAktif } from '../lib/bahasa/inti';

// B-450: drawer detail pengguna — kegagalan users.get wajib menjadi
// keadaan galat + coba lagi di drawer, bukan "Memuat detail..."
// permanen yang hanya disertai toast sesaat.

const PENGGUNA: User = {
  id: 'user-1',
  email: 'satu@routex.internal',
  display_name: 'Pengguna Satu',
  status: 'active',
  must_change_password: false,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
} as User;

const mockList = vi.fn(async () => ({ items: [PENGGUNA] as User[] }));
const mockGet = vi.fn();
const mockUpdate = vi.fn(async (_id: string, _data: unknown) => ({}));

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    kunciPesan?: string;
    nilaiPesan?: Record<string, string | number>;
    constructor(
      status: number,
      code: string,
      message: string,
      _param?: string,
      kunciPesan?: string,
      nilaiPesan?: Record<string, string | number>,
    ) {
      super(message);
      this.status = status;
      this.code = code;
      this.kunciPesan = kunciPesan;
      this.nilaiPesan = nilaiPesan;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  api: {
    users: {
      list: () => mockList(),
      listAll: () => mockList(),
      get: (id: string) => mockGet(id),
      create: async () => ({}),
      update: (id: string, data: unknown) => mockUpdate(id, data),
      delete: async () => ({}),
      forceResetPassword: async () => ({}),
      revokeSessions: async () => ({ status: 'revoked', count: 0 }),
      unlock: async () => ({}),
    },
  },
}));

describe('UsersPage — drawer detail gagal dimuat (B-450)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockRejectedValue(new Error('server menolak detail'));
  });

  it('users.get gagal → drawer menampilkan galat + Coba Lagi, bukan memuat permanen', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);

    expect(
      await screen.findByText(/Detail pengguna belum dapat dimuat: server menolak detail/)
    ).toBeInTheDocument();
    expect(screen.queryByText('Memuat detail...')).toBeNull();
    expect(screen.getByRole('button', { name: 'Coba Lagi' })).toBeInTheDocument();
  });
});

// B-486: penjaga urutan muat detail — membuka pengguna A lalu B
// dengan cepat tidak boleh membiarkan respons A yang tiba terakhir
// menimpa drawer B (peran yang tampil adalah peran B, karena
// "Simpan Peran" menulis ke detailUserId yang sedang terbuka).
describe('UsersPage — penjaga urutan detail (B-486)', () => {
  const PENGGUNA_B: User = {
    ...PENGGUNA,
    id: 'user-2',
    email: 'dua@routex.internal',
    display_name: 'Pengguna Dua',
  } as User;

  function tunda<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA, PENGGUNA_B] });
  });

  it('respons detail basi tidak menimpa drawer pengguna yang dibuka terakhir', async () => {
    const tundaA = tunda<{ roles: string[]; permissions: string[] }>();
    const tundaB = tunda<{ roles: string[]; permissions: string[] }>();
    mockGet.mockImplementation((id: string) =>
      id === 'user-1' ? tundaA.promise : tundaB.promise
    );

    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]); // buka A (responsnya tertahan)
    fireEvent.click(kelola[1]); // segera buka B

    // B tiba lebih dulu: drawer B menampilkan peran B (user).
    // W3-12: pemilih peran kini Select common (tombol listbox),
    // bukan <select> native — peran terbaca dari label opsi yang
    // tampil pada tombol pemicu.
    await act(async () => {
      tundaB.resolve({ roles: ['User'], permissions: [] });
    });
    const pemilih = await screen.findByRole('button', { name: 'Peran pengguna' });
    expect(pemilih).toHaveAttribute('aria-haspopup', 'listbox');
    expect(pemilih.textContent).toContain('Pengguna Biasa');

    // Respons A (Admin) tiba TERAKHIR — wajib diabaikan.
    await act(async () => {
      tundaA.resolve({ roles: ['Admin'], permissions: ['*'] });
    });
    expect(pemilih.textContent).toContain('Pengguna Biasa');
    expect(pemilih.textContent).not.toContain('Admin — akses penuh');
  });
});

// B-907 (Putaran Bersih UI/UX #11): dua kolom di drawer detail —
// nama tampilan baru dan kata sandi sementara — sebelumnya hanya
// berjudul VISUAL (div/span di atasnya) tanpa asosiasi programatik
// apa pun: nama aksesibelnya kosong walau teks penjelasnya
// persisten. Keduanya kini ber-aria-label sesuai fungsinya, tanpa
// mengubah rupa.
describe('UsersPage — nama aksesibel kolom detail pengguna (B-907)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
  });

  it('kolom nama tampilan baru dan kata sandi sementara bernama aksesibel', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);

    expect(await screen.findByLabelText('Nama tampilan baru')).toBeInTheDocument();
    expect(screen.getByLabelText('Kata sandi sementara')).toBeInTheDocument();
  });
});

// B-909 + B-912 (Putaran Bersih UI/UX #12): kewajiban dua kolom
// detail sebelumnya hanya ditegakkan handler klik ("Nama tampilan
// baru wajib diisi." / penolakan kata sandi kosong) tanpa penanda
// programatik apa pun — dan keduanya hidup di luar <form>, jadi
// penanda yang benar aria-required. Form buat pengguna + reset
// paksa juga tanpa autocomplete: kata sandi yang dibuat admin untuk
// orang lain adalah new-password (preseden ChangePassword), email
// pengguna lain off (token email berarti email operator sendiri).
describe('UsersPage — penanda wajib + autocomplete kolom pengguna (B-909, B-912)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
  });

  it('kolom nama tampilan baru + kata sandi sementara ber-aria-required; reset ber-autocomplete new-password', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);

    expect(await screen.findByLabelText('Nama tampilan baru')).toHaveAttribute('aria-required', 'true');
    const reset = screen.getByLabelText('Kata sandi sementara');
    expect(reset).toHaveAttribute('aria-required', 'true');
    expect(reset).toHaveAttribute('autocomplete', 'new-password');
  });

  it('form buat pengguna: email ber-autocomplete off, kata sandi awal new-password', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));

    expect(await screen.findByLabelText(/^Email/)).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByLabelText(/^Kata Sandi Awal/)).toHaveAttribute('autocomplete', 'new-password');
  });
});

describe('UsersPage — penanda visual wajib drawer Kelola (B-937) + autocomplete nama buat pengguna (B-941)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
    mockUpdate.mockResolvedValue({});
  });

  it('judul "Ubah Nama Tampilan:" dan "Setel Ulang Kata Sandi Paksa" berasterisk selaras aria-required kontrolnya', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );
    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    expect(await screen.findByText(/Ubah Nama Tampilan: \*/)).toBeInTheDocument();
    expect(screen.getByText(/Setel Ulang Kata Sandi Paksa \*/)).toBeInTheDocument();
  });

  it('field new-user-name ber-autocomplete off (pola B-912 identitas pengguna-lain)', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));
    const nama = await screen.findByLabelText(/^Nama Tampilan/);
    expect(nama).toHaveAttribute('id', 'new-user-name');
    expect(nama).toHaveAttribute('autocomplete', 'off');
  });
});

describe('UsersPage — penjaga pending Simpan Peran + Simpan Nama (B-951)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
    mockUpdate.mockResolvedValue({});
  });

  function tundaUpdate() {
    let resolve!: (v: Record<string, never>) => void;
    const promise = new Promise<Record<string, never>>((r) => {
      resolve = r;
    });
    mockUpdate.mockImplementation(() => promise);
    return { resolve };
  }

  it('selama update Peran berjalan: tombol Simpan Peran nonaktif + aria-busy, klik ulang tidak mengirim PUT kedua', async () => {
    const { resolve } = tundaUpdate();
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );
    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    const tombol = await screen.findByRole('button', { name: 'Simpan Peran' });
    fireEvent.click(tombol);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(tombol);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    expect(tombol).not.toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'false');
  });

  it('selama update Nama berjalan: tombol Simpan Nama nonaktif + aria-busy, klik ulang tidak mengirim PUT kedua', async () => {
    const { resolve } = tundaUpdate();
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );
    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    const tombol = await screen.findByRole('button', { name: 'Simpan Nama' });
    fireEvent.click(tombol);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(tombol).toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(tombol);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolve({});
    });
    expect(tombol).not.toBeDisabled();
    expect(tombol).toHaveAttribute('aria-busy', 'false');
  });
});

// B-943 + B-950 (Putaran Bersih UI/UX #16): validasi kata sandi form buat
// pengguna dan validasi drawer Kelola (nama + sandi sementara, non-form)
// wajib tampil sebagai galat inline GalatField terasosiasi ke field-nya
// (pola B-812; konteks non-form mengikuti CacheTab) — bukan toast saja.
// Pesan persis pesan toast lama.
describe('UsersPage — galat inline kata sandi & drawer Kelola (B-943/B-950)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
  });

  it('B-943: sandi awal melanggar kebijakan → galat inline terhubung ke new-user-password', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));
    const sandi = await screen.findByLabelText(/^Kata Sandi Awal/);
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'baru@routex.internal' } });
    fireEvent.change(screen.getByLabelText(/^Nama Tampilan/), { target: { value: 'Pengguna Baru' } });
    fireEvent.change(sandi, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Pengguna' }));

    const galat = await screen.findByText('Kata sandi minimal 12 karakter.');
    expect(galat.id).toBe('new-user-password-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(sandi).toHaveAttribute('aria-invalid', 'true');
    expect(sandi.getAttribute('aria-describedby')).toContain('new-user-password-galat');
  });

  it('B-950: nama Kelola kosong → galat inline; sandi sementara kosong → galat inline', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);

    const nama = await screen.findByLabelText('Nama tampilan baru');
    fireEvent.change(nama, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Nama' }));
    const galatNama = await screen.findByText('Nama tampilan baru wajib diisi.');
    expect(galatNama.id).toBe('kelola-nama-galat');
    expect(galatNama).toHaveAttribute('role', 'alert');
    expect(nama).toHaveAttribute('aria-invalid', 'true');
    expect(nama.getAttribute('aria-describedby')).toContain('kelola-nama-galat');

    const sandi = screen.getByLabelText('Kata sandi sementara');
    fireEvent.click(screen.getByRole('button', { name: 'Setel Ulang' }));
    const galatSandi = await screen.findByText('Kata sandi sementara wajib diisi.');
    expect(galatSandi.id).toBe('kelola-sandi-galat');
    expect(galatSandi).toHaveAttribute('role', 'alert');
    expect(sandi).toHaveAttribute('aria-invalid', 'true');
    expect(sandi.getAttribute('aria-describedby')).toContain('kelola-sandi-galat');
  });

  it('B-950: sandi sementara melanggar kebijakan → pesan kebijakan tampil inline', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);

    const sandi = await screen.findByLabelText('Kata sandi sementara');
    fireEvent.change(sandi, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Setel Ulang' }));
    const galat = await screen.findByText('Kata sandi minimal 12 karakter.');
    expect(galat.id).toBe('kelola-sandi-galat');
    expect(sandi).toHaveAttribute('aria-invalid', 'true');
    expect(sandi.getAttribute('aria-describedby')).toContain('kelola-sandi-galat');
  });
});

// B-1864: tombol mata "Lihat kata sandi" formulir Tambah Pengguna
// disamakan ke pola keluarga B-1833 — 44px di ponsel, kembali h-7
// w-7 di desktop (sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7); posisi
// right-2 + padding visual ikon p-1.5 dipertahankan. jsdom tidak
// menghitung gaya Tailwind, jadi bukti berupa kelas yang dirender
// (preseden B-1704, B-819, B-1833).
describe('UsersPage — tombol mata Tambah Pengguna 44px di ponsel (B-1864)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
    mockUpdate.mockResolvedValue({});
  });

  it('tombol "Lihat kata sandi" punya lantai 44px di ponsel, 28px di desktop', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));

    const tombol = screen.getByRole('button', { name: 'Lihat kata sandi' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    expect(kelas).toContain('sm:min-h-0');
    expect(kelas).toContain('sm:min-w-0');
    expect(kelas).toContain('sm:h-7');
    expect(kelas).toContain('sm:w-7');
    // Tidak ada lagi ukuran 28px tanpa prefiks (keadaan lama).
    expect(kelas).not.toContain('min-h-[28px]');
    expect(kelas).not.toContain('min-w-[28px]');
    // Posisi + padding visual ikon dipertahankan.
    expect(kelas).toContain('right-2');
    expect(kelas).toContain('p-1.5');
    expect(kelas).toContain('top-1/2');
    expect(kelas).toContain('-translate-y-1/2');
  });

  it('input kata sandi awal ber-padding kanan pr-14 ponsel / pr-10 desktop agar teks tak masuk bawah tombol mata 44px', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));

    const input = screen.getByLabelText(/^Kata Sandi Awal/);
    const kelas = (input as HTMLInputElement).className.split(/\s+/);
    // Hitbox tombol mata ponsel 44px + right-2 (8px) = 52px; pr-14
    // (56px) menjaga teks mulai di luar jangkauan hitbox. Desktop:
    // tombol 28px + right-2 = 36px ≤ pr-10 (40px).
    expect(kelas).toContain('pr-14');
    expect(kelas).toContain('sm:pr-10');
    expect(kelas).not.toContain('pr-10');
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:min-h-[38px]');
  });
});

// PR-8 (Blacksmith P2): "Ya, Buang Perubahan" pada drawer Tambah
// Pengguna wajib benar-benar membuang isian — sebelumnya drawer
// hanya ditutup dan form/toggle/galats muncul lagi saat dibuka ulang.
describe('UsersPage — buang perubahan drawer Tambah Pengguna mereset form (PR-8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockList.mockResolvedValue({ items: [PENGGUNA] });
    mockGet.mockResolvedValue({ roles: ['User'], permissions: [] });
  });

  it('isi + tampilkan sandi + galat, buang, buka ulang → semua bersih', async () => {
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));

    const email = await screen.findByLabelText(/^Email/);
    fireEvent.change(email, { target: { value: 'buang@routex.internal' } });
    const sandi = screen.getByLabelText(/^Kata Sandi Awal/);
    fireEvent.change(sandi, { target: { value: 'SandiBuang123!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lihat kata sandi' }));
    expect(sandi).toHaveAttribute('type', 'text');
    // Nama kosong → galat field tampil.
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Pengguna' }));
    expect(await screen.findByText('Nama tampilan wajib diisi.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ya, Buang Perubahan' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Tambah Pengguna' }));
    expect(await screen.findByLabelText(/^Email/)).toHaveValue('');
    expect(screen.getByLabelText(/^Nama Tampilan/)).toHaveValue('');
    const sandiBaru = screen.getByLabelText(/^Kata Sandi Awal/);
    expect(sandiBaru).toHaveValue('');
    expect(sandiBaru).toHaveAttribute('type', 'password');
    expect(screen.queryByText('Nama tampilan wajib diisi.')).toBeNull();
  });
});

// Blacksmith ronde 4 PR #170: galat muat detail berkunci kamus
// (galat frontend jaringan) disimpan mentah dan diterjemahkan
// saat render — saklar bahasa saat drawer terbuka wajib mengubah
// SELURUH peringatan tanpa permintaan kedua; pesan mentah
// backend tetap apa adanya (hanya bingkainya yang berganti).
describe('UsersPage — galat detail mengikuti saklar bahasa (Blacksmith ronde 4 PR #170)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    aturBahasaAktif('id');
    mockList.mockResolvedValue({ items: [PENGGUNA] });
  });

  afterEach(() => act(() => aturBahasaAktif('id')));

  it('galat jaringan berkunci ikut berganti bahasa tanpa permintaan kedua', async () => {
    mockGet.mockRejectedValue(
      new ApiError(
        0,
        'network_error',
        'Tidak dapat menghubungi server Route-X. Periksa koneksi jaringan.',
        undefined,
        'umum.tidakDapatMenghubungiServer',
      ),
    );
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    expect(
      await screen.findByText(
        'Detail pengguna belum dapat dimuat: Tidak dapat menghubungi server Route-X. Periksa koneksi jaringan.'
      )
    ).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledTimes(1);

    act(() => aturBahasaAktif('en'));
    const peringatan = screen.getByText(
      'User details could not be loaded yet: Cannot reach the Route-X server. Check your network connection.'
    );
    expect(peringatan).toBeInTheDocument();
    // Toast sesaat boleh tetap berbahasa lama; peringatan menetap
    // di drawer wajib bersih dari residu bahasa sebelumnya.
    expect(peringatan.textContent).not.toContain('Tidak dapat menghubungi server');
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it('pesan mentah backend tetap apa adanya sesudah saklar bahasa', async () => {
    mockGet.mockRejectedValue(new Error('server menolak detail'));
    render(
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    );

    const kelola = await screen.findAllByRole('button', { name: 'Kelola' });
    fireEvent.click(kelola[0]);
    expect(
      await screen.findByText(
        'Detail pengguna belum dapat dimuat: server menolak detail'
      )
    ).toBeInTheDocument();

    act(() => aturBahasaAktif('en'));
    expect(
      screen.getByText(
        'User details could not be loaded yet: server menolak detail'
      )
    ).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });
});
