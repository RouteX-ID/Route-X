// B-1659/B-1663/B-1662-lanjutan/B-1664/B-1665 (Paket B2) — spec
// pengunci: (1) lantai sentuh kelas padat 28px pada kontrol Dasbor,
// Log Audit & CLI; tab Anggaran 44px; (2) label/lencana yang disebut
// audit agy tak lagi 10px; (3) bahasa Dasbor ("Integrasi …",
// "Asisten Coding", "Riwayat Permintaan"); (4) bilah atas ponsel
// melepas segmen merek + pil peran di bawah 480px; tab Pengaturan
// grid 2 kolom; (5) CTA Anggaran ganda disembunyikan saat kosong.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR_SRC = join(__dirname);
const baca = (rel: string) => readFileSync(join(AKAR_SRC, rel), 'utf8');

describe('B-1659: lantai sentuh', () => {
  it('tab kode + tombol salin + tutup Panduan berlantai 28px', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain('min-h-[28px] inline-flex items-center text-xs font-mono');
    expect(s).toContain('min-h-[28px] rounded text-[11px]');
    expect(s).toContain('min-w-[28px] min-h-[28px] inline-flex items-center justify-center');
  });

  it('tab metrik grafik berlantai 28px', () => {
    expect(baca('components/dashboard/TrafficChart.tsx')).toContain(
      'min-h-[28px] inline-flex items-center rounded capitalize',
    );
  });

  it('tombol detail Log Audit berlantai 28px di semua lebar', () => {
    expect(baca('pages/AuditLogs.tsx')).toContain(
      'rounded text-left min-h-[28px] inline-flex items-center',
    );
  });

  it('chip kunci CLI berlantai 28px + tab Anggaran 44px', () => {
    expect(baca('components/cli/CLIApiKeyToolbar.tsx')).toContain(
      'px-2.5 py-0.5 min-h-[28px] rounded',
    );
    const b = baca('pages/Budgets.tsx');
    expect(b.match(/min-h-\[44px\] text-xs font-semibold rounded-t-lg/g)?.length).toBe(2);
  });
});

describe('B-1663: label bernama tak lagi 10px', () => {
  it('berkas bernama bersih dari text-[10px]', () => {
    for (const rel of [
      'components/dashboard/QuickStartGuide.tsx',
      'components/dashboard/LiveRequestsFeed.tsx',
      'pages/Users.tsx',
      'pages/Providers.tsx',
      'components/providers/ProviderCard.tsx',
      'components/cli/CLIFilterToolbar.tsx',
    ]) {
      expect(baca(rel), rel).not.toContain('text-[10px]');
    }
  });
});

describe('B-1662-lanjutan: bahasa Dasbor', () => {
  it('kepala blok kode "Integrasi …", resep "Asisten Coding"', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain('Integrasi {CODE_SNIPPETS[activeCodeTab].label}');
    expect(s).not.toContain('} Integration');
    expect(s).toContain('Asisten Coding');
    expect(s).not.toContain('Coding Asisten');
    expect(s).not.toContain('Coding Assistant');
  });

  it('tombol hero "Riwayat Permintaan" (bukan "Permintaan" polos)', () => {
    const s = baca('components/dashboard/DashboardHero.tsx');
    expect(s).toContain('Riwayat Permintaan');
  });
});

describe('B-1664: bilah atas ponsel + tab Pengaturan', () => {
  it('segmen merek + pil peran bersembunyi di bawah 480px', () => {
    const s = baca('components/layout/Header.tsx');
    expect(s).toContain('whitespace-nowrap max-[479px]:hidden');
    expect(s).toContain('border border-border max-[479px]:hidden');
  });

  it('tab Pengaturan grid 2 kolom di ponsel', () => {
    expect(baca('pages/Settings.tsx')).toContain(
      'grid grid-cols-2 lg:flex lg:flex-col',
    );
  });
});

describe('B-1665: CTA Anggaran tidak ganda saat keadaan kosong', () => {
  it('CTA kepala bersyarat pada daftar terisi/muat/galat', () => {
    const s = baca('pages/Budgets.tsx');
    expect(s).toContain('isLoading || loadError || budgets.length > 0');
    expect(s).toContain('isLoading || loadError || limits.length > 0');
  });
});
