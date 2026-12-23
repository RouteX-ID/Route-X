// B-1668 — spec pengunci Paket D (sisa verifikasi live PR #14/#15 +
// susulan review PR #17). Perilaku lama dinyatakan tiada, yang baru
// terkunci pada berkas produksi.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

describe('B-1668: kontrol utama ponsel', () => {
  it('input kunci global CLI berlantai 44px ponsel + tombol mata rata tengah', () => {
    const s = baca('components/cli/CLIApiKeyToolbar.tsx');
    // B-1743 (6 Des 2026): input ini kontrol formulir — lantai
    // desktopnya 38px per Penyimpangan Sadar #5 (bukan 36px).
    expect(s).toContain('min-h-[44px] sm:pointer-fine:min-h-[38px] text-xs text-text-primary');
    // B-1833 (8 Des 2026): tombol mata berlantai 44px di ponsel,
    // kembali 28px di desktop; rata tengah vertikal dipertahankan.
    expect(s).toContain(
      'top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 inline-flex',
    );
    expect(s).not.toContain('top-[1px] p-[7px]');
  });

  it('tombol mata CLIToolCard rata tengah + segmen mode baku', () => {
    const s = baca('components/cli/CLIToolCard.tsx');
    // B-1833 (8 Des 2026): tombol mata berlantai 44px di ponsel,
    // kembali 28px di desktop; rata tengah vertikal dipertahankan.
    expect(s).toContain(
      'top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 inline-flex',
    );
    // Tahap 4: segmen mode memakai resep segmen bersama.
    expect(s).toContain('className={kelasTrekSegmen}');
  });

  it('aksi lebar penuh: footer LiveRequestsFeed + banner SHS + akordeon telemetri', () => {
    expect(baca('components/dashboard/LiveRequestsFeed.tsx')).toContain(
      'min-h-[44px] sm:pointer-fine:min-h-[32px] text-center',
    );
    // Refaktor UI/UX Des 2026: dua tombol tautan selebar baris di bawah
    // daftar periksa diganti SATU tautan di baris cache, dan akordeon
    // telemetri Dasbor diganti tautan Kesehatan Sistem di baris status —
    // lantai sentuh 44px ponsel tetap dikunci pada keduanya.
    const pemeriksaan = baca('components/health/PanelPemeriksaan.tsx');
    expect(pemeriksaan.match(/min-h-\[44px\] sm:pointer-fine:min-h-\[26px\]/g)).toHaveLength(1);
    expect(baca('components/dashboard/DashboardHero.tsx')).toContain(
      'min-h-[44px] sm:pointer-fine:min-h-[28px]',
    );
  });
});

describe('B-1668: permukaan', () => {
  it('blok status CircuitBreakersPanel tidak berbingkai', () => {
    const s = baca('components/health/CircuitBreakersPanel.tsx');
    expect(s).not.toContain('bg-bg-surface-2/60 border border-border/40');
  });

  it('kotak perintah shell PanduanShellCli berlatar samar', () => {
    expect(baca('components/cli/PanduanShellCli.tsx')).toContain(
      // B-1674: padding kotak perintah p-2.5 (10px) -> p-3 (12px, grid 4px);
      // latar samar dari B-1668 tetap yang dikunci di sini.
      'bg-bg-surface-2/50 border border-border/60 p-3 rounded-lg',
    );
  });
});

describe('B-1668: susulan live PR #17', () => {
  it('label Segarkan Status BackupTab tidak terlipat (whitespace-nowrap)', () => {
    expect(baca('components/settings/BackupTab.tsx')).toContain(
      'self-start md:self-auto shrink-0 whitespace-nowrap',
    );
  });
});

describe('B-1668: susulan review PR #17', () => {
  it('ikon judul QSG shrink-0 + wadah judul min-w-0', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain('w-6 h-6 shrink-0 rounded bg-bg-surface-2');
    expect(s).toContain('flex items-center gap-2.5 min-w-0');
  });
});
