// B-1667 — spec pengunci Paket C (susulan verifikasi live PR #16 +
// review kode putaran 4 agy). Setiap asersi menyatakan perilaku LAMA
// sudah tiada dan perilaku BARU terkunci pada berkas produksi.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');

describe('B-1667: CTA Tambah Parameter tidak ganda (pola B-1665)', () => {
  it('CTA kepala Pengaturan Lanjutan digerbang keadaan ada/gagal', () => {
    const s = baca('components/settings/AdvancedSettingsTab.tsx');
    expect(s).toContain("(keadaanCustom === 'ada' || keadaanCustom === 'gagal')");
  });
});

describe('B-1667: lantai padat 28px pada kontrol bernama', () => {
  it('CLIToolCard: salin perintah, Ubah, mode, dan input kunci berlantai 28px', () => {
    const s = baca('components/cli/CLIToolCard.tsx');
    // B-1673: tombol salin ikon di kotak perintah CLIToolCard
    // DIHAPUS (satu kontrol salin per kartu) — asersi lantainya
    // dicabut dari sini; penguncinya kini di b1673-paket-demo.spec.
    expect(s).toContain('gap-1 min-h-[28px] text-label text-text-muted');
    expect(s.match(/min-h-\[28px\] rounded font-medium/g)).toHaveLength(3);
    // B-1833 (8 Des 2026, disposisi Neon ronde 1 PR #77): input kunci
    // per-tool naik dari lantai 28px ke 44px ponsel / 38px desktop
    // (kontrol formulir, Standar Tata Letak baris 12) agar tombol mata
    // 44px tidak meluap keluar kotak input.
    expect(s).toContain('py-1 min-h-[44px] sm:min-h-[38px] text-xs text-text-primary');
    // Blok pratinjau Alur Kaskade adalah teks penjelasan UI → 11px.
    expect(s).toContain('border-border text-label font-mono space-y-1');
  });

  it('CacheTab: input TTL berlantai 44px ponsel / 38px desktop (B-1686 menggantikan lantai 28px)', () => {
    expect(baca('components/settings/CacheTab.tsx')).toContain(
      'rounded px-1.5 py-0.5 min-h-[44px] sm:min-h-[38px] text-xs',
    );
  });

  it('ProviderHealthMatrix: tombol tambah penyedia berlantai 44px ponsel (B-1669 menggantikan lantai 28px B-1667)', () => {
    expect(baca('components/dashboard/ProviderHealthMatrix.tsx')).toContain(
      'inline-flex items-center gap-1 min-h-[44px] px-1',
    );
  });

  it('DomainTab: tautan URL panel berlantai 44px ponsel / 28px desktop (B-1819) dan input domain 44px', () => {
    const s = baca('components/settings/DomainTab.tsx');
    expect(s).toContain('gap-1 min-h-[44px] sm:min-h-[28px] font-semibold truncate');
    expect(s).toContain('px-3.5 py-2.5 min-h-[44px] bg-bg-surface-2');
  });

  it('TrafficChart: label tooltip 11px', () => {
    const s = baca('components/dashboard/TrafficChart.tsx');
    expect(s).not.toContain('text-[10px]');
  });
});

describe('B-1667: label & permukaan', () => {
  it('BackupTab: label Segarkan Status tampil di semua lebar + self-start ponsel', () => {
    const s = baca('components/settings/BackupTab.tsx');
    expect(s).not.toContain('hidden sm:inline">Segarkan Status');
    expect(s).toContain('self-start md:self-auto');
  });

  it('Dasbor: kepala panel Runtime Telemetri Gateway px-3 di ponsel', () => {
    // Refaktor UI/UX Des 2026: lipatan Runtime Telemetri dibuang dari
    // Dasbor; runtime kini panel Kesehatan Sistem ber-padding baku
    // 12px ponsel / 20px desktop (sejajar px-3 sm:px-5 kepala lama).
    expect(baca('pages/Dashboard.tsx')).not.toContain(
      'justify-between px-3 sm:px-5 py-3 hover:bg-bg-surface-2/40',
    );
    expect(baca('components/health/PanelRuntime.tsx')).toContain('className={kelasPanelKesehatan}');
    expect(baca('components/health/kelas.ts')).toContain('p-3 sm:p-5');
  });
});

describe('B-1667: QSG tanpa lipat dua baris + ubin selaras divide', () => {
  it('tab kode dan tombol Ciutkan memakai whitespace-nowrap', () => {
    const s = baca('components/dashboard/QuickStartGuide.tsx');
    expect(s).toContain('min-h-[28px] whitespace-nowrap text-xs text-text-secondary');
    expect(s).toContain('whitespace-nowrap shrink-0 text-xs font-mono');
    expect(s).toContain('gap-3 mb-3');
    expect(s).not.toContain('gap-2.5 mb-2.5');
    // D05: ubin langkah kini 4 langkah dari SATU literal terpetakan
    // (sm:rounded-lg sejajar breakpoint grid sm:2 kolom; divide
    // hanya max-sm) + 3 ubin resep = 4; md:rounded-lg lama hilang.
    expect(s.match(/md:rounded-lg/g)).toBeNull();
    expect(s.match(/sm:rounded-lg/g)).toHaveLength(4);
  });
});

describe('B-1667: elipsis Log Audit + tab Pengaturan + Anggaran', () => {
  it('tombol aksi ponsel Log Audit membungkus label dalam span truncate', () => {
    const s = baca('pages/AuditLogs.tsx');
    expect(s).toContain('<span className="truncate">{labelAksiAudit(e.action)}</span>');
  });

  it('wadah tab Pengaturan gap-2 + pb-3 ponsel', () => {
    expect(baca('pages/Settings.tsx')).toContain(
      'gap-2 pb-3 lg:pb-0 mb-6 lg:mb-0 lg:w-52',
    );
  });

  it('tab Anggaran gap-2 semua lebar (B-1901 jarak antar-target 8px)', () => {
    // Tahap 2 Pantau: Anggaran (Akses) belum migrasi — asersi perilaku saat ini;
    // bentuk final refaktor menyusul pada tahapnya.
    expect(baca('pages/Budgets.tsx')).toContain(
      'border-b border-border/80 gap-2" role="tablist"',
    );
  });
});
