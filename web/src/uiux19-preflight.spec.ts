import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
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
});

describe('preflight token — CSS basis yang dibangkitkan Tailwind', () => {
  let css = '';

  beforeAll(async () => {
    const urlConfig = pathToFileURL(join(process.cwd(), 'tailwind.config.js')).href;
    const configRepo = (await import(urlConfig)).default as Record<string, unknown>;
    // Konten mentah hanya sebagai pemicu utilitas ring-1/border agar
    // blok variabel bawaan cincin ikut ter-emit; config-nya sendiri
    // adalah config repo yang sebenarnya.
    const config = {
      ...configRepo,
      content: [{ raw: '<div class="ring-1 border"></div>' }],
    };
    const hasil = await postcss([tailwindcss(config)]).process(
      '@tailwind base; @tailwind utilities;',
      { from: undefined },
    );
    css = hasil.css.toLowerCase();
  }, 60000);

  it('B-1033: aturan placeholder preflight memakai text-muted, bukan #9ca3af', () => {
    const aturan = css.match(/input::placeholder,\s*textarea::placeholder\s*\{([^}]*)\}/);
    expect(aturan, 'aturan placeholder preflight tidak ditemukan').not.toBeNull();
    expect(aturan?.[1]).toContain(`color: ${TEXT_MUTED}`);
    expect(css).not.toContain('#9ca3af');
  });

  it('B-1035: reset batas preflight memakai token border, bukan #e5e7eb', () => {
    expect(css).toContain(`border-color: ${BORDER_TOKEN}`);
    expect(css).not.toContain('#e5e7eb');
  });

  it('B-1034: variabel bawaan cincin adalah aksen @ 50%, bukan blue-500 bawaan', () => {
    expect(css).toContain(`--tw-ring-color: rgb(${rgbSpasi(ACCENT)} / 0.5)`);
    expect(css).not.toContain('rgb(59 130 246');
    expect(css).not.toContain('#3b82f6');
  });
});
