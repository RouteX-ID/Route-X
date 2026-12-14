import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { kamusId } from './lib/bahasa/kamus-id';

// B-915: dua aturan CSS mati tidak boleh kembali ke bundle produksi.
// Akar masalah: pemindai Tailwind menyertakan berkas spec/test sehingga
// string kelas di dalam test (text-black, max-h-[40vh]) menghidupkan
// utilitas yang tak dipakai produksi. Kunci: config mengecualikan
// spec/test + tidak ada pemakaian produksi atas kedua kelas itu.

const AKAR_SRC = join(process.cwd(), 'src');

function berkasProduksi(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) {
      if (nama === 'node_modules') continue;
      hasil.push(...berkasProduksi(p));
    } else if (/\.(ts|tsx|js|jsx)$/.test(nama) && !/\.(spec|test)\./.test(nama)) {
      hasil.push(p);
    }
  }
  return hasil;
}

describe('css-bundle — aturan mati B-915', () => {
  it('tailwind.config mengecualikan berkas spec/test dari pemindaian konten', () => {
    const config = readFileSync(join(process.cwd(), 'tailwind.config.js'), 'utf-8');
    expect(config).toContain("'!./src/**/*.spec.{js,ts,jsx,tsx}'");
    expect(config).toContain("'!./src/**/*.test.{js,ts,jsx,tsx}'");
  });

  it('tidak ada pemakaian produksi atas text-black / max-h-[40vh]', () => {
    const pelanggar: string[] = [];
    for (const f of berkasProduksi(AKAR_SRC)) {
      const isi = readFileSync(f, 'utf-8');
      if (/\btext-black\b/.test(isi) || isi.includes('max-h-[40vh]')) {
        pelanggar.push(relative(process.cwd(), f));
      }
    }
    expect(pelanggar).toEqual([]);
  });
});

describe('sensus kelas authored index.css per-nama (B-933)', () => {
  // B-933: sensus bundel lama mengubur kelas authored yang
  // terdefinisi-tetapi-tak-terpakai di dalam bucket agregat "artefak
  // tokeniser" — .input-dark (ruleset lengkap di index.css, pemakaian
  // 0 di seluruh sumber) lolos dua putaran dengan cara itu. Sensus ini
  // mengenumerasi kelas authored dari prelude selektor index.css SATU
  // PER SATU dan menggagalkan SETIAP nama yang tak terpakai, agar
  // kelas mati berikutnya tertangkap per-nama, bukan per-bucket.
  //
  // Pengecualian sah (kelas yang dipakai dinamis/JS sehingga tak
  // tampak sebagai token literal di sumber) WAJIB dicatat di peta ini
  // beserta alasannya — mengikuti cara pengecualian terdokumentasi di
  // kontras-token.spec.ts (B-896/B-914). Saat ini tidak ada nama yang
  // memenuhi syarat itu.
  const KELAS_AUTHOR_DINAMIS_SAH: Record<string, string> = {};

  const cssMentah = readFileSync(join(AKAR_SRC, 'index.css'), 'utf-8');
  // Buang komentar dulu: penyebutan kelas di dalam komentar bukan definisi.
  const css = cssMentah.replace(/\/\*[\s\S]*?\*\//g, '');

  // Kelas authored = token .nama yang muncul di prelude selektor
  // (teks sebelum '{' sejak '}'/awal), metode yang sama dengan skrip
  // sensus Lane 1 (scratch-lane1/sensus-css.mjs).
  const kelasAuthored = (): string[] => {
    const hasil = new Set<string>();
    let buf = '';
    for (const c of css) {
      if (c === '{') {
        for (const m of buf.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)) hasil.add(m[1]);
        buf = '';
      } else if (c === '}') {
        buf = '';
      } else {
        buf += c;
      }
    }
    return [...hasil].sort();
  };

  const sumberPemakaian = (): string => {
    const bagian: string[] = [];
    for (const f of berkasProduksi(AKAR_SRC)) bagian.push(readFileSync(f, 'utf-8'));
    bagian.push(readFileSync(join(process.cwd(), 'index.html'), 'utf-8'));
    return bagian.join('\n');
  };

  const terpakai = (nama: string, sumber: string): boolean =>
    new RegExp(`(?<![\\w-])${nama.replace(/[.*+?^${'{}'}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(sumber);

  it('enumerasi menangkap kelas authored yang dikenal (scrollbar/page-transition/override surface-3)', () => {
    expect(kelasAuthored()).toEqual(
      expect.arrayContaining(['scrollbar-thin', 'scrollbar-none', 'page-transition', 'bg-bg-surface-3']),
    );
  });

  it('setiap pengecualian dinamis yang dicatat masih benar-benar terdefinisi', () => {
    const terdefinisi = kelasAuthored();
    for (const nama of Object.keys(KELAS_AUTHOR_DINAMIS_SAH)) {
      expect(terdefinisi, `pengecualian basi: ${nama}`).toContain(nama);
    }
  });

  // Satu uji PER NAMA — kegagalan menyebut kelasnya secara eksplisit.
  for (const nama of kelasAuthored()) {
    it(`kelas authored .${nama} terpakai di sumber produksi (atau tercatat dinamis-sah)`, () => {
      if (nama in KELAS_AUTHOR_DINAMIS_SAH) return;
      expect(
        terpakai(nama, sumberPemakaian()),
        `.${nama} terdefinisi di index.css tetapi tidak dipakai di berkas produksi mana pun`,
      ).toBe(true);
    });
  }
});

describe('jalur baca penuh elemen terpotong (B-918) & titik hiasan (B-919)', () => {
  const baca = (rel: string) => readFileSync(join(AKAR_SRC, rel), 'utf-8');

  it('GlobalErrorBoundary: pesan galat ber-title penuh', () => {
    expect(baca('components/common/GlobalErrorBoundary.tsx')).toContain('title={errorMessage}');
  });

  it('WidgetErrorBoundary: judul & teks fallback ber-title penuh', () => {
    const src = baca('components/common/WidgetErrorBoundary.tsx');
    expect(src).toContain("title={t('umum.widgetGagalDimuat', { judul: widgetTitle })}");
    expect(src).toContain('title={fallbackText}');
  });

  it('APIKeyCard: nama kunci ber-title penuh', () => {
    expect(baca('components/apikeys/APIKeyCard.tsx')).toContain('title={apiKey.name}');
  });

  it('EgressPoolCard: nama & deskripsi pool ber-title penuh', () => {
    const src = baca('components/egress/EgressPoolCard.tsx');
    expect(src).toContain("title={pool.name || t('egress.tanpaNama')}"); expect(kamusId['egress.tanpaNama']).toContain('tanpa nama');
    expect(src).toContain('title={pool.description}');
  });

  it('ModelsTab: titik emerald bertanda aria-hidden', () => {
    const baris = baca('components/providers/ModelsTab.tsx').split('\n');
    const idx = baris.findIndex((l) => l.includes('bg-emerald-400'));
    expect(idx, 'baris titik emerald harus ada').toBeGreaterThanOrEqual(0);
    const blok = baris.slice(idx, idx + 4).join('\n');
    expect(blok).toContain('aria-hidden="true"');
  });
});
