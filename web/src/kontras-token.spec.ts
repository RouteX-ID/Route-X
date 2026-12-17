import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Pengunci kontras pasangan token (Putaran Bersih UI/UX #5, Lane 1).
// Rasio dihitung dari nilai hex yang TERTULIS di tailwind.config.js —
// bukan angka tempel — memakai rumus luminansi relatif WCAG 2.x, agar
// perubahan token yang menjatuhkan pasangan teks×permukaan di bawah
// AA (4,5:1 untuk teks normal) tertangkap di CI.
//
// cwd saat vitest berjalan adalah direktori web/.
const configTekst = readFileSync(join(process.cwd(), 'tailwind.config.js'), 'utf8');

const blok = (nama: string): string => {
  const m = configTekst.match(new RegExp(`${nama}:\\s*\\{([^}]*)\\}`));
  if (!m) throw new Error(`blok token ${nama} tidak ditemukan di tailwind.config.js`);
  return m[1];
};

const hexDiBlok = (isi: string, kunci: string): string => {
  const m = isi.match(new RegExp(`${kunci}:\\s*'(#[0-9A-Fa-f]{6})'`));
  if (!m) throw new Error(`token ${kunci} tidak ditemukan`);
  return m[1];
};

const hexBerkunci = (kunci: string): string => {
  const m = configTekst.match(new RegExp(`'${kunci}':\\s*'(#[0-9A-Fa-f]{6})'`));
  if (!m) throw new Error(`token ${kunci} tidak ditemukan`);
  return m[1];
};

const rgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

const luminansi = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const rasioKontras = (depan: string, belakang: string): number => {
  const l1 = luminansi(depan);
  const l2 = luminansi(belakang);
  const [terang, gelap] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (terang + 0.05) / (gelap + 0.05);
};

// Campur warna beropasitas di atas alas (resep latar bertingkat seperti
// bg-rose-950/40 di atas permukaan dasar tema).
const campur = (hex: string, alfa: number, alas: string): string => {
  const f = rgb(hex);
  const b = rgb(alas);
  const hasil = f.map((v, i) => Math.round(alfa * v + (1 - alfa) * b[i]));
  return `#${hasil.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

const accent = blok('accent');
const rose = blok('rose');
const PUTIH = '#FFFFFF';
const bgBase = hexBerkunci('bg-base');

describe('kontras pasangan token — tombol utama (B-853)', () => {
  it('putih di atas accent (diam) memenuhi AA teks normal', () => {
    expect(rasioKontras(PUTIH, hexDiBlok(accent, 'DEFAULT'))).toBeGreaterThanOrEqual(4.5);
  });

  it('putih di atas accent-hover memenuhi AA teks normal', () => {
    // Basis pra-B-853: #1A7FE6 hanya 4,02:1 — label tombol utama 12–14px
    // jatuh di bawah AA tepat pada keadaan hover.
    expect(rasioKontras(PUTIH, hexDiBlok(accent, 'hover'))).toBeGreaterThanOrEqual(4.5);
  });

  it('putih di atas accent-active memenuhi AA teks normal', () => {
    expect(rasioKontras(PUTIH, hexDiBlok(accent, 'active'))).toBeGreaterThanOrEqual(4.5);
  });

  it('tangga hover berada di antara DEFAULT dan active (hover lebih gelap dari diam, active paling gelap)', () => {
    const lumDiam = luminansi(hexDiBlok(accent, 'DEFAULT'));
    const lumHover = luminansi(hexDiBlok(accent, 'hover'));
    const lumActive = luminansi(hexDiBlok(accent, 'active'));
    expect(lumHover).toBeLessThan(lumDiam);
    expect(lumHover).toBeGreaterThan(lumActive);
  });
});

describe('kontras pasangan token — resep bahaya bersama (B-854)', () => {
  it('teks rose-300 di atas rose-950/40 memenuhi AA', () => {
    const latar = campur(hexDiBlok(rose, '950'), 0.4, bgBase);
    expect(rasioKontras(hexDiBlok(rose, '300'), latar)).toBeGreaterThanOrEqual(4.5);
  });

  it('teks rose-300 di atas rose-900/60 (hover) memenuhi AA', () => {
    const latar = campur(hexDiBlok(rose, '900'), 0.6, bgBase);
    expect(rasioKontras(hexDiBlok(rose, '300'), latar)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('kontras token — cincin fokus aksen (B-896)', () => {
  // Semua kunci warna permukaan `bg-*` yang tertulis di config, diambil
  // mekanis (bukan daftar tempel) agar token permukaan baru ikut teruji.
  const permukaan = [...configTekst.matchAll(/'(bg-[a-z0-9-]+)':\s*'(#[0-9A-Fa-f]{6})'/g)].map(
    (m) => ({ kunci: m[1], hex: m[2] }),
  );
  const aksenPenuh = hexDiBlok(accent, 'DEFAULT');

  it('permukaan aplikasi tertangkap dari config (alas + surface + drawer)', () => {
    expect(permukaan.map((p) => p.kunci)).toEqual(
      expect.arrayContaining([
        'bg-base',
        'bg-sidebar',
        'bg-surface',
        'bg-surface-1',
        'bg-surface-2',
        'bg-surface-3',
        'bg-drawer',
      ]),
    );
  });

  it('cincin aksen PENUH memenuhi 3:1 indikator non-teks di semua permukaan alas', () => {
    // bg-surface-3 dikecualikan untuk aksen-PENUH karena pasangannya
    // 2,68:1 (fakta token, dikunci di test B-914); konteks surface-3
    // tidak lagi memakai aksen-penuh sebagai indikator fokus — ia
    // memakai accent-text yang teruji di test B-914 di bawah.
    for (const p of permukaan.filter((p) => p.kunci !== 'bg-surface-3')) {
      expect(
        rasioKontras(aksenPenuh, p.hex),
        `aksen penuh vs ${p.kunci}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('resep alfa /30–/60 yang diganti B-896 memang di bawah 3:1 di SEMUA permukaan', () => {
    // Bukti kebutuhan perbaikan: campuran alfa aksen di atas permukaan
    // mana pun tidak pernah mencapai ambang indikator non-teks 3:1
    // (terukur 1,29–2,10:1) — karena itu resep fokus beralfa dilarang.
    for (const p of permukaan) {
      for (const alfa of [0.3, 0.4, 0.5, 0.6]) {
        expect(
          rasioKontras(campur(aksenPenuh, alfa, p.hex), p.hex),
          `aksen/${alfa * 100} vs ${p.kunci}`,
        ).toBeLessThan(3);
      }
    }
  });

  it('B-914: cincin terang accent-text memenuhi 3:1 di SEMUA permukaan termasuk surface-3', () => {
    // B-896 menyatakan batas atas premis "tidak ada elemen fokusabel
    // beristirahat di surface-3" — premis itu terbantahkan (Toggle
    // tak-tercentang, tab aktif drawer Providers, tombol terpilih
    // CLIToolCard). Batas lama DICABUT dan diganti konstruksi numerik:
    // konteks surface-3 memakai cincin/outline accent-text (#5BACE6),
    // yang terukur >= 3:1 di atas SETIAP permukaan tema (minimum
    // 5,18:1 tepat di surface-3). Pasangan aksen-penuh x surface-3
    // tetap 2,68:1 secara token — dicatat di sini sebagai fakta yang
    // menjelaskan mengapa override konteks itu ada, bukan lagi izin.
    const rasioMentah = rasioKontras(aksenPenuh, hexBerkunci('bg-surface-3'));
    expect(rasioMentah).toBeGreaterThan(2.6);
    expect(rasioMentah).toBeLessThan(2.8);
    const aksenTeks = hexDiBlok(blok('accent'), 'text');
    for (const p of permukaan) {
      expect(
        rasioKontras(aksenTeks, p.hex),
        `accent-text vs ${p.kunci}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('B-914: override fokus surface-3 dan cincin Toggle terpasang di sumber', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('.bg-bg-surface-3:focus-visible');
    expect(css).toContain('outline-color: #5BACE6');
    const toggle = readFileSync(join(process.cwd(), 'src/components/common/Toggle.tsx'), 'utf8');
    expect(toggle).toContain('ring-accent-text');
  });
});

describe('sapuan sumber — resep fokus aksen beralfa (B-896)', () => {
  const kumpulkan = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const penuh = join(dir, e.name);
      return e.isDirectory() ? kumpulkan(penuh) : [penuh];
    });

  it('tidak ada resep fokus ring-accent beralfa tersisa di berkas produksi web/src', () => {
    const akar = join(process.cwd(), 'src');
    const pelanggaran: string[] = [];
    for (const berkas of kumpulkan(akar)) {
      if (!/\.tsx?$/.test(berkas) || berkas.includes('.spec.')) continue;
      readFileSync(berkas, 'utf8')
        .split('\n')
        .forEach((baris, i) => {
          for (const m of baris.matchAll(/ring-accent\/\d+/g)) {
            // Beralfa hanya terlarang sebagai resep FOKUS: varian
            // focus/focus-visible pada rantai kelas yang sama (teks
            // sebelum kemunculan di baris itu). Kemunculan tanpa varian
            // fokus — keadaan terbuka Select (berpasangan border-accent
            // penuh) — di luar larangan ini.
            if (/focus(-visible)?:/.test(baris.slice(0, m.index))) {
              pelanggaran.push(`${berkas.slice(akar.length + 1)}:${i + 1}`);
            }
          }
        });
    }
    expect(pelanggaran).toEqual([]);
  });
});

describe('kontras token — cincin fokus galat (B-900)', () => {
  // Saudara kelas B-896 dari keluarga GALAT: pada keadaan galat, Select
  // dan Login mengganti cincin fokusnya dengan status-error BERalfa
  // (/30 = 1,61:1; /40 = 1,95:1 vs bg-surface-1) — di bawah ambang 3:1
  // indikator non-teks yang sama. Warna galat PENUH di pohon yang sama
  // terbukti 5,64:1 vs bg-surface-1.
  const permukaan = [...configTekst.matchAll(/'(bg-[a-z0-9-]+)':\s*'(#[0-9A-Fa-f]{6})'/g)].map(
    (m) => ({ kunci: m[1], hex: m[2] }),
  );
  const galatPenuh = hexDiBlok(blok('status'), 'error');

  it('cincin galat PENUH memenuhi 3:1 indikator non-teks di SEMUA permukaan (tanpa pengecualian)', () => {
    // Berbeda dari aksen (2,68:1 vs surface-3): galat penuh paling
    // rendah 4,39:1 (vs bg-surface-3) — himpunan alas utuh, tanpa
    // pengecualian terdokumentasi.
    for (const p of permukaan) {
      expect(
        rasioKontras(galatPenuh, p.hex),
        `galat penuh vs ${p.kunci}`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('resep alfa /30 dan /40 yang diganti B-900 memang di bawah 3:1 di SEMUA permukaan', () => {
    // Bukti kebutuhan perbaikan: campuran alfa galat di atas permukaan
    // mana pun tidak pernah mencapai 3:1 (terukur 1,56–1,99:1).
    for (const p of permukaan) {
      for (const alfa of [0.3, 0.4]) {
        expect(
          rasioKontras(campur(galatPenuh, alfa, p.hex), p.hex),
          `galat/${alfa * 100} vs ${p.kunci}`,
        ).toBeLessThan(3);
      }
    }
  });
});

describe('sapuan sumber — resep fokus beralfa WARNA APA PUN (B-900, generalisasi B-896)', () => {
  const kumpulkan = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const penuh = join(dir, e.name);
      return e.isDirectory() ? kumpulkan(penuh) : [penuh];
    });

  it('tidak ada resep fokus ring beralfa dari keluarga warna mana pun tersisa di berkas produksi web/src', () => {
    // Sapuan B-896 hanya melarang keluarga AKSEN; saudara sekelasnya
    // dari keluarga galat (B-900) lolos dua putaran. Sapuan ini menutup
    // KELASNYA: cincin fokus (varian focus/focus-visible pada rantai
    // kelas yang sama) tidak boleh beralfa untuk warna apa pun —
    // terbukti numerik di atas bahwa campuran alfa tidak pernah
    // mencapai 3:1 sebagai indikator tunggal. Kemunculan beralfa TANPA
    // varian fokus (keadaan terbuka Select, cincin dekoratif statis)
    // di luar larangan ini.
    const akar = join(process.cwd(), 'src');
    const pelanggaran: string[] = [];
    for (const berkas of kumpulkan(akar)) {
      if (!/\.tsx?$/.test(berkas) || berkas.includes('.spec.')) continue;
      readFileSync(berkas, 'utf8')
        .split('\n')
        .forEach((baris, i) => {
          for (const m of baris.matchAll(/ring-[a-z0-9-]+\/\d+/g)) {
            if (/focus(-visible)?:/.test(baris.slice(0, m.index))) {
              pelanggaran.push(`${berkas.slice(akar.length + 1)}:${i + 1}`);
            }
          }
        });
    }
    expect(pelanggaran).toEqual([]);
  });
});

describe('kontras pasangan token — lencana & placeholder (B-855, B-856)', () => {
  it('text-secondary di atas bg-surface-3 memenuhi AA (lencana keluarga model)', () => {
    expect(
      rasioKontras(hexBerkunci('text-secondary'), hexBerkunci('bg-surface-3')),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('text-muted penuh di atas bg-surface-2 memenuhi AA (standar placeholder)', () => {
    expect(
      rasioKontras(hexBerkunci('text-muted'), hexBerkunci('bg-surface-2')),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('kontras efektif — redaman opacity utuh pada konten terbaca (B-1064)', () => {
  // Lane 4 K-12 Putaran #19: tiga permukaan menurunkan SELURUH konten
  // terbaca dengan opacity utuh — KuotaSesiPanel opacity-60 di atas
  // drawer, CredentialsTab opacity-70, CLIToolCard opacity-75 di atas
  // base. Metode pasangan token polos di atas tidak pernah menangkap
  // komposit ini. Perbaikan: redaman dihapus; keadaan nonaktif tetap
  // dikodekan penanda non-warna (lencana "Nonaktif"/"Standby"/"Belum
  // Ada"), dan teks terbaca memakai token PENUH yang lulus AA.
  const drawer = hexBerkunci('bg-drawer');
  const base = hexBerkunci('bg-base');
  const surface2 = hexBerkunci('bg-surface-2');
  const sekunder = hexBerkunci('text-secondary');
  const redup = hexBerkunci('text-muted');
  const primer = hexBerkunci('text-primary');
  // Latar efektif baris CredentialsTab: bg-surface-2 beralfa di atas drawer.
  const latarSesi = campur(surface2, 0.2, drawer);
  const latarKred = campur(surface2, 0.15, drawer);

  it('bukti kebutuhan: komposit opacity lama gugur AA untuk teks redup di ketiga permukaan', () => {
    expect(rasioKontras(campur(redup, 0.6, drawer), drawer)).toBeLessThan(4.5);
    expect(rasioKontras(campur(redup, 0.7, latarSesi), latarSesi)).toBeLessThan(4.5);
    expect(rasioKontras(campur(redup, 0.75, base), base)).toBeLessThan(4.5);
    // Teks persen kuota berwarna pun gugur oleh opacity-60 (merah 2,91:1).
    expect(rasioKontras(campur(hexDiBlok(blok('red'), '400'), 0.6, drawer), drawer)).toBeLessThan(4.5);
  });

  it('KuotaSesiPanel: token penuh di atas drawer memenuhi AA (sekunder 8,78 / redup 5,82 / primer 14,58)', () => {
    expect(rasioKontras(sekunder, drawer)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(redup, drawer)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(primer, drawer)).toBeGreaterThanOrEqual(4.5);
    // Teks persen berwarna (kelasTeksPersen) penuh di atas drawer.
    expect(rasioKontras(hexDiBlok(blok('emerald'), '400'), drawer)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(hexDiBlok(blok('amber'), '400'), drawer)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(hexDiBlok(blok('red'), '400'), drawer)).toBeGreaterThanOrEqual(4.5);
  });

  it('CredentialsTab: token penuh di atas latar efektif baris nonaktif memenuhi AA (redup ≥5,64)', () => {
    for (const latar of [latarSesi, latarKred]) {
      expect(rasioKontras(redup, latar)).toBeGreaterThanOrEqual(4.5);
      expect(rasioKontras(sekunder, latar)).toBeGreaterThanOrEqual(4.5);
      expect(rasioKontras(primer, latar)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('CLIToolCard: token penuh di atas base memenuhi AA (redup 6,00 / sekunder 9,05 / primer 15,03)', () => {
    expect(rasioKontras(redup, base)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(sekunder, base)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(primer, base)).toBeGreaterThanOrEqual(4.5);
  });

  it('sapuan sumber: tidak ada opacity utuh tersisa pada tiga permukaan konten terbaca itu', () => {
    // Baris komentar disaring dulu: komentar B-1064 di berkas produk
    // menyebut kelas lamanya secara harfiah untuk dokumentasi.
    const tanpaKomentar = (isi: string) =>
      isi
        .split('\n')
        .filter((baris) => !/^\s*(\/\/|\*|\{\/\*)/.test(baris))
        .join('\n');
    const kuota = tanpaKomentar(
      readFileSync(join(process.cwd(), 'src/components/providers/KuotaSesiPanel.tsx'), 'utf8'),
    );
    expect(kuota).not.toContain('opacity-60');
    const kred = tanpaKomentar(
      readFileSync(join(process.cwd(), 'src/components/providers/CredentialsTab.tsx'), 'utf8') +
        readFileSync(join(process.cwd(), 'src/components/providers/FormTambahKredensial.tsx'), 'utf8') +
        readFileSync(join(process.cwd(), 'src/components/providers/KartuSesiOAuth.tsx'), 'utf8') +
        readFileSync(join(process.cwd(), 'src/components/providers/PoolKredensialStandar.tsx'), 'utf8'),
    );
    // Hanya dua baris nonaktif yang dikunci di sini; opacity keadaan
    // kontrol (hover:/disabled:) pada tombol BUKAN redaman konten dan
    // tidak memuat pola polos ' opacity-70' ini.
    expect(kred).not.toContain('opacity-70');
    const cli = tanpaKomentar(
      readFileSync(join(process.cwd(), 'src/components/cli/CLIToolCard.tsx'), 'utf8'),
    );
    expect(cli).not.toContain('opacity-75');
  });
});

describe('kontras efektif — redaman opacity pada teks status (B-1070, B-1074)', () => {
  // Sisa pola B-1064 yang lolos dari enumerasi #19: redaman opacity
  // pada TEKS STATUS (bukan kartu utuh) — latensi diagnostik
  // CLIToolCard dan lencana "Aktif" pada ubin egress terkunci
  // SettingsTab. Keduanya dihitung dengan model grup opacity yang
  // sama seperti B-1064: piksel opak di dalam grup = alfa*warna +
  // (1-alfa)*backdrop di belakang grup.
  const drawer = hexBerkunci('bg-drawer');
  const base = hexBerkunci('bg-base');
  const surface2 = hexBerkunci('bg-surface-2');
  const primer = hexBerkunci('text-primary');
  const aksenPenuh = hexDiBlok(blok('accent'), 'DEFAULT');
  const merah400 = hexDiBlok(blok('red'), '400');
  const merah500 = hexDiBlok(blok('red'), '500');
  const emerald400 = hexDiBlok(blok('emerald'), '400');
  const emerald500 = hexDiBlok(blok('emerald'), '500');
  // Latar kotak diagnostik: tint /10 di atas bg-base (akar kartu
  // tanpa bg sendiri, persis seperti yang dihitung sensus #20).
  const latarGagal = campur(merah500, 0.1, base);
  const latarOk = campur(emerald500, 0.1, base);
  // Latar ubin egress terkomposit penuh (di atas drawer): terpilih
  // bg-accent/10, biasa bg-surface-2/40.
  const ubinTerpilih = campur(aksenPenuh, 0.1, drawer);
  const ubinBiasa = campur(surface2, 0.4, drawer);

  it('B-1070 bukti kebutuhan: latensi cabang GAGAL @80% gugur AA (3,99:1)', () => {
    const teksLama = campur(merah400, 0.8, latarGagal);
    const rasioLama = rasioKontras(teksLama, latarGagal);
    expect(rasioLama).toBeLessThan(4.5);
    expect(rasioLama).toBeGreaterThanOrEqual(3.9);
    expect(rasioLama).toBeLessThan(4.1);
  });

  it('B-1070: latensi PENUH lulus AA di kedua cabang (gagal 5,48 / ok 7,68)', () => {
    const rasioGagal = rasioKontras(merah400, latarGagal);
    expect(rasioGagal).toBeGreaterThanOrEqual(4.5);
    expect(rasioGagal).toBeGreaterThanOrEqual(5.4);
    expect(rasioGagal).toBeLessThan(5.6);
    const rasioOk = rasioKontras(emerald400, latarOk);
    expect(rasioOk).toBeGreaterThanOrEqual(4.5);
    expect(rasioOk).toBeGreaterThanOrEqual(7.6);
    expect(rasioOk).toBeLessThan(7.8);
  });

  it('B-1074 bukti kebutuhan: lencana "Aktif" di dalam grup opacity-60 gugur AA (3,35:1)', () => {
    // Model grup opacity: teks putih dan bg aksen masing-masing
    // = 0,6*warna + 0,4*drawer.
    const teksLama = campur(PUTIH, 0.6, drawer);
    const bgLama = campur(aksenPenuh, 0.6, drawer);
    const rasioLama = rasioKontras(teksLama, bgLama);
    expect(rasioLama).toBeLessThan(4.5);
    expect(rasioLama).toBeGreaterThanOrEqual(3.3);
    expect(rasioLama).toBeLessThan(3.4);
  });

  it('B-1074: lencana "Aktif" PENUH lulus AA (putih atas aksen 4,78:1)', () => {
    const rasioBaru = rasioKontras(PUTIH, aksenPenuh);
    expect(rasioBaru).toBeGreaterThanOrEqual(4.5);
    expect(rasioBaru).toBeGreaterThanOrEqual(4.7);
    expect(rasioBaru).toBeLessThan(4.9);
  });

  it('B-1074: nama pool tetap lulus AA sesudah peredupan dipindah ke span kiri (5,69 / 5,79)', () => {
    // Nama + ikon kini diredupkan @60% pada span kiri saja, di atas
    // ubin yang terkomposit penuh — bukan lagi di dalam grup opacity
    // akar ubin. Nama pool terpilih 5,69:1, ubin biasa 5,79:1.
    expect(rasioKontras(campur(primer, 0.6, ubinTerpilih), ubinTerpilih)).toBeGreaterThanOrEqual(4.5);
    expect(rasioKontras(campur(primer, 0.6, ubinBiasa), ubinBiasa)).toBeGreaterThanOrEqual(4.5);
  });

  it('B-1074: ikon Globe non-teks @60% tetap di atas ambang 3:1 (3,21 / 3,22)', () => {
    const ikon = hexDiBlok(blok('accent'), 'text');
    expect(rasioKontras(campur(ikon, 0.6, ubinTerpilih), ubinTerpilih)).toBeGreaterThanOrEqual(3);
    expect(rasioKontras(campur(ikon, 0.6, ubinBiasa), ubinBiasa)).toBeGreaterThanOrEqual(3);
  });

  it('sapuan sumber: span latensi CLIToolCard tidak lagi ber-opacity-80', () => {
    const tanpaKomentar = (isi: string) =>
      isi
        .split('\n')
        .filter((baris) => !/^\s*(\/\/|\*|\{\/\*)/.test(baris))
        .join('\n');
    const cli = tanpaKomentar(
      readFileSync(join(process.cwd(), 'src/components/cli/CLIToolCard.tsx'), 'utf8'),
    );
    expect(cli).not.toContain('opacity-80');
  });

  it('sapuan sumber: akar ubin egress SettingsTab tidak lagi ber-opacity-60; redaman hanya di span kiri', () => {
    // B-1074: 'cursor-not-allowed opacity-60' pada akar ubin membuat
    // SELURUH isi ubin — termasuk lencana "Aktif" — ikut meredup.
    // Perbaikan memindahkan opacity-60 ke span kiri (ikon + nama)
    // sehingga lencana keluar dari grup opacity. Kunci strukturnya:
    // (a) pola akar lama hilang; (b) opacity-60 muncul tepat 2×
    // (satu per ubin) dan keduanya pada baris span kiri.
    const tanpaKomentar = (isi: string) =>
      isi
        .split('\n')
        .filter((baris) => !/^\s*(\/\/|\*|\{\/\*)/.test(baris))
        .join('\n');
    const tab = tanpaKomentar(
      readFileSync(join(process.cwd(), 'src/components/providers/SettingsTab.tsx'), 'utf8'),
    );
    expect(tab).not.toContain('cursor-not-allowed opacity-60');
    const barisRedam = tab.split('\n').filter((baris) => baris.includes('opacity-60'));
    expect(barisRedam).toHaveLength(2);
    for (const baris of barisRedam) {
      expect(baris).toContain('flex items-center gap-1.5 min-w-0');
    }
  });
});
