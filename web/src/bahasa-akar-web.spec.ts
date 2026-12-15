import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { kamusId } from './lib/bahasa/kamus-id';

// B-931 + B-932: sapuan bahasa diperluas ke luar web/src. Laporan salin
// GlobalErrorBoundary adalah satu-satunya dokumen utuh berbahasa
// Inggris yang dihasilkan aplikasi, dan meta description index.html
// bertentangan dengan kalimat yang sama di manifest yang sudah
// berbahasa Indonesia (lang "id").

const bacaSrc = (rel: string) => readFileSync(join(process.cwd(), 'src', rel), 'utf8');
const bacaAkar = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('bahasa berkas akar web & dokumen salin (B-931, B-932)', () => {
  it('B-931: teks salin GlobalErrorBoundary berbahasa Indonesia', () => {
    const src = bacaSrc('components/common/GlobalErrorBoundary.tsx');
    // PR-I5: teks salin kini kunci kamus; nilai id identik literal lama.
    expect(src).toContain("t('umum.laporanKerusakan'");
    expect(kamusId['umum.laporanKerusakan']).toContain('Laporan Kerusakan Konsol Route-X');
    expect(src).toContain("t('umum.stackTidakTersedia')");
    expect(kamusId['umum.stackTidakTersedia']).toBe('Stack trace tidak tersedia');
    expect(src).not.toContain('Crash Report');
    expect(src).not.toContain('Unknown error');
    expect(src).not.toContain('No stack trace available');
    expect(src).not.toContain('No component stack available');
  });

  it('B-932: meta description index.html sama dengan description manifest (Indonesia)', () => {
    const html = bacaAkar('index.html');
    const manifest = JSON.parse(bacaAkar('public/manifest.webmanifest')) as { description: string; lang: string };
    const meta = /<meta name="description" content="([^"]*)"/.exec(html);
    expect(meta, 'meta description harus ada').not.toBeNull();
    expect(manifest.lang).toBe('id');
    expect(meta![1]).toBe(manifest.description);
  });
});
