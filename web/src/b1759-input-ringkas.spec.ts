// B-1759 (amendemen Standar Tata Letak butir 12, 15 Des 2026): input
// teks pencarian/filter (input-ringkas) adalah kontrol utama di ponsel
// (lantai 44px), desktop tetap ringkas. Sensus mekanis seluruh web/src
// supaya input-ringkas baru tidak lahir di bawah lantai ponsel.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function berkasTsx(dir: string): string[] {
  return readdirSync(dir).flatMap((nama) => {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) return berkasTsx(p);
    return nama.endsWith('.tsx') && !nama.includes('.spec.') ? [p] : [];
  });
}

describe('B-1759 lantai input-ringkas', () => {
  it('semua input-ringkas ber-min-h ponsel 44px', () => {
    const pelanggar: string[] = [];
    for (const f of berkasTsx(join(process.cwd(), 'src'))) {
      const isi = readFileSync(f, 'utf8');
      for (const m of isi.matchAll(/className="([^"]*input-ringkas[^"]*)"/g)) {
        if (!/(?:^|\s)min-h-\[44px\]/.test(m[1])) pelanggar.push(`${f}: ${m[1]}`);
      }
    }
    expect(pelanggar).toEqual([]);
  });
});
