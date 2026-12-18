import { kamusId } from './lib/bahasa/kamus-id';
// Sapuan aman-paralel Agen A — pengunci sisa B-1708 (A4/A5/A6),
// B-1712, dan sisa B-1714. Setiap asersi menyatakan pola BARU terkunci
// pada berkas produksi dan pola LAMA sudah tiada di permukaan yang
// menjadi lingkup butir.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const AKAR = resolve(__dirname);
const baca = (rel: string) => readFileSync(resolve(AKAR, rel), 'utf8');
const hitung = (teks: string, pola: string) => teks.split(pola).length - 1;

const POLA_LANTAI = 'min-h-[44px] sm:min-h-[38px]';

describe('B-1708-A4: input formulir Tambah Pengguna + Kelola Pengguna (Users.tsx) berlantai formulir', () => {
  // B-1904 R7 Users tahap 2-3: 3 input Tambah Pengguna + 2 input
  // Kelola pindah ke kedua drawer anak; gabungan halaman+anak,
  // hitungan sama.
  const src = baca('pages/Users.tsx') + baca('components/users/DrawerBuatPengguna.tsx') + baca('components/users/DrawerDetailPengguna.tsx');
  it('tepat 5 input formulir memakai pola lantai (3 Tambah Pengguna + 2 Kelola Pengguna, ronde 1 Neon)', () => {
    expect(hitung(src, POLA_LANTAI)).toBe(5);
  });
  it('input email & nama membawa kelas lengkap berpola', () => {
    expect(
      hitung(
        src,
        'w-full px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent',
      ),
    ).toBe(2);
  });
  it('input kata sandi (pr-14 ponsel / pr-10 desktop, font-mono) membawa pola sebelum pr-14', () => {
    // Ronde 1 Neon PR #83: pr-14 ponsel agar hitbox tombol mata
    // (44px + right-2 = 52px) tidak menimpa area teks; desktop
    // tetap pr-10 (tombol 28px + right-2 = 36px ≤ 40px).
    expect(hitung(src, 'py-2 min-h-[44px] sm:min-h-[38px] pr-14 sm:pr-10')).toBe(2);
    expect(hitung(src, 'py-2 min-h-[44px] sm:min-h-[38px] pr-10')).toBe(0);
  });
  it('input "Nama tampilan baru" Kelola Pengguna (flex-1) membawa pola lantai', () => {
    expect(
      hitung(
        src,
        'flex-1 px-3 py-2 min-h-[44px] sm:min-h-[38px] bg-bg-surface-2 border border-border rounded-nav text-text-primary focus:outline-none focus:border-accent',
      ),
    ).toBe(1);
  });
});

describe('B-1708-A5: input formulir Tambah Pool Proksi Egress berlantai formulir', () => {
  const src = baca('components/egress/CreateEgressDrawer.tsx');
  it('tepat 4 input (nama, deskripsi, proxy URL, wilayah) memakai pola lantai', () => {
    expect(hitung(src, POLA_LANTAI)).toBe(4);
  });
});

describe('B-1708-A6: input formulir Tambah Parameter Runtime berlantai formulir', () => {
  const src = baca('components/settings/CreateSettingModal.tsx');
  it('tepat 2 input (kunci parameter, deskripsi) memakai pola lantai; textarea nilai tidak disentuh', () => {
    expect(hitung(src, POLA_LANTAI)).toBe(2);
  });
});

describe('B-1712: label tab utama CLI tidak membungkus dua baris', () => {
  const src = baca('components/cli/CLIFilterToolbar.tsx');
  it('kedua tab utama (CLI Terpasang, Katalog Lengkap) ber-whitespace-nowrap', () => {
    expect(hitung(src, 'gap-1.5 whitespace-nowrap transition-all')).toBe(2);
  });
  it('grup tab membungkus di lebar sangat sempit, bukan digulir (lebar-konsol 320px)', () => {
    // Pembaruan sadar penjaga: pola lama gulir mendatar (Codex P2)
    // membuat tab "Katalog Lengkap" terpotong kanan viewport di
    // 320px (right 346 dari total grup ~313px, CI e2e-singkat) —
    // gulir tidak membuat tombol utuh terlihat. Kini grup
    // flex-wrap: di 320px tab kedua turun baris utuh, sedangkan
    // di 390px total ~326px < wadah 330px sehingga tetap satu
    // baris persis seperti B-1712, dan desktop tidak berubah.
    expect(src).toContain('flex flex-wrap gap-2 p-1 bg-bg-surface-2 rounded-inner border border-border min-w-0');
    expect(src).not.toContain('overflow-x-auto min-w-0');
  });
  it('kedua tab memakai px-2 ponsel agar muat 330px di 390px (ronde 1 Neon, terpotong 12px)', () => {
    expect(hitung(src, 'px-2 sm:px-3 py-1.5 min-h-[44px]')).toBe(2);
  });
});

describe('B-1714 (sisa): aria-label dialog bottom-sheet Select meneruskan ariaLabel pemicu', () => {
  const src = baca('components/common/Select.tsx');
  it('dialog sheet memakai ariaLabel pemicu sebagai pilihan pertama', () => {
    expect(src).toContain("aria-label={ariaLabel || label || placeholderEksplisit || t('umum.pilihOpsi')}"); expect(kamusId['umum.pilihOpsi']).toContain('Pilih opsi');
  });
  it('aria-label dialog memakai cadangan bila placeholder masih bawaan (ronde 2 Neon)', () => {
    expect(src).not.toContain("aria-label={ariaLabel || label || placeholder || 'Pilih opsi'}");
  });
  it('pola lama tanpa ariaLabel sudah tiada', () => {
    expect(src).not.toContain("aria-label={label || placeholder || 'Pilih opsi'}");
  });
  it('judul terlihat sheet memakai ariaLabel bila placeholder masih bawaan (ronde 1 Neon)', () => {
    expect(src).toContain("label || placeholderEksplisit || ariaLabel || t('umum.pilihOpsiJudul')"); expect(kamusId['umum.pilihOpsiJudul']).toContain('Pilih Opsi');
  });
  it('judul terlihat sheet tidak lagi menampilkan placeholder mentah sebagai judul', () => {
    expect(src).not.toContain("{label || placeholder || 'Pilih Opsi'}");
  });
});
