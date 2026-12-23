// B-1659/B-1663/B-1662-lanjutan/B-1664/B-1665 (Paket B2) — spec
// pengunci: (1) lantai sentuh kelas padat 28px pada kontrol Dasbor,
// Log Audit & CLI; tab Anggaran 44px; (2) label/lencana yang disebut
// audit agy tak lagi 10px; (3) bahasa Dasbor ("Integrasi …",
// "Asisten Kode", "Riwayat Permintaan"); (4) bilah atas ponsel
// melepas segmen merek + pil peran di bawah 480px; tab Pengaturan
// grid 2 kolom; (5) CTA Anggaran ganda disembunyikan saat kosong.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR_SRC = join(__dirname);
const baca = (rel: string) => readFileSync(join(AKAR_SRC, rel), 'utf8');

describe('B-1659: lantai sentuh', () => {
  it('tab kode + tombol salin 44px pointer kasar / 28px pointer halus; tutup Panduan 44px ponsel / 28px desktop (B-1678)', () => {
    // Audit tahap 2 butir 7: lantai 28px lama hanya sah pointer halus.
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain('min-h-[44px] sm:pointer-fine:min-h-[28px] inline-flex items-center whitespace-nowrap shrink-0 text-xs font-mono');
    expect(s).toContain('min-h-[44px] sm:pointer-fine:min-h-[28px] rounded text-label');
    expect(s).toContain('min-w-[44px] min-h-[44px] sm:pointer-fine:min-w-[28px] sm:pointer-fine:min-h-[28px] inline-flex items-center justify-center');
  });

  it('tab metrik grafik berlantai 28px', () => {
    // B-1768 (6 Des 2026): tab metrik TrafficChart naik ke lantai
    // tab panel (44px ponsel / 30px desktop) — judul uji ini
    // ("berlantai 28px") merujuk lantai lama; lantai ≥28px tetap
    // terpenuhi oleh 30px desktop / 44px ponsel.
    // Audit UI/UX Des 2026: bentuk & keadaan tab pindah ke resep
    // bersama kelasSegmen(); lantai 44/30px tetap diserahkan TrafficChart
    // sebagai literal per pemanggil.
    expect(baca('components/dashboard/TrafficChart.tsx')).toContain(
      "kelasSegmen(metricType === m, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')",
    );
    expect(baca('components/common/kelasSegmen.ts')).toContain('inline-flex items-center');
  });

  it('tombol detail Log Audit: 44px pointer kasar, 28px pointer halus', () => {
    // Tahap 5 Sistem: bentuk final refaktor — lantai sama dengan
    // tombol detail tabel Permintaan (RequestTableRow).
    expect(baca('pages/AuditLogs.tsx')).toContain(
      'rounded text-left min-h-[44px] sm:pointer-fine:min-h-[28px] min-w-[28px] inline-flex items-center',
    );
  });

  it('chip kunci CLI berlantai 28px desktop + 44px ponsel (B-1816; B-1720: tab Anggaran 44px, 11px ponsel)', () => {
    // B-1816: lantai ponsel chip naik ke 44px (terukur 39px, di bawah
    // lantai kontrol utama); lantai desktop padat 28px dipertahankan.
    expect(baca('components/cli/CLIApiKeyToolbar.tsx')).toContain(
      'px-2.5 py-0.5 min-h-[44px] sm:pointer-fine:min-h-[28px] rounded',
    );
    const b = baca('pages/Budgets.tsx');
    // Tahap 4 Akses: tab Anggaran = segmen bersama, 44px untuk pointer kasar.
    expect(b).toContain("kelasSegmen(activeTab === tab.id, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')");
  });
});

describe('B-1663: label bernama tak lagi 10px', () => {
  it('berkas bernama bersih dari text-[10px]', () => {
    for (const rel of [
      'components/dashboard/QuickStartGuide.tsx',
      'components/dashboard/LiveRequestsFeed.tsx',
      'pages/Users.tsx',
      'components/users/TabelPengguna.tsx',
      'components/users/DrawerBuatPengguna.tsx',
      'components/users/DrawerDetailPengguna.tsx',
      'pages/Providers.tsx',
      'components/providers/DrawerProvider.tsx',
      'components/providers/ProviderCard.tsx',
      'components/cli/CLIFilterToolbar.tsx',
    ]) {
      expect(baca(rel), rel).not.toContain('text-[10px]');
    }
  });
});

describe('B-1662-lanjutan: bahasa Dasbor', () => {
  it('kepala blok kode "Integrasi …", resep "Asisten Kode"', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain("t('dasbor.panduanIntegrasiLabel'");
    expect(s).not.toContain('} Integration');
    expect(s).toContain("t('dasbor.panduanAsistenKode')");
    expect(s).not.toContain('Coding Asisten');
    expect(s).not.toContain('Coding Assistant');
  });

  it('tombol hero "Riwayat Permintaan" (bukan "Permintaan" polos)', () => {
    const s = baca('components/dashboard/DashboardHero.tsx');
    expect(s).toContain("t('dasbor.riwayatPermintaan')");
  });
});

describe('B-1664: bilah atas ponsel + tab Pengaturan', () => {
  it('segmen merek + pil peran bersembunyi di bawah 480px', () => {
    const s = baca('components/layout/Header.tsx');
    expect(s).toContain('whitespace-nowrap max-[479px]:hidden');
    // Refaktor UI/UX Des 2026: segmen pertama kini grup navigasi (merek
    // hanya bila tanpa grup) dan pil peran dibuang dari tajuk — peran
    // tinggal di baris akun bilah sisi.
    expect(s).toContain("{grup ?? 'Route-X'}");
    expect(s).not.toContain('labelPeran(');
  });

  it('tab Pengaturan grid 2 kolom di ponsel', () => {
    expect(baca('pages/Settings.tsx')).toContain(
      'grid grid-cols-2 lg:flex lg:flex-col',
    );
  });
});

describe('Susulan tinjauan UI PR #15: titik bernama tambahan', () => {
  it('pil status Kunci API + label Pengaturan tak lagi 10px', () => {
    for (const rel of [
      'components/apikeys/APIKeyCard.tsx',
      'components/settings/BackupTab.tsx',
      'components/settings/CacheTab.tsx',
      'components/settings/CreateSettingModal.tsx',
      'components/layout/MobileNav.tsx',
      'components/layout/Sidebar.tsx',
    ]) {
      expect(baca(rel), rel).not.toContain('text-[10px]');
    }
  });

  it('Terapkan Filter + Segarkan Log Audit 44px ponsel / 36px desktop (B-1908)', () => {
    const s = baca('pages/AuditLogs.tsx');
    expect(s).toContain('className="min-h-[44px] sm:min-h-[36px]"');
    expect(s).not.toContain('className="min-h-[36px]"');
  });

  it('aksi kartu Penyedia 44px di ponsel + tautan Dokumentasi API 28px', () => {
    const p = baca('components/providers/ProviderCard.tsx');
    // Audit tahap 3: lantai desktop hanya pointer-fine (kelas refactor).
    expect(p.match(/min-h-\[44px\] sm:pointer-fine:min-h-\[36px\]/g)?.length).toBe(2);
    expect(baca('components/layout/Header.tsx')).toContain('min-h-[28px] rounded-md bg-bg-surface-1');
  });
});

describe('B-1665: CTA Anggaran tidak ganda saat keadaan kosong', () => {
  it('CTA kepala bersyarat: daftar terisi, atau galat sesudah muat (tanpa kedip saat muat awal)', () => {
    const s = baca('pages/Budgets.tsx');
    // FE-23 (PR-F3): galat kini per sumber — CTA tiap tab membaca
    // galat sumbernya sendiri (dulu satu loadError bersama).
    expect(s).toContain('budgets.length > 0 || (!isLoading && Boolean(budgetsError))');
    expect(s).toContain('limits.length > 0 || (!isLoading && Boolean(limitsError))');
  });
});
