// B-1904 R3: token label 11px. Sensus mekanis seluruh web/src supaya
// utilitas arbitrer ukuran label tidak lahir lagi — semua label 11px
// wajib lewat token text-label (fontSize.label di tailwind.config.js).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cn } from './utils/cn';

const ARBITRER = ['text-[', '11px]'].join('');

function berkasSumber(dir: string): string[] {
  return readdirSync(dir).flatMap((nama) => {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) return berkasSumber(p);
    return /\.(js|jsx|ts|tsx|css)$/.test(nama) && !nama.includes('.spec.') ? [p] : [];
  });
}

describe('B-1904 R3 token label', () => {
  it('nol utilitas arbitrer label di produksi', () => {
    const pelanggar = [...berkasSumber(join(process.cwd(), 'src')), join(process.cwd(), 'index.html')].filter((f) =>
      readFileSync(f, 'utf8').includes(ARBITRER),
    );
    expect(pelanggar).toEqual([]);
  });

  it('token label terdefinisi 11px persis di config', () => {
    const config = readFileSync(join(process.cwd(), 'tailwind.config.js'), 'utf8');
    expect(config).toMatch(/fontSize:\s*\{\s*label:\s*'11px',?\s*\}/);
  });

  it('cn memperlakukan text-label sebagai ukuran, bukan warna', () => {
    expect(cn('text-rose-400', 'text-label')).toBe('text-rose-400 text-label');
    expect(cn('text-label', 'text-xs')).toBe('text-xs');
    expect(cn('text-xs', 'text-label')).toBe('text-label');
  });
});
