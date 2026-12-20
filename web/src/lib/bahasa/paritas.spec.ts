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
      // Refaktor UI/UX Des 2026: ruang nama `model` (halaman Model & Harga).
      for (const m of isi.matchAll(
        /'((?:navigasi|umum|palet|login|pengaturan|dasbor|observabilitas|penyedia|kunciApi|permintaan|perutean|egress|client|cli|pengguna|webhook|audit|kataSandi|anggaran|galatKlien|model)\.[\w]+)'/g,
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

  // PR-I6: sensus residu nol. Teks tampil yang masih ditulis keras
  // dalam Bahasa Indonesia di luar kamus akan bocor apa adanya saat
  // bahasa Inggris aktif (kelas cacat "Memeriksa sesi…" di App.tsx
  // yang tertangkap sensus ini). Penjaga memindai teks JSX, atribut
  // placeholder/title/aria-label/alt literal (termasuk ekspresi
  // string dalam kurung kurawal), properti label/description data,
  // dan seluruh string literal argumen toast di kode produksi; kata
  // penanda kuat Indonesia di sana = residu. Nilai status internal
  // ('Aktif'/'Nonaktif' di statusKunci) dan cabang locale
  // formatWaktu bukan teks tampil mentah — labelnya diterjemahkan
  // di titik render — jadi di luar cakupan pindai ini.
  // Satu daftar penanda bersama untuk kedua penjaga (disposisi
  // Neon PR #171: salinan manualnya sempat melenceng antar blok).
  const KATA_PENANDA_ID =
    /\b(yang|dan|atau|tidak|untuk|dengan|dari|pada|akan|sudah|belum|harus|jika|saat|ketika|karena|tetapi|namun|juga|hanya|saja|lebih|semua|setiap|antara|melalui|memeriksa|memuat|gagal|berhasil|kesalahan|galat|pengaturan|pengguna|penyedia|permintaan|perutean|dasbor|kunci|kredensial|cadangan|pulihkan|silakan|masuk|keluar|tambah|hapus|simpan|batal|kembali|lanjut|kirim|daftar|keterangan|catatan|waktu|tanggal|jumlah|terbaru|kosong|tersedia|menunggu|selesai|perlu|wajib|contoh|ukuran|panjang|baru|lama|awal|akhir|pertama|lainnya|berikutnya|sebelumnya|sekarang|detik|menit|jam|hari|minggu|bulan|tahun|batas|anggaran|biaya|gratis|layanan|keamanan|akses|peran|anggota|berkas|unggah|unduh|salin|cari|temukan|saring|tampilkan|sembunyikan|buka|tutup|mulai|berhenti|coba|perbarui|aktifkan|nonaktifkan|izinkan|tolak|setujui|konfirmasi|peringatan|pemberitahuan|bantuan|tentang|kebijakan|privasi|syarat|ketentuan|setuju|sandi|kedaluwarsa|dicabut|terhubung|terputus|sesi)\b/i;

  it('sensus residu: nol teks Indonesia keras di luar kamus (PR-I6)', () => {
    const src = join(process.cwd(), 'src');
    const residu: string[] = [];
    for (const berkas of berkasProduksi(src)) {
      if (berkas.endsWith('kamus-id.ts') || berkas.endsWith('kamus-en.ts'))
        continue;
      const isi = readFileSync(berkas, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      const catat = (jenis: string, teks: string) => {
        if (KATA_PENANDA_ID.test(teks))
          residu.push(`${berkas} [${jenis}] ${teks.trim()}`);
      };
      // Teks JSX tanpa batas panjang/kelas karakter sempit (angka,
      // em-dash, &, kutip, kurung biasa sah di teks tampil, dan
      // paragraf panjang terlipat multi-baris oleh formatter —
      // whitespace dinormalkan dulu). Yang disaring hanya pecahan
      // kode/ternary yang spesifik: ; = [ ] backtick, awalan
      // ) : ?, atau pola ? ( — bukan kurung/baris baru menyeluruh
      // (disposisi Neon PR #171 ronde 2).
      for (const m of isi.matchAll(/>([^<>{}]+)</g)) {
        const teks = m[1].replace(/\s+/g, ' ').trim();
        if (teks.length < 3 || !/[A-Za-z]{3}/.test(teks)) continue;
        if (/[;=[\]`]|^\s*[):?]|\?\s*\(/.test(teks)) continue;
        catat('jsx', teks);
      }
      for (const m of isi.matchAll(
        /(?:placeholder|title|aria-label|alt)=(?:['"]([^'"]+)['"]|\{\s*['"`]([^'"`]+)['"`]\s*\})/g,
      ))
        catat('atribut', m[1] ?? m[2]);
      for (const m of isi.matchAll(
        /(?:label|description)\s*:\s*['"]([^'"]+)['"]/g,
      )) {
        if (/^[a-zA-Z]+\.[\w]+$/.test(m[1])) continue; // kunci kamus
        catat('label-data', m[1]);
      }
      // Metode toast produksi: success/error/info/warn. Seluruh
      // string literal di argumennya dipindai (bukan hanya argumen
      // pertama berkutip tunggal), panggilan t()/tJamak() disingkirkan.
      for (const m of isi.matchAll(
        /toast\.(?:success|error|info|warn(?:ing)?)\(/g,
      )) {
        const segmen = isi
          .slice(m.index + m[0].length, m.index + m[0].length + 600)
          .split(';\n')[0]
          .replace(/\bt(?:Jamak)?\([^)]*\)/g, '');
        for (const s of segmen.matchAll(/['"`]([^'"`]{3,})['"`]/g))
          catat('toast', s[1]);
      }
    }
    expect(residu, 'residu teks Indonesia di luar kamus').toEqual([]);
  });

  it('sensus residu: nilai en nol kebocoran kata Indonesia (PR-I6)', () => {
    const bocor: string[] = [];
    for (const [kunci, nilai] of Object.entries(kamusEn)) {
      // Nama placeholder {nama}/{jumlah} bukan teks tampil.
      const tampil = nilai.replace(/\{[^}]+\}/g, '');
      if (KATA_PENANDA_ID.test(tampil)) bocor.push(`${kunci} = ${nilai}`);
    }
    expect(bocor, 'kebocoran Indonesia di kamus en').toEqual([]);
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
