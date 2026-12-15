import React from 'react';
import { Layers, Search, CheckSquare, Square } from 'lucide-react';
import { Drawer } from '../common/Drawer';
import { Button } from '../common/Button';
import { Checkbox } from '../common/Checkbox';
import type { ScopeOption } from './types';
import type { APIKey } from '../../types';
import type { KeadaanMuat } from '../../lib/keadaanMuat';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface APIKeyScopeDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  selectedKey: APIKey | null;
  scopeOptions: ScopeOption[];
  filteredScopeOptions: ScopeOption[];
  selectedScopeIds: string[];
  scopeSearch: string;
  setScopeSearch: (val: string) => void;
  onToggleScopeItem: (id: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onSave: (e: React.FormEvent) => void;
  isLoading?: boolean;
  // B-445: keadaan muat scope dari halaman induk (pola keadaanMuat).
  // Selama keadaan bukan terukur, klaim kosong & footer akses bebas
  // dilarang tampil dan Simpan nonaktif.
  keadaanScope?: KeadaanMuat;
  galatScope?: string | null;
  onRetryScope?: () => void;
  simpanNonaktif?: boolean;
  // FE-08 (temuan Neon ronde 2 PR #53): ID penyedia pada cakupan
  // tersimpan yang tidak memiliki entri di daftar opsi (penyedia
  // belum punya model terdaftar). Pembatasannya dipertahankan saat
  // menyimpan dan diberi catatan di sini — tanpa catatan, seleksi
  // kosong akan terbaca "Akses Bebas" padahal tidak.
  penyediaTakTerwakili?: string[];
}

export const APIKeyScopeDrawer: React.FC<APIKeyScopeDrawerProps> = ({
  isOpen,
  onClose,
  selectedKey,
  scopeOptions,
  filteredScopeOptions,
  selectedScopeIds,
  scopeSearch,
  setScopeSearch,
  onToggleScopeItem,
  onSelectAll,
  onDeselectAll,
  onSave,
  isLoading = false,
  keadaanScope,
  galatScope,
  onRetryScope,
  simpanNonaktif = false,
  penyediaTakTerwakili = [],
}) => {
  const { t, tJamak } = useBahasa();
  const scopeBelumTerukur = keadaanScope === 'gagal' || keadaanScope === 'memuat';
  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-accent/15 text-accent-text flex items-center justify-center">
            <Layers className="w-4 h-4" aria-hidden="true" />
          </div>
          <span>{t('kunciApi.cakupanJudul')}</span>
        </div>
      }
      subtitle={
        selectedKey
          ? t('kunciApi.cakupanSubjudul', { nama: selectedKey.name })
          : undefined
      }
      lebar="lebar"
      footer={
        // B-1673: footer bertumpuk di ponsel — teks status di baris
        // sendiri, baris tombol di bawahnya; sebelumnya tombol
        // "Simpan Hak Akses" terjepit 94px dan membungkus 3 baris.
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between w-full">
          <span className="text-xs text-text-muted">
            {scopeBelumTerukur
              ? keadaanScope === 'gagal'
                ? t('kunciApi.daftarModelBelumDimuatSimpan')
                : t('kunciApi.memuatDaftarModel')
              : selectedScopeIds.length === 0 && penyediaTakTerwakili.length > 0
                ? tJamak('kunciApi.dibatasiPenyediaDipertahankanSatu', 'kunciApi.dibatasiPenyediaDipertahankanLain', penyediaTakTerwakili.length)
                : selectedScopeIds.length === 0
                  ? t('kunciApi.aksesBebas')
                  : tJamak('kunciApi.targetDipilihSatu', 'kunciApi.targetDipilihLain', selectedScopeIds.length)}
          </span>
          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <Button variant="ghost" onClick={onClose} className="min-h-[44px]">
              {t('kunciApi.batal')}
            </Button>
            <Button
              variant="primary"
              onClick={onSave}
              isLoading={isLoading}
              disabled={simpanNonaktif}
              className="min-h-[44px] px-5 font-semibold whitespace-nowrap"
            >
              {t('kunciApi.simpanHakAkses')}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Search & Bulk Select Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
            <input
              type="text"
              aria-label={t('kunciApi.cariModelPenyedia')}
              placeholder={t('kunciApi.placeholderCariModelPenyedia')}
              value={scopeSearch}
              onChange={(e) => setScopeSearch(e.target.value)}
              className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-bg-surface-2 border border-border rounded-nav pl-9 pr-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={onSelectAll}
              disabled={scopeBelumTerukur}
              icon={<CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />}
              className="text-xs flex-1 sm:flex-initial"
            >
              {t('kunciApi.pilihSemua')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onDeselectAll}
              disabled={scopeBelumTerukur}
              icon={<Square className="w-3.5 h-3.5" aria-hidden="true" />}
              className="text-xs flex-1 sm:flex-initial"
            >
              {t('kunciApi.bersihkanPilihan')}
            </Button>
          </div>
        </div>

        {!scopeBelumTerukur && penyediaTakTerwakili.length > 0 && (
          <div
            role="note"
            className="border border-border rounded-xl bg-bg-surface-2/40 p-3 text-xs text-text-secondary"
          >
            {t('kunciApi.pembatasanDipertahankanAwal')}{' '}
            <span className="font-mono">{penyediaTakTerwakili.join(', ')}</span>{t('kunciApi.pembatasanDipertahankanAkhir')}
          </div>
        )}

        {/* Scope Options List */}
        <div className="border border-border rounded-xl divide-y divide-border/60 max-h-[500px] overflow-y-auto bg-bg-surface-2/40">
          {keadaanScope === 'gagal' ? (
            <div role="alert" className="p-8 text-center text-xs text-text-muted space-y-3">
              <p>{t('kunciApi.daftarModelBelumDimuat')}{galatScope ? ` ${galatScope}` : ''}</p>
              {onRetryScope && (
                <Button variant="secondary" size="sm" onClick={onRetryScope}>
                  {t('kunciApi.cobaLagi')}
                </Button>
              )}
            </div>
          ) : keadaanScope === 'memuat' ? (
            <div className="p-8 text-center text-xs text-text-muted">
              {t('kunciApi.memuatDaftarModel')}
            </div>
          ) : filteredScopeOptions.length === 0 ? (
            // B-1005: keadaan kosong hasil pencarian adalah live
            // region sopan (role="status" + aria-live="polite") —
            // sejajar cabang gagal muat di atas yang sudah
            // role="alert".
            <div role="status" aria-live="polite" className="p-8 text-center text-xs text-text-muted">
              {t('kunciApi.tidakAdaModelCocok')}
            </div>
          ) : (
            filteredScopeOptions.map((opt) => {
              const checked = selectedScopeIds.includes(opt.id);
              // B-1885: baris bukan <label> — Checkbox merender
              // label-nya sendiri (label bersarang tidak valid);
              // klik baris tetap mengalihkan pilihan.
              return (
                <div
                  key={opt.id}
                  onClick={() => onToggleScopeItem(opt.id)}
                  className="flex items-center justify-between p-3 hover:bg-bg-surface-2/80 transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={checked}
                      onChange={() => onToggleScopeItem(opt.id)}
                      aria-label={t('kunciApi.pilihModelAria', { model: opt.modelDisplayName, penyedia: opt.providerDisplayName })}
                    />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-xs text-text-primary group-hover:text-accent-text transition-colors truncate">
                          {opt.modelDisplayName}
                        </span>
                        {opt.family && (
                          // B-855: text-secondary (6,53:1 di surface-3);
                          // text-muted hanya 4,33:1 untuk teks 10px.
                          <span className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-bg-surface-3 text-text-secondary border border-border">
                            {opt.family}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-text-muted font-mono block truncate">
                        {t('kunciApi.penyediaBaris', { penyedia: opt.providerDisplayName, slug: opt.modelSlug })}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Drawer>
  );
};
