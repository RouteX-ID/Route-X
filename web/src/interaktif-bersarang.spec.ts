import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';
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

const kumpulkan = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const penuh = join(dir, e.name);
    return e.isDirectory() ? kumpulkan(penuh) : [penuh];
  });

const namaAtribut = (p: ts.JsxAttribute): string =>
  ts.isIdentifier(p.name) ? p.name.text : p.name.name.text;

const namaTag = (
  el: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): string => {
  const t = el.tagName;
  if (ts.isIdentifier(t)) return t.text;
  if (ts.isPropertyAccessExpression(t)) return t.name.text;
  return '';
};

const atribut = (
  el: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
  nama: string,
): ts.JsxAttribute | undefined =>
  el.attributes.properties.find(
    (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && namaAtribut(p) === nama,
  );

const nilaiPeran = (
  el: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): string | null => {
  const attr = atribut(el, 'role');
  if (!attr || !attr.initializer || !ts.isStringLiteral(attr.initializer)) {
    return null;
  }
  return attr.initializer.text;
};

const adalahInteraktif = (
  el: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
): boolean => {
  if (TAG_INTERAKTIF.has(namaTag(el))) return true;
  const peran = nilaiPeran(el);
  if (peran !== null && PERAN_INTERAKTIF.has(peran)) return true;
  return atribut(el, 'onClick') !== undefined;
};

describe('sensus AST — interaktif bersarang (B-903)', () => {
  it('tidak ada elemen interaktif di dalam elemen button/a di berkas produksi web/src', () => {
    const akar = join(process.cwd(), 'src');
    const pelanggaran: string[] = [];

    const periksaBerkas = (berkas: string) => {
      const sf = ts.createSourceFile(
        berkas,
        readFileSync(berkas, 'utf8'),
        ts.ScriptTarget.Latest,
        /* setParentNodes */ true,
        ts.ScriptKind.TSX,
      );
      const relatif = berkas.slice(akar.length + 1);

      const telusur = (node: ts.Node, diDalamTerlarang: boolean): void => {
        let untukAnak = diDalamTerlarang;
        let pembuka: ts.JsxOpeningElement | ts.JsxSelfClosingElement | null =
          null;
        if (ts.isJsxElement(node)) pembuka = node.openingElement;
        if (ts.isJsxSelfClosingElement(node)) pembuka = node;

        if (pembuka) {
          if (diDalamTerlarang && adalahInteraktif(pembuka)) {
            const pos = sf.getLineAndCharacterOfPosition(pembuka.getStart());
            pelanggaran.push(`${relatif}:${pos.line + 1} <${namaTag(pembuka)}>`);
          }
          if (TAG_LELUHUR_TERLARANG.has(namaTag(pembuka))) {
            untukAnak = true;
          }
        }
        node.forEachChild((anak) => telusur(anak, untukAnak));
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
