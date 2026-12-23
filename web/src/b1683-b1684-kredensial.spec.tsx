// B-1683/B-1684 — spec pengunci perbaikan formulir kredensial inline
// (temuan Tinjauan UI Rinci Neon PR #25 putaran 7, komentar 7206605627;
// kontrol pra-ada di luar diff PR #25, dikerjakan sebagai PR kecil
// tersendiri atas keputusan Arpay 27 Nov 2026).
// B-1683: tombol mata "Tampilkan API key" 14x14px -> kotak sentuh 28px
// terpusat vertikal; tombol "Batal" ganda di header formulir dihapus
// (yang utama di kaki formulir tetap satu-satunya).
// B-1684: tombol strategi rotasi + sub-tab mode autentikasi berlantai
// min-h-[44px] di ponsel / min-h-[28px] di desktop (kelas permukaan
// data padat >= 28px, Standar Tata Letak baris 12 / DS-10 Opsi A).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const baca = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
// B-1904 R7 CredentialsTab tahap 1: form inline di FormTambahKredensial —
// penjaga membaca induk + anak agar hitungan & negatif tetap utuh.
const kredensial =
  baca('components/providers/CredentialsTab.tsx') +
  baca('components/providers/FormTambahKredensial.tsx') +
  baca('components/providers/KartuSesiOAuth.tsx') +
  baca('components/providers/PoolKredensialStandar.tsx');

const hitung = (teks: string, jarum: string) => teks.split(jarum).length - 1;

describe('B-1683: tombol mata + Batal tunggal di CredentialsTab', () => {
  it('tombol mata memakai kotak sentuh 44px ponsel / 28px desktop (B-1862)', () => {
    // B-1862 (9 Des 2026): lantai 28px B-1683 untuk tombol ini
    // digantikan pola keluarga B-1833 — 44px di ponsel, kembali
    // h-7 w-7 di desktop. Audit tahap 3: penyusutan desktop hanya
    // untuk pointer-fine (sm:pointer-fine:...) agar tablet sentuh
    // ≥sm tetap 44px.
    // Rata tengah vertikal (top-1/2 -translate-y-1/2) dipertahankan.
    expect(kredensial).toContain(
      'min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 sm:pointer-fine:h-7 sm:pointer-fine:w-7 rounded-md text-text-muted hover:text-white',
    );
    expect(kredensial).toContain('top-1/2 -translate-y-1/2');
    // Kelas lama tanpa lantai (14x14px) sudah tiada.
    expect(kredensial).not.toContain(
      'className="absolute right-2 top-2 text-text-muted hover:text-white"',
    );
    // Lantai 28px B-1683 sudah tiada untuk tombol ini.
    expect(kredensial).not.toContain('min-w-[28px] min-h-[28px] rounded-md');
  });

  it('tepat satu tombol Batal pada formulir inline (duplikat header tiada)', () => {
    expect(hitung(kredensial, ">{t('penyedia.batal')}</button>")).toBe(1);
    expect(kredensial).not.toContain(
      'className="text-label text-text-muted hover:text-white">Batal</button>',
    );
    // Batal yang dipertahankan adalah tombol kaki formulir.
    expect(kredensial).toContain(
      'bg-bg-surface-2 text-text-primary border border-border hover:text-white transition-colors">{t(\'penyedia.batal\')}</button>',
    );
  });
});

describe('B-1684: lantai tinggi tombol strategi rotasi + sub-tab autentikasi', () => {
  it('kedua tombol strategi rotasi berlantai 44px ponsel / 28px desktop', () => {
    // B-1752 (6 Des 2026): kedua tombol kini membawa
    // whitespace-nowrap (label tidak terbungkus dua baris) — pola
    // hitungan disesuaikan, lantai 44/28px tidak berubah.
    expect(
      hitung(
        kredensial,
        'min-h-[44px] sm:min-h-[28px] rounded-md whitespace-nowrap text-label font-semibold',
      ),
    ).toBe(2);
  });

  it('jarak antar tombol strategi rotasi 8px (gap-2), bukan 4px (PR #26 putaran 1)', () => {
    // Review 6459848875 (sapuan overflow 320px): kelompok strategi
    // kini flex-wrap agar dua tombol whitespace-nowrap tidak
    // melampaui panel layar kecil — jarak gap-2 tidak berubah.
    expect(kredensial).toContain(
      'flex flex-wrap items-center gap-2 bg-bg-surface p-1 rounded-lg border border-border',
    );
    expect(kredensial).not.toContain(
      'flex items-center gap-1 bg-bg-surface p-1 rounded-lg border border-border',
    );
  });

  it('kedua sub-tab mode autentikasi berlantai 44px ponsel / 30px desktop (ronde 1 Neon PR #42), pb-1.5 lama tiada', () => {
    expect(
      hitung(
        kredensial,
        // Audit tahap 3: lantai desktop sub-tab hanya pointer-fine.
        'min-h-[44px] sm:pointer-fine:min-h-[30px] font-medium transition-colors flex items-center gap-1',
      ),
    ).toBe(2);
    expect(kredensial).not.toContain(
      'pb-1.5 font-medium transition-colors flex items-center gap-1',
    );
  });
});
