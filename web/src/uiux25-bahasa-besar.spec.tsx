import { describe, it, expect } from 'vitest';
import { kamusId } from './lib/bahasa/kamus-id';
import { bacaSumber as baca } from './test/mock-bersama';

// Putaran Bersih UI/UX #25 — MR-3 (B-1210..B-1214, B-1216): Bahasa besar —
// kata/istilah Inggris yang lolos dari sensus #24 di toast simpan cakupan
// kunci API, toast + pesan validasi target anggaran, label + aria-label
// bobot penyeimbang beban, teks setel ulang kuota sesi, lencana format
// cadangan, dan judul pemulihan database.
// Spec pengunci ditulis MERAH-DULU di atas basis bf5f7892: sensus sumber
// (frasa lama hilang, padanan Indonesia tampil) TANPA vi.mock apa pun
// di berkas ini.
//
// Catatan cakupan (kepemilikan ditulis di brief, bukan di sini):
// - B-1211 mencakup DUA situs di Budgets.tsx (toast + pesan validasi).
// - B-1212 mencakup DUA situs di SettingsTab.tsx (label + ariaLabel).
// - B-1213 mencakup DUA situs di KuotaSesiPanel.tsx (template tanggal
//   setel ulang + pesan waktu tidak diketahui).
// - B-1216 hanya menghapus parenthetical "(Restore SQL)" pada judul
//   :255; "(SQL)" pada judul :53 dipertahankan (nama format).
// - Kata "reset" sebagai pengenal kode/endpoint BOLEH tetap — asersi
//   negatif di sini menarget string tampil persis, bukan grep buta.

describe('B-1210: "Scope Hak Akses Kunci API" di toast simpan cakupan', () => {
  it('toast memakai "Cakupan Hak Akses Kunci API"', () => {
    // B-1904 R7 Client tahap 4: simpan cakupan pindah ke hook kelola.
    const src = baca('pages/Client.tsx') + baca('lib/useKelolaKunciKlien.ts');
    expect(src).not.toContain('Scope Hak Akses Kunci API');
    expect(src).toContain("toast.success(t('client.cakupanDiperbaruiPesan'), t('client.cakupanDiperbaruiJudul'));"); expect(kamusId['client.cakupanDiperbaruiPesan']).toBe('Cakupan Hak Akses Kunci API berhasil diperbarui.'); expect(kamusId['client.cakupanDiperbaruiJudul']).toBe('Cakupan Kunci Diperbarui');
  });
});

describe('B-1211: "target scope" di toast + pesan validasi anggaran', () => {
  it('toast galat memakai "target cakupan"', () => {
    const src = baca('pages/Budgets.tsx');
    expect(src).not.toContain('target scope');
    // B-1613: panggilan kini membawa judul "Data Anggaran Tidak Lengkap"
    // (patokan teks sumber diperbarui mengikuti bentuk panggilan baru;
    // kekuatan asersi sama — teks panggilan persis).
    expect(src).toContain("toast.error(t('anggaran.pilihTargetCakupan'), t('anggaran.dataBatasTidakLengkap'));"); expect(kamusId['anggaran.pilihTargetCakupan']).toBe('Pilih atau masukkan target cakupan.'); expect(kamusId['anggaran.dataBatasTidakLengkap']).toBe('Data Batas Laju Tidak Lengkap');
  });

  it('pesan validasi memakai "target cakupan"', () => {
    const src = baca('pages/Budgets.tsx');
    // Blacksmith ronde 3 PR #170 (P2): handler kini mengembalikan
    // deskriptor berkunci { field, kunci } yang dirender dalam bahasa
    // aktif, bukan pesan beku — kunci deskriptor lengkapnya (toast di
    // baris atasnya memakai kunci yang sama, jadi asersi kunci saja
    // tidak membuktikan jalur validasi).
    expect(src).toContain(
      "return { field: 'target' as const, kunci: 'anggaran.pilihTargetCakupan' as const };",
    );
    expect(kamusId['anggaran.pilihTargetCakupan']).toBe('Pilih atau masukkan target cakupan.');
  });
});

describe('B-1212: "Bobot Load Balance" di label + aria-label', () => {
  it('label memakai "Bobot Penyeimbang Beban"', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).not.toContain('Bobot Load Balance');
    expect(src).toContain(">{t('penyedia.bobotPenyeimbang')}</label>");
  });

  it('aria-label memakai "Bobot Penyeimbang Beban"', () => {
    const src = baca('components/providers/SettingsTab.tsx');
    expect(src).toContain("ariaLabel={t('penyedia.bobotPenyeimbang')}");
  });
});

describe('B-1213: "Reset ..." / "Waktu reset tidak diketahui" di kuota sesi', () => {
  it('template tanggal memakai "Setel ulang ..."', () => {
    const src = baca('components/providers/KuotaSesiPanel.tsx');
    expect(src).not.toContain('Reset ${');
    expect(src).toContain("t('penyedia.setelUlangPada'");
  });

  it('pesan waktu tidak diketahui memakai "Waktu setel ulang tidak diketahui"', () => {
    const src = baca('components/providers/KuotaSesiPanel.tsx');
    expect(src).not.toContain('Waktu reset tidak diketahui');
    expect(src).toContain("return t('penyedia.resetTidakDiketahui');");
  });
});

describe('B-1214: lencana "PostgreSQL Native" di BackupTab', () => {
  it('lencana memakai "PostgreSQL Bawaan"', () => {
    const src = baca('components/settings/BackupTab.tsx');
    expect(src).not.toContain('PostgreSQL Native');
    expect(src).toContain("{t('pengaturan.postgresqlBawaan')}"); expect(kamusId['pengaturan.postgresqlBawaan']).toBe('PostgreSQL Bawaan');
  });
});

describe('B-1216: judul "Pemulihan Basis Data (Restore SQL)" di BackupTab', () => {
  it('judul kolom kanan memakai "Pemulihan Basis Data" tanpa parenthetical', () => {
    const src = baca('components/settings/BackupTab.tsx');
    expect(src).not.toContain('Pemulihan Database (Restore SQL)');
    expect(src).toContain("<span>{t('pengaturan.pemulihanJudul')}</span>"); expect(kamusId['pengaturan.pemulihanJudul']).toBe('Pemulihan Basis Data');
  });

  it('"(SQL)" pada judul halaman dipertahankan (nama format)', () => {
    const src = baca('components/settings/BackupTab.tsx');
    expect(src).toContain("{t('pengaturan.cadanganJudul')}"); expect(kamusId['pengaturan.cadanganJudul']).toBe('Pencadangan & Pemulihan Basis Data (SQL)');
  });
});
