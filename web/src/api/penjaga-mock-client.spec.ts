import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// B-1541: factory mock api/client yang parsial adalah jebakan senyap.
// Vitest melempar "No \"X\" export is defined on the \".../api/client\"
// mock" hanya saat binding yang hilang benar-benar DIAKSES kode yang
// diuji — dan bila akses itu terjadi di dalam promise yang tak ditunggu
// (mis. catch pada hook bersama seperti useGatewayStatus), kegagalannya
// berbentuk unhandled rejection: semua tes individual "lulus", hanya
// exit code suite yang berubah (terbukti build Buildkite #52, B-1540).
// Penjaga ini memindai mekanis setiap factory mock api/client di semua
// berkas spec dan mewajibkan factory menyediakan SEMUA ekspor runtime
// client.ts (atau menyebar hasil await importOriginal() /
// await vi.importActual() modul yang dimock sehingga lengkap menurut
// konstruksi — B-1913: spread lain, mis. {...{ api: {} }}, TIDAK
// dihitung lengkap dan tetap dihitung kurang). Ekspor masa depan
// client.ts otomatis ikut diwajibkan karena daftar ekspor dibaca dari
// client.ts sendiri.

const AKAR_SRC = join(process.cwd(), 'src');
const BERKAS_CLIENT = join(AKAR_SRC, 'api', 'client.ts');

function semuaSpec(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) {
      if (nama === 'node_modules') continue;
      hasil.push(...semuaSpec(p));
    } else if (/\.(spec|test)\.(ts|tsx)$/.test(nama)) {
      hasil.push(p);
    }
  }
  return hasil;
}

// Ekspor runtime client.ts: `export class/function/const/let/var NAMA`
// plus re-ekspor bernama `export { A, B as C } from './x'` (fasad R6:
// ApiError/setCsrfToken kini re-ekspor dari inti.ts — tanpa mengikuti
// re-ekspor, penjaga diam-diam berhenti mewajibkannya di factory mock).
// Interface/type tidak ikut — keduanya terhapus saat runtime sehingga
// tidak bisa melempar sebagai binding mock yang hilang.
function eksporRuntimeClient(): string[] {
  const isi = readFileSync(BERKAS_CLIENT, 'utf-8');
  const nama = new Set<string>();
  for (const m of isi.matchAll(/^export\s+(?:class|function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) {
    nama.add(m[1]);
  }
  for (const m of isi.matchAll(/^export\s*\{([^}]*)\}\s*from\s*['"][^'"]+['"]/gm)) {
    for (const bagian of m[1].split(',')) {
      const b = bagian.trim();
      if (!b || b.startsWith('type ')) continue;
      const alias = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(b);
      nama.add(alias ? alias[1] : b);
    }
  }
  return [...nama].sort();
}

// Salinan teks dengan isi string/komentar dikosongkan (panjang dan
// baris dipertahankan) agar pencarian token kode tidak tertipu literal.
function bersihkan(s: string): string {
  const out = s.split('');
  const n = s.length;
  let i = 0;
  const kosongkan = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < n) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') {
      let j = s.indexOf('\n', i);
      if (j < 0) j = n;
      kosongkan(i, j);
      i = j;
    } else if (c === '/' && s[i + 1] === '*') {
      let j = s.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      kosongkan(i, j);
      i = j;
    } else if (c === "'" || c === '"') {
      const q = c;
      i++;
      const mulai = i;
      while (i < n) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === q) break;
        i++;
      }
      kosongkan(mulai, i);
      i++;
    } else if (c === '`') {
      i++;
      let kedalaman = 0;
      const mulai = i;
      while (i < n) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === '`' && kedalaman === 0) break;
        if (s[i] === '$' && s[i + 1] === '{') { kedalaman++; i += 2; continue; }
        if (s[i] === '}' && kedalaman > 0) kedalaman--;
        i++;
      }
      kosongkan(mulai, i);
      i++;
    } else {
      i++;
    }
  }
  return out.join('');
}

function pasanganKurung(clean: string, mulai: number): number {
  let kedalaman = 0;
  for (let i = mulai; i < clean.length; i++) {
    if (clean[i] === '{') kedalaman++;
    else if (clean[i] === '}') {
      kedalaman--;
      if (kedalaman === 0) return i;
    }
  }
  return -1;
}

interface EkspresiSpread {
  // Teks bersih (isi string dikosongkan) dan teks asli pada offset yang
  // sama; yang asli dibutuhkan untuk membaca jalur modul pada
  // vi.importActual('<jalur>') yang disebar langsung.
  clean: string;
  asli: string;
}

// Kunci level-1 objek literal pada teks bersih; kunci string dibaca
// dari teks asli (offset sejajar karena pembersihan mempertahankan
// panjang). Ekspresi spread level-1 dicatat terpisah (B-1913: bukan
// lagi boolean — hanya spread modul asli yang membuat factory
// lengkap, spread lain tidak mengkreditkan kunci apa pun).
function kunciLevelSatu(clean: string, asli: string, mulai: number, akhir: number): { kunci: string[]; spread: EkspresiSpread[] } {
  const kunci: string[] = [];
  const spread: EkspresiSpread[] = [];
  let kedalaman = 0;
  let i = mulai + 1;
  while (i < akhir) {
    const c = clean[i];
    if (c === '{' || c === '[' || c === '(') { kedalaman++; i++; continue; }
    if (c === '}' || c === ']' || c === ')') { kedalaman--; i++; continue; }
    if (kedalaman === 0) {
      if (clean.startsWith('...', i)) {
        // Tangkap ekspresi spread utuh sampai koma level-1 / akhir
        // objek; kunci di dalamnya (mis. {...{ api: {} }}) tidak
        // boleh ikut terhitung sebagai kunci level-1.
        const awalEkspresi = i + 3;
        let j = awalEkspresi;
        let dalamEkspresi = 0;
        while (j < akhir) {
          const cj = clean[j];
          if (cj === '{' || cj === '[' || cj === '(') dalamEkspresi++;
          else if (cj === '}' || cj === ']' || cj === ')') {
            if (dalamEkspresi === 0) break;
            dalamEkspresi--;
          } else if (cj === ',' && dalamEkspresi === 0) break;
          j++;
        }
        spread.push({ clean: clean.slice(awalEkspresi, j), asli: asli.slice(awalEkspresi, j) });
        i = j;
        continue;
      }
      if (c === "'" || c === '"') {
        const tutup = clean.indexOf(c, i + 1);
        if (tutup < 0 || tutup > akhir) break;
        const sesudah = clean.slice(tutup + 1, akhir).trimStart();
        if (sesudah.startsWith(':')) kunci.push(asli.slice(i + 1, tutup));
        i = tutup + 1;
        continue;
      }
      const m = /^[A-Za-z_$][\w$]*/.exec(clean.slice(i, akhir));
      if (m) {
        const sesudah = clean.slice(i + m[0].length, akhir).trimStart();
        if (sesudah.startsWith(':') || sesudah.startsWith(',') || sesudah.startsWith('(') || sesudah.startsWith('}') || sesudah === '') {
          kunci.push(m[0]);
        }
        i += m[0].length;
        continue;
      }
    }
    i++;
  }
  return { kunci, spread };
}

// Indeks sesudah '>' pasangan untuk generik yang dibuka di i
// (mis. vi.importActual<typeof import('...')>('...')); -1 bila gagal.
function lewatiGenerik(clean: string, i: number): number {
  let kedalaman = 0;
  for (let j = i; j < clean.length; j++) {
    if (clean[j] === '<') kedalaman++;
    else if (clean[j] === '>') {
      kedalaman--;
      if (kedalaman === 0) return j + 1;
    }
  }
  return -1;
}

// Jalur string argumen pertama panggilan vi.importActual yang namanya
// berakhir di sesudahNama, plus indeks sesudah kutip penutupnya;
// null bila bentuk panggilan tidak terbaca penjaga.
function jalurImportActual(
  clean: string,
  asli: string,
  sesudahNama: number,
): { jalur: string; sesudahArg: number } | null {
  let i = sesudahNama;
  while (i < clean.length && /\s/.test(clean[i])) i++;
  if (clean[i] === '<') {
    i = lewatiGenerik(clean, i);
    if (i < 0) return null;
    while (i < clean.length && /\s/.test(clean[i])) i++;
  }
  if (clean[i] !== '(') return null;
  i++;
  while (i < clean.length && /\s/.test(clean[i])) i++;
  const kutip = clean[i];
  if (kutip !== "'" && kutip !== '"') return null;
  const tutup = clean.indexOf(kutip, i + 1);
  if (tutup < 0) return null;
  return { jalur: asli.slice(i + 1, tutup), sesudahArg: tutup + 1 };
}

// B-1913: nama variabel yang terikat hasil await modul asli di badan
// factory sebelum objek yang dikembalikan —
// `const x = await vi.importActual('<jalurMock>')` (jalur wajib sama
// persis dengan modul yang dimock) atau `const x = await
// importOriginal()` (parameter pertama factory, nama bebas). Ikatan
// tanpa await menyebar Promise (tanpa kunci) sehingga tidak dihitung.
// Batas pemindaian teks: variabel ikatan yang ditimpa ulang sesudahnya
// (mis. `let actual = await io(); actual = {};`) tidak dilacak dan
// tetap dihitung lengkap — diterima, bukan celah yang dikejar.
function ikatanModulAsli(
  clean: string,
  asli: string,
  awal: number,
  akhir: number,
  jalurMock: string,
  namaImportOriginal: string | null,
): Set<string> {
  const ikatan = new Set<string>();
  const awalan = clean.slice(awal, akhir);
  // akhirPanggilan: indeks (di awalan) sesudah ')' penutup panggilan.
  // Ikatan hanya sah bila tidak ada lanjutan sesudah panggilan selain
  // kurung pembungkus dan `as T` (mis. `(await io()).api` atau
  // `await io().then(...)` bukan modul asli).
  const ikatDari = (indeksPanggilan: number, akhirPanggilan: number) => {
    const sebelum = awalan.slice(0, indeksPanggilan);
    const m = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(\(?)\s*await\s*(\(?)\s*$/.exec(sebelum);
    if (!m) return;
    const tutup = '\\s*\\)'.repeat(m[2].length + m[3].length);
    const ekor = new RegExp(`^${tutup}\\s*(?:as\\s+[^;\\n]+)?\\s*(?:;|\\n|$)`);
    if (ekor.test(awalan.slice(akhirPanggilan))) ikatan.add(m[1]);
  };
  for (const m of awalan.matchAll(/\bvi\s*\.\s*importActual\b/g)) {
    const hasil = jalurImportActual(clean, asli, awal + m.index + m[0].length);
    if (!hasil || hasil.jalur !== jalurMock) continue;
    const tutup = /^\s*\)/.exec(awalan.slice(hasil.sesudahArg - awal));
    if (tutup) ikatDari(m.index, hasil.sesudahArg - awal + tutup[0].length);
  }
  if (namaImportOriginal) {
    const pola = new RegExp(`(?<![\\w$])${namaImportOriginal.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
    for (const m of awalan.matchAll(pola)) {
      let i = m.index + m[0].length;
      while (i < awalan.length && /\s/.test(awalan[i])) i++;
      if (awalan[i] === '<') {
        i = lewatiGenerik(awalan, i);
        if (i < 0) continue;
      }
      const panggil = /^\s*\(\s*\)/.exec(awalan.slice(i));
      if (panggil) ikatDari(m.index, i + panggil[0].length);
    }
  }
  return ikatan;
}

// Pasangan ')' untuk '(' di mulai pada teks bersih; -1 bila gagal.
function pasanganTandaKurung(clean: string, mulai: number): number {
  let kedalaman = 0;
  for (let i = mulai; i < clean.length; i++) {
    if (clean[i] === '(') kedalaman++;
    else if (clean[i] === ')') {
      kedalaman--;
      if (kedalaman === 0) return i;
    }
  }
  return -1;
}

// B-1913: spread hanya lengkap menurut konstruksi bila ekspresinya
// variabel ikatan modul asli, atau langsung
// ...(await vi.importActual('<jalurMock>')) /
// ...(await importOriginal()). Spread lain (objek literal, variabel
// lain, modul lain, tanpa await) tidak mengkreditkan kunci apa pun.
function apakahSpreadModulAsli(
  spread: EkspresiSpread,
  ikatan: Set<string>,
  jalurMock: string,
  namaImportOriginal: string | null,
): boolean {
  let clean = spread.clean;
  let asli = spread.asli;
  const rapikan = () => {
    const awal = clean.length - clean.trimStart().length;
    const akhir = clean.trimEnd().length;
    clean = clean.slice(awal, akhir);
    asli = asli.slice(awal, akhir);
  };
  const kupasKurung = () => {
    rapikan();
    while (clean.startsWith('(') && pasanganTandaKurung(clean, 0) === clean.length - 1) {
      clean = clean.slice(1, -1);
      asli = asli.slice(1, -1);
      rapikan();
    }
  };
  kupasKurung();
  if (/^[A-Za-z_$][\w$]*$/.test(clean)) return ikatan.has(clean);
  if (!/^await\b/.test(clean)) return false;
  clean = clean.slice('await'.length);
  asli = asli.slice('await'.length);
  kupasKurung();
  const mActual = /^vi\s*\.\s*importActual\b/.exec(clean);
  if (mActual) {
    const hasil = jalurImportActual(clean, asli, mActual[0].length);
    return (
      hasil !== null &&
      hasil.jalur === jalurMock &&
      /^\s*\)\s*$/.test(clean.slice(hasil.sesudahArg))
    );
  }
  if (namaImportOriginal) {
    const mOriginal = new RegExp(`^${namaImportOriginal.replace(/\$/g, '\\$')}(?![\\w$])`).exec(clean);
    if (mOriginal) {
      let i = mOriginal[0].length;
      while (i < clean.length && /\s/.test(clean[i])) i++;
      if (clean[i] === '<') {
        i = lewatiGenerik(clean, i);
        if (i < 0) return false;
      }
      return /^\s*\(\s*\)\s*$/.test(clean.slice(i));
    }
  }
  return false;
}

interface TemuanFactory {
  lengkap: boolean;
  kurang: string[];
  masalah?: string;
}

// Klasifikasikan setiap vi.mock('<...api/client...>') dalam satu berkas.
function sensusFactory(isi: string, wajib: string[]): TemuanFactory[] {
  const clean = bersihkan(isi);
  const temuan: TemuanFactory[] = [];
  for (const m of clean.matchAll(/vi\.mock\s*\(/g)) {
    const p = m.index + m[0].length;
    const sm = /^\s*(['"])(.*?)\1/.exec(isi.slice(p, p + 200));
    if (!sm || !sm[2].includes('api/client')) continue;
    const sesudahPath = p + sm[0].length;
    const ekor = clean.slice(sesudahPath, sesudahPath + 4000);
    if (!/^\s*,/.test(ekor)) {
      temuan.push({ lengkap: false, kurang: [...wajib], masalah: 'tanpa factory (automock)' });
      continue;
    }
    const badan = ekor.slice(ekor.indexOf(',') + 1);
    // Panah factory adalah '=>' pertama di kedalaman kurung 0; panah
    // di dalam anotasi tipe parameter (importOriginal: () =>
    // Promise<...>) berada di dalam kurung parameter.
    let panah = -1;
    {
      let kedalaman = 0;
      for (let i = 0; i + 1 < badan.length; i++) {
        const c = badan[i];
        if (c === '(' || c === '[' || c === '{') kedalaman++;
        else if (c === ')' || c === ']' || c === '}') { if (--kedalaman < 0) break; }
        else if (kedalaman === 0 && c === '=' && badan[i + 1] === '>') { panah = i; break; }
      }
    }
    if (panah < 0) {
      temuan.push({ lengkap: false, kurang: [...wajib], masalah: 'factory tanpa arrow (bentuk tak terklasifikasi penjaga)' });
      continue;
    }
    const sisa = badan.slice(panah + 2);
    const sisaTrim = sisa.trimStart();
    const geser = (badan.length - sisa.length) + (sisa.length - sisaTrim.length);
    let awalObjek = -1;
    if (sisaTrim.startsWith('({')) {
      awalObjek = sesudahPath + ekor.indexOf(',') + 1 + geser + 1;
    } else if (sisaTrim.startsWith('{')) {
      const awalBlok = sesudahPath + ekor.indexOf(',') + 1 + geser;
      const akhirBlok = pasanganKurung(clean, awalBlok);
      const blok = clean.slice(awalBlok, akhirBlok < 0 ? undefined : akhirBlok + 1);
      const rm = /\breturn\s*\(?\s*\{/.exec(blok);
      if (rm) awalObjek = awalBlok + rm.index + rm[0].length - 1;
    }
    if (awalObjek < 0) {
      temuan.push({ lengkap: false, kurang: [...wajib], masalah: 'bentuk factory tak terklasifikasi penjaga' });
      continue;
    }
    const akhirObjek = pasanganKurung(clean, awalObjek);
    if (akhirObjek < 0) {
      temuan.push({ lengkap: false, kurang: [...wajib], masalah: 'kurung factory tak berpasangan' });
      continue;
    }
    const { kunci, spread } = kunciLevelSatu(clean, isi, awalObjek, akhirObjek);
    // Parameter pertama factory adalah importOriginal dari Vitest
    // (nama bebas, boleh bertipe); tanpa parameter tidak ada nama.
    const sebelumPanah = badan.slice(0, panah);
    const paramKurung = /\(\s*([A-Za-z_$][\w$]*)\s*(?::|,|\))/.exec(sebelumPanah);
    const paramPolos = /^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*$/.exec(sebelumPanah);
    const namaImportOriginal = paramKurung?.[1] ?? paramPolos?.[1] ?? null;
    const ikatan = ikatanModulAsli(clean, isi, sesudahPath, awalObjek, sm[2], namaImportOriginal);
    const spreadModulAsli = spread.some((s) =>
      apakahSpreadModulAsli(s, ikatan, sm[2], namaImportOriginal),
    );
    if (spreadModulAsli) {
      // Menyebar modul asli yang dimock: lengkap menurut konstruksi.
      // Spread lain jatuh ke hitungan kurang di bawah (B-1913).
      temuan.push({ lengkap: true, kurang: [] });
      continue;
    }
    const kurang = wajib.filter((w) => !kunci.includes(w));
    temuan.push({ lengkap: kurang.length === 0, kurang });
  }
  return temuan;
}

describe('penjaga mock api/client (B-1541)', () => {
  it('sensus ekspor runtime client.ts waras (penjaga tidak vakum)', () => {
    const wajib = eksporRuntimeClient();
    expect(wajib).toContain('api');
    expect(wajib).toContain('ApiError');
    // setCsrfToken hanya ada sebagai re-ekspor fasad dari inti.ts (R6):
    // terbaca di sini membuktikan penjaga mengikuti re-ekspor.
    expect(wajib).toContain('setCsrfToken');
    expect(wajib).not.toContain('OpsiRequest');
    expect(wajib).not.toContain('HasilSemuaHalaman');
  });

  it('penjaga tetap menggigit: factory tanpa ekspor re-ekspor ditandai kurang', () => {
    const wajib = eksporRuntimeClient();
    const temuan = sensusFactory(
      "vi.mock('../api/client', () => ({ api: {} }));",
      wajib,
    );
    expect(temuan).toHaveLength(1);
    expect(temuan[0].lengkap).toBe(false);
    expect(temuan[0].kurang).toContain('ApiError');
    expect(temuan[0].kurang).toContain('setCsrfToken');
  });

  it('penjaga tetap menggigit: spread objek literal bukan modul asli (B-1913)', () => {
    const wajib = eksporRuntimeClient();
    const temuan = sensusFactory(
      "vi.mock('../api/client', () => ({ ...{ api: {} } }));",
      wajib,
    );
    expect(temuan).toHaveLength(1);
    expect(temuan[0].lengkap).toBe(false);
    // Kunci di dalam spread literal tidak dikreditkan sama sekali.
    expect(temuan[0].kurang).toContain('api');
    expect(temuan[0].kurang).toContain('ApiError');
    expect(temuan[0].kurang).toContain('setCsrfToken');

    // Tanpa await yang disebar adalah Promise, bukan modul asli.
    const tanpaAwait = sensusFactory(
      "vi.mock('../api/client', async () => {" +
        " const actual = vi.importActual('../api/client');" +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(tanpaAwait).toHaveLength(1);
    expect(tanpaAwait[0].lengkap).toBe(false);
    expect(tanpaAwait[0].kurang).toContain('ApiError');
  });

  it('penjaga tetap menggigit: spread importActual modul lain bukan modul yang dimock (B-1913)', () => {
    const wajib = eksporRuntimeClient();
    const temuan = sensusFactory(
      "vi.mock('../api/client', async () => {" +
        " const actual = await vi.importActual('../api/lain');" +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(temuan).toHaveLength(1);
    expect(temuan[0].lengkap).toBe(false);
    expect(temuan[0].kurang).toContain('ApiError');
    expect(temuan[0].kurang).toContain('setCsrfToken');
  });

  it('spread modul asli lengkap: importActual modul yang dimock (B-1913)', () => {
    const wajib = eksporRuntimeClient();
    const temuan = sensusFactory(
      "vi.mock('../api/client', async () => {" +
        " const actual = await vi.importActual<typeof import('../api/client')>('../api/client');" +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(temuan).toHaveLength(1);
    expect(temuan[0].lengkap).toBe(true);
    expect(temuan[0].kurang).toEqual([]);

    const langsung = sensusFactory(
      "vi.mock('../api/client', async () =>" +
        " ({ ...(await vi.importActual('../api/client')), api: {} }));",
      wajib,
    );
    expect(langsung).toHaveLength(1);
    expect(langsung[0].lengkap).toBe(true);
    expect(langsung[0].kurang).toEqual([]);
  });

  it('spread modul asli lengkap: importOriginal terikat dan langsung (B-1913)', () => {
    const wajib = eksporRuntimeClient();
    const terikat = sensusFactory(
      "vi.mock('../api/client', async (importOriginal) => {" +
        ' const actual = await importOriginal();' +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(terikat).toHaveLength(1);
    expect(terikat[0].lengkap).toBe(true);
    expect(terikat[0].kurang).toEqual([]);

    const langsung = sensusFactory(
      "vi.mock('../api/client', async (importOriginal) =>" +
        ' ({ ...(await importOriginal()), api: {} }));',
      wajib,
    );
    expect(langsung).toHaveLength(1);
    expect(langsung[0].lengkap).toBe(true);
    expect(langsung[0].kurang).toEqual([]);

    // Parameter bertipe: panah anotasi () => Promise<...> di dalam
    // kurung parameter bukan panah factory.
    const bertipe = sensusFactory(
      "vi.mock('../api/client', async (importOriginal: () => Promise<Record<string, unknown>>) => {" +
        ' const actual = await importOriginal();' +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(bertipe).toHaveLength(1);
    expect(bertipe[0].lengkap).toBe(true);
    expect(bertipe[0].kurang).toEqual([]);
  });

  it('penjaga tetap menggigit: factory identifier tidak meminjam panah statement berikutnya (review Hartina #27)', () => {
    const wajib = eksporRuntimeClient();
    // Contoh persis bot: kurung tutup vi.mock pertama membuat
    // kedalaman negatif; pemindaian wajib berhenti di situ, bukan
    // menemukan panah factory vi.mock berikutnya dan lolos keliru.
    const temuan = sensusFactory(
      "vi.mock('../api/client', pabrik);\n" +
        "vi.mock('../lain', async (importOriginal) => ({ ...(await importOriginal()) }));",
      wajib,
    );
    expect(temuan).toHaveLength(1);
    expect(temuan[0].lengkap).toBe(false);
    expect(temuan[0].masalah).toBe(
      'factory tanpa arrow (bentuk tak terklasifikasi penjaga)',
    );
    expect(temuan[0].kurang).toContain('ApiError');
  });

  it('spread modul asli lengkap: alias importOriginal ber-$ dan await berkurung (review Hartina #27)', () => {
    const wajib = eksporRuntimeClient();
    const dolar = sensusFactory(
      "vi.mock('../api/client', async ($orig) => ({ ...(await $orig()) }));",
      wajib,
    );
    expect(dolar).toHaveLength(1);
    expect(dolar[0].lengkap).toBe(true);
    expect(dolar[0].kurang).toEqual([]);

    const dolarTerikat = sensusFactory(
      "vi.mock('../api/client', async ($orig) => {" +
        ' const actual = await $orig();' +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(dolarTerikat).toHaveLength(1);
    expect(dolarTerikat[0].lengkap).toBe(true);
    expect(dolarTerikat[0].kurang).toEqual([]);

    const berkurung = sensusFactory(
      "vi.mock('../api/client', async () => {" +
        " const actual = (await vi.importActual('../api/client')) as Record<string, unknown>;" +
        ' return { ...actual, api: {} }; });',
      wajib,
    );
    expect(berkurung).toHaveLength(1);
    expect(berkurung[0].lengkap).toBe(true);
    expect(berkurung[0].kurang).toEqual([]);
  });

  it('penjaga tetap menggigit: ikatan ekspresi turunan bukan modul asli (review Hartina #27)', () => {
    const wajib = eksporRuntimeClient();
    // Contoh persis bot: yang disebar hanya sub-objek api, bukan
    // modul asli utuh — ikatan tidak boleh dihitung lengkap.
    const turunan = [
      "vi.mock('../api/client', async () => {" +
        " const sub = (await vi.importActual('../api/client')).api;" +
        ' return { ...sub }; });',
      "vi.mock('../api/client', async (io) => {" +
        ' const sub = (await io()).api;' +
        ' return { ...sub }; });',
      "vi.mock('../api/client', async (io) => {" +
        ' const sub = await io().then((m) => m.api);' +
        ' return { ...sub }; });',
    ];
    for (const sumber of turunan) {
      const temuan = sensusFactory(sumber, wajib);
      expect(temuan).toHaveLength(1);
      expect(temuan[0].lengkap).toBe(false);
      expect(temuan[0].kurang).toContain('ApiError');
      expect(temuan[0].kurang).toContain('setCsrfToken');
    }
  });

  it('setiap factory mock api/client menyediakan semua ekspor runtime client.ts', () => {
    const wajib = eksporRuntimeClient();
    const pelanggar: string[] = [];
    let jumlahFactory = 0;
    for (const berkas of semuaSpec(AKAR_SRC)) {
      const isi = readFileSync(berkas, 'utf-8');
      if (!isi.includes('vi.mock')) continue;
      const rel = relative(process.cwd(), berkas);
      for (const t of sensusFactory(isi, wajib)) {
        jumlahFactory++;
        if (!t.lengkap) {
          pelanggar.push(t.masalah ? `${rel}: ${t.masalah}` : `${rel}: kurang ${t.kurang.join(', ')}`);
        }
      }
    }
    expect(jumlahFactory).toBeGreaterThan(100);
    expect(pelanggar).toEqual([]);
  });
});
