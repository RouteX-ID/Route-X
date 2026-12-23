/**
 * b1636-deviasi.spec.tsx — spesifikasi pengunci batch deviasi Sensus
 * Simetri #1 (B-1636), paket disetujui pemilik 23 Nov 2026 (DS-10 opsi A).
 *
 *  DS-02 padding desktop kartu SystemHealthSection 16 → 20px.
 *  DS-03 strip ringkasan Provider: padding vertikal desktop 16 → 20px.
 *  DS-05 radius dialog/sheet seragam 20px di SEMUA lebar (Modal,
 *        Drawer kartu ponsel, Palet Perintah) — tidak ada lagi satu
 *        komponen dua radius lintas breakpoint.
 *  DS-09 kartu Drawer ponsel: tinggi maks 92dvh → 90dvh.
 *        (B-1673: 90dvh → 85dvh menyusul kemudian — Standar baris 9;
 *        asersi DS-05/DS-09 di bawah sudah diselaraskan.)
 *  DS-10 opsi A: tab Pengaturan (kontrol utama) berlantai 44px di
 *        ponsel; kelas permukaan padat berlantai 28px — sakelar
 *        bersama 22 → 28px, sakelar mode CLI 21 → 28, chip jendela
 *        Audit + tombol rentang Dasbor 25–27 → 28, tombol mata kunci
 *        API 14 → 28 (bantalan klik, ikon tetap). B-1833 (8 Des 2026)
 *        menaikkan tombol mata kunci API ke lantai 44px di ponsel
 *        (min-h/min-w 44px) dengan 28px kembali di desktop — asersi
 *        DS-10 di bawah sudah diselaraskan.
 *  DS-11 judul seksi ProviderHealthMatrix 13px → 14px (text-sm).
 *  DS-12 tinggi kotak pencarian/filter seragam minimum 34px di ponsel.
 */
import { describe, it, expect } from 'vitest';
import { bacaSumber as baca } from './test/mock-bersama';

describe('B-1636 batch deviasi sensus simetri', () => {
  it('DS-05: Modal beradius 20px di semua lebar', () => {
    const m = baca('components/common/Modal.tsx');
    expect(m).toContain('rounded-[20px] max-h-[85dvh] sm:max-h-[90dvh]');
    expect(m).toContain('rounded-[20px] max-h-[90dvh]');
    expect(m).not.toContain('sm:rounded-card');
    expect(m).not.toContain('rounded-card max-h-[90dvh]');
  });

  it('DS-05/DS-09: kartu Drawer ponsel radius 20px, tinggi maks 85dvh', () => {
    const d = baca('components/common/Drawer.tsx');
    expect(d).toContain('max-sm:max-h-[85dvh]');
    expect(d).toContain('max-sm:rounded-[20px]');
    expect(d).not.toContain('max-sm:max-h-[92dvh]');
  });

  it('DS-05: Palet Perintah beradius 20px', () => {
    const p = baca('components/layout/CommandPalette.tsx');
    expect(p).toContain('rounded-[20px]');
    expect(p).not.toContain('rounded-[14px]');
  });

  it('DS-02: kartu SystemHealthSection ber-padding 12 ponsel / 20 desktop', () => {
    // Refaktor UI/UX Des 2026: SystemHealthSection dipecah ke panel
    // Kesehatan Sistem yang berbagi satu kelas panel (health/kelas.ts).
    const s = baca('components/health/kelas.ts');
    expect(s).not.toContain('p-3 sm:p-4');
    expect(s).toContain('p-3 sm:p-5');
  });

  it('DS-03: strip ringkasan Provider ber-padding vertikal desktop 20px', () => {
    // Refaktor UI/UX Des 2026: strip buatan tangan ShowcasePreset
    // (dihapus) diganti KpiStrip bersama di RingkasanPenyedia — padding
    // 12/20px kini milik sel KpiCell (kelasSelKpi), tetap 20px desktop.
    const p = baca('components/providers/RingkasanPenyedia.tsx');
    expect(p).toContain('<KpiStrip');
    expect(baca('components/common/KpiStrip.tsx')).toContain('min-w-0 p-3 sm:p-5');
    expect(p).not.toContain('px-3 py-3 sm:px-5 sm:py-4');
  });

  it('DS-10: sakelar bersama setinggi 28px (kelas padat)', () => {
    const t = baca('components/common/Toggle.tsx');
    expect(t).toContain('h-[28px] w-[46px]');
    expect(t).not.toContain('h-[22px] w-[38px]');
  });

  it('DS-10: chip jendela Audit + rentang Dasbor ≥28px', () => {
    // B-1639: klausa sakelar mode CLI di CLIEnvBanner gugur — sakelar
    // itu DIHAPUS oleh desain B-1639 (bukan dilonggarkan ukurannya);
    // ketiadaan sakelar dikunci spec b1639-client.
    expect(baca('pages/AuditLogs.tsx')).toContain('min-h-[28px]');
    // B-1768 (6 Des 2026): tab segmented TrafficChart naik ke lantai
    // tab panel (44px ponsel / 30px desktop) — string 28px lama
    // untuk grup tab ini tidak boleh kembali, tetapi lantai ≥28px
    // (maksud DS-10) tetap terpenuhi oleh 30px desktop / 44px ponsel.
    expect(baca('components/dashboard/TrafficChart.tsx')).toContain('min-h-[44px] sm:pointer-fine:min-h-[30px]');
    expect(baca('components/dashboard/TrafficChart.tsx')).not.toContain('min-h-[28px]');
  });

  it('DS-10/B-1833: tombol mata kunci API berlantai 44px di ponsel, 28px di desktop', () => {
    // B-1833 (8 Des 2026): area 28px naik ke lantai sentuh 44px di
    // ponsel (min-h/min-w 44px), kembali h-7 w-7 di desktop
    // (sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7); rata tengah vertikal
    // (top-1/2 -translate-y-1/2) dipertahankan.
    expect(baca('components/cli/CLIApiKeyToolbar.tsx')).toContain(
      'top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 inline-flex items-center justify-center',
    );
    expect(baca('components/cli/CLIToolCard.tsx')).toContain(
      'top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 inline-flex items-center justify-center',
    );
    expect(baca('components/cli/CLIApiKeyToolbar.tsx')).not.toContain(
      'top-1/2 -translate-y-1/2 h-7 w-7 inline-flex items-center justify-center',
    );
    expect(baca('components/cli/CLIToolCard.tsx')).not.toContain(
      'top-1/2 -translate-y-1/2 h-7 w-7 inline-flex items-center justify-center',
    );
  });

  it('DS-10 opsi A: tab Pengaturan berlantai 44px di ponsel', () => {
    const s = baca('pages/Settings.tsx');
    // Refaktor UI/UX Des 2026: kelima tab kini dirender dari satu peta
    // TAB_PENGATURAN — satu kelas tombol berlantai 44px ponsel dipakai
    // semua tab (dulu empat salinan kelas yang sama).
    expect(s).toContain('{TAB_PENGATURAN.map(');
    expect(s.match(/min-h-\[44px\] lg:min-h-0/g)?.length).toBe(1);
  });

  it('DS-11: judul seksi matriks kesehatan provider 14px', () => {
    const m = baca('components/dashboard/ProviderHealthMatrix.tsx');
    expect(m).not.toContain('text-[13px]');
    expect(m).toContain('text-sm font-medium');
  });

  it('DS-12: kotak pencarian CLI + filter Audit setinggi minimum 34px', () => {
    expect(baca('components/cli/CLIFilterToolbar.tsx')).toContain('min-h-[34px]');
    expect(baca('pages/AuditLogs.tsx').match(/min-h-\[34px\]/g)?.length)
      .toBeGreaterThanOrEqual(3);
  });
});
