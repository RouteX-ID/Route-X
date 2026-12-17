import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kamusId } from './lib/bahasa/kamus-id';

// Batch W11 (Polesan UI/UX #11, B-1621): empat placeholder yang lolos
// dari sapuan #9/#10 karena keadaannya tidak pernah benar-benar dibuka
// pada putaran sebelumnya — formulir Tambah Parameter tidak pernah
// dibuka, drawer Kelola Pengguna dan Ubah Egress tidak pernah dibuka
// (sapuan lama hanya membuka drawer/modal *buat*). Sensus gerbang #11
// membuka ketiganya dan mengukur keempatnya terpotong. Akar bersama
// dengan W-02/W10: aturan anti-zoom index.css memaksa font-size 16px
// untuk input pada ≤768px, sehingga placeholder yang dianggarkan
// pada 12px meluber melewati clientWidth kolomnya; W11-01/W11-02
// bahkan terpotong pada 12px karena kolom formulirnya sempit
// (±295–378px di semua lebar). Pola perbaikan tunggal, sama dengan
// W-02/W10: persingkat menjadi contoh pendek; label di atas kolom
// TIDAK berubah dan sudah memuat penjelasannya.
//
// W11-01: placeholder Kunci Parameter pada formulir Tambah Parameter
// (CreateSettingModal) — 600 vs 288px @390 (defisit 312px, terbesar
// putaran ini); juga terpotong @834/@1440 (420 vs 378px). String
// final 'catatan:jadwal-pemeliharaan' — satu contoh format namespace
// tetap terbaca; contoh kedua (info:kontak-darurat) dibuang.
// W11-02: placeholder Ganti URL Proksi pada drawer Ubah Egress
// (EditEgressDrawer) — 540 vs 296px @390; juga terpotong @834/@1440
// (378 vs 295px). Veld ini hanya ada di drawer Ubah (drawer Buat
// memakai veld URL awal dengan placeholder lain) — tidak ada kembar.
// W11-03: placeholder Deskripsi Singkat pada formulir yang sama
// dengan W11-01 — 352 vs 288px @390 saja (@834/@1440 muat).
// W11-04: placeholder Kata sandi sementara pada drawer Kelola
// Pengguna (Users) — 200 vs 142px @390 (veldnya memang sempit).
// Alternatif 'Sandi sementara' ±150px masih defisit ±8px, jadi
// string final 'Sandi baru'. PENTING: yang berubah HANYA atribut
// placeholder — aria-label 'Kata sandi sementara' dan pesan galat
// 'Kata sandi sementara wajib diisi.' adalah label/pesan dan TIDAK
// berubah; keutuhannya dikunci juga di bawah.

const diSini = path.dirname(fileURLToPath(import.meta.url));

const baca = (rel: string) => readFileSync(path.join(diSini, rel), 'utf8');

function* jalan(dir: string): Generator<string> {
  for (const nama of readdirSync(dir)) {
    const p = path.join(dir, nama);
    if (statSync(p).isDirectory()) yield* jalan(p);
    else if (/\.tsx?$/.test(nama) && !/\.spec\.tsx?$/.test(nama)) yield p;
  }
}

const semuaSumber = () =>
  Array.from(jalan(diSini))
    .map((p) => readFileSync(p, 'utf8'))
    .join('\n');

describe('W11-01: placeholder Kunci Parameter dipersingkat', () => {
  it('CreateSettingModal memakai "catatan:jadwal-pemeliharaan"; string lama hilang di seluruh sumber', () => {
    const src = baca('components/settings/CreateSettingModal.tsx');
    expect(src).toContain("placeholder={t('pengaturan.contohKunciParameter')}"); expect(kamusId['pengaturan.contohKunciParameter']).toBe('catatan:jadwal-pemeliharaan');
    expect(semuaSumber()).not.toContain(
      'contoh: catatan:jadwal-pemeliharaan atau info:kontak-darurat',
    );
  });
});

describe('W11-02: placeholder Ganti URL Proksi drawer Ubah Egress dipersingkat', () => {
  it('EditEgressDrawer memakai "Kosongkan bila tidak diubah"; string lama hilang di seluruh sumber', () => {
    const src = baca('components/egress/EditEgressDrawer.tsx');
    expect(src).toContain('egress.kosongkanBilaTidakDiubah'); expect(kamusId['egress.kosongkanBilaTidakDiubah']).toContain('Kosongkan bila tidak diubah');
    expect(semuaSumber()).not.toContain(
      'Kosongkan jika tidak ingin mengubah URL proxy saat ini',
    );
  });
});

describe('W11-03: placeholder Deskripsi Singkat Tambah Parameter dipersingkat', () => {
  it('CreateSettingModal memakai "Fungsi atau tujuan parameter…"; string lama hilang di seluruh sumber', () => {
    const src = baca('components/settings/CreateSettingModal.tsx');
    expect(src).toContain("placeholder={t('pengaturan.deskripsiParameterPlaceholder')}"); expect(kamusId['pengaturan.deskripsiParameterPlaceholder']).toBe('Fungsi atau tujuan parameter…');
    expect(semuaSumber()).not.toContain(
      'Keterangan fungsi atau tujuan parameter ini…',
    );
  });
});

describe('W11-04: placeholder sandi Kelola Pengguna dipersingkat, label/pesan utuh', () => {
  it('Users memakai placeholder "Sandi baru"; placeholder lama hilang di seluruh sumber', () => {
    // B-1904 R7 Users tahap 3: placeholder pindah ke drawer anak.
    const src = baca('pages/Users.tsx') + baca('components/users/DrawerDetailPengguna.tsx');
    expect(src).toContain("placeholder={t('pengguna.sandiBaruPlaceholder')}"); expect(kamusId['pengguna.sandiBaruPlaceholder']).toBe('Sandi baru');
    expect(semuaSumber()).not.toContain('placeholder="Kata sandi sementara"');
  });

  it('aria-label dan pesan galat "Kata sandi sementara" TIDAK berubah', () => {
    const src = baca('pages/Users.tsx') + baca('components/users/DrawerDetailPengguna.tsx');
    expect(src).toContain("aria-label={t('pengguna.kataSandiSementara')}"); expect(kamusId['pengguna.kataSandiSementara']).toBe('Kata sandi sementara');
    expect(src).toContain("t('pengguna.sandiSementaraWajib')"); expect(kamusId['pengguna.sandiSementaraWajib']).toBe('Kata sandi sementara wajib diisi.');
  });
});
