import React from 'react';
import { cn } from '../../utils/cn';

export interface PageHeaderProps {
  // Judul halaman BUKAN milik komponen ini: Header (App) adalah
  // satu-satunya `<h1>` per halaman (W4-B01/B02: satu nama & satu
  // judul); nama kanonis halaman hidup di `getPageInfo` (App.tsx)
  // dan Sidebar. Prop `title` lama sudah dihapus — seluruh pemanggil
  // bermigrasi ke `description`/`actions`.
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

// KONVENSI HEADING ROUTE-X (B-865) — tangga tingkat yang berlaku
// untuk seluruh dashboard; pengembang yang menambah judul wajib
// mengikuti tangga ini (penyelarasan awal: Putaran Bersih UI/UX #6):
//   h1 — judul halaman. Hanya Header shell yang merendernya (satu
//        per layar); layar pra-shell (Login, ChangePassword)
//        memakai h1 mastheadnya sendiri.
//   h2 — judul seksi halaman/tab, dan judul dialog (primitif
//        Drawer/Modal merender judulnya sebagai h2).
//   h3 — sub-seksi di dalam seksi/dialog; judul kartu dan judul
//        blok keadaan (primitif Card, EmptyState).
//   h4 — nama item di dalam daftar atau kartu bersarang. (Nama
//        pada kartu halaman tingkat-atas adalah JUDUL kartu = h3,
//        terkunci B-007 untuk APIKeyCard.)
// Aturan turunan:
//   - Tingkat mengikuti PENAMPUNG, bukan besar teks: judul di dalam
//     dialog (h2) adalah h3 walau teksnya kecil; nama item di bawah
//     judul tab langsung (h2) adalah h3 bila ia sub-seksi, h4 bila
//     ia item daftar di bawah seksi h3.
//   - Tingkat tidak melompat di dalam satu permukaan: sesudah h2
//     tidak langsung h4 tanpa h3 perantara.
//   - Halaman daftar berseksi-tunggal tidak punya lapisan seksi
//     terpisah antara judul halaman dan bloknya: judul blok/kartu
//     h3 dan nama item h4 langsung di bawah h1 halaman.
//   - Nilai angka/metrik BUKAN heading (ia didahului labelnya), dan
//     judul pada permukaan yang mengumumkan diri sebagai satu pesan
//     (toast, error boundary, alert) bukan bagian tangga halaman.

/**
 * Baris aksi/deskripsi di kepala konten halaman — BUKAN pemilik judul.
 * Merender deskripsi satu baris (konteks faktual halaman) dan aksi
 * halaman dalam satu baris; tanpa elemen heading sama sekali agar
 * judul tidak terduplikasi di bawah `<h1>` Header.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  description,
  actions,
  className = '',
}) => {
  if (!description && !actions) return null;
  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 pb-1',
        className
      )}
    >
      {description ? (
        <p className="text-xs text-text-secondary leading-relaxed font-normal min-w-0">
          {description}
        </p>
      ) : (
        <div className="min-w-0" aria-hidden="true" />
      )}
      {actions && (
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
};
