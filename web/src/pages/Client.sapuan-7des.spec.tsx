import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { kamusId } from '../lib/bahasa/kamus-id';
import { kamusEn } from '../lib/bahasa/kamus-en';

// Sapuan backlog 7 Des 2026 — pengunci statis perbaikan halaman
// Client (tidak ada spec halaman Client; pola sensus B-1649: baca
// sumber produksi dan kunci ejaannya, bukan render halaman penuh).
const SUMBER = readFileSync(resolve(process.cwd(), 'src/pages/Client.tsx'), 'utf-8');
// B-1904 R7 Client tahap 1: modal Ubah pindah ke ModalUbahKlien.
const ANAK = readFileSync(
  resolve(process.cwd(), 'src/components/client/ModalUbahKlien.tsx'),
  'utf-8',
);
// B-1904 R7 Client tahap 2: daftar kunci pindah ke DaftarKunciKlien.
const ANAK_DAFTAR = readFileSync(
  resolve(process.cwd(), 'src/components/client/DaftarKunciKlien.tsx'),
  'utf-8',
);
// B-1904 R7 Client tahap 3: wizard pindah ke SeksiHubungkanPerangkat.
const ANAK_WIZARD = readFileSync(
  resolve(process.cwd(), 'src/components/client/SeksiHubungkanPerangkat.tsx'),
  'utf-8',
);
// B-1904 R7 Client tahap 4: muat data + aksi + cakupan pindah ke hook.
const HOOK = readFileSync(
  resolve(process.cwd(), 'src/lib/useKelolaKunciKlien.ts'),
  'utf-8',
);

describe('Client — sapuan backlog 7 Des 2026', () => {
  it('B-1793: #wizard-klien memakai scroll-mt-20; #daftar-klien mempertahankannya', () => {
    expect(ANAK_WIZARD).toContain('<div id="wizard-klien" className="space-y-6 scroll-mt-20">');
    expect(ANAK_DAFTAR).toContain(
      '<section id="daftar-klien" aria-label={t(\'client.daftarKlienAria\')} className="space-y-4 scroll-mt-20">'
    );
    expect(kamusId['client.daftarKlienAria']).toBe('Daftar Klien');
  });

  it('B-1794: header Paket Penyiapan membungkus; tombol satu baris tanpa susut', () => {
    expect(ANAK_WIZARD).toContain('flex flex-wrap items-center justify-between gap-2');
    expect(ANAK_WIZARD).toContain('whitespace-nowrap shrink-0 text-text-muted hover:text-white');
  });

  it('B-1795: opsi Select kunci membawa "Terakhir dipakai" sebagai description', () => {
    expect(ANAK_WIZARD).toContain('label: `${k.name} (${k.masked_key})`,');
    expect(ANAK_WIZARD).toContain("description: t('client.terakhirDipakai', {");
    expect(kamusId['client.terakhirDipakai']).toContain('Terakhir dipakai:');
  });

  it('B-1796: satu penanda tempat untuk instruksi dan cuplikan, dua bahasa', () => {
    // Bentuk pendek ditulis terbelah agar spec ini sendiri tidak
    // mengandungnya saat disapu.
    const pendek = '<KUNCI_API_' + 'ROUTEX>';
    expect(SUMBER + HOOK + ANAK_WIZARD).not.toContain(pendek);
    // Blacksmith ronde 1 PR #170 temuan 1: literal Indonesia tidak
    // lagi tertanam di sumber — ekspor cepat, cuplikan per perkakas,
    // dan instruksi nilai mentah semuanya membaca penanda bahasa
    // aktif yang sama, jadi instruksi Inggris menyebut penanda
    // Inggris yang benar-benar ada di cuplikan.
    expect(SUMBER + HOOK + ANAK_WIZARD).not.toContain(kamusId['cli.placeholderKunciApiRoutex']);
    expect(HOOK).toContain("rawDipakai || t('cli.placeholderKunciApiRoutex')");
    expect(ANAK_WIZARD).toContain(
      "t('client.nilaiMentahBelumDiisi', { penanda: t('cli.placeholderKunciApiRoutex') })",
    );
    expect(kamusId['client.nilaiMentahBelumDiisi']).toContain('{penanda}');
    expect(kamusEn['client.nilaiMentahBelumDiisi']).toContain('{penanda}');
    expect(kamusId['cli.placeholderKunciApiRoutex']).toBe('<KUNCI_API_ROUTEX_ANDA>');
    expect(kamusEn['cli.placeholderKunciApiRoutex']).toBe('<YOUR_ROUTEX_API_KEY>');
  });

  it('B-1799: banner Kunci Khusus Perangkat selaras padding panel (p-3 sm:p-5)', () => {
    expect(ANAK_WIZARD).toContain(
      'bg-amber-500/10 rounded-xl p-3 sm:p-5 flex items-start gap-2'
    );
  });

  it('B-1800: tombol Segarkan memenuhi lantai desktop 38px', () => {
    expect(SUMBER).toContain('min-h-[44px] sm:min-h-[38px] min-w-[44px] sm:min-w-[38px]');
  });

  it('Neon R1 #63 (3): tombol Lihat Skrip Penuh tanpa kelas mati h-7', () => {
    expect(SUMBER + HOOK + ANAK_WIZARD).not.toContain('text-xs h-7 gap-1 whitespace-nowrap shrink-0');
  });

  it('Neon R1 #63 (6): banner sumberGagal selaras p-3 sm:p-5', () => {
    expect(SUMBER).toContain(
      'bg-amber-500/10 rounded-xl p-3 sm:p-5 flex items-center gap-2'
    );
  });

  it("FE-24 (PR-F3): pemeta periodLabel mengenal 'total' → 'Total', bukan jatuh ke 'Bulanan'", () => {
    expect(HOOK).toContain("b.period === 'total'");
    expect(HOOK).toContain("? t('client.periodeTotal')");
    expect(kamusId['client.periodeTotal']).toBe('Total');
    expect(kamusId['client.periodeBulanan']).toBe('Bulanan');
  });
});

describe('Client — migrasi input angka ubah (B-1846)', () => {
  it('B-1846: tujuh batas ubah memakai type="text" + inputMode="numeric", bukan type="number"', () => {
    expect(ANAK).toContain('inputMode="numeric"');
    expect(SUMBER).not.toContain('type="number"');
    expect(ANAK).not.toContain('type="number"');
    expect(ANAK_WIZARD).not.toContain('type="number"');
  });

  it('B-1846: validator angka() menolak pecahan dan notasi ilmiah (pola B-1843)', () => {
    expect(SUMBER).toContain("!/^\\d+$/.test(kini)");
    expect(SUMBER).toContain('Number.isFinite(n)');
  });

  it('Disposisi Neon ronde 1 PR #81 (temuan 5): tidak ada atribut min mati pada input type="text" ubah', () => {
    // min tidak berlaku pada type="text" — satu-satunya pemakaian
    // min={1} di berkas ini sudah dicabut; penolakan pecahan/notasi
    // ilmiah tetap dikunci validator angka() di atas.
    expect(SUMBER).not.toContain('min={');
    expect(ANAK).not.toContain('min={');
    expect(ANAK_WIZARD).not.toContain('min={');
  });
});
