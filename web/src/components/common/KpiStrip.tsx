import React from 'react';
import { cn } from '../../utils/cn';

// Strip KPI Calm Console: SATU panel samar per seksi (bg-bg-surface-1/40 +
// border-border/60) dengan sel-sel berpemisah garis rambut — bukan kartu
// bertumpuk per metrik. Dipakai bersama Dasbor dan Observabilitas agar
// kedua strip identik (2x2 di ponsel, 4 sejajar mulai lg).
//
// Pemisah diturunkan dari posisi sel, jadi pemanggil cukup merender
// <KpiCell> berurutan:
// - ponsel (2 kolom): sel genap berbatas kiri, baris kedua berbatas atas;
// - lg (4 kolom): sel ke-2..4 berbatas kiri, tanpa batas atas.
const kelasPanelKpi =
  'grid grid-cols-2 lg:grid-cols-4 bg-bg-surface-1/40 border border-border/60 rounded-xl overflow-hidden';

const kelasSelKpi =
  'min-w-0 p-3 sm:p-5 border-border/60 [&:nth-child(2n)]:border-l [&:nth-child(n+3)]:border-t lg:[&:nth-child(n+3)]:border-t-0 lg:[&:nth-child(n+2)]:border-l';

export const KpiStrip: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div className={cn(kelasPanelKpi, className)} {...props}>
    {children}
  </div>
);

export const KpiCell: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...props }) => (
  <div className={cn(kelasSelKpi, className)} {...props}>
    {children}
  </div>
);
