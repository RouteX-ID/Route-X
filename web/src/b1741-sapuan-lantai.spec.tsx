/**
 * b1741-sapuan-lantai.spec.tsx — pengunci sapuan lantai sentuh &
 * ikon (6 Des 2026, mengikuti rekomendasi Neon + temuan Verifikasi
 * Live PR #54; instruksi Arpay "ikuti rekomendasi Neon").
 *
 * Isi paket: B-1741, B-1742, B-1743, B-1750 (+B-1765), B-1751
 * (butir tombol), B-1752 (butir whitespace-nowrap), B-1757,
 * B-1767 (butir lantai), B-1768, B-1772, B-1774.
 * B-1757 dikunci juga di b1677-paket-gabungan.spec.tsx dan B-1774
 * di b1658-paket-b1.spec.tsx (pengunci lama diperbarui di tempat).
 * B-1771 TIDAK masuk paket ini: menaikkan input pencarian
 * Permintaan ke 44px bertentangan dengan sensus terkunci
 * b1634 S-02 (input-ringkas disengaja 34px) — menunggu keputusan
 * Arpay. (B-1775 yang dulu sama-sama menunggu sudah
 * diputuskan 10 Des 2026: pengecualian Escape Select, PR #90.)
 */
import { describe, it, expect } from 'vitest';
import { bacaSumber as baca } from './test/mock-bersama';

const hitung = (s: string, pola: string) => s.split(pola).length - 1;

describe('Sapuan lantai sentuh & ikon (sumber)', () => {
  it('B-1741: ikon akordeon CreateRuleDrawer membawa shrink-0', () => {
    const s = baca('components/routing/CreateRuleDrawer.tsx');
    expect(s).toContain('w-3.5 h-3.5 shrink-0 text-text-muted');
    expect(hitung(s, 'w-4 h-4 shrink-0 text-text-muted')).toBeGreaterThanOrEqual(2);
  });

  it('B-1742: ikon CLIEnvBanner shrink-0 + baris header gap-2', () => {
    const s = baca('components/cli/CLIEnvBanner.tsx');
    expect(s).toContain('w-3.5 h-3.5 shrink-0 text-accent-text');
    expect(s).toContain('w-3.5 h-3.5 shrink-0"');
    expect(s).toContain('flex items-center justify-between gap-2 mb-2');
  });

  it('B-1743: CLIApiKeyToolbar berlantai formulir desktop 38px', () => {
    const s = baca('components/cli/CLIApiKeyToolbar.tsx');
    expect(hitung(s, 'min-h-[44px] sm:min-h-[38px]')).toBe(2);
    expect(s).not.toContain('sm:min-h-[36px]');
  });

  it('B-1750/B-1765: ComboBuilder — tombol Tambah/Hapus Model + panel visualisasi', () => {
    const s = baca('components/routing/ComboBuilder.tsx');
    expect(s).not.toContain('min-h-[36px]');
    expect(s).toContain('min-h-[44px] sm:min-h-[38px] font-semibold');
    expect(s).toContain('min-h-[44px] sm:min-h-[38px] min-w-[44px] sm:min-w-[38px]');
    expect(s).toContain('p-3 sm:p-5 rounded-xl bg-bg-surface-2/60');
  });

  it('B-1751: tombol Detail InfoBanner 44px di ponsel, 28px di desktop', () => {
    const s = baca('components/common/InfoBanner.tsx');
    expect(s).toContain('cursor-pointer min-h-[44px] sm:min-h-[28px]');
  });

  it('B-1752: kedua tombol strategi CredentialsTab whitespace-nowrap', () => {
    const s = baca('components/providers/CredentialsTab.tsx');
    expect(hitung(s, 'rounded-md whitespace-nowrap')).toBe(2);
  });

  it('B-1767 (lantai): disclosure Pengaturan Lanjutan modal Penyedia 44/38px', () => {
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    const s = baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx');
    expect(s).toContain('py-1 cursor-pointer min-h-[44px] sm:min-h-[38px]');
  });

  it('B-1768: tab segmented TrafficChart 44px ponsel / 30px desktop', () => {
    const s = baca('components/dashboard/TrafficChart.tsx');
    expect(hitung(s, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')).toBe(2);
    expect(s).not.toContain('min-h-[28px]');
  });

  it('B-1772: pemicu Filter Lanjutan Permintaan 44px di ponsel, 36px di desktop', () => {
    // Perbaikan TERTARGET, bukan varian bersama: pemicu Select
    // ringkas di tempat lain (mis. CLIFilterToolbar, terkunci 32px
    // sebagai kelas padat) TIDAK ikut naik — hanya ketiga pemicu
    // Filter Lanjutan di RequestFilterBar yang diukur Neon.
    // Refaktor UI/UX Des 2026: ketiga pemicu kini sebaris dengan
    // pencarian & segmen dalam SATU baris perkakas, jadi lantai
    // desktopnya 36px agar tepi semua kendali baris itu sejajar.
    const r = baca('components/requests/RequestFilterBar.tsx');
    expect(r.split('triggerClassName="min-h-[44px] sm:pointer-fine:min-h-[36px]"').length - 1).toBe(3);
    expect(r).not.toContain('triggerClassName="min-h-[44px] sm:pointer-fine:min-h-[32px]"');
    const s = baca('components/common/Select.tsx');
    expect(s).toContain('triggerClassName?: string');
    expect(s).toContain("rounded-nav min-h-[32px]");
  });

  it('B-1774: EmptyState mengikuti ritme padding panel', () => {
    const s = baca('components/common/EmptyState.tsx');
    // B-1838 (triase VL PR #70-72, keputusan Agen A mengikat):
    // penimpaan py-6 sm:py-6 dicabut — padding badan mengikuti
    // bawaan Card p-3 sm:p-5 sepenuhnya (12px ponsel / 20px
    // desktop di semua sisi), menggantikan klaim vertikal 24px
    // ronde 2 PR #56 / Penyimpangan Sadar #4. Disposisi Neon
    // ronde 1 PR #84: bodyClassName hanya "text-center" (tanpa
    // px-3 sm:px-5 redundan di samping bawaan Card).
    expect(s).toContain('bodyClassName="text-center"');
    expect(s).not.toContain('bodyClassName="px-3 sm:px-5 text-center"');
    expect(s).not.toContain('bodyClassName="px-3 py-6 sm:px-5 sm:py-6 text-center"');
  });

  it('Ronde 2 PR #56: empat perbaikan lantai/ikon temuan Neon', () => {
    // CreateRuleDrawer: tombol akordeon Pengaturan Lanjutan
    // berlantai eksplisit (sebelumnya py-1.5 tanpa min-h, 28px).
    expect(baca('components/routing/CreateRuleDrawer.tsx')).toContain(
      'min-h-[44px] sm:min-h-[38px]"',
    );
    // CreateProviderModal: ikon disclosure tidak menyusut.
    // B-1904 R7 tahap 3: field registrasi + egress + pengaturan
    // lanjutan pindah ke FieldRegistrasiProvider.tsx — penjaga
    // membaca induk + anak, assertion sama (negatif + hitungan
    // gabungan tetap menjangkau keduanya).
    expect(baca('components/providers/CreateProviderModal.tsx') + baca('components/providers/FieldRegistrasiProvider.tsx')).toContain(
      'ChevronUp className="w-3.5 h-3.5 shrink-0 text-accent-text"',
    );
    // InfoBanner: tombol Detail tidak melar setinggi isi detail.
    expect(baca('components/common/InfoBanner.tsx')).toContain('shrink-0 self-start inline-flex');
    // CLIEnvBanner: h-7 kontradiktif dengan min-h Button size sm
    // dibuang dari kedua tombol.
    expect(baca('components/cli/CLIEnvBanner.tsx')).not.toContain('h-7');
  });

  it('Ronde 5 PR #56: ComboBuilder memakai InputBilangan, tanpa <input type="number"> mentah', () => {
    // Temuan berlanjut Neon (DELTA ronde 3): Anggaran Percobaan
    // memakai <input type="number"> mentah dengan ~40 baris logika
    // duplikat InputBilangan (B-1048). Kini memakai komponen
    // bersama; rujukan aria ke blok galat formulir dipertahankan
    // lewat prop tambahan.
    const s = baca('components/routing/ComboBuilder.tsx');
    expect(s).toContain("import { InputBilangan } from '../common/InputBilangan';");
    expect(s).toContain('<InputBilangan');
    // Kolom alias tetap <input type="text"> (bukan kontrol native
    // yang dirender peramban) — yang dilarang hanya <input
    // type="number"> mentah di luar komponen bersama.
    expect(s).not.toContain('type="number"');
    expect(s).not.toContain('teksAttempts');
    expect(s).toContain('ariaDescribedByTambahan={tampilkanError ? idGalat : undefined}');
    expect(baca('components/common/InputBilangan.tsx')).toContain('ariaDescribedByTambahan?: string');
  });
});
