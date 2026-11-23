import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import tailwindPostcss from '@tailwindcss/postcss';
import postcss from 'postcss';
import { beforeAll, describe, expect, it } from 'vitest';

// Pengunci preflight & token Calm Console (Putaran Bersih UI/UX #19,
// B-1033/B-1034/B-1035). Lane 1 Sensus #19 menemukan tiga nilai warna
// bawaan preflight Tailwind yang hidup di CSS produksi di luar kunci
// token:
//   B-1033 — warna placeholder preflight #9ca3af (gray-400 bawaan)
//     benar-benar melukis 38/65 input ber-placeholder yang tidak
//     membawa utilitas placeholder: — harus menjadi token text-muted.
//   B-1034 — variabel bawaan cincin --tw-ring-color #3b82f680
//     (blue-500 bawaan @ 50%) — laten; harus menjadi aksen token @ 50%.
//   B-1035 — warna batas bawaan preflight #e5e7eb (gray-200) pada
//     reset `border: 0 solid` — laten; harus menjadi token border.
//
// Kunci di sini BUKAN tempelan string pada sumber saja: CSS basis
// benar-benar dibangkitkan memakai plugin Tailwind + config repo yang
// sebenarnya (tanpa mock), lalu nilai efektif preflight-nya diperiksa.
// Menaikkan versi Tailwind atau mengubah config yang mengembalikan
// nilai bawaan mana pun akan memerahkan spec ini. Nilai token dibaca
// dari tailwind.config.js (pola kontras-token.spec.ts), bukan disalin
// sebagai angka lepas.
//
// Migrasi Tailwind v4 (23 Nov 2026, PR Dependabot #4): mekanisme
// bawaannya berubah dan kunci ini menyesuaikan jalurnya, bukan
// nilainya — preflight v4 tidak lagi membaca gray-400 (placeholder
// kini color-mix currentcolor; yang melukis placeholder tetap aturan
// basis index.css), tidak lagi menetapkan warna batas bawaan (dipulihkan
// lewat aturan universal @layer base di index.css, resep resmi panduan
// upgrade v4), dan warna cincin bawaan dipulihkan lewat variabel tema
// --default-ring-color. Harness kini memproses index.css yang
// sebenarnya — artefak yang sama dengan produksi.
//
// cwd saat vitest berjalan adalah direktori web/.
const configTekst = readFileSync(join(process.cwd(), 'tailwind.config.js'), 'utf8');
const cssSumber = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');

const hexBerkunci = (kunci: string): string => {
  // Kunci config ada yang tertulis berpetik ('text-muted') dan ada yang
  // tidak (border) — terima kedua bentuknya.
  const m = configTekst.match(new RegExp(`'?${kunci}'?:\\s*'(#[0-9A-Fa-f]{6})'`));
  if (!m) throw new Error(`token ${kunci} tidak ditemukan di tailwind.config.js`);
  return m[1].toLowerCase();
};

const hexDefaultDi = (grup: string): string => {
  const m = configTekst.match(new RegExp(`${grup}:\\s*\\{[^}]*?DEFAULT:\\s*'(#[0-9A-Fa-f]{6})'`));
  if (!m) throw new Error(`DEFAULT pada grup ${grup} tidak ditemukan di tailwind.config.js`);
  return m[1].toLowerCase();
};

const rgbSpasi = (hex: string): string => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ');
};

const TEXT_MUTED = hexBerkunci('text-muted');
const BORDER_TOKEN = hexBerkunci('border');
const ACCENT = hexDefaultDi('accent');

describe('preflight token — jangkar config (B-1033, B-1034, B-1035)', () => {
  it('B-1033: gray-400 yang dibaca preflight untuk placeholder diselaraskan ke text-muted', () => {
    // Preflight Tailwind membangkitkan warna placeholder dari
    // theme(colors.gray.400) — satu-satunya jalur sumber yang
    // menghapus #9ca3af dari CSS produksi tanpa menyunting 38 situs.
    const m = configTekst.match(/gray:\s*\{\s*400:\s*'(#[0-9A-Fa-f]{6})'/);
    expect(m, 'remap gray.400 tidak ditemukan di tailwind.config.js').not.toBeNull();
    expect(m?.[1].toLowerCase()).toBe(TEXT_MUTED);
  });

  it('B-1034: ringColor.DEFAULT adalah aksen token', () => {
    expect(hexDefaultDi('ringColor')).toBe(ACCENT);
  });

  it('B-1035: borderColor.DEFAULT adalah token border', () => {
    expect(hexDefaultDi('borderColor')).toBe(BORDER_TOKEN);
  });

  it('B-1033: lapisan basis index.css menetapkan warna placeholder dari token yang sama', () => {
    const blokBasis = cssSumber.match(/@layer base \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(blokBasis).toContain('::placeholder');
    expect(blokBasis.toLowerCase()).toContain(`color: ${TEXT_MUTED}`);
  });

  it('B-1035: lapisan basis index.css menetapkan warna batas bawaan dari token border', () => {
    // Jalur v4 untuk B-1035 (lihat catatan migrasi di kepala berkas):
    // aturan universal di @layer base index.css, bukan lagi preflight.
    expect(cssSumber).toContain('::file-selector-button');
    expect(cssSumber.toLowerCase()).toContain(`border-color: ${BORDER_TOKEN}`);
  });

  it('B-1034: tema CSS index.css menetapkan --default-ring-color ke aksen @ 50%', () => {
    expect(cssSumber).toContain(
      `--default-ring-color: rgb(${rgbSpasi(ACCENT)} / 0.5)`,
    );
  });
});

describe('preflight token — CSS basis yang dibangkitkan Tailwind', () => {
  let css = '';

  beforeAll(async () => {
    // Tailwind v4: plugin PostCSS tidak lagi menerima config sebagai
    // argumen. Yang diproses adalah index.css yang sebenarnya (impor
    // + @config + lapisan basis repo) — CSS yang sama dengan yang
    // dikirim ke produksi, dibangkitkan tanpa mock.
    const hasil = await postcss([tailwindPostcss()]).process(cssSumber, {
      from: join(process.cwd(), 'src/index.css'),
    });
    css = hasil.css.toLowerCase();
  }, 60000);

  it('B-1033: aturan placeholder yang efektif memakai text-muted, bukan #9ca3af', () => {
    // Preflight v4 melukis ::placeholder dengan color-mix currentcolor;
    // aturan basis index.css (spesifisitas lebih tinggi, urutan lebih
    // akhir di lapisan yang sama) yang menang dan melukis text-muted.
    const aturan = css.match(/input::placeholder[^{]*\{([^}]*)\}/);
    expect(aturan, 'aturan placeholder index.css tidak ditemukan di CSS terbit').not.toBeNull();
    expect(aturan?.[1]).toContain(`color: ${TEXT_MUTED}`);
    expect(css).not.toContain('#9ca3af');
  });

  it('B-1035: warna batas bawaan yang efektif memakai token border, bukan #e5e7eb', () => {
    // Salah satu aturan universal lapisan basis harus membawa
    // border-color token (aturan index.css; aturan preflight v4
    // sendiri tidak menetapkan warna batas sama sekali).
    const aturanUniversal = [
      ...css.matchAll(/\*,\s*::after,\s*::before,\s*::backdrop,\s*::file-selector-button\s*\{([^}]*)\}/g),
    ];
    expect(
      aturanUniversal.some((m) => m[1].includes(`border-color: ${BORDER_TOKEN}`)),
      'aturan universal ber-border-color token tidak ditemukan di CSS terbit',
    ).toBe(true);
    expect(css).not.toContain('#e5e7eb');
  });

  it('B-1034: warna cincin bawaan adalah aksen @ 50%, bukan blue-500 bawaan', () => {
    // Utilitas cincin v4 membaca var(--tw-ring-color, <bawaan>) —
    // bawaannya harus aksen @ 50% dari --default-ring-color.
    expect(css).toContain(`--tw-ring-color, rgb(${rgbSpasi(ACCENT)} / 0.5)`);
    expect(css).not.toContain('rgb(59 130 246');
    expect(css).not.toContain('#3b82f6');
  });
});
