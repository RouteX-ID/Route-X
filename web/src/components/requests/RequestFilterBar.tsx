import React, { useId, useState } from 'react';
import { Search, Filter, Clock, Server, CheckCircle2, AlertCircle, ChevronDown, X } from 'lucide-react';
import { Select } from '../common/Select';
import type { RequestTabFilter } from './utils';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export interface RequestFilterBarProps {
  activeTab: RequestTabFilter;
  onTabChange: (tab: RequestTabFilter) => void;
  search: string;
  onSearchChange: (value: string) => void;
  // FE-34: kata kunci eksplisit opsional — tombol X meneruskan '' agar
  // pemuatan ulang tidak membaca state lama (stale closure).
  onSearchSubmit?: (kataKunci?: string) => void;
  providerFilter?: string;
  onProviderFilterChange?: (provider: string) => void;
  // Provider nyata milik operator (id + nama) dari API. Nilainya ID yang
  // dikirim sebagai provider_id — menggantikan daftar slug vendor karangan
  // lama yang tidak cocok dengan filter backend mana pun (audit3 V-FJ-03).
  providers?: Array<{ id: string; name: string }>;
  // B-454: daftar provider gagal dimuat — filter menandainya agar
  // tidak tertukar dengan "memang tidak ada provider".
  providersError?: string | null;
  statusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
  timeRangeFilter?: string;
  onTimeRangeFilterChange?: (range: string) => void;
  onResetFilters?: () => void;
}

// B-876: id region hasil di halaman Requests (pemilik panel di
// bawah). Konstanta bersama agar rujukan aria-controls kelompok
// filter tidak pernah menggantung: halaman Requests memasang id
// ini pada section hasilnya, komponen ini merujuknya.
export const ID_REGION_HASIL_PERMINTAAN = 'hasil-permintaan';

// PR-I4: label sebagai kunci kamus, diterjemahkan saat render.
const TABS: Array<{ id: RequestTabFilter; label: KunciBahasa }> = [
  { id: 'all', label: 'permintaan.tabSemua' },
  { id: 'success', label: 'permintaan.tabSukses' },
  { id: 'errors', label: 'permintaan.tabGalat' },
];



const STATUS_OPTIONS: Array<{ value: string; label: KunciBahasa | '200 OK' }> = [
  { value: '', label: 'permintaan.statusSemua' },
  { value: '200', label: '200 OK' },
  { value: '400', label: 'permintaan.status400' },
  { value: '401', label: 'permintaan.status401' },
  { value: '429', label: 'permintaan.status429' },
  { value: '500', label: 'permintaan.status500' },
  { value: '502', label: 'permintaan.status502' },
  { value: '504', label: 'permintaan.status504' },
];

const TIME_RANGES: Array<{ value: string; label: KunciBahasa }> = [
  { value: '', label: 'permintaan.waktuSemua' },
  { value: '15m', label: 'permintaan.waktu15m' },
  { value: '1h', label: 'permintaan.waktu1j' },
  { value: '24h', label: 'permintaan.waktu24j' },
  { value: '7d', label: 'permintaan.waktu7h' },
];

export const RequestFilterBar: React.FC<RequestFilterBarProps> = ({
  activeTab,
  onTabChange,
  search,
  onSearchChange,
  onSearchSubmit,
  providerFilter = '',
  onProviderFilterChange,
  providers = [],
  providersError = null,
  statusFilter = '',
  onStatusFilterChange,
  timeRangeFilter = '',
  onTimeRangeFilterChange,
  onResetFilters,
}) => {
  // B-840: span galat muat provider ber-id, dirujuk aria-describedby
  // Select provider selama galatnya tampil (pola GalatField B-812;
  // sejak B-1649 pemicunya Select kustom proyek, bukan select native).
  const { t } = useBahasa();
  const idGalatProvider = `provider-galat-${useId().replace(/:/g, '')}`;
  // Filter lanjutan terlipat bawaan di viewport kecil (Fase 3 P5):
  // panel filter dulu memakan ±45% layar pertama di mobile. Dari sm ke
  // atas panel selalu tampil seperti biasa.
  const [lanjutanTerbuka, setLanjutanTerbuka] = useState(false);
  const jumlahFilterLanjutan = [providerFilter, statusFilter, timeRangeFilter].filter(Boolean).length;

  const hasActiveFilters = Boolean(
    search ||
    providerFilter ||
    statusFilter ||
    timeRangeFilter ||
    activeTab !== 'all'
  );

  return (
    <div className="space-y-3 pb-4">
      {/* Baris Atas: Tabs Filter Utama & Pencarian Cepat */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Filter status — B-876: kelompok ini sakelar filter,
            BUKAN tab. Panel yang disaring dimiliki halaman Requests,
            jadi semantik tab/tabpanel tidak dapat dirujuk dengan
            benar dari komponen ini (menyelaraskannya sebagai tab
            akan menciptakan rujukan yang salah). Pola yang benar:
            grup berisi tombol sakelar aria-pressed yang merujuk
            region hasil ber-id milik halaman lewat aria-controls. */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('permintaan.filterStatusAria')}>
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                aria-controls={ID_REGION_HASIL_PERMINTAAN}
                aria-label={t('permintaan.filterAria', { label: t(tab.label) })}
                onClick={() => onTabChange(tab.id)}
                className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-bg-surface-2 text-text-primary border border-border-hover/60'
                    : 'bg-bg-surface-1/60 text-text-secondary border border-border hover:border-border-hover hover:text-white'
                }`}
              >
                {tab.id === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />}
                {tab.id === 'errors' && <AlertCircle className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />}
                <span>{t(tab.label)}</span>
              </button>
            );
          })}
        </div>

        {/* Search Input Bar */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            placeholder={t('permintaan.cariPlaceholder')}
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearchSubmit?.()}
            aria-label={t('permintaan.cariAria')}
            className="input-ringkas w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-8 py-2 bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onSearchSubmit?.('');
              }}
              aria-label={t('permintaan.hapusKataKunciAria')}
              className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-text-muted hover:text-white rounded-md transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Tombol lipat filter lanjutan — hanya viewport kecil. */}
      <button
        type="button"
        onClick={() => setLanjutanTerbuka((v) => !v)}
        aria-expanded={lanjutanTerbuka}
        className="sm:hidden inline-flex items-center gap-1.5 min-h-[44px] px-2 text-xs font-medium text-text-secondary cursor-pointer"
      >
        <Filter className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
        <span>{t('permintaan.filterLanjutan')}</span>
        {jumlahFilterLanjutan > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-accent/15 text-accent-text text-[11px] font-mono">
            {jumlahFilterLanjutan}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${lanjutanTerbuka ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {/* Baris Bawah: Filter Tajam (Provider, Status Code, Rentang Waktu) */}
      <div
        className={`${lanjutanTerbuka ? 'flex' : 'hidden'} sm:flex flex-wrap items-center gap-2 pt-1 border-t border-border/40 text-xs`}
      >
        <div className="flex items-center gap-1.5 text-text-muted font-medium text-[11px] mr-1">
          <Filter className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
          <span>{t('permintaan.filterLanjutanTitik')}</span>
        </div>

        {/* Dropdown Provider — B-1649: Select kustom proyek menggantikan
            elemen select native (render bawaan browser dilarang; temuan
            Arpay di preview 24 Nov 2026). Galat daftar provider tetap tampil
            sebagai span alert di samping + aria-describedby ke pemicu. */}
        {onProviderFilterChange && (
          <div className="flex items-center gap-2 min-w-[190px]">
            <Server className="w-3.5 h-3.5 text-text-muted flex-shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <Select
                variant="compact"
                triggerClassName="min-h-[44px] sm:min-h-[32px]"
                value={providerFilter}
                onChange={onProviderFilterChange}
                options={[
                  { value: '', label: t('permintaan.semuaPenyedia') },
                  ...providers.map((p) => ({ value: p.id, label: p.name })),
                  // B-1654(b): keterangan galat ikut tampil DI DALAM
                  // daftar (opsi nonaktif) — di ponsel span alert di
                  // samping tertutup backdrop bottom sheet.
                  ...(providersError
                    ? [{ value: '__galat_provider', label: t('permintaan.daftarPenyediaGagal'), disabled: true }]
                    : []),
                ]}
                placeholder={t('permintaan.pilihPenyedia')}
                aria-label={t('permintaan.filterPenyediaAria')}
                aria-describedby={providersError ? idGalatProvider : undefined}
              />
            </div>
            {providersError && (
              <span id={idGalatProvider} role="alert" className="text-[11px] text-red-400">
                {t('permintaan.daftarPenyediaGagal')}
              </span>
            )}
          </div>
        )}

        {/* Dropdown Status Code — B-1649: Select kustom proyek. */}
        {onStatusFilterChange && (
          <div className="min-w-[170px]">
            <Select
              variant="compact"
              triggerClassName="min-h-[44px] sm:min-h-[32px]"
              value={statusFilter}
              onChange={onStatusFilterChange}
              options={STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label === '200 OK' ? o.label : t(o.label) }))}
              placeholder={t('permintaan.pilihStatus')}
              aria-label={t('permintaan.filterStatusHttpAria')}
            />
          </div>
        )}

        {/* Dropdown Rentang Waktu — B-1649: Select kustom proyek. */}
        {onTimeRangeFilterChange && (
          <div className="flex items-center gap-2 min-w-[180px]">
            <Clock className="w-3.5 h-3.5 text-text-muted flex-shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <Select
                variant="compact"
                triggerClassName="min-h-[44px] sm:min-h-[32px]"
                value={timeRangeFilter}
                onChange={onTimeRangeFilterChange}
                options={TIME_RANGES.map((o) => ({ value: o.value, label: t(o.label) }))}
                placeholder={t('permintaan.pilihRentangWaktu')}
                aria-label={t('permintaan.filterRentangAria')}
              />
            </div>
          </div>
        )}

        {/* Tombol Setel Ulang Filter bila ada filter yang aktif */}
        {hasActiveFilters && onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            aria-label={t('permintaan.setelUlangAria')}
            className="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 text-[11px] text-text-muted hover:text-rose-400 hover:bg-rose-500/10 rounded-inner transition-colors ml-auto inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            <span>{t('permintaan.setelUlangFilter')}</span>
          </button>
        )}
      </div>
    </div>
  );
};
