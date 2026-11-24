import React from 'react';
import { CheckCircle2, Terminal, Search, Filter } from 'lucide-react';
import { Select } from '../common/Select';

export interface CLIFilterToolbarProps {
  mainTab: 'installed' | 'all';
  setMainTab: (tab: 'installed' | 'all') => void;
  installedCount: number;
  totalCount: number;
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  categories: string[];
  // Hitungan keadaan konfigurasi (Fase 2 R4): berapa tool sudah terarah
  // ke Route-X dan berapa yang terpasang tetapi belum dikonfigurasi.
  statusCounts?: { terkonfigurasi: number; belumDikonfigurasi: number };
}

// B-1125 (Putaran #22): label kategori filter CLI berbahasa Indonesia.
// NILAI tetap kunci Inggris — sama dengan `CATEGORIES` di
// pages/CLIIntegrations.tsx dan `tool.category` — supaya pencocokan
// filter tidak rusak; hanya label tampil yang dipetakan di sini.
const LABEL_KATEGORI_CLI: Record<string, string> = {
  'Coding Agent': 'Agen Koding',
  'Terminal Assistant': 'Asisten Terminal',
  'Local LLM': 'LLM Lokal',
  'Git Automation': 'Otomasi Git',
  'Workflow & Prompts': 'Alur Kerja & Prompt',
  'DevOps & SRE': 'DevOps & SRE',
};

export const CLIFilterToolbar: React.FC<CLIFilterToolbarProps> = ({
  mainTab,
  setMainTab,
  installedCount,
  totalCount,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  categories,
  statusCounts,
}) => {
  return (
    <div className="flex flex-col sm:flex-row flex-wrap gap-3 items-center justify-between bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60">
      {/* R-03 (Polesan #3): flex-wrap pada wadah — pada desktop
          sempit 900px tab + status + filter tidak muat sebaris dan
          dropdown kategori terdorong keluar tepi (right 1083); kini
          filter membungkus ke baris kedua mengikuti pola wrap yang
          sudah dipakai di tempat lain. */}
      {/* Tab Utama: Terpasang vs Semua */}
      <div className="flex items-center gap-2 w-full sm:w-auto">
        <div className="flex p-1 bg-bg-surface-2 rounded-inner border border-border">
          <button
            type="button"
            aria-pressed={mainTab === 'installed'}
            onClick={() => setMainTab('installed')}
            className={`text-xs px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-all ${
              mainTab === 'installed'
                ? 'bg-accent text-white shadow'
                : 'text-text-muted hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            CLI Terpasang
            {/* B-851: lencana pada tab aktif berteks putih — teks hitam di
                atas aksen efektif #005AB3 hanya berkontras 3,11:1. Berlaku
                juga untuk lencana tab "Katalog Lengkap" di bawah. */}
            <span
              className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                mainTab === 'installed'
                  ? 'bg-black/20 text-white font-bold'
                  : 'bg-bg-surface-3 text-text-secondary'
              }`}
            >
              {installedCount}
            </span>
          </button>

          <button
            type="button"
            aria-pressed={mainTab === 'all'}
            onClick={() => setMainTab('all')}
            className={`text-xs px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-all ${
              mainTab === 'all'
                ? 'bg-accent text-white shadow'
                : 'text-text-muted hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Katalog Lengkap
            <span
              className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                mainTab === 'all'
                  ? 'bg-black/20 text-white font-bold'
                  : 'bg-bg-surface-3 text-text-secondary'
              }`}
            >
              {totalCount}
            </span>
          </button>
        </div>
      </div>

      {statusCounts && (
        <p className="text-[11px] text-text-muted w-full sm:w-auto text-center sm:text-left order-first sm:order-none">
          <span className="text-emerald-400 font-semibold">{statusCounts.terkonfigurasi}</span>{' '}
          terarah ke Route-X ·{' '}
          <span className="text-amber-300 font-semibold">{statusCounts.belumDikonfigurasi}</span>{' '}
          terpasang belum dikonfigurasi
        </p>
      )}

      {/* Search & Category Filter */}
      <div className="flex items-center gap-3 w-full sm:w-auto">
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-text-muted" />
          <input
            type="text"
            aria-label="Cari alat CLI"
            placeholder="Cari CLI…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input-ringkas min-h-[34px] w-full bg-bg-surface-2 border border-border rounded-md pl-9 pr-3 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 min-w-[170px] sm:min-w-[190px]">
          <Filter className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
          <div className="flex-1">
            <Select
              variant="compact"
              value={selectedCategory}
              onChange={(val) => setSelectedCategory(val)}
              options={[
                { value: 'all', label: 'Semua Kategori' },
                ...categories
                  .filter((c) => c !== 'all')
                  .map((cat) => ({
                    value: cat,
                    label: LABEL_KATEGORI_CLI[cat] ?? cat,
                  })),
              ]}
              aria-label="Filter kategori alat CLI"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
