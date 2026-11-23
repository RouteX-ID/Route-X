import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// Spec B-224: status gateway pada chrome aplikasi harus DITURUNKAN
// dari hasil panggilan overview nyata — online hanya sesudah endpoint
// benar-benar menjawab, offline bila gagal, dan berubah mengikuti
// hasil polling berikutnya. Modul hook memakai store singleton, jadi
// setiap test memuat ulang modulnya.

const overviewMock = vi.fn();

vi.mock('../api/client', () => ({
  // B-1541: stub setia ekspor runtime api/client (pola Dashboard.spec) —
  // binding yang hilang di factory mock melempar saat diakses kode bersama.
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
  // Tiruan ApiError klien asli (client.ts): Error berstatus HTTP —
  // hook membedakan penolakan 403 dari kegagalan jaringan lewat
  // instanceof + status ini (B-1540; pola yang sama dengan B-1532).
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  api: {
    system: {
      overview: () => overviewMock(),
    },
  },
}));

import { ApiError } from '../api/client';

async function muatHook() {
  vi.resetModules();
  return import('./useGatewayStatus');
}

beforeEach(() => {
  overviewMock.mockReset();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useGatewayStatus (B-224)', () => {
  it('mulai dari "memeriksa", menjadi "online" hanya sesudah overview menjawab', async () => {
    overviewMock.mockResolvedValue({ pid: 1 });
    const { useGatewayStatus } = await muatHook();
    const { result } = renderHook(() => useGatewayStatus());
    expect(result.current).toBe('memeriksa');
    await act(async () => {});
    expect(result.current).toBe('online');
  });

  it('overview gagal → "offline", bukan klaim online', async () => {
    overviewMock.mockRejectedValue(new Error('jaringan putus'));
    const { useGatewayStatus } = await muatHook();
    const { result } = renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(result.current).toBe('offline');
  });

  it('status mengikuti polling: online lalu putus → offline', async () => {
    overviewMock.mockResolvedValue({ pid: 1 });
    const { useGatewayStatus } = await muatHook();
    const { result } = renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(result.current).toBe('online');

    overviewMock.mockRejectedValue(new Error('gateway mati'));
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current).toBe('offline');
  });

  it('dua pemakai berbagi satu polling (satu panggilan per siklus)', async () => {
    overviewMock.mockResolvedValue({ pid: 1 });
    const { useGatewayStatus } = await muatHook();
    renderHook(() => useGatewayStatus());
    renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(overviewMock).toHaveBeenCalledTimes(1);
  });
});

// B-1540: overview menolak 403 untuk non-admin (B-102) — server
// MENJAWAB, gateway hidup, hanya bacaan status yang ditolak untuk
// akun ini. Keadaan itu wajib 'terbatas', bukan 'offline': klaim
// offline membuat Header/Sidebar menampilkan "Gateway Tidak
// Tersedia" permanen untuk non-admin. Galat selain 403 (jaringan,
// 5xx) tetap 'offline' — gateway sungguhan tidak dapat melayani.
describe('useGatewayStatus — penolakan izin 403 (B-1540)', () => {
  it('overview ditolak 403 (ApiError) → "terbatas", BUKAN "offline"', async () => {
    overviewMock.mockRejectedValue(new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.'));
    const { useGatewayStatus } = await muatHook();
    const { result } = renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(result.current).toBe('terbatas');
  });

  it('overview gagal 5xx (ApiError 503) → tetap "offline"', async () => {
    overviewMock.mockRejectedValue(new ApiError(503, 'service_unavailable', 'Layanan tidak tersedia.'));
    const { useGatewayStatus } = await muatHook();
    const { result } = renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(result.current).toBe('offline');
  });

  it('status mengikuti polling: online lalu ditolak 403 → terbatas', async () => {
    overviewMock.mockResolvedValue({ pid: 1 });
    const { useGatewayStatus } = await muatHook();
    const { result } = renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(result.current).toBe('online');

    overviewMock.mockRejectedValue(new ApiError(403, 'insufficient_permissions', 'Akun tidak memiliki izin melihat data ini.'));
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(result.current).toBe('terbatas');
  });
});

// B-922: polling status gateway digerbang visibilitas — saat tab
// tersembunyi, interval tidak menembak overview (pola CircuitBreakers).
describe('useGatewayStatus — gerbang visibilitas polling (B-922)', () => {
  it('tab tersembunyi: interval 30 dtk tidak memanggil overview; terlihat: memanggil', async () => {
    overviewMock.mockResolvedValue({ pid: 1 });
    const { useGatewayStatus } = await muatHook();
    const { unmount } = renderHook(() => useGatewayStatus());
    await act(async () => {});
    expect(overviewMock).toHaveBeenCalledTimes(1);

    const asli = document.visibilityState;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    try {
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(overviewMock).toHaveBeenCalledTimes(1);
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      await act(async () => { vi.advanceTimersByTime(30_000); });
      expect(overviewMock).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => asli });
      unmount();
    }
  });
});
