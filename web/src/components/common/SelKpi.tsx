import React from 'react';
import { KpiCell } from './KpiStrip';

type NadaKpi = 'netral' | 'sehat' | 'peringatan' | 'galat';

const warnaNada: Record<NadaKpi, string> = {
  netral: 'text-text-primary',
  sehat: 'text-emerald-400',
  peringatan: 'text-amber-400',
  galat: 'text-rose-400',
};

interface SelKpiProps {
  label: string;
  // null = belum terukur (sumber belum tiba atau gagal): tampil "—",
  // bukan angka 0 karangan.
  nilai: React.ReactNode | null;
  // Warna hanya untuk status; bawaan netral.
  nada?: NadaKpi;
  // Nilai berupa teks panjang (alamat): membungkus penuh, bukan
  // terpotong — ujung alamat justru bagian yang perlu terbaca.
  bungkus?: boolean;
  testId?: string;
}

// Sel KPI ringkas grup Akses (tahap 4 refaktor UI/UX): satu resep label
// + nilai di dalam KpiStrip, sama dengan strip ringkasan Penyedia.
export const SelKpi: React.FC<SelKpiProps> = ({ label, nilai, nada = 'netral', bungkus = false, testId }) => (
  // Label membungkus di ponsel sempit; nilai didorong ke dasar sel agar
  // tetap sejajar dengan sel di sebelahnya.
  <KpiCell data-testid={testId} className="flex flex-col">
    <span className="text-label font-medium uppercase tracking-wider text-text-muted block text-balance min-[480px]:truncate">
      {label}
    </span>
    <div
      className={`mt-auto pt-1.5 text-xl font-semibold tabular-nums tracking-tight ${
        bungkus && nilai !== null ? 'leading-tight break-all' : 'leading-none truncate'
      } ${nilai === null ? 'text-text-muted' : warnaNada[nada]}`}
    >
      {nilai === null ? '—' : nilai}
    </div>
  </KpiCell>
);
