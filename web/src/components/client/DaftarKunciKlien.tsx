import React from 'react';
import { KeyRound, Plus, Search, AlertCircle } from 'lucide-react';
import { Button } from '../common/Button';
import { EmptyState } from '../common/EmptyState';
import { Skeleton } from '../common/Skeleton';
import { PenandaDataTerakhir } from '../common/PenandaDataTerakhir';
import { kelasPanelDaftar } from '../common/kelasDaftar';
import { PeringatanDaftarTerpotong } from '../common/PeringatanDaftarTerpotong';
import { APIKeyCard, type APIKeyCardProps } from '../apikeys';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { APIKey, BreakdownItem } from '../../types';

// B-1904 R7 Client tahap 2: daftar kunci klien diekstrak dari
// pages/Client.tsx — JSX utuh, state dan handler tetap milik induk
// lewat props eksplisit.

export interface DaftarKunciKlienProps {
  keys: APIKey[];
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  setJumlahTampil: React.Dispatch<React.SetStateAction<number>>;
  loadError: { galat: unknown } | null;
  kunciTampil: APIKey[];
  filteredKeys: APIKey[];
  keysTerpotong: boolean;
  modelsTerpotong: boolean;
  budgetsTerpotong: boolean;
  budgetsGagal: boolean;
  loading: boolean;
  setIsCreateOpen: (v: boolean) => void;
  handleOpenAllowed: (k: APIKey) => Promise<void>;
  handlePutar: (k: APIKey) => Promise<void>;
  handleSakelar: (k: APIKey) => Promise<void>;
  handleCabut: (k: APIKey) => Promise<void>;
  bukaUbah: (k: APIKey) => void;
  bukaPaketSetup: (k: APIKey) => void;
  budgetByKeyId: Map<string, NonNullable<APIKeyCardProps['budget']>>;
  pemakaian: Map<string, BreakdownItem>;
  pemakaianTermuat: boolean;
  togglingKeyIds: ReadonlySet<string>;
  rotatingKeyIds: ReadonlySet<string>;
  deletingKeyIds: ReadonlySet<string>;
}

export const DaftarKunciKlien: React.FC<DaftarKunciKlienProps> = ({
  keys,
  searchQuery,
  setSearchQuery,
  setJumlahTampil,
  loadError,
  kunciTampil,
  filteredKeys,
  keysTerpotong,
  modelsTerpotong,
  budgetsTerpotong,
  budgetsGagal,
  loading,
  setIsCreateOpen,
  handleOpenAllowed,
  handlePutar,
  handleSakelar,
  handleCabut,
  bukaUbah,
  bukaPaketSetup,
  budgetByKeyId,
  pemakaian,
  pemakaianTermuat,
  togglingKeyIds,
  rotatingKeyIds,
  deletingKeyIds,
}) => {
  const { t, tJamak } = useBahasa();
  // Daftar kunci — Konsolidasi Client (6 Des 2026): SATU daftar
  // datar APIKeyCard (pengelompokan pemilik dihapus, Opsi A),
  // menyerap infrastruktur daftar halaman Kunci API lama:
  // pencarian, muat bertahap 25, hitungan + pengumum live,
  // penanda terpotong, spanduk gagal anggaran, EmptyState, dan
  // Skeleton. Panel samar membungkus satu seksi hasil
  // keseluruhan (aturan panel daftar baris Arpay).
  return (
    <section id="daftar-klien" aria-label={t('client.daftarKlienAria')} className="space-y-4 scroll-mt-20">
      <h2 className="text-sm font-semibold text-text-primary">{t('client.klienTerdaftar')}</h2>

      {keys.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <div className="relative w-full sm:w-80">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
            <input
              type="text"
              aria-label={t('client.cariKunciApiAria')}
              placeholder={t('client.cariKunciApiPlaceholder')}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setJumlahTampil(25);
              }}
              className="input-ringkas min-h-[44px] sm:pointer-fine:min-h-[32px] w-full bg-bg-surface-2 border border-border rounded-nav pl-9 pr-3 py-2 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <div className="sm:ml-auto text-label text-text-muted">
            {/* B-555: saat muat gagal hitungan tidak boleh tetap
                definitif dari data basi — penanda netral '—'. */}
            {t('client.menampilkan')}
            <span className="text-text-primary font-medium">{loadError ? '—' : kunciTampil.length}</span>
            {t('client.dari')}
            <span className="text-text-primary font-medium">{loadError ? '—' : keys.length}</span>
            {tJamak('client.kunciSuffixSatu', 'client.kunciSuffix', loadError ? 0 : keys.length)}
          </div>
        </div>
      )}

      {/* Penanda daftar terpotong (FE-38): kunci adalah daftar
          yang dirender; model adalah sumber pilihan drawer
          cakupan; anggaran adalah sumber meter pada kartu. */}
      {keysTerpotong && <PeringatanDaftarTerpotong sumber={t('client.sumberKunciApi')} />}
      {modelsTerpotong && <PeringatanDaftarTerpotong sumber={t('client.sumberTerpotongModel')} />}
      {budgetsTerpotong && <PeringatanDaftarTerpotong sumber={t('client.sumberTerpotongAnggaran')} />}

      {/* B-558/B-572: penanda gagal-muat anggaran yang persisten —
          meter pada kartu tidak menampilkan angka terakhir, bukan
          keadaan terukur saat ini. */}
      {budgetsGagal && (
        <div
          role="alert"
          className="p-3 rounded-lg text-xs flex items-start gap-2.5 border bg-amber-500/10 text-amber-300 border-amber-500/30"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
          <div className="flex-1">
            {t('client.anggaranGagalDimuat')}
          </div>
        </div>
      )}

      {/* B-1002: pengumum live sopan jumlah hasil (pola B-970). */}
      <span role="status" aria-live="polite" className="sr-only">
        {loading
          ? t('client.memuatDaftarKunciApi')
          : loadError
            ? t('client.daftarKunciApiGagalDimuat')
            : tJamak('client.kunciApiDitampilkanSatu', 'client.kunciApiDitampilkanLain', kunciTampil.length)}
      </span>

      {/* Muat ulang gagal: daftar terakhir tetap tampil berpenanda dan
          aksi tulisnya dikunci; tanpa data lama tidak ada klaim kosong. */}
      {loadError && keys.length > 0 && <PenandaDataTerakhir />}

      {loadError && keys.length === 0 ? null : loading && keys.length === 0 ? (
        <div className={kelasPanelDaftar}>
          <div className="divide-y divide-border/60 animate-pulse" role="status" aria-label={t('client.memuatDaftarKunciApiAria')}>
            {[...Array(3)].map((_, i) => (
              <div key={i} className="p-3 sm:px-5 sm:py-4 space-y-3">
                <div className="flex items-center gap-3">
                  <Skeleton className="w-5 h-5 shrink-0" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                  <Skeleton className="h-5 w-14 shrink-0" />
                </div>
                <Skeleton className="h-3 w-2/3" />
                <div className="flex justify-between">
                  <Skeleton className="h-8 w-24" />
                  <Skeleton className="h-8 w-20" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : keys.length === 0 ? (
        <EmptyState
          icon={<KeyRound className="w-6 h-6" aria-hidden="true" />}
          title={t('client.belumAdaKunciApiKlien')}
          description={t('client.belumAdaKunciApiDeskripsi')}
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              icon={<Plus className="w-4 h-4" aria-hidden="true" />}
              className="min-h-[44px] px-5 font-semibold mx-auto"
            >
              {t('client.buatKunciApiPertama')}
            </Button>
          }
        />
      ) : filteredKeys.length === 0 ? (
        <div className="bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5 text-center text-xs text-text-muted space-y-2">
          <p>{t('client.tidakAdaKunciCocok', { kueri: searchQuery })}</p>
          <Button variant="ghost" size="sm" onClick={() => setSearchQuery('')}>
            {t('client.hapusPencarian')}
          </Button>
        </div>
      ) : (
        <>
          <div className={kelasPanelDaftar} aria-busy={loading || undefined}>
              {kunciTampil.map((k) => (
                <APIKeyCard
                  key={k.id}
                  apiKey={k}
                  onOpenAllowed={handleOpenAllowed}
                  onRotate={(id) => {
                    const target = keys.find((x) => x.id === id);
                    if (target) void handlePutar(target);
                  }}
                  onToggleEnabled={handleSakelar}
                  onDelete={handleCabut}
                  onUbah={bukaUbah}
                  onPaketPenyiapan={bukaPaketSetup}
                  budget={budgetByKeyId.get(k.id)}
                  budgetGagal={budgetsGagal}
                  pemakaian={pemakaian.get(k.id) ?? null}
                  pemakaianTermuat={pemakaianTermuat}
                  isToggling={togglingKeyIds.has(k.id)}
                  isRotating={rotatingKeyIds.has(k.id)}
                  isDeleting={deletingKeyIds.has(k.id)}
                  aksiTerkunci={Boolean(loadError)}
                />
              ))}
          </div>
          {/* R-08: tombol muat bertahap (25 per muat). */}
          {kunciTampil.length < filteredKeys.length && (
            <div className="pt-4 flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setJumlahTampil((n) => n + 25)}
              >
                {t('client.muatLebihBanyak')}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
