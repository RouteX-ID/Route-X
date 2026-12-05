/**
 * b1760-sapuan-bahasa.spec.tsx — pengunci sapuan bahasa (6 Des 2026,
 * mengikuti rekomendasi Neon; instruksi Arpay "ikuti rekomendasi
 * Neon"). Isi: B-1760 (butir Runtime Go), B-1761b/B-1764 (Lonjakan
 * RPS — dikunci juga di b1670:162), B-1761c (awalan/hash), B-1766
 * (URL Dasar), B-1767 (teks disclosure), B-1773 (PERINGATAN +
 * "permintaan" di drawer Detail Permintaan; kata "event"
 * DIPERTAHANKAN sesuai keputusan sapuan kosakata Arpay 29 Nov
 * 2026 sehingga tidak disentuh di sini).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const baca = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');
const hitung = (s: string, pola: string) => s.split(pola).length - 1;

describe('Sapuan bahasa (sumber)', () => {
  it('B-1760: label diagnostik "Runtime Go", bukan "Go Runtime"', () => {
    const s = baca('pages/Observability.tsx');
    expect(s).toContain('>Runtime Go<');
    expect(s).not.toContain('>Go Runtime<');
    // Dua butir lain temuan yang sama GUGUR oleh kunci korpus
    // PR #40 — keduanya wajib tetap ada persis seperti ini.
    expect(s).toContain('>Goroutines<');
    expect(s).toContain('PostgreSQL Pool');
  });

  it('B-1761c: teks bantuan kunci API memakai "awalan" dan "hash"', () => {
    const s = baca('components/apikeys/CreateAPIKeyDrawer.tsx');
    expect(s).toContain('diawali awalan');
    expect(s).toContain('menggunakan hash HMAC-SHA256');
    expect(s).not.toContain('diawali prefix');
    expect(s).not.toContain('menggunakan hashing');
  });

  it('B-1766 + B-1767 teks: modal Penyedia memakai "URL Dasar" dan "Proksi Egress"', () => {
    const s = baca('components/providers/CreateProviderModal.tsx');
    expect(hitung(s, '>URL Dasar *</label>')).toBe(2);
    expect(s).not.toContain('>Base URL *</label>');
    expect(s).toContain('Pengaturan Lanjutan (ID Unik, URL Dasar, Proksi Egress)');
    expect(s).not.toContain('Egress Proxy)');
  });

  it('B-1773: kata kelas 4xx "PERINGATAN" + pemberitahuan payload berbahasa "permintaan"', () => {
    const u = baca('components/requests/utils.ts');
    expect(u).toContain("return 'PERINGATAN';");
    expect(u).not.toContain("return 'WARN';");
    const m = baca('components/requests/RequestInspectorModal.tsx');
    expect(m).toContain('Payload permintaan tidak disimpan untuk permintaan ini.');
    expect(m).not.toContain('Payload request tidak disimpan');
    // Kata "event" dipertahankan oleh keputusan Arpay 29 Nov 2026 —
    // klaim kosong linimasa di spec fase 27 TIDAK ikut diubah.
    expect(baca('components/requests/RequestInspectorModal.fase27.spec.tsx')).toContain(
      'Tidak ada rekaman event sekunder.',
    );
  });
});
