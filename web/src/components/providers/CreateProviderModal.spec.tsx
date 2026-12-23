import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { aturBahasaAktif } from '../../lib/bahasa/inti';
import { CreateProviderModal } from './CreateProviderModal';
import { KNOWN_PROVIDERS } from './ProviderIcons';
import type { api as ApiClient } from '../../api/client';
import type { Provider, EgressPool } from '../../types';

// B-488: modal buat provider menerima gerbang galat sumbernya —
// saat daftar penyedia/pool gagal dimuat, modal tidak boleh
// bekerja atas daftar kosong-palsu (validasi nama ganda dan
// pencocokan pool belum terukur): banner tampil dan simpan mati.

vi.mock('focus-trap-react', async () => {
  const { Passthrough } = await import('../../test/mock-bersama');
  return { default: Passthrough };
});

// Modal memanggil useToast sendiri (di luar prop toast).
// confirmModal dapat dikendalikan per uji (B-1917: setuju vs tolak
// ganti preset); bawaan setuju seperti mock bersama sebelumnya.
const mockConfirm = vi.fn(async () => true);
vi.mock('../../context/ToastContext', async () => {
  const { buatUseToastMock } = await import('../../test/mock-bersama');
  return { useToast: buatUseToastMock(() => ({ confirmModal: mockConfirm })) };
});

const toastStub = {
  success: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};

function renderModal(tambahan: Partial<React.ComponentProps<typeof CreateProviderModal>> = {}) {
  return render(
    <CreateProviderModal
      isOpen={true}
      onClose={vi.fn()}
      selectedPreset={null}
      providers={[]}
      egressPools={[]}
      loadData={vi.fn(async () => undefined)}
      handleOpenDrawer={vi.fn()}
      toast={toastStub}
      api={{} as unknown as typeof ApiClient}
      {...tambahan}
    />
  );
}

describe('CreateProviderModal — gerbang galat sumber (B-488)', () => {
  it('daftar penyedia gagal → banner belum-terukur tampil dan simpan nonaktif', () => {
    renderModal({ isProvidersError: true });
    expect(screen.getByText(/pemeriksaan nama ganda dan pilihan pool di bawah belum terukur/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeDisabled();
  });

  it('daftar pool gagal → simpan nonaktif juga', () => {
    renderModal({ isPoolsError: true });
    expect(screen.getByText(/daftar pool egress/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeDisabled();
  });

  it('kedua sumber sehat → tidak ada banner dan simpan aktif', () => {
    renderModal();
    expect(screen.queryByText(/belum terukur, bukan daftar kosong/)).toBeNull();
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).not.toBeDisabled();
  });
});

// B-827: label "Jalur Keluar" wajib terasosiasi ke Select-nya —
// getByLabelText hanya menemukan kontrol bila pasangan htmlFor/id
// benar (sebelumnya label tanpa htmlFor dan Select tanpa id).
describe('CreateProviderModal — asosiasi label Jalur Keluar (B-827)', () => {
  it('label Jalur Keluar terhubung ke tombol Select provider-egress', () => {
    renderModal();
    const kontrol = screen.getByLabelText(/Jalur Keluar \(Proksi Egress\) Opsional/);
    expect(kontrol.id).toBe('provider-egress');
  });
});

// B-825: pada lebar kecil grid chip preset 4 kolom memotong label
// "Google Gemini" dan "Google Antigravity" menjadi "Google ..." yang
// sama persis (terbukti di peramban perangkat) — grid 3 kolom di bawah
// sm. Lanjutan Putaran Bersih UI/UX #1 (B-825 dibuka kembali + B-833):
// render desktop 1920px membuktikan 7 kolom di sm+ tetap memotong
// label yang sama ("Google …" ×2, "Ollama …") dan kartu pemilih
// memotong "Kustom Manual" menjadi "Custom Man..." — kini sm+ 4
// kolom dan SEMUA label preset (chip + kartu pemilih + kartu kustom)
// membungkus line-clamp-2, bukan truncate.
describe('CreateProviderModal — grid chip preset (B-825)', () => {
  it('grid chip memakai 3 kolom di layar kecil dan 4 di sm+ (bukan 7)', () => {
    renderModal();
    const chipGemini = screen.getByRole('button', { name: 'Pilih preset Google Gemini' });
    const chipAntigravity = screen.getByRole('button', { name: 'Pilih preset Google Antigravity' });
    const grid = chipGemini.parentElement;
    expect(grid).not.toBeNull();
    expect(chipAntigravity.parentElement).toBe(grid);
    expect(grid!.classList.contains('grid-cols-3')).toBe(true);
    expect(grid!.classList.contains('sm:grid-cols-4')).toBe(true);
    expect(grid!.classList.contains('sm:grid-cols-7')).toBe(false);
  });

  it('label chip preset membungkus dua baris (line-clamp-2), bukan truncate', () => {
    renderModal();
    for (const nama of ['Google Gemini', 'Google Antigravity']) {
      const chip = screen.getByRole('button', { name: `Pilih preset ${nama}` });
      const label = Array.from(chip.querySelectorAll('span')).find(
        (s) => s.textContent === nama,
      );
      expect(label).toBeDefined();
      expect(label!.classList.contains('line-clamp-2')).toBe(true);
      expect(label!.classList.contains('truncate')).toBe(false);
    }
  });

  it('B-833: label kartu pemilih penuh + kartu Kustom Manual membungkus, bukan truncate', () => {
    renderModal();
    // Panel pemilih bisa mulai terbuka (selectedPreset null) atau
    // tertutup — buka hanya bila kartu kustom belum tampil.
    let kartuKustom = screen.queryByRole('button', { name: 'Pilih Penyedia Kustom Manual' });
    if (!kartuKustom) {
      fireEvent.click(screen.getByRole('button', { name: 'Lihat semua preset' }));
      kartuKustom = screen.getByRole('button', { name: 'Pilih Penyedia Kustom Manual' });
    }
    const labelKustom = Array.from(kartuKustom.querySelectorAll('span')).find(
      (s) => s.textContent === 'Kustom Manual',
    );
    expect(labelKustom).toBeDefined();
    expect(labelKustom!.classList.contains('line-clamp-2')).toBe(true);
    expect(labelKustom!.classList.contains('truncate')).toBe(false);
    // Seluruh label di panel pemilih tidak ada yang truncate lagi.
    const panel = kartuKustom.parentElement!;
    for (const span of Array.from(panel.querySelectorAll('span'))) {
      expect(span.classList.contains('truncate')).toBe(false);
    }
  });
});

describe('CreateProviderModal — disclosure preset & lanjutan (B-859)', () => {
  it('pemicu pemilih preset membawa aria-expanded yang mengikuti state', () => {
    renderModal();
    // Panel pemilih dapat mulai terbuka atau tertutup bergantung
    // state awal; yang dikunci adalah atributnya hidup dan terikat.
    const pemicu = screen.getByRole('button', {
      name: /Lihat semua preset|Sembunyikan preset/,
    });
    const awal = pemicu.getAttribute('aria-expanded');
    expect(awal === 'true' || awal === 'false').toBe(true);
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', awal === 'true' ? 'false' : 'true');
  });

  it('pemicu Pengaturan Lanjutan membawa aria-expanded yang mengikuti state', () => {
    renderModal({ selectedPreset: KNOWN_PROVIDERS[0] });
    const pemicu = screen.getByRole('button', {
      name: /Tampilkan Pengaturan Lanjutan|Sembunyikan Pengaturan Lanjutan/,
    });
    expect(pemicu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(pemicu);
    expect(pemicu).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('CreateProviderModal — penanda wajib label preset (B-916)', () => {
  it('label Nama Label di Route-X berasterisk menyamai URL Dasar seformulirnya', () => {
    renderModal({ selectedPreset: KNOWN_PROVIDERS[0] });
    expect(screen.getByText('Nama Label di Route-X *')).toBeInTheDocument();
  });
});

// B-945 (Putaran Bersih UI/UX #16): pesan validasi per-field
// validasiProviderBaru + token pool wajib tampil sebagai galat inline
// terasosiasi ke field-nya (pola B-812/B-926) — bukan toast saja.
// Pesan persis pesan toast lama.
describe('CreateProviderModal — galat inline per field (B-945)', () => {
  it('nama teknis kosong → galat terhubung ke provider-unique-id', async () => {
    renderModal();
    const nama = screen.getByLabelText(/ID Unik/);
    // Modal tanpa preset mengisi awal 'custom-provider' — kosongkan
    // dulu agar validasi nama yang terpicu.
    fireEvent.change(nama, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    const galat = await screen.findByText('Nama teknis provider wajib diisi.');
    expect(galat.id).toBe('provider-unique-id-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(nama).toHaveAttribute('aria-invalid', 'true');
    expect(nama.getAttribute('aria-describedby')).toContain('provider-unique-id-galat');
  });

  it('base URL bukan URL → galat terhubung ke provider-base-url', async () => {
    renderModal();
    fireEvent.change(screen.getByLabelText(/ID Unik/), { target: { value: 'provider-uji' } });
    fireEvent.change(screen.getByLabelText(/Nama Tampilan/), { target: { value: 'Provider Uji' } });
    const baseUrl = screen.getByLabelText(/URL Dasar/);
    fireEvent.change(baseUrl, { target: { value: 'bukan url' } });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    const galat = await screen.findByText(/bukan URL yang valid/);
    expect(galat.id).toBe('provider-base-url-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(baseUrl).toHaveAttribute('aria-invalid', 'true');
    expect(baseUrl.getAttribute('aria-describedby')).toContain('provider-base-url-galat');
  });

  it('mode pool: token kosong → galat terhubung ke quick-api-key', async () => {
    const existing = {
      id: 'prov-openai',
      name: 'openai',
      display_name: 'OpenAI',
      kind: 'openai',
      base_url: 'https://api.openai.com/v1',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as import('../../types').Provider;
    renderModal({ selectedPreset: KNOWN_PROVIDERS[0], providers: [existing] });
    const token = await screen.findByLabelText(/Kunci Rahasia API/);
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    const galat = await screen.findByText('Token, URL redirect, atau API Key wajib diisi');
    expect(galat.id).toBe('quick-api-key-galat');
    expect(galat).toHaveAttribute('role', 'alert');
    expect(token).toHaveAttribute('aria-invalid', 'true');
    expect(token.getAttribute('aria-describedby')).toContain('quick-api-key-galat');
  });
});

// B-1001 (Putaran Bersih UI/UX #17, Lane 5 K-01): hasil uji socket
// tiba asinkron dan handleTestSocket TIDAK memakai toast — wadah
// hasilnya wajib live region sopan (role="status" +
// aria-live="polite", pola B-968) agar terumumkan ke AT.
describe('CreateProviderModal — live region hasil uji socket (B-1001)', () => {
  const presetOllama = KNOWN_PROVIDERS.find((p) => p.id === 'ollama');

  it('hasil uji socket sukses berada di role=status aria-live=polite', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    try {
      renderModal({ selectedPreset: presetOllama ?? null });
      fireEvent.click(screen.getByRole('button', { name: 'Uji respons socket server lokal' }));
      const hasil = await screen.findByText(/Tersambung \(\d+ ms\)/);
      expect(hasil).toHaveAttribute('role', 'status');
      expect(hasil).toHaveAttribute('aria-live', 'polite');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hasil uji socket gagal juga berada di live region yang sama', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    try {
      renderModal({ selectedPreset: presetOllama ?? null });
      fireEvent.click(screen.getByRole('button', { name: 'Uji respons socket server lokal' }));
      const hasil = await screen.findByText('Gagal tersambung ke socket');
      expect(hasil).toHaveAttribute('role', 'status');
      expect(hasil).toHaveAttribute('aria-live', 'polite');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// FE-03/FE-04 (temuan Neon ronde 2 PR #53, dikunci ronde 3):
// penentu jalur saat submit HANYA tab yang sedang aktif.
describe('CreateProviderModal — penentu jalur submit mengikuti tab aktif (FE-03/FE-04)', () => {
  const apiTiruan = () => ({
    providers: {
      create: vi.fn(async () => ({ id: 'prov-baru', name: 'antigravity-deepmind', kind: 'google', base_url: 'https://daily-cloudcode-pa.googleapis.com' })),
      oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
      syncModels: vi.fn(async () => ({ count: 0 })),
    },
    credentials: {
      create: vi.fn(async () => ({})),
    },
  });

  const PROV_AGY: Provider = {
    id: 'prov-agy', name: 'antigravity', display_name: 'Google Antigravity', kind: 'google',
    base_url: 'https://daily-cloudcode-pa.googleapis.com', enabled: true, priority: 95,
    weight: 100, timeout_ms: 30000, max_retries: 3, consecutive_failures: 0,
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  };

  it('FE-03: add_to_pool Antigravity di tab Kunci API memanggil credentials.create, bukan oauthExchange', async () => {
    const api = apiTiruan();
    renderModal({
      providers: [PROV_AGY],
      api: api as unknown as typeof ApiClient,
      egressPools: [],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Antigravity' }));
    // Tab bawaan OAuth (authLoginType oauth_fallback) → pindah ke
    // tab Kunci API & Token, lalu isi kunci.
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API & Token/ }));
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), { target: { value: 'sk-uji-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tambahkan ke Pool' }));
    await waitFor(() => {
      expect(api.credentials.create).toHaveBeenCalledWith(
        'prov-agy',
        expect.objectContaining({ api_key: 'sk-uji-123' }),
      );
    });
    expect(api.providers.oauthExchange).not.toHaveBeenCalled();
  });

  it('FE-04: create_new OAuth meneruskan egress_pool_id ke oauthExchange', async () => {
    const api = apiTiruan();
    const POOL: EgressPool = {
      id: 'pool-1', name: 'Pool SG', description: '', kind: 'socks5',
      enabled: true, weight: 100, region: 'sg', created_at: '2026-01-01T00:00:00Z',
    };
    renderModal({
      providers: [],
      api: api as unknown as typeof ApiClient,
      egressPools: [POOL],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Antigravity' }));
    // Tab bawaan sudah OAuth; isi URL redirect/kode lalu pilih pool.
    fireEvent.change(screen.getByLabelText(/Salin URL Redirect \/ Kode Otorisasi/), {
      target: { value: 'http://localhost:4567/?code=4/0A-uji' },
    });
    fireEvent.click(screen.getByLabelText(/Jalur Keluar \(Proksi Egress\) Opsional/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool SG \(SOCKS5\)/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Daftarkan Penyedia' }));
    await waitFor(() => {
      expect(api.providers.oauthExchange).toHaveBeenCalledWith(
        'prov-baru',
        expect.objectContaining({ egress_pool_id: 'pool-1' }),
      );
    });
  });
});

// B-1862 (keluarga B-1781): tombol mata "Tampilkan kunci API" kunci
// cepat provider disamakan ke pola keluarga B-1833 — 44px di ponsel,
// kembali h-7 w-7 di desktop (sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7).
// jsdom tidak menghitung gaya Tailwind, jadi bukti berupa kelas yang
// dirender (preseden B-1704, B-819, B-1833).
describe('CreateProviderModal — tombol mata kunci 44px di ponsel (B-1862)', () => {
  const existing = {
    id: 'prov-openai',
    name: 'openai',
    display_name: 'OpenAI',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as import('../../types').Provider;

  it('tombol "Tampilkan kunci API" punya lantai 44px di ponsel, 28px di desktop', async () => {
    renderModal({ selectedPreset: KNOWN_PROVIDERS[0], providers: [existing] });
    await screen.findByLabelText(/Kunci Rahasia API/);
    const tombol = screen.getByRole('button', { name: 'Tampilkan kunci API' });
    const kelas = tombol.className.split(/\s+/);
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('min-w-[44px]');
    expect(kelas).toContain('sm:min-h-0');
    expect(kelas).toContain('sm:min-w-0');
    expect(kelas).toContain('sm:h-7');
    expect(kelas).toContain('sm:w-7');
    // Tidak ada lagi ukuran 36px tanpa prefiks (keadaan lama).
    expect(kelas).not.toContain('min-h-[36px]');
    expect(kelas).not.toContain('min-w-[36px]');
    // Rata tengah vertikal dipertahankan.
    expect(kelas).toContain('top-1/2');
    expect(kelas).toContain('-translate-y-1/2');
  });

  it('input kunci cepat ber-padding kanan pr-14 ponsel / pr-10 desktop agar teks tak masuk bawah tombol mata', async () => {
    renderModal({ selectedPreset: KNOWN_PROVIDERS[0], providers: [existing] });
    const input = await screen.findByLabelText(/Kunci Rahasia API/);
    const kelas = (input as HTMLInputElement).className.split(/\s+/);
    // Ponsel: tombol 44px + right-3 (12px) = 56px → pr-14.
    // Desktop: tombol 28px + right-3 = 40px → pr-10. Sebelumnya
    // pr-10 semua lebar — ikon 16px ponsel menutupi 2px tepi teks.
    expect(kelas).toContain('pr-14');
    expect(kelas).toContain('sm:pr-10');
    expect(kelas).not.toContain('pr-10');
    expect(kelas).toContain('min-h-[44px]');
    expect(kelas).toContain('sm:min-h-[38px]');
  });
});

// Temuan Blacksmith ronde 2 PR #167: sinkronisasi otomatis
// sesudah simpan mengembalikan HTTP 200 walau sebagian model
// gagal disimpan — kegagalan parsial wajib tampil sebagai
// peringatan di KEDUA jalur (pool + penyedia baru), akun tetap
// sukses.
describe('CreateProviderModal — sinkron parsial sesudah simpan (Blacksmith PR #167)', () => {
  afterEach(() => {
    act(() => aturBahasaAktif('id'));
  });
  const hasilParsial = { count: 1, failed_count: 2, stale_models: [] as string[] };
  const toastBaru = () => ({
    success: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  });

  it('jalur pool: {count:1, failed_count:2} → sukses akun + warn hasil sinkron', async () => {
    const existing = {
      id: 'prov-openai',
      name: 'openai',
      display_name: 'OpenAI',
      kind: 'openai',
      base_url: 'https://api.openai.com/v1',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Provider;
    const toast = toastBaru();
    const handleOpenDrawer = vi.fn();
    const api = {
      providers: {
        oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
        syncModels: vi.fn(async () => hasilParsial),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [existing],
      toast,
      handleOpenDrawer,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => {
      expect(toast.warn).toHaveBeenCalledWith(
        expect.stringContaining('2 model gagal disimpan'),
      );
    });
    // Akun tetap sukses: toast sukses kredensial + drawer dibuka.
    expect(toast.success).toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(handleOpenDrawer).toHaveBeenCalledWith(existing, 'credentials');
  });

  it('jalur penyedia baru: {count:1, failed_count:2} → warn dibuat-namun, bukan sukses polos', async () => {
    const toast = toastBaru();
    const handleOpenDrawer = vi.fn();
    const api = {
      providers: {
        create: vi.fn(async () => ({ id: 'prov-baru', name: 'openai', display_name: 'OpenAI' })),
        oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
        syncModels: vi.fn(async () => hasilParsial),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [],
      toast,
      handleOpenDrawer,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => {
      expect(toast.warn).toHaveBeenCalledWith(
        expect.stringContaining('2 model gagal disimpan'),
      );
    });
    expect(toast.warn.mock.calls[0][0]).toContain('dibuat, namun');
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    // Penyedia tetap jadi: drawer dibuka ke kredensialnya.
    expect(handleOpenDrawer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'prov-baru' }),
      'credentials',
    );
  });

  // Temuan Blacksmith ronde 3 PR #167: authNote/authWarning/
  // syncWarning dulu diterjemahkan SEBELUM await loadData(),
  // sedangkan bungkus toast sesudahnya — ganti bahasa selama
  // loadData menghasilkan toast campur bahasa. Kini ketiganya
  // thunk yang diterjemahkan saat toast tampil.
  it('ganti bahasa ke EN di dalam loadData → toast.warn Inggris utuh, tanpa sisa Indonesia', async () => {
    aturBahasaAktif('id');
    const toast = toastBaru();
    const handleOpenDrawer = vi.fn();
    const api = {
      providers: {
        create: vi.fn(async () => ({ id: 'prov-baru', name: 'openai', display_name: 'OpenAI' })),
        oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
        syncModels: vi.fn(async () => hasilParsial),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [],
      toast,
      handleOpenDrawer,
      loadData: vi.fn(async () => {
        aturBahasaAktif('en');
      }),
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-123' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    });
    expect(toast.warn).toHaveBeenCalledWith(
      expect.stringContaining('2 models failed to save'),
    );
    expect(toast.warn.mock.calls[0][0]).toContain('was created');
    expect(toast.warn.mock.calls[0][0]).not.toContain('gagal disimpan');
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

// B-1917/B-1918/B-1919 (sapuan backlog): kredensial tidak terbawa
// ganti preset, tutup dicegah selama simpan berjalan, dan centang
// sinkronisasi kembali ke bawaan tiap modal baru dibuka.
describe('CreateProviderModal — sapuan B-1917/B-1918/B-1919', () => {
  afterEach(() => {
    mockConfirm.mockReset();
    mockConfirm.mockResolvedValue(true);
  });

  it('B-1917 setuju ganti preset → kunci, fallback, token terekstrak, hint, mata, dan galat token kosong', async () => {
    const existing = {
      id: 'prov-antigravity',
      name: 'antigravity-deepmind',
      display_name: 'Google Antigravity',
      kind: 'google',
      base_url: 'https://daily-cloudcode-pa.googleapis.com',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Provider;
    renderModal({
      selectedPreset: KNOWN_PROVIDERS.find((p) => p.id === 'antigravity')!,
      providers: [existing],
    });
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API & Token/ }));
    // Galat token dulu: simpan pool tanpa token.
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    expect(await screen.findByText(/Token, URL redirect, atau API Key wajib diisi/)).toBeInTheDocument();
    // Isi seluruh state kredensial + tampilkan kunci.
    const kunci = screen.getByLabelText(/Kunci Rahasia API/);
    fireEvent.change(kunci, { target: { value: 'sk-rahasia-preset-lama' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan kunci API' }));
    expect(kunci).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('tab', { name: /Google OAuth/ }));
    fireEvent.change(screen.getByLabelText(/Salin URL Redirect/), {
      target: { value: 'code=TOKENRAHASIA123456' },
    });
    expect(screen.getByText(/Kode Otorisasi Terdeteksi \(code=TOKENRAH\.\.\.\):/)).toBeInTheDocument();
    // Setuju ganti preset (confirmModal bawaan true).
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Gemini' }));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    // Preset benar-benar berganti, bukan hanya konfirmasi terpanggil.
    expect(
      await screen.findByRole('button', { name: 'Pilih preset Google Gemini', pressed: true }),
    ).toBeInTheDocument();
    // Tab API key: kunci kosong, mata tertutup, galat hilang.
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API & Token/ }));
    const kunciBaru = screen.getByLabelText(/Kunci Rahasia API/);
    await waitFor(() => expect(kunciBaru).toHaveValue(''));
    expect(kunciBaru).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Tampilkan kunci API' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(/Token, URL redirect, atau API Key wajib diisi/)).toBeNull();
    // Tab OAuth: fallback + token terekstrak + hint kosong.
    fireEvent.click(screen.getByRole('tab', { name: /Google OAuth/ }));
    expect(screen.getByLabelText(/Salin URL Redirect/)).toHaveValue('');
    expect(screen.queryByText(/Kode Otorisasi Terdeteksi/)).toBeNull();
    expect(screen.queryByText(/TOKENRAHASIA/)).toBeNull();
  });

  it('B-1917 tolak ganti preset → kredensial dipertahankan utuh', async () => {
    mockConfirm.mockResolvedValueOnce(false);
    renderModal({
      selectedPreset: KNOWN_PROVIDERS.find((p) => p.id === 'antigravity')!,
    });
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API & Token/ }));
    const kunci = screen.getByLabelText(/Kunci Rahasia API/);
    fireEvent.change(kunci, { target: { value: 'sk-tetap-di-sini' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan kunci API' }));
    // Isi juga tab OAuth: nilai fallback + petunjuk ekstraksi.
    fireEvent.click(screen.getByRole('tab', { name: /Google OAuth/ }));
    fireEvent.change(screen.getByLabelText(/Salin URL Redirect/), {
      target: { value: 'code=TOKENRAHASIA123456' },
    });
    expect(screen.getByText(/Kode Otorisasi Terdeteksi \(code=TOKENRAH\.\.\.\):/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Gemini' }));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    // Preset tidak berganti: kustom manual tetap yang terpilih.
    expect(
      screen.getByRole('button', { name: 'Pilih preset Google Antigravity', pressed: true }),
    ).toBeInTheDocument();
    // Tab OAuth: nilai + petunjuk ekstraksi tetap ada.
    expect(screen.getByLabelText(/Salin URL Redirect/)).toHaveValue('code=TOKENRAHASIA123456');
    expect(screen.getByText(/Kode Otorisasi Terdeteksi \(code=TOKENRAH\.\.\.\):/)).toBeInTheDocument();
    // Tab API key: kunci + mata tetap seperti sebelum penolakan.
    fireEvent.click(screen.getByRole('tab', { name: /Kunci API & Token/ }));
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue('sk-tetap-di-sini');
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Sembunyikan kunci API' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('B-1918 simpan berjalan (promise tertahan) → Batal nonaktif dan Batal/X/latar tidak menutup', async () => {
    const onClose = vi.fn();
    let selesaikan!: (v: { id: string; name: string; display_name: string }) => void;
    const janjiBuat = new Promise<{ id: string; name: string; display_name: string }>((resolve) => {
      selesaikan = resolve;
    });
    const api = {
      providers: {
        create: vi.fn(() => janjiBuat),
        syncModels: vi.fn(async () => ({ count: 0 })),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [],
      onClose,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-1918' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    const batal = screen.getByRole('button', { name: 'Batal' });
    await waitFor(() => expect(batal).toBeDisabled());
    fireEvent.click(batal);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup modal' }));
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    // Penjaga perubahan kotor tidak boleh terpanggil sama sekali:
    // tutup dicegah di depan, bukan ditunda lewat konfirmasi.
    expect(mockConfirm).not.toHaveBeenCalled();
    // Simpan selesai → penutupan normal dari jalur simpan tetap jalan.
    await act(async () => {
      selesaikan({ id: 'prov-baru', name: 'openai', display_name: 'OpenAI' });
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('B-1919 modal dibuka lagi → centang sinkronisasi kembali true', async () => {
    const props = {
      onClose: vi.fn(),
      selectedPreset: null,
      providers: [],
      egressPools: [],
      loadData: vi.fn(async () => undefined),
      handleOpenDrawer: vi.fn(),
      toast: toastStub,
      api: {} as unknown as typeof ApiClient,
    };
    const { rerender } = render(<CreateProviderModal isOpen={true} {...props} />);
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-1919' },
    });
    const centang = screen.getByLabelText(/Tarik model upstream otomatis/);
    expect(centang).toBeChecked();
    fireEvent.click(centang);
    expect(centang).not.toBeChecked();
    // Tutup lalu buka lagi: sesi baru tidak mewarisi pilihan mati.
    rerender(<CreateProviderModal isOpen={false} {...props} />);
    rerender(<CreateProviderModal isOpen={true} {...props} />);
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-1919-lagi' },
    });
    expect(screen.getByLabelText(/Tarik model upstream otomatis/)).toBeChecked();
  });
});

// B-1920: targetProviderOverride (Tambah Kunci dari kartu penyedia)
// hanya sah untuk preset awal. Berpindah preset harus mencocokkan
// ulang penyedia terdaftar preset baru — override lama tidak boleh
// mengalahkan pencocokan itu dan menyimpan kunci ke penyedia salah.
describe('CreateProviderModal — override target hanya untuk preset awal (B-1920)', () => {
  const provOpenAI = {
    id: 'prov-openai',
    name: 'openai-main',
    display_name: 'OpenAI',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;
  const provGemini = {
    id: 'prov-gemini',
    name: 'google-gemini',
    display_name: 'Google Gemini',
    kind: 'google',
    base_url: 'https://generativelanguage.googleapis.com',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;
  const provOpenAICadangan = {
    ...provOpenAI,
    id: 'prov-openai-2',
    name: 'openai-cadangan',
    display_name: 'OpenAI Cadangan',
  } as unknown as Provider;

  function apiUji() {
    return {
      providers: { syncModels: vi.fn(async () => ({ count: 1 })) },
      credentials: { create: vi.fn(async () => ({})) },
    };
  }

  it('berpindah OpenAI → Gemini: credentials.create hanya ID Gemini', async () => {
    const api = apiUji();
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [provOpenAI, provGemini],
      targetProviderOverride: provOpenAI,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Gemini' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih preset Google Gemini', pressed: true }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-gemini-b1920' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-gemini',
      expect.objectContaining({ api_key: 'sk-kunci-gemini-b1920' }),
    );
    expect(api.credentials.create).not.toHaveBeenCalledWith(
      'prov-openai',
      expect.anything(),
    );
  });

  it('tidak berpindah preset: credentials.create tetap ID override', async () => {
    const api = apiUji();
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [provOpenAI, provOpenAICadangan, provGemini],
      targetProviderOverride: provOpenAICadangan,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-openai-b1920' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-openai-2',
      expect.objectContaining({ api_key: 'sk-kunci-openai-b1920' }),
    );
  });

  it('kembali ke preset awal: override berlaku lagi', async () => {
    const api = apiUji();
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [provOpenAI, provOpenAICadangan, provGemini],
      targetProviderOverride: provOpenAICadangan,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Gemini' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih preset Google Gemini', pressed: true }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset OpenAI' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih preset OpenAI', pressed: true }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-openai-b1920' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-openai-2',
      expect.objectContaining({ api_key: 'sk-kunci-openai-b1920' }),
    );
  });
});

// B-1921: Tambah Kunci penyedia kustom (openai_compatible, base
// URL tak dikenal preset mana pun) membuka modal dengan
// initialPreset null + targetProviderOverride penyedia itu.
// Cabang preset-null setupPreset dulu mengabaikan override dan
// membuka formulir pendaftaran baru — kunci tersimpan sebagai
// penyedia baru, bukan ke pool penyedia kustom yang dimaksud.
describe('CreateProviderModal — override target penyedia kustom (B-1921)', () => {
  afterEach(() => {
    mockConfirm.mockReset();
    mockConfirm.mockResolvedValue(true);
  });

  const provKustom = {
    id: 'prov-kustom',
    name: 'kustom-uji',
    display_name: 'Kustom Uji',
    kind: 'openai_compatible',
    base_url: 'https://api.tidak-dikenal.example/v1',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;

  function apiUji() {
    return {
      providers: {
        create: vi.fn(async () => ({ id: 'prov-baru', name: 'custom-provider', display_name: 'Penyedia Kustom' })),
        syncModels: vi.fn(async () => ({ count: 0 })),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
  }

  it('preset null + override kustom: mode add_to_pool, credentials.create ID kustom, providers.create tidak terpanggil', async () => {
    const api = apiUji();
    renderModal({
      selectedPreset: null,
      providers: [provKustom],
      targetProviderOverride: provKustom,
      api: api as unknown as typeof ApiClient,
    });
    // Mode pool sejak buka: tombol simpan Tambahkan ke Pool,
    // bukan Daftarkan Penyedia.
    expect(screen.getByRole('button', { name: /Tambahkan ke Pool/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Daftarkan Penyedia/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-kustom-b1921' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-kustom',
      expect.objectContaining({ api_key: 'sk-kunci-kustom-b1921' }),
    );
    expect(api.providers.create).not.toHaveBeenCalled();
  });

  it('preset null tanpa override: tetap create_new, providers.create terpanggil', async () => {
    const api = apiUji();
    renderModal({
      selectedPreset: null,
      providers: [provKustom],
      api: api as unknown as typeof ApiClient,
    });
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tambahkan ke Pool/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-baru-b1921' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.providers.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-baru',
      expect.objectContaining({ api_key: 'sk-kunci-baru-b1921' }),
    );
    expect(api.credentials.create).not.toHaveBeenCalledWith(
      'prov-kustom',
      expect.anything(),
    );
  });

  it('override preset awal non-null lalu pindah ke Kustom Manual: tetap create_new (prinsip B-1920)', async () => {
    const provOpenAI = {
      id: 'prov-openai',
      name: 'openai-main',
      display_name: 'OpenAI',
      kind: 'openai',
      base_url: 'https://api.openai.com/v1',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Provider;
    const api = apiUji();
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [provOpenAI],
      targetProviderOverride: provOpenAI,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lihat semua preset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pilih Penyedia Kustom Manual' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih Penyedia Kustom Manual', pressed: true }),
    ).toBeInTheDocument();
    // Kustom Manual dari preset awal OpenAI adalah pendaftaran
    // baru — override OpenAI tidak boleh mengunci mode pool.
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-manual-b1921' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.providers.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).not.toHaveBeenCalledWith(
      'prov-openai',
      expect.anything(),
    );
  });

  it('potret cabang override diisi dari form saat ini: buka lagi lalu ganti preset tanpa konfirmasi palsu', async () => {
    const api = apiUji();
    const props = {
      onClose: vi.fn(),
      selectedPreset: null,
      providers: [provKustom],
      egressPools: [],
      loadData: vi.fn(async () => undefined),
      handleOpenDrawer: vi.fn(),
      toast: toastStub,
      api: api as unknown as typeof ApiClient,
    };
    const { rerender } = render(<CreateProviderModal isOpen={true} {...props} />);
    // Sesi pertama: draf create_new menyimpang dari potret awal,
    // lalu modal ditutup (draf dibuang).
    fireEvent.change(screen.getByLabelText(/ID Unik/), {
      target: { value: 'draf-lama-b1921' },
    });
    rerender(<CreateProviderModal isOpen={false} {...props} />);
    // Sesi kedua: Tambah Kunci penyedia kustom (override, preset
    // null). Tanpa isian apa pun, ganti preset tidak boleh
    // meminta konfirmasi atas draf sesi sebelumnya.
    rerender(
      <CreateProviderModal isOpen={true} {...props} targetProviderOverride={provKustom} />,
    );
    expect(screen.getByRole('button', { name: /Tambahkan ke Pool/ })).toBeInTheDocument();
    mockConfirm.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Gemini' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih preset Google Gemini', pressed: true }),
    ).toBeInTheDocument();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  // B-1921 ronde review: pergi ke preset lain lalu kembali ke
  // Kustom Manual menghidupkan override preset-null awal lagi.
  it('preset null + override → Gemini (Daftarkan) → Kustom Manual (Tambahkan ke Pool lagi)', async () => {
    const api = apiUji();
    renderModal({
      selectedPreset: null,
      providers: [provKustom],
      targetProviderOverride: provKustom,
      api: api as unknown as typeof ApiClient,
    });
    expect(screen.getByRole('button', { name: /Tambahkan ke Pool/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pilih preset Google Gemini' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih preset Google Gemini', pressed: true }),
    ).toBeInTheDocument();
    // Gemini tak cocok penyedia mana pun: pendaftaran baru,
    // override kustom tidak mengunci mode pool.
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tambahkan ke Pool/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pilih Penyedia Kustom Manual' }));
    expect(
      await screen.findByRole('button', { name: 'Pilih Penyedia Kustom Manual', pressed: true }),
    ).toBeInTheDocument();
    // Kembali ke preset null awal: override hidup lagi.
    expect(screen.getByRole('button', { name: /Tambahkan ke Pool/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Daftarkan Penyedia/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-kunci-kustom-b1921' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-kustom',
      expect.objectContaining({ api_key: 'sk-kunci-kustom-b1921' }),
    );
    expect(api.providers.create).not.toHaveBeenCalled();
  });

  // B-1921 ronde review (regresi switchToCreateNew preset null):
  // draf sesi lama tidak boleh muncul lagi saat operator memilih
  // membuat entitas terpisah dari mode pool penyedia kustom.
  it('draf lama → tutup → buka override kustom → buat entitas terpisah: form kustom segar', () => {
    const api = apiUji();
    const props = {
      onClose: vi.fn(),
      selectedPreset: null,
      providers: [provKustom],
      egressPools: [],
      loadData: vi.fn(async () => undefined),
      handleOpenDrawer: vi.fn(),
      toast: toastStub,
      api: api as unknown as typeof ApiClient,
    };
    const { rerender } = render(<CreateProviderModal isOpen={true} {...props} />);
    fireEvent.change(screen.getByLabelText(/ID Unik/), {
      target: { value: 'draf-lama-b1921' },
    });
    rerender(<CreateProviderModal isOpen={false} {...props} />);
    rerender(
      <CreateProviderModal isOpen={true} {...props} targetProviderOverride={provKustom} />,
    );
    expect(screen.getByRole('button', { name: /Tambahkan ke Pool/ })).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Buat entitas penyedia baru terpisah' }),
    );
    expect(screen.getByRole('button', { name: /Daftarkan Penyedia/ })).toBeInTheDocument();
    expect((screen.getByLabelText(/ID Unik/) as HTMLInputElement).value).toBe(
      'custom-provider',
    );
    expect((screen.getByLabelText(/URL Dasar/) as HTMLInputElement).value).toBe(
      'https://api.openai-proxy.local/v1',
    );
    expect((screen.getByLabelText(/Nama Akun/) as HTMLInputElement).value).toBe(
      'Kunci Utama',
    );
  });
});

// Review Blacksmith PR h-black01#1 ronde 5 temuan 4+7:
// penyelesaian simpan wisaya lama tidak menutup wisaya
// baru/membuka drawer terhapus; sinkron otomatis wisaya
// lewat registry sinkron yang sama dengan manual.
describe('CreateProviderModal — generasi wisaya + sinkron terjaga (ronde 5)', () => {
  const provA = {
    id: 'prov-a-r5',
    name: 'openai-main',
    display_name: 'OpenAI',
    kind: 'openai',
    base_url: 'https://api.openai.com/v1',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;
  const provB = {
    id: 'prov-b-r5',
    name: 'google-gemini',
    display_name: 'Google Gemini',
    kind: 'google',
    base_url: 'https://generativelanguage.googleapis.com',
    enabled: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as unknown as Provider;

  beforeEach(() => {
    toastStub.success.mockClear();
    toastStub.error.mockClear();
    toastStub.warn.mockClear();
  });

  it.each(['selesai', 'gagal'] as const)(
    'temuan 4: sinkron A tertahan (%s), A dihapus, wisaya B dibuka+diisi — B tetap terbuka, draf utuh, drawer A tidak dibuka',
    async (akhir) => {
      const { umumkanEntitasTerhapus } = await import(
        '../../lib/entitasTerhapus'
      );
      const { identitasSesiKini } = await import(
        '../../lib/identitasSesi'
      );
      let selesaikanSinkron!: (v: { count: number }) => void;
      let gagalkanSinkron!: (e: Error) => void;
      const api = {
        providers: {
          syncModels: vi.fn(
            () =>
              new Promise<{ count: number }>((res, rej) => {
                selesaikanSinkron = res;
                gagalkanSinkron = rej;
              }),
          ),
        },
        credentials: { create: vi.fn(async () => ({})) },
      };
      const onClose = vi.fn();
      const handleOpenDrawer = vi.fn();
      const props = {
        onClose,
        egressPools: [],
        loadData: vi.fn(async () => undefined),
        handleOpenDrawer,
        toast: toastStub,
        api: api as unknown as typeof ApiClient,
      };
      const { rerender } = render(
        <CreateProviderModal
          isOpen={true}
          selectedPreset={KNOWN_PROVIDERS[0]}
          providers={[provA, provB]}
          targetProviderOverride={provA}
          {...props}
        />,
      );
      fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
        target: { value: 'kunci-uji-r5-a' },
      });
      fireEvent.click(
        screen.getByRole('button', { name: /Tambahkan ke Pool/ }),
      );
      await waitFor(() =>
        expect(api.providers.syncModels).toHaveBeenCalledWith('prov-a-r5'),
      );

      // A dihapus selagi sinkron tertahan: wisaya target
      // aktif tertutup, generasi dibatalkan sinkron.
      await act(async () => {
        umumkanEntitasTerhapus(
          'penyedia',
          'prov-a-r5',
          identitasSesiKini(),
        );
      });
      expect(onClose).toHaveBeenCalledTimes(1);
      rerender(
        <CreateProviderModal
          isOpen={false}
          selectedPreset={KNOWN_PROVIDERS[0]}
          providers={[provB]}
          targetProviderOverride={null}
          {...props}
        />,
      );
      // Wisaya B dibuka + draf diisi.
      rerender(
        <CreateProviderModal
          isOpen={true}
          selectedPreset={null}
          providers={[provB]}
          targetProviderOverride={provB}
          {...props}
        />,
      );
      expect(
        await screen.findByRole('button', {
          name: /Tambahkan ke Pool/,
        }),
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
        target: { value: 'kunci-draf-b-r5' },
      });

      await act(async () => {
        if (akhir === 'selesai') selesaikanSinkron({ count: 3 });
        else gagalkanSinkron(new Error('sinkron putus'));
      });
      // B tetap terbuka, draf + indikator utuh, drawer A
      // tidak dibuka, onClose tidak terpanggil lagi.
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(handleOpenDrawer).not.toHaveBeenCalled();
      expect(screen.getByLabelText(/Kunci Rahasia API/)).toHaveValue(
        'kunci-draf-b-r5',
      );
      expect(
        screen.getByRole('button', { name: /Tambahkan ke Pool/ }),
      ).not.toBeDisabled();
    },
  );

  it('temuan 7: sinkron manual tertahan + tambah akun otomatis — maksimal satu discovery, peringatan perlu diulang; B kontrol tetap sinkron', async () => {
    const { sinkronModelTerjaga } = await import(
      '../../lib/pendingOperasiModul'
    );
    const { identitasSesiKini } = await import(
      '../../lib/identitasSesi'
    );
    // Sinkron manual B tertahan (kunci registry sama).
    let selesaikanManual!: (v: { count: number }) => void;
    const manual = sinkronModelTerjaga(
      'prov-b-r5',
      identitasSesiKini(),
      () =>
        new Promise<{ count: number }>((res) => {
          selesaikanManual = res;
        }),
    );
    const api = {
      providers: { syncModels: vi.fn(async () => ({ count: 1 })) },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: null,
      providers: [provB],
      targetProviderOverride: provB,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-uji-r5-b' },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: /Tambahkan ke Pool/ }),
      );
    });
    // Akun ditambah, discovery kedua tidak diterbitkan,
    // peringatan sinkron perlu diulang tampil.
    expect(api.credentials.create).toHaveBeenCalledWith(
      'prov-b-r5',
      expect.anything(),
    );
    expect(api.providers.syncModels).not.toHaveBeenCalled();
    expect(toastStub.warn).toHaveBeenCalledWith(
      expect.stringContaining('ulangi Tarik Model'),
    );
    await act(async () => {
      selesaikanManual({ count: 0 });
      await manual;
    });
  });

  it('temuan 7 urutan terbalik: sinkron otomatis wisaya tertahan — sinkron manual penyedia sama ditolak null, satu discovery', async () => {
    const { sinkronModelTerjaga } = await import(
      '../../lib/pendingOperasiModul'
    );
    const { identitasSesiKini } = await import(
      '../../lib/identitasSesi'
    );
    let selesaikanOtomatis!: (v: { count: number }) => void;
    const api = {
      providers: {
        syncModels: vi.fn(
          () =>
            new Promise<{ count: number }>((res) => {
              selesaikanOtomatis = res;
            }),
        ),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: null,
      providers: [provB],
      targetProviderOverride: provB,
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-uji-r5-c' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Tambahkan ke Pool/ }),
    );
    await waitFor(() =>
      expect(api.providers.syncModels).toHaveBeenCalledTimes(1),
    );
    const manual = await sinkronModelTerjaga(
      'prov-b-r5',
      identitasSesiKini(),
      async () => ({ count: 99 }),
    );
    expect(manual).toBeNull();
    expect(api.providers.syncModels).toHaveBeenCalledTimes(1);
    await act(async () => {
      selesaikanOtomatis({ count: 1 });
    });
  });
});

// Ronde 6 temuan 1: alih mode/preset selama simpan
// dilarang (B-1918) — wisaya tidak terkunci permanen.
describe('CreateProviderModal — alih mode saat simpan (ronde 6)', () => {
  it('credentials.create tertahan: tombol alih mode nonaktif, selesai tidak macet', async () => {
    let selesaikan!: (v: Record<string, never>) => void;
    const api = {
      providers: {
        create: vi.fn(async () => ({ id: 'prov-baru' })),
        oauthExchange: vi.fn(async () => ({ account_email: 'uji@example.com' })),
        syncModels: vi.fn(async () => ({ count: 0 })),
      },
      credentials: {
        create: vi.fn(
          () => new Promise<Record<string, never>>((res) => { selesaikan = res; }),
        ),
      },
    };
    const existing = {
      id: 'prov-openai', name: 'openai', display_name: 'OpenAI', kind: 'openai',
      base_url: 'https://api.openai.com/v1', enabled: true,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Provider;
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      providers: [existing],
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    expect(api.credentials.create).toHaveBeenCalledTimes(1);
    const alih = screen.getByRole('button', {
      name: /Buat entitas penyedia baru terpisah/,
    });
    expect(alih).toBeDisabled();
    fireEvent.click(alih);
    expect(api.providers.create).not.toHaveBeenCalled();

    const { act } = await import('@testing-library/react');
    await act(async () => { selesaikan({}); });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Batal/ })).not.toBeDisabled();
    });
  });
});

// Blacksmith PR h-black01#1 ronde 7 temuan 6+7+9 (wisaya).
describe('CreateProviderModal — dedup submit, draf beku, sukses parsial (ronde 7)', () => {
  beforeEach(() => {
    toastStub.success.mockClear();
    toastStub.error.mockClear();
    toastStub.warn.mockClear();
  });

  const apiWisaya = (create: ReturnType<typeof vi.fn>) => ({
    providers: {
      create,
      syncModels: vi.fn(async () => ({ count: 3 })),
      oauthExchange: vi.fn(async () => ({})),
    },
    credentials: { create: vi.fn(async () => ({})) },
  });

  it('temuan 7+9: draf beku selama POST; target mulai dihapus — sukses parsial, nol POST kredensial/sinkron', async () => {
    const { kunciPendingOperasi, usePendingOperasiModul } =
      await import('../../lib/pendingOperasiModul');
    const { identitasSesiKini } = await import(
      '../../lib/identitasSesi'
    );
    const { renderHook } = await import('@testing-library/react');
    const { result } = renderHook(() => usePendingOperasiModul());
    let selesaikanCreate!: (v: Provider) => void;
    const create = vi.fn(
      () =>
        new Promise<Provider>((res) => {
          selesaikanCreate = res;
        }),
    );
    const api = apiWisaya(create);
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-uji-r7' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Daftarkan Penyedia/ }),
    );
    expect(create).toHaveBeenCalledTimes(1);
    // Temuan 7: kontrol pembentuk payload beku.
    expect(screen.getByLabelText(/Kunci Rahasia API/)).toBeDisabled();
    expect(
      screen.getByRole('checkbox', { name: /Tarik|Sinkron|model/i }),
    ).toBeDisabled();

    // Penyedia baru mulai dihapus selagi POST tertahan.
    const kunciHapus = kunciPendingOperasi(
      'hapusPenyedia',
      identitasSesiKini(),
      'prov-baru-r7',
    );
    act(() => {
      result.current.mulai(kunciHapus);
    });
    try {
      await act(async () => {
        selesaikanCreate({
          id: 'prov-baru-r7',
          name: 'penyedia-baru-r7',
          display_name: 'Penyedia Baru R7',
        } as unknown as Provider);
      });
      expect(api.credentials.create).not.toHaveBeenCalled();
      expect(api.providers.syncModels).not.toHaveBeenCalled();
      expect(toastStub.success).not.toHaveBeenCalled();
      expect(toastStub.warn).toHaveBeenCalledTimes(1);
      const pesan = String(toastStub.warn.mock.calls[0][0]);
      expect(pesan).toContain('kredensial tidak disimpan');
      expect(pesan).toContain('sinkronisasi model dibatalkan');
    } finally {
      act(() => {
        result.current.selesai(kunciHapus);
      });
    }
  });

  it('temuan 6: tutup+buka lagi submit identik tidak menerbitkan POST kedua', async () => {
    const penahan: Array<(v: Provider) => void> = [];
    const create = vi.fn(
      () =>
        new Promise<Provider>((res) => {
          penahan.push(res);
        }),
    );
    const api = apiWisaya(create);
    const props = {
      selectedPreset: KNOWN_PROVIDERS[0],
      api: api as unknown as typeof ApiClient,
    };
    const { rerender } = renderModal(props);
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-uji-r7-dedup' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Daftarkan Penyedia/ }),
    );
    expect(create).toHaveBeenCalledTimes(1);

    rerender(
      <CreateProviderModal
        isOpen={false}
        onClose={vi.fn()}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        {...props}
      />,
    );
    rerender(
      <CreateProviderModal
        isOpen={true}
        onClose={vi.fn()}
        providers={[]}
        egressPools={[]}
        loadData={vi.fn(async () => undefined)}
        handleOpenDrawer={vi.fn()}
        toast={toastStub}
        {...props}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-uji-r7-dedup' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Daftarkan Penyedia/ }),
    );
    expect(create).toHaveBeenCalledTimes(1);
    await act(async () => {
      penahan[0]({
        id: 'prov-dedup-r7',
        name: 'penyedia-dedup-r7',
        display_name: 'Penyedia Dedup R7',
      } as unknown as Provider);
    });
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 2+5+10 (wisaya).
describe('CreateProviderModal — cek ulang hapus pool tiap tahap + dedup kredensial (ronde 8)', () => {
  beforeEach(() => {
    toastStub.success.mockClear();
    toastStub.error.mockClear();
    toastStub.warn.mockClear();
  });

  const POOL_R8: EgressPool = {
    id: 'pool-r8', name: 'Pool R8', description: '', kind: 'socks5',
    enabled: true, weight: 100, region: 'sg', created_at: '2026-01-01T00:00:00Z',
  };

  const pilihPoolR8 = async () => {
    fireEvent.click(screen.getByLabelText(/Jalur Keluar \(Proksi Egress\) Opsional/));
    fireEvent.click(await screen.findByRole('option', { name: /Pool R8 \(SOCKS5\)/ }));
  };

  it('temuan 2 urutan 1: DELETE pool selesai selagi POST penyedia tertahan — kredensial+sinkron dibatalkan, peringatan parsial', async () => {
    const { umumkanEntitasTerhapus } = await import('../../lib/entitasTerhapus');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    let selesaikanCreate!: (v: Provider) => void;
    const api = {
      providers: {
        create: vi.fn(
          () =>
            new Promise<Provider>((res) => {
              selesaikanCreate = res;
            }),
        ),
        syncModels: vi.fn(async () => ({ count: 3 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      egressPools: [POOL_R8],
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r8-1' },
    });
    await pilihPoolR8();
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    expect(api.providers.create).toHaveBeenCalledTimes(1);
    // DELETE pool selesai + kuncinya lepas selagi POST tertahan.
    act(() => {
      umumkanEntitasTerhapus('poolEgress', 'pool-r8', identitasSesiKini());
    });
    await act(async () => {
      selesaikanCreate({
        id: 'prov-r8-1',
        name: 'penyedia-r8-1',
        display_name: 'Penyedia R8',
      } as unknown as Provider);
    });
    expect(api.credentials.create).not.toHaveBeenCalled();
    expect(api.providers.syncModels).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.warn).toHaveBeenCalled();
    const pesan = String(toastStub.warn.mock.calls[toastStub.warn.mock.calls.length - 1]?.[0]);
    expect(pesan).toContain('kredensial tidak disimpan');
  });

  it('temuan 2 urutan 2: DELETE pool mulai selagi POST kredensial tertahan — sinkron dibatalkan', async () => {
    const { umumkanEntitasTerhapus } = await import('../../lib/entitasTerhapus');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    let selesaikanKredensial!: (v: Record<string, never>) => void;
    const api = {
      providers: {
        create: vi.fn(async () => ({
          id: 'prov-r8-2',
          name: 'penyedia-r8-2',
          display_name: 'Penyedia R8 Dua',
        })),
        syncModels: vi.fn(async () => ({ count: 3 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: {
        create: vi.fn(
          () =>
            new Promise<Record<string, never>>((res) => {
              selesaikanKredensial = res;
            }),
        ),
      },
    };
    renderModal({
      selectedPreset: KNOWN_PROVIDERS[0],
      egressPools: [POOL_R8],
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'kunci-r8-2' },
    });
    await pilihPoolR8();
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.credentials.create).toHaveBeenCalledTimes(1));
    act(() => {
      umumkanEntitasTerhapus('poolEgress', 'pool-r8', identitasSesiKini());
    });
    await act(async () => {
      selesaikanKredensial({});
    });
    expect(api.providers.syncModels).not.toHaveBeenCalled();
    expect(toastStub.warn).toHaveBeenCalled();
    const pesan = String(toastStub.warn.mock.calls[toastStub.warn.mock.calls.length - 1]?.[0]);
    expect(pesan).toContain('sinkronisasi model dibatalkan');
  });

  it('temuan 5: POST kredensial pintu lain berjalan untuk penyedia baru — create_new tidak menerbitkan POST kedua, sinkron tak diklaim', async () => {
    const { kunciPendingOperasi, usePendingOperasiModul } =
      await import('../../lib/pendingOperasiModul');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { renderHook } = await import('@testing-library/react');
    const { result } = renderHook(() => usePendingOperasiModul());
    const kunci = kunciPendingOperasi(
      'tambahKredensial',
      identitasSesiKini(),
      'prov-r8-3',
    );
    act(() => {
      result.current.mulai(kunci);
    });
    try {
      const api = {
        providers: {
          create: vi.fn(async () => ({
            id: 'prov-r8-3',
            name: 'penyedia-r8-3',
            display_name: 'Penyedia R8 Tiga',
          })),
          syncModels: vi.fn(async () => ({ count: 3 })),
          oauthExchange: vi.fn(async () => ({})),
        },
        credentials: { create: vi.fn(async () => ({})) },
      };
      renderModal({
        selectedPreset: KNOWN_PROVIDERS[0],
        api: api as unknown as typeof ApiClient,
      });
      fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
        target: { value: 'kunci-r8-3' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
      await waitFor(() => expect(toastStub.warn).toHaveBeenCalled());
      expect(api.credentials.create).not.toHaveBeenCalled();
      expect(api.providers.syncModels).not.toHaveBeenCalled();
      const pesan = String(toastStub.warn.mock.calls[toastStub.warn.mock.calls.length - 1]?.[0]);
      expect(pesan).toContain('Penyimpanan kredensial sebelumnya');
    } finally {
      act(() => {
        result.current.selesai(kunci);
      });
    }
  });

  it('temuan 10: add_to_pool tertahan dedup — alasan tampil, submit nonaktif, draf bisa disunting, aktif lagi sesudah POST pertama selesai', async () => {
    const { kunciPendingOperasi, usePendingOperasiModul } =
      await import('../../lib/pendingOperasiModul');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const { renderHook } = await import('@testing-library/react');
    const { result } = renderHook(() => usePendingOperasiModul());
    const kunci = kunciPendingOperasi(
      'tambahKredensial',
      identitasSesiKini(),
      'prov-openai-r8',
    );
    act(() => {
      result.current.mulai(kunci);
    });
    try {
      const existing = {
        id: 'prov-openai-r8',
        name: 'openai',
        display_name: 'OpenAI',
        kind: 'openai',
        base_url: 'https://api.openai.com/v1',
        enabled: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      } as unknown as Provider;
      const api = {
        providers: {
          create: vi.fn(async () => ({})),
          syncModels: vi.fn(async () => ({ count: 0 })),
          oauthExchange: vi.fn(async () => ({})),
        },
        credentials: { create: vi.fn(async () => ({})) },
      };
      renderModal({
        selectedPreset: KNOWN_PROVIDERS[0],
        providers: [existing],
        api: api as unknown as typeof ApiClient,
      });
      expect(
        await screen.findByText(/Penyimpanan kredensial sebelumnya/),
      ).toBeInTheDocument();
      const tombol = screen.getByRole('button', { name: /Tambahkan ke Pool/ });
      expect(tombol).toBeDisabled();
      const token = screen.getByLabelText(/Kunci Rahasia API/);
      expect(token).not.toBeDisabled();
      fireEvent.change(token, { target: { value: 'kunci-berbeda-r8' } });
      expect(token).toHaveValue('kunci-berbeda-r8');
      act(() => {
        result.current.selesai(kunci);
      });
      await waitFor(() => expect(tombol).not.toBeDisabled());
    } finally {
      act(() => {
        result.current.selesai(kunci);
      });
    }
  });
});

// Blacksmith PR h-black01#1 ronde 8 temuan 9.
describe('CreateProviderModal — konfirmasi preset vs target terhapus (ronde 8)', () => {
  afterEach(() => {
    mockConfirm.mockReset();
    mockConfirm.mockResolvedValue(true);
  });

  it('temuan 9: konfirmasi ganti preset tertahan, DELETE target selesai + daftar tanpa target — persetujuan tidak mengembalikan add_to_pool ke target terhapus', async () => {
    const { umumkanEntitasTerhapus } = await import('../../lib/entitasTerhapus');
    const { identitasSesiKini } = await import('../../lib/identitasSesi');
    const existing = {
      id: 'prov-openai-r8',
      name: 'openai',
      display_name: 'OpenAI',
      kind: 'openai',
      base_url: 'https://api.openai.com/v1',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    } as unknown as Provider;
    const api = {
      providers: {
        create: vi.fn(async () => ({ id: 'prov-baru-r8' })),
        syncModels: vi.fn(async () => ({ count: 0 })),
        oauthExchange: vi.fn(async () => ({})),
      },
      credentials: { create: vi.fn(async () => ({})) },
    };
    const props = {
      onClose: vi.fn(),
      selectedPreset: null,
      egressPools: [],
      loadData: vi.fn(async () => undefined),
      handleOpenDrawer: vi.fn(),
      toast: toastStub,
      api: api as unknown as typeof ApiClient,
    };
    const { rerender } = render(
      <CreateProviderModal isOpen providers={[existing]} {...props} />,
    );
    // Draf kotor agar ganti preset meminta konfirmasi.
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-draf-r8' },
    });
    let setujui!: (v: boolean) => void;
    mockConfirm.mockImplementationOnce(
      () =>
        new Promise<boolean>((res) => {
          setujui = res;
        }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Pilih preset OpenAI/ }),
    );
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    // DELETE target selesai + daftar terbaru tanpa target
    // selagi konfirmasi terbuka.
    act(() => {
      umumkanEntitasTerhapus(
        'penyedia',
        'prov-openai-r8',
        identitasSesiKini(),
      );
    });
    rerender(<CreateProviderModal isOpen providers={[]} {...props} />);
    await act(async () => {
      setujui(true);
    });
    // Mode buat baru, bukan tambah akun ke target terhapus.
    expect(
      await screen.findByRole('button', { name: /Daftarkan Penyedia/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Tambahkan ke Pool/ }),
    ).toBeNull();
  });
});

// Blacksmith ronde 20 temuan 1+9.
describe('ronde 20 — wisaya Azure/OpenAI', () => {
  const presetAzure = KNOWN_PROVIDERS.find((p) => p.id === 'azure')!;
  const presetOpenAI = KNOWN_PROVIDERS.find((p) => p.id === 'openai')!;
  const buatApi = () => ({
    providers: {
      create: vi.fn(async (data: Record<string, unknown>) => ({
        id: 'prov-baru',
        ...data,
      })),
      syncModels: vi.fn(async () => ({ count: 0 })),
    },
    credentials: {
      create: vi.fn(async (_id: string, _data?: unknown) => ({})),
    },
  });
  const prov = (o: Record<string, unknown>) =>
    ({
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      ...o,
    }) as unknown as Provider;

  it('preset Azure create_new: Pengaturan Lanjutan terbuka, submit template nol POST', async () => {
    const api = buatApi();
    renderModal({
      selectedPreset: presetAzure,
      providers: [],
      api: api as unknown as typeof ApiClient,
    });
    const pemicu = await screen.findByRole('button', {
      name: /Pengaturan Lanjutan/,
    });
    expect(pemicu).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/URL Dasar/)).toHaveValue(presetAzure.baseUrl);
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-azure' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await act(async () => {});
    expect(api.providers.create).not.toHaveBeenCalled();
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it.each([
    'https://res.openai.azure.com/openai/deployments/DEPLOYMENT',
    'https://RESOURCE.openai.azure.com/openai/deployments/mydep',
  ])('template setengah diisi %s tetap nol POST', async (url) => {
    const api = buatApi();
    renderModal({
      selectedPreset: presetAzure,
      providers: [],
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/URL Dasar/), {
      target: { value: url },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-azure' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await act(async () => {});
    expect(api.providers.create).not.toHaveBeenCalled();
    expect(api.credentials.create).not.toHaveBeenCalled();
  });

  it('URL deployment konkret diterima dan terkirim persis', async () => {
    const api = buatApi();
    renderModal({
      selectedPreset: presetAzure,
      providers: [],
      api: api as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/URL Dasar/), {
      target: {
        value: 'https://res.openai.azure.com/openai/deployments/mydep',
      },
    });
    fireEvent.change(screen.getByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-azure' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Daftarkan Penyedia/ }));
    await waitFor(() => expect(api.providers.create).toHaveBeenCalledTimes(1));
    expect(api.providers.create.mock.calls[0][0]).toMatchObject({
      base_url: 'https://res.openai.azure.com/openai/deployments/mydep',
    });
  });

  it('target POST mengikuti vendor endpoint, bukan nama', async () => {
    const existing = prov({
      id: 'prov-publik',
      name: 'azure-openai',
      display_name: 'Azure OpenAI',
      kind: 'openai',
      base_url: 'https://api.openai.com/v1',
    });
    // Wisaya Azure: bukan target pool penyedia publik itu.
    const apiAzure = buatApi();
    const { unmount } = renderModal({
      selectedPreset: presetAzure,
      providers: [existing],
      api: apiAzure as unknown as typeof ApiClient,
    });
    expect(
      await screen.findByRole('button', { name: /Daftarkan Penyedia/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Tambahkan ke Pool/ }),
    ).toBeNull();
    unmount();

    // Wisaya OpenAI: add_to_pool ke ID itu, tanpa buat baru.
    const apiOpenAI = buatApi();
    renderModal({
      selectedPreset: presetOpenAI,
      providers: [existing],
      api: apiOpenAI as unknown as typeof ApiClient,
    });
    fireEvent.change(await screen.findByLabelText(/Kunci Rahasia API/), {
      target: { value: 'sk-uji-openai' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tambahkan ke Pool/ }));
    await waitFor(() =>
      expect(apiOpenAI.credentials.create).toHaveBeenCalled(),
    );
    expect(apiOpenAI.credentials.create.mock.calls[0][0]).toBe('prov-publik');
    expect(apiOpenAI.providers.create).not.toHaveBeenCalled();
  });
});
