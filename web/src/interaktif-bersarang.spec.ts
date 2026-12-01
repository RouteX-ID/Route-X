import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '@babel/parser';
import { describe, expect, it } from 'vitest';

// Pengunci kelas interaktif-bersarang (Putaran Bersih UI/UX #10,
// B-903). Sensus AST Lane 5 putaran itu menemukan tepat SATU pola
// ketat di seluruh aplikasi — <Button> asli dirender di dalam
// <a href="#/cli"> di AdvancedSettingsTab — dari 4.122 elemen JSX.
// Asersi ini menutup KELASNYA secara permanen dengan definisi yang
// sama: sebuah elemen interaktif (tag button/Button/a/Link, elemen
// ber-role interaktif, atau pembawa onClick) tidak boleh menjadi
// keturunan elemen button/Button/a/Link.
//
// Konstruksi yang SUDAH DIPUTUSKAN dan bukan pelanggaran kelas ini:
// baris Webhooks ber-role="button" yang memuat tombol (B-878) —
// pembungkusnya div, bukan elemen button/a natif, dan aktivasi dari
// keturunannya dijaga terbukti (penjaga target + stopPropagation).
// Batas metode yang dinyatakan: AST per berkas — bersarang LINTAS
// komponen (komponen interaktif dirender di dalam komponen lain
// yang membungkusnya menjadi tombol/tautan) tidak terlihat dari
// satu berkas; nilai role yang dirakit dinamis juga di luar sapuan
// (hanya literal yang dinilai).
//
// Mesin AST: semula API compiler TypeScript (ts.createSourceFile).
// TypeScript 7 (PR #45) menghapus API compiler klasik itu dari
// paketnya — akar paket kini hanya mengekspor string versi dan API
// "unstable/" — sehingga mesin diganti ke @babel/parser. Definisi
// kelas, cakupan sapuan, dan asersi TIDAK berubah; yang diganti
// hanya cara memperoleh AST-nya.
//
// cwd saat vitest berjalan adalah direktori web/.
const TAG_INTERAKTIF = new Set(['button', 'Button', 'a', 'Link']);
const TAG_LELUHUR_TERLARANG = new Set(['button', 'Button', 'a', 'Link']);
const PERAN_INTERAKTIF = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'switch',
  'checkbox',
  'radio',
  'option',
]);

// Bentuk simpul AST minimum yang dipakai penjaga ini. @babel/parser
// tidak diimpor tipenya secara penuh; penjaga hanya membaca bidang
// di bawah ini, dinyatakan struktural supaya tetap terperiksa tipe.
interface Simpul {
  type: string;
  [kunci: string]: unknown;
}

const adalahSimpul = (nilai: unknown): nilai is Simpul =>
  typeof nilai === 'object' &&
  nilai !== null &&
  typeof (nilai as Simpul).type === 'string';

const kumpulkan = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const penuh = join(dir, e.name);
    return e.isDirectory() ? kumpulkan(penuh) : [penuh];
  });

const namaAtribut = (p: Simpul): string => {
  const nama = p.name as Simpul;
  if (nama.type === 'JSXIdentifier') return nama.name as string;
  if (nama.type === 'JSXNamespacedName') {
    return (nama.name as Simpul).name as string;
  }
  return '';
};

const namaTag = (el: Simpul): string => {
  const t = el.name as Simpul;
  if (t.type === 'JSXIdentifier') return t.name as string;
  if (t.type === 'JSXMemberExpression') {
    return (t.property as Simpul).name as string;
  }
  return '';
};

const atribut = (el: Simpul, nama: string): Simpul | undefined =>
  (el.attributes as Simpul[]).find(
    (p) => p.type === 'JSXAttribute' && namaAtribut(p) === nama,
  );

const nilaiPeran = (el: Simpul): string | null => {
  const attr = atribut(el, 'role');
  if (!attr || !adalahSimpul(attr.value)) return null;
  if (attr.value.type !== 'StringLiteral') return null;
  return attr.value.value as string;
};

const adalahInteraktif = (el: Simpul): boolean => {
  if (TAG_INTERAKTIF.has(namaTag(el))) return true;
  const peran = nilaiPeran(el);
  if (peran !== null && PERAN_INTERAKTIF.has(peran)) return true;
  return atribut(el, 'onClick') !== undefined;
};

const barisPembuka = (el: Simpul): number => {
  const loc = el.loc as { start: { line: number } } | null;
  return loc ? loc.start.line : 0;
};

// Anak simpul AST dari semua bidang sebuah simpul (atribut, isi,
// ekspresi) — setara penelusuran forEachChild pada mesin lama:
// JSX yang bersembunyi di dalam ekspresi atribut ikut tertelusur.
const anakSimpul = (node: Simpul): Simpul[] => {
  const anak: Simpul[] = [];
  for (const nilai of Object.values(node)) {
    if (adalahSimpul(nilai)) {
      anak.push(nilai);
    } else if (Array.isArray(nilai)) {
      for (const butir of nilai) {
        if (adalahSimpul(butir)) anak.push(butir);
      }
    }
  }
  return anak;
};

describe('sensus AST — interaktif bersarang (B-903)', () => {
  it('tidak ada elemen interaktif di dalam elemen button/a di berkas produksi web/src', () => {
    const akar = join(process.cwd(), 'src');
    const pelanggaran: string[] = [];

    const periksaBerkas = (berkas: string) => {
      const sf = parse(readFileSync(berkas, 'utf8'), {
        sourceType: 'module',
        plugins: ['jsx', 'typescript'],
      }) as unknown as Simpul;
      const relatif = berkas.slice(akar.length + 1);

      const telusur = (node: Simpul, diDalamTerlarang: boolean): void => {
        let untukAnak = diDalamTerlarang;
        if (node.type === 'JSXElement') {
          const pembuka = node.openingElement as Simpul;
          if (diDalamTerlarang && adalahInteraktif(pembuka)) {
            pelanggaran.push(
              `${relatif}:${barisPembuka(pembuka)} <${namaTag(pembuka)}>`,
            );
          }
          if (TAG_LELUHUR_TERLARANG.has(namaTag(pembuka))) {
            untukAnak = true;
          }
        }
        for (const anak of anakSimpul(node)) telusur(anak, untukAnak);
      };

      telusur(sf, false);
    };

    for (const berkas of kumpulkan(akar)) {
      if (!/\.tsx$/.test(berkas) || berkas.includes('.spec.')) continue;
      periksaBerkas(berkas);
    }
    expect(pelanggaran).toEqual([]);
  });
});
