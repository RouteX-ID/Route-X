import { describe, it, expect, afterEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { kamusId, type KunciBahasa } from './kamus-id';
import { kamusEn } from './kamus-en';
import { aturBahasaAktif, bahasaAktif, localeAktif, t, tJamak } from './inti';
import { formatAngka } from '../formatToken';
import { formatWaktu } from '../formatWaktu';

// PR-I1: penjaga paritas kamus i18n. tsc menegakkan paritas kunci
// (Record<KunciBahasa, string>); spec ini menegakkan yang tidak bisa
// dilihat compiler: nilai en tidak kosong, placeholder identik,
// tidak ada kunci mati, dan tidak ada t('...') berkunci asing.

const placeholder = (teks: string): string[] =>
  [...teks.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function berkasProduksi(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const path = join(dir, nama);
    if (statSync(path).isDirectory()) hasil.push(...berkasProduksi(path));
    else if (/\.(ts|tsx)$/.test(nama) && !nama.includes('.spec.'))
      hasil.push(path);
  }
  return hasil;
}

afterEach(() => aturBahasaAktif('id'));

describe('paritas kamus i18n (PR-I1)', () => {
  it('nilai en tidak ada yang kosong', () => {
    for (const [kunci, nilai] of Object.entries(kamusEn)) {
      expect(nilai.trim(), `en kosong: ${kunci}`).not.toBe('');
    }
  });

  it('placeholder {nama} id dan en identik per kunci', () => {
    for (const kunci of Object.keys(kamusId) as KunciBahasa[]) {
      expect(placeholder(kamusEn[kunci]), kunci).toEqual(
        placeholder(kamusId[kunci]),
      );
    }
  });

  it('tidak ada kunci mati dan tidak ada kunci asing di kode produksi', () => {
    const src = join(process.cwd(), 'src');
    const terpakai = new Set<string>();
    for (const berkas of berkasProduksi(src)) {
      if (berkas.includes(join('lib', 'bahasa'))) continue;
      const isi = readFileSync(berkas, 'utf8');
      for (const m of isi.matchAll(
        /(?:\bt|\btJamak|terjemah)\(\s*'([\w.]+)'/g,
      )) {
        terpakai.add(m[1]);
      }
      // Kunci sebagai nilai data (mis. ITEMS MobileNav name: 'navigasi.*')
      for (const m of isi.matchAll(
        /'((?:navigasi|umum|palet|login|pengaturan|dasbor|observabilitas|penyedia|kunciApi|permintaan|perutean|egress|client|cli|pengguna|webhook|audit|kataSandi|anggaran|galatKlien)\.[\w]+)'/g,
      )) {
        terpakai.add(m[1]);
      }
    }
    const kunciKamus = new Set(Object.keys(kamusId));
    const mati = [...kunciKamus].filter((k) => !terpakai.has(k));
    const asing = [...terpakai].filter((k) => !kunciKamus.has(k));
    expect(mati, 'kunci kamus tak terpakai').toEqual([]);
    expect(asing, 'kunci dipakai tapi tak ada di kamus').toEqual([]);
  });

  it('bawaan Indonesia, interpolasi dan jamak bekerja dua bahasa', () => {
    expect(bahasaAktif()).toBe('id');
    expect(t('navigasi.dasbor')).toBe('Dasbor');
    expect(t('palet.konfigurasi', { nama: 'Claude Code' })).toBe(
      'Konfigurasi: Claude Code',
    );
    expect(tJamak('umum.hasilSatu', 'umum.hasilLain', 1)).toBe(
      '1 hasil ditemukan.',
    );
    aturBahasaAktif('en');
    expect(t('navigasi.dasbor')).toBe('Dashboard');
    expect(tJamak('umum.hasilSatu', 'umum.hasilLain', 1)).toBe(
      '1 result found.',
    );
    expect(tJamak('umum.hasilSatu', 'umum.hasilLain', 3)).toBe(
      '3 results found.',
    );
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('routex_bahasa')).toBe('en');
  });

  it('formatter mengikuti bahasa: id-ID vs en-GB 24 jam', () => {
    expect(localeAktif()).toBe('id-ID');
    expect(formatAngka(100000)).toBe('100.000');
    expect(formatWaktu(new Date(2026, 10, 20, 16, 7, 24))).toBe('16.07.24');
    aturBahasaAktif('en');
    expect(localeAktif()).toBe('en-GB');
    expect(formatAngka(100000)).toBe('100,000');
    // en-GB 24 jam: bukan 4:07:24 PM
    expect(formatWaktu(new Date(2026, 10, 20, 16, 7, 24))).toBe('16:07:24');
  });
});
