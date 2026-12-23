import React from 'react';
import { CheckCircle2, Terminal, Search, Filter } from 'lucide-react';
import { kelasSegmen, kelasTrekSegmen } from '../common/kelasSegmen';
import { Select } from '../common/Select';
import { labelKategoriCli } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface CLIFilterToolbarProps {
  mainTab: 'installed' | 'all';
  setMainTab: (tab: 'installed' | 'all') => void;
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  categories: string[];
}

// B-1125 (Putaran #22): label kategori filter CLI berbahasa Indonesia;
// pemetaan bersama labelKategoriCli di ./types (B-1666 putaran 3).

export const CLIFilterToolbar: React.FC<CLIFilterToolbarProps> = ({
  mainTab,
  setMainTab,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  categories,
}) => {
  const { t } = useBahasa();
  const tab = (nilai: 'installed' | 'all', label: string, ikon: React.ReactNode) => (
    <button
      type="button"
      aria-pressed={mainTab === nilai}
      onClick={() => setMainTab(nilai)}
      className={`${kelasSegmen(mainTab === nilai, 'min-h-[44px] sm:pointer-fine:min-h-[30px]')} gap-1.5`}
    >
      {ikon}
      {label}
    </button>
  );
  return (
    // Tahap 4 refaktor UI/UX: bilah filter tanpa kartu sendiri; hitungan
    // perkakas hanya ada di strip KPI. flex-wrap (R-03): pada desktop
    // sempit filter turun baris, bukan terdorong keluar tepi.
    <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:items-center justify-between">
      {/* Lebar-konsol 320px: grup tab membungkus, bukan gulir mendatar. */}
      <div className={`${kelasTrekSegmen} flex-wrap self-start`}>
        {tab('installed', t('cli.cliTerpasang'), <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />)}
        {tab('all', t('cli.katalogLengkap'), <Terminal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />)}
      </div>

      {/* Search & Category Filter */}
      <div className="flex items-center gap-3 w-full sm:w-auto">
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            aria-label={t('cli.cariAlatCli')}
            placeholder={t('cli.cariCliPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-ringkas min-h-[44px] sm:pointer-fine:min-h-[34px] w-full bg-bg-surface-2 border border-border rounded-md pl-9 pr-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 min-w-[170px] sm:min-w-[190px]">
          <Filter className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
          <div className="flex-1">
            <Select
              variant="compact"
              // B-1834 (triase VL PR #70-72): pemicu filter 44px di
              // ponsel, desktop 34px (sm:min-h-[34px]) sejajar bilah
              // pencarian 34px — KOREKSI Agen A (komentar 7551946569,
              // disposisi Neon ronde 1): keputusan triase awal
              // "desktop tetap 32px" salah karena mengembalikan
              // ketidaksejajaran 2px yang sudah diselesaikan B-1848
              // (PR #81). triggerClassName menimpa min-h-[32px]
              // varian compact hanya untuk pemicu ini (bukan global).
              triggerClassName="min-h-[44px] sm:pointer-fine:min-h-[34px]"
              value={selectedCategory}
              onChange={(val) => setSelectedCategory(val)}
              options={[
                { value: 'all', label: t('cli.semuaKategori') },
                ...categories
                  .filter((c) => c !== 'all')
                  .map((cat) => ({
                    value: cat,
                    label: labelKategoriCli(cat),
                  })),
              ]}
              aria-label={t('cli.filterKategoriAlatCli')}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
