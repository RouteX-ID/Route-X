import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { CacheTab } from './CacheTab';

// Putaran Bersih UI/UX #19 — B-1046 (Lane 3 K-05): tiga aksi
// CacheTab (Simpan TTL, Aktifkan, Nonaktifkan) berbagi flag
// `menyimpan` tetapi tak satu pun berpenjaga lapis 1 di handler —
// klik silang cepat antar-aksi sebelum render ulang menerbitkan dua
// updateCacheSettings balapan dengan pasangan enabled/TTL dari
// potret berbeda. Spec ini mengunci lapis 1 pada flag bersama:
// selama satu aksi berjalan, aksi mana pun (termasuk aksi yang sama)
// tidak menerbitkan panggilan kedua. MERAH di basis, HIJAU sesudah
// perbaikan.

const mockStatsFn = vi.fn();
const mockUpdateFn = vi.fn();
const mockFlushFn = vi.fn();

vi.mock('../../api/client', async () => {
  const actual = await vi.importActual<typeof import('../../api/client')>('../../api/client');
  return {
    ...actual,
    api: {
      system: {
        cacheStats: () => mockStatsFn(),
        updateCacheSettings: (enabled: boolean, ttl: number) => mockUpdateFn(enabled, ttl),
        flushCache: () => mockFlushFn(),
      },
    },
  };
});

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    confirmModal: vi.fn(async () => true),
  }),
}));

const STATS_AKTIF = { enabled: true, ttl_seconds: 3600, hits: 12, misses: 8, total_entries: 5 };
const STATS_NONAKTIF = { enabled: false, ttl_seconds: 3600, hits: 12, misses: 8, total_entries: 5 };

function tundaUpdate() {
  let resolve!: (v: undefined) => void;
  const promise = new Promise<undefined>((r) => {
    resolve = r;
  });
  mockUpdateFn.mockImplementation(() => promise);
  return { resolve };
}

describe('CacheTab — lapis 1 flag bersama `menyimpan` (B-1046)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateFn.mockResolvedValue(undefined);
    mockFlushFn.mockResolvedValue({ deleted: 0, message: 'ok' });
  });

  it('Nonaktifkan berjalan → klik Simpan TTL & klik ulang Nonaktifkan tidak menerbitkan update kedua', async () => {
    mockStatsFn.mockResolvedValue(STATS_AKTIF);
    const { resolve } = tundaUpdate();
    render(<CacheTab />);

    const tombolNonaktifkan = await screen.findByRole('button', { name: /nonaktifkan cache/i });
    const tombolSimpan = screen.getByRole('button', { name: 'Simpan TTL' });
    // Klik silang dalam SATU batch act: aksi kedua tiba sebelum
    // render ulang menonaktifkan tombol — hanya penjaga handler
    // (lapis 1, ref sinkron pada flag bersama) yang menahannya.
    act(() => {
      fireEvent.click(tombolNonaktifkan);
      fireEvent.click(tombolSimpan);
      fireEvent.click(tombolNonaktifkan);
    });
    expect(mockUpdateFn).toHaveBeenCalledTimes(1);
    expect(mockUpdateFn).toHaveBeenLastCalledWith(false, 3600);

    await act(async () => {
      resolve(undefined);
    });
    await waitFor(() => {
      expect(tombolNonaktifkan).not.toBeDisabled();
    });
  });

  it('Aktifkan berjalan → klik ulang Aktifkan tidak menerbitkan update kedua', async () => {
    mockStatsFn.mockResolvedValue(STATS_NONAKTIF);
    const { resolve } = tundaUpdate();
    render(<CacheTab />);

    const tombolAktifkan = await screen.findByRole('button', { name: /aktifkan cache/i });
    const tombolSimpan = screen.getByRole('button', { name: 'Simpan TTL' });
    // Klik silang satu batch act (lihat uji pertama).
    act(() => {
      fireEvent.click(tombolAktifkan);
      fireEvent.click(tombolAktifkan);
      fireEvent.click(tombolSimpan);
    });
    expect(mockUpdateFn).toHaveBeenCalledTimes(1);
    expect(mockUpdateFn).toHaveBeenLastCalledWith(true, 3600);

    await act(async () => {
      resolve(undefined);
    });
  });

  it('Simpan TTL berjalan → klik Aktifkan/Nonaktifkan tidak menerbitkan update kedua', async () => {
    mockStatsFn.mockResolvedValue(STATS_NONAKTIF);
    const { resolve } = tundaUpdate();
    render(<CacheTab />);

    // Tunggu statistik benar-benar termuat (tombol Simpan TTL ada
    // sejak render pertama, sebelum cache tiba — klik sebelum itu
    // memang ditolak handler lewat `if (!cache) return`).
    expect(await screen.findByText('NONAKTIF')).toBeInTheDocument();
    const tombolSimpan = screen.getByRole('button', { name: 'Simpan TTL' });
    const tombolAktifkan = screen.getByRole('button', { name: /aktifkan cache/i });
    // Klik silang satu batch act (lihat uji pertama).
    act(() => {
      fireEvent.click(tombolSimpan);
      fireEvent.click(tombolAktifkan);
      fireEvent.click(tombolSimpan);
    });
    expect(mockUpdateFn).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve(undefined);
    });
  });
});
