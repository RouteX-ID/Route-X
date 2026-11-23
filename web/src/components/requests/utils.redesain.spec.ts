import { describe, it, expect } from 'vitest';
import { getLatencyPillStyle } from './utils';

// Spec pengunci W2-16 (Tahap Redesain): pil latensi hanya memakai
// shade yang TERPETA ke palet pastel Calm Console — blue/yellow
// bawaan Tailwind (tidak dipetakan, lebih jenuh) tidak boleh kembali.
describe('getLatencyPillStyle — shade terpeta (W2-16)', () => {
  it('<300ms memakai sky terpeta (= teks aksen), bukan blue bawaan', () => {
    const gaya = getLatencyPillStyle(150);
    expect(gaya.text).toBe('text-sky-400');
    expect(gaya.dot).toBe('bg-sky-400');
    expect(gaya.bg).toContain('sky');
    expect(JSON.stringify(gaya)).not.toContain('blue');
  });

  it('<=500ms tetap amber terpeta', () => {
    const gaya = getLatencyPillStyle(400);
    expect(gaya.text).toBe('text-amber-400');
    expect(gaya.dot).toBe('bg-amber-400');
  });

  it('>500ms memakai rose terpeta, bukan yellow bawaan', () => {
    const gaya = getLatencyPillStyle(900);
    expect(gaya.text).toBe('text-rose-400');
    expect(gaya.dot).toBe('bg-rose-400');
    expect(JSON.stringify(gaya)).not.toContain('yellow');
  });

  it('<100ms tetap emerald terpeta', () => {
    const gaya = getLatencyPillStyle(50);
    expect(gaya.text).toBe('text-emerald-400');
  });
});
