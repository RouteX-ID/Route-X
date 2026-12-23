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
  testId?: string;
}

// Sel KPI ringkas grup Akses (tahap 4 refaktor UI/UX): satu resep label
// + nilai di dalam KpiStrip, sama dengan strip ringkasan Penyedia.
export const SelKpi: React.FC<SelKpiProps> = ({ label, nilai, nada = 'netral', testId }) => (
  <KpiCell data-testid={testId}>
    <span className="text-label font-medium uppercase tracking-wider text-text-muted truncate block">
      {label}
    </span>
    <div
      className={`mt-1.5 text-xl leading-none font-semibold tabular-nums tracking-tight truncate ${
        nilai === null ? 'text-text-muted' : warnaNada[nada]
      }`}
    >
      {nilai === null ? '—' : nilai}
    </div>
  </KpiCell>
);
