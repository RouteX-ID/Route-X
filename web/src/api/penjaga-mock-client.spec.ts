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
// client.ts (atau menyebar importOriginal sehingga lengkap menurut
// konstruksi). Ekspor masa depan client.ts otomatis ikut diwajibkan
// karena daftar ekspor dibaca dari client.ts sendiri.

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

// Kunci level-1 objek literal pada teks bersih; kunci string dibaca
// dari teks asli (offset sejajar karena pembersihan mempertahankan
// panjang). Spread level-1 dicatat terpisah.
function kunciLevelSatu(clean: string, asli: string, mulai: number, akhir: number): { kunci: string[]; spread: boolean } {
  const kunci: string[] = [];
  let spread = false;
  let kedalaman = 0;
  let i = mulai + 1;
  while (i < akhir) {
    const c = clean[i];
    if (c === '{' || c === '[' || c === '(') { kedalaman++; i++; continue; }
    if (c === '}' || c === ']' || c === ')') { kedalaman--; i++; continue; }
    if (kedalaman === 0) {
      if (clean.startsWith('...', i)) { spread = true; i += 3; continue; }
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
    const panah = badan.indexOf('=>');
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
    if (spread) {
      // Menyebar importOriginal: lengkap menurut konstruksi.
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
