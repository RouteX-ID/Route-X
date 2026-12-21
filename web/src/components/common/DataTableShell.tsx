import React from 'react';

// DataTableShell — pembungkus tabel baku halaman-halaman dashboard
// (Fase 2 R7). Mengkodekan pelajaran QA final 1 Nov 2026 agar tidak
// dihafal ulang per halaman:
//
// 1. Wadah selalu `overflow-x-auto` — halaman tidak pernah scroll
//    horizontal; yang bergeser hanya tabel di dalam kartunya.
// 2. Tabel selalu `w-full text-left text-xs` dengan token tema yang sama.
// 3. Kepadatan sel mengikuti satu skala padding responsif (kelas*Padat
//    di bawah): sempit di bawah `sm`, lega dari `sm` ke atas, supaya
//    kolom aksi tetap terjangkau di viewport kecil (kasus tabel Pengguna
//    yang melebar 445px di layar 412px, PR #172–#173).
//
// Shell TIDAK menebak kolom mana yang fleksibel: sel berisi teks panjang
// satu token (email, ID) tetap wajib dibatasi pemakai dengan max-w-* +
// truncate, seperti pola di halaman Pengguna.
export interface DataTableShellProps {
  children: React.ReactNode;
  // Kelas tambahan pada wadah (mis. menyembunyikan tabel di layar kecil
  // seperti halaman Requests yang menampilkan daftar kartu di mobile).
  className?: string;
  testId?: string;
}

export const DataTableShell: React.FC<DataTableShellProps> = ({
  children,
  className = '',
  testId,
}) => (
  <div className={`overflow-x-auto ${className}`.trim()}>
    <table className="w-full text-left text-xs" data-testid={testId}>
      {children}
    </table>
  </div>
);

// Refaktor UI/UX Des 2026 — kelas sel PADAT untuk tabel data operasional
// (Permintaan, Log Audit, Pengguna, Webhook). Audit mengukur baris
// 49–64px karena tiap sel menumpuk dua baris teks di atas py-3; daftar
// panjang jadi harus digulir tiga layar untuk 25 entri. Sel padat
// berisi SATU baris teks (text-xs = 16px) + py-1.5 → baris ±28–30px di
// desktop, rentang 28–34px aturan Calm Console. Kelas sel lama
// (kelasSelKepala/kelasSelIsi, py-3) dihapus karena tidak ada lagi
// tabel yang memakainya.
// - kelasSelIsiPadat     : sel isi satu baris.
// - kelasSelAksiPadat    : sel berisi tombol ringkas (tinggi 26px di
//                          desktop) — py-1 agar baris tetap ≤34px.
// - kelasSelKepalaPadat  : kepala tabel padat (huruf kapital redup).
// - kelasAngka           : kolom numerik — rata kanan + angka tabular
//                          agar digit sejajar per kolom saat dipindai.
// - kelasBarisPadat      : baris yang dapat diklik (membuka drawer
//                          detail): hover netral, bukan warna aksen.
// - kelasTombolPadat     : penimpa tinggi tombol Button size="sm" di
//                          dalam baris padat (44px ponsel tetap utuh).
export const kelasSelIsiPadat = 'px-2.5 py-1.5 sm:px-3';
export const kelasSelKepalaPadat =
  'px-2.5 py-2 sm:px-3 text-label font-semibold text-text-muted uppercase tracking-wide whitespace-nowrap';
export const kelasSelKepalaPadatKanan = `${kelasSelKepalaPadat} text-right`;
export const kelasAngka = 'text-right tabular-nums whitespace-nowrap';
export const kelasBarisPadat =
  'hover:bg-bg-surface-2/50 cursor-pointer transition-colors focus:outline-none focus-visible:bg-bg-surface-2 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent';

// Alias transisi refaktor UI/UX: tabel Pengguna dan Log Audit belum
// migrasi ke kelas padat (tahap Sistem); alias dihapus di tahap itu.
export const kelasSelKepala =
  'px-2.5 py-3 sm:px-4 text-label font-semibold text-text-muted uppercase tracking-wide';
export const kelasSelKepalaKanan = `${kelasSelKepala} text-right`;
export const kelasSelIsi = 'px-2.5 py-3 sm:px-4';
