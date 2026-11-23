import { describe, it, expect, vi, afterEach } from 'vitest';
import { formatAngka, formatPersen, formatByte, formatDesimal } from './formatToken';
import { formatDurasi, formatRelatif } from './formatWaktu';

// Uji pengunci Batch Polesan Q-A — Q-04 (Putaran Polesan UI/UX #2).
// Formatter terpusat id-ID untuk angka penuh, persen, ukuran berkas,
// durasi, dan waktu relatif. Di pohon lama (2ee7efbf) ekspor-ekspor ini
// BELUM ada dan permukaan memakai toLocaleString() tanpa locale /
// toFixed(1) / satuan Inggris ("100,000", "55.0%", "273.5 KB",
// "17m 11s", "16m lalu") — suite ini merah di pohon lama.

describe('Q-04 formatAngka — angka penuh id-ID', () => {
  it('ribuan bertanda titik, bukan koma en-US', () => {
    expect(formatAngka(100000)).toBe('100.000');
    expect(formatAngka(600)).toBe('600');
    expect(formatAngka(0)).toBe('0');
  });
});

describe('Q-04 formatPersen — desimal koma', () => {
  it('satu desimal dengan koma + tanda %', () => {
    expect(formatPersen(55)).toBe('55,0%');
    expect(formatPersen(55.04)).toBe('55,0%');
    expect(formatPersen(0)).toBe('0,0%');
  });
});

describe('Q-04 formatDesimal — desimal koma polos', () => {
  it('untuk satuan MB/s dan inti CPU', () => {
    expect(formatDesimal(2.5)).toBe('2,5');
    expect(formatDesimal(0)).toBe('0,0');
  });
});

describe('Q-04 formatByte — ukuran berkas id-ID', () => {
  it('desimal koma, tangga 1024', () => {
    expect(formatByte(280320)).toBe('273,8 KB');
    expect(formatByte(12 * 1024 * 1024)).toBe('12,0 MB');
    expect(formatByte(512)).toBe('512 B');
    expect(formatByte(0)).toBe('0 B');
    expect(formatByte(undefined)).toBe('0 B');
  });
});

describe('Q-04 formatDurasi — satuan Indonesia', () => {
  it('menit/detik memakai mnt/dtk, bukan m/s Inggris', () => {
    expect(formatDurasi(1031)).toBe('17 mnt 11 dtk');
    expect(formatDurasi(45)).toBe('45 dtk');
    expect(formatDurasi(3661)).toBe('1 jam 1 mnt 1 dtk');
    expect(formatDurasi(90061)).toBe('1 hari 1 jam 1 mnt');
    expect(formatDurasi(0)).toBe('0 dtk');
    expect(formatDurasi(undefined)).toBe('0 dtk');
  });
});

describe('Q-04 formatRelatif — waktu relatif Indonesia konsisten', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dtk/mnt/jam/hari — tanpa singkatan Inggris m/j', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-21T12:00:00Z'));
    expect(formatRelatif('2026-11-21T11:59:58Z')).toBe('baru saja');
    expect(formatRelatif('2026-11-21T11:59:47Z')).toBe('13 dtk lalu');
    expect(formatRelatif('2026-11-21T11:44:00Z')).toBe('16 mnt lalu');
    expect(formatRelatif('2026-11-21T07:00:00Z')).toBe('5 jam lalu');
    expect(formatRelatif('2026-11-18T11:00:00Z')).toBe('3 hari lalu');
    expect(formatRelatif('bukan-waktu')).toBe('waktu tak dikenal');
  });
});
