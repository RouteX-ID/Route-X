import React from 'react';
import { KepalaTabelPermintaan } from './KepalaTabelPermintaan';
import { kelasSelIsiPadat } from '../common/DataTableShell';

export interface RequestTableSkeletonProps {
  mobileCount?: number;
  desktopCount?: number;
}

// Refaktor UI/UX Des 2026: kerangka memakai kepala tabel yang SAMA
// dengan tabel asli (KepalaTabelPermintaan) dan tinggi baris padat,
// sehingga tata letak tidak melompat saat data tiba. Kerangka ponsel
// berupa baris berpemisah di dalam panel hasil — tidak lagi kotak
// berbingkai per kartu (panel di dalam panel).
export const RequestTableSkeleton: React.FC<RequestTableSkeletonProps> = ({
  mobileCount = 5,
  desktopCount = 8,
}) => {
  // Pengumuman "memuat" dimiliki live region halaman (B-970); kerangka
  // sendiri hanya visual.
  return (
    <div aria-hidden="true">
      {/* Mobile skeleton */}
      <div className="sm:hidden divide-y divide-border/60">
        {Array.from({ length: mobileCount }).map((_, i) => (
          <div key={i} className="p-3 animate-pulse space-y-2">
            <div className="flex justify-between items-center">
              <div className="h-4 bg-bg-surface-2 rounded w-28" />
              <div className="h-3 bg-bg-surface-2 rounded w-16" />
            </div>
            <div className="h-3 bg-bg-surface-2 rounded w-40" />
          </div>
        ))}
      </div>

      {/* Desktop table skeleton */}
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-left text-xs">
          <KepalaTabelPermintaan />
          <tbody className="divide-y divide-border/60">
            {Array.from({ length: desktopCount }).map((_, i) => (
              <tr key={i} className="animate-pulse">
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-10" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-14" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-28" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-24" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-10 ml-auto" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-16 ml-auto" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-12 ml-auto" /></td>
                <td className={`${kelasSelIsiPadat} hidden lg:table-cell`}><div className="h-3.5 bg-bg-surface-2 rounded w-12 ml-auto" /></td>
                <td className={`${kelasSelIsiPadat} hidden xl:table-cell`}><div className="h-3.5 bg-bg-surface-2 rounded w-16" /></td>
                <td className={`${kelasSelIsiPadat} hidden lg:table-cell`}><div className="h-3.5 bg-bg-surface-2 rounded w-20" /></td>
                <td className={kelasSelIsiPadat}><div className="h-3.5 bg-bg-surface-2 rounded w-10 ml-auto" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
