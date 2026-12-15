import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useStatusSalin } from './useStatusSalin';

// B-1904 R2: spec pengunci hook status salin bersama — reset
// 2000ms, clear-before-set saat klik ulang (B-921), timer dibersihkan
// saat unmount (B-927), dan `atur` tanpa menyentuh timer.

describe('useStatusSalin (B-1904 R2)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tandai memasang nilai lalu reset sesudah 2000ms', () => {
    const { result } = renderHook(() => useStatusSalin(false));
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    act(() => vi.advanceTimersByTime(1999));
    expect(result.current[0]).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current[0]).toBe(false);
  });

  it('klik ulang memperpanjang jendela (clear-before-set)', () => {
    const { result } = renderHook(() => useStatusSalin<string | null>(null));
    act(() => result.current[1]('kunci-a'));
    act(() => vi.advanceTimersByTime(1500));
    act(() => result.current[1]('kunci-b'));
    act(() => vi.advanceTimersByTime(1500));
    expect(result.current[0]).toBe('kunci-b');
    act(() => vi.advanceTimersByTime(500));
    expect(result.current[0]).toBeNull();
  });

  it('atur memasang nilai tanpa menjadwalkan reset', () => {
    const { result } = renderHook(() => useStatusSalin(false));
    act(() => result.current[2](true));
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current[0]).toBe(true);
  });

  it('unmount membersihkan timer (tidak ada setState yatim)', () => {
    const { result, unmount } = renderHook(() => useStatusSalin(false));
    act(() => result.current[1](true));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tandai sesudah unmount tidak menjadwalkan timer', () => {
    const { result, unmount } = renderHook(() => useStatusSalin(false));
    const tandai = result.current[1];
    unmount();
    tandai(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
