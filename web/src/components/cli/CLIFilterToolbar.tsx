import React from 'react';
import { CheckCircle2, Terminal, Search, Filter } from 'lucide-react';
import { Select } from '../common/Select';
import { labelKategoriCli } from './types';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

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

// B-1125 (Putaran #22): label kategori filter CLI berbahasa Indonesia;
// pemetaan bersama labelKategoriCli di ./types (B-1666 putaran 3).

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
  const { t } = useBahasa();
  return (
    <div className="flex flex-col sm:flex-row flex-wrap gap-3 items-center justify-between bg-bg-surface-1/40 p-3 sm:p-5 rounded-card border border-border/60">
      {/* R-03 (Polesan #3): flex-wrap pada wadah — pada desktop
          sempit 900px tab + status + filter tidak muat sebaris dan
          dropdown kategori terdorong keluar tepi (right 1083); kini
          filter membungkus ke baris kedua mengikuti pola wrap yang
          sudah dipakai di tempat lain. */}
      {/* Tab Utama: Terpasang vs Semua */}
      <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
        {/* Lebar-konsol 320px: grup tab membungkus (flex-wrap),
            bukan gulir mendatar — total kedua tab ~313px sehingga
            tab "Katalog Lengkap" terpotong di kanan viewport
            (right 346) walau grupnya bisa digulir. Di 390px total
            itu muat satu baris (~326px < wadah 330px, B-1712) dan
            di desktop juga, jadi bungkus hanya terjadi di lebar
            yang memang tidak muat; lantai 44px per tab tidak
            berubah. */}
        <div className="flex flex-wrap gap-2 p-1 bg-bg-surface-2 rounded-inner border border-border min-w-0">
          <button
            type="button"
            aria-pressed={mainTab === 'installed'}
            onClick={() => setMainTab('installed')}
            // B-1712 (ronde 1 Neon): px-3 membuat total grup tab 342px
            // di 390px (wadah 330px) — tab kedua terpotong 12px; px-2
            // ponsel menghemat 16px (total ~326px) tanpa mengubah
            // desktop (sm:px-3) maupun lantai 44px.
            // B-1704: lantai sentuh 44px di ponsel (DS-10 Opsi A,
            // kontrol utama). Tinggi alami tombol ini ~31px (satu
            // baris, terukur 30,66px di lebar 500px); di 390px ia
            // tampak 44px HANYA karena label membungkus dua baris —
            // rapuh bila bungkus itu hilang. Lantai eksplisit di sini
            // mengunci 44px; sm:min-h-0 mengembalikan tinggi alami
            // desktop ~31px (B-1671 butir 4, sudah tercatat, TIDAK
            // disentuh). Pola korpus: Settings.tsx
            // (min-h-[44px] lg:min-h-0), APIKeyCard.tsx
            // (min-h-[44px] sm:min-h-0).
            className={`text-xs px-2 sm:px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-md font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
              mainTab === 'installed'
                ? 'bg-accent text-white shadow'
                : 'text-text-muted hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {t('cli.cliTerpasang')}
            {/* B-851: lencana pada tab aktif berteks putih — teks hitam di
                atas aksen efektif #005AB3 hanya berkontras 3,11:1. Berlaku
                juga untuk lencana tab "Katalog Lengkap" di bawah. */}
            <span
              className={`px-1.5 py-0.5 rounded-full text-label ${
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
            // B-1712 (ronde 1 Neon): sama seperti tab "CLI Terpasang"
            // di atas — px-2 ponsel agar grup tab muat 330px di 390px.
            // B-1704: lantai yang sama dengan tab "CLI Terpasang" di
            // atas — tinggi alami ~31px, 44px di 390px hanya karena
            // bungkus dua baris; sm:min-h-0 menjaga desktop ~31px
            // (B-1671 butir 4, tidak disentuh).
            className={`text-xs px-2 sm:px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-md font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
              mainTab === 'all'
                ? 'bg-accent text-white shadow'
                : 'text-text-muted hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 shrink-0" />
            {t('cli.katalogLengkap')}
            <span
              className={`px-1.5 py-0.5 rounded-full text-label ${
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
        <p className="text-label text-text-muted w-full sm:w-auto text-center sm:text-left order-first sm:order-none">
          <span className="text-emerald-400 font-semibold">{statusCounts.terkonfigurasi}</span>{' '}
          {t('cli.terarahKeRoutex')} ·{' '}
          <span className="text-amber-300 font-semibold">{statusCounts.belumDikonfigurasi}</span>{' '}
          {t('cli.terpasangBelumDikonfigurasi')}
        </p>
      )}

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
