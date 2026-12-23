import React, { useState } from 'react';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Drawer } from '../common/Drawer';
import {
  Sliders,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Lock,
  ExternalLink,
} from 'lucide-react';
import { PenandaDataTerakhir } from '../common/PenandaDataTerakhir';
import { GalatField } from '../common/GalatField';
import type { AdvancedSettingsTabProps } from './types';
import { formatSettingValue, isReservedSetting, labelSettingDikenal, tabTujuanSetting } from './utils';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { localeAktif } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export const AdvancedSettingsTab: React.FC<AdvancedSettingsTabProps> = ({
  settings,
  editValues,
  isLoading,
  gagalMuat = false,
  dimuatPada = null,
  savingKey,
  deletingKey = null,
  galatNilaiSetting = null,
  onRefresh,
  onOpenCreateModal,
  onEditChange,
  onSaveSetting,
  onDeleteSetting,
  onNavigateTab,
}) => {
  const { t } = useBahasa();
  // B-716 (Fase 36): keadaan basi tab ini — muat ulang gagal
  // sementara baris lama tampil (penanda data terakhir di
  // bawah). Simpan/Hapus per baris dibekukan: nilainya dari
  // muatan basi dan bisa menimpa keadaan server terkini.
  const basi = gagalMuat && settings.length > 0;
  const customSettings = settings.filter((s) => !isReservedSetting(s.key));
  const managedSettings = settings.filter((s) => isReservedSetting(s.key));
  // Fase 19: cabang kosong permukaan ini kini digerbang modul
  // keadaanMuat bersama (sebelumnya pola manual prop gagalMuat).
  const keadaanCustom = keadaanMuat({
    memuat: isLoading,
    gagal: gagalMuat,
    jumlah: customSettings.length,
  });

  // Tahap 5 refaktor UI/UX: nilai disunting/dibaca di drawer, bukan di
  // textarea yang mengembang di tiap baris. Baris menandai draf yang
  // belum disimpan karena draf hidup di halaman induk dan bertahan
  // walau drawer ditutup.
  const [kunciTerbuka, setKunciTerbuka] = useState<string | null>(null);
  const terbuka = settings.find((s) => s.key === kunciTerbuka) ?? null;
  const terbukaTerkelola = terbuka !== null && isReservedSetting(terbuka.key);
  const belumDisimpan = (s: { key: string; value: unknown }) =>
    editValues[s.key] !== undefined && editValues[s.key] !== formatSettingValue(s.value);
  const idGalat = (key: string) => `setting-nilai-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}-galat`;

  return (
    // Sisa W4-B03 (Tahap Redesain): daftar parameter adalah
    // permukaan formulir/set-row — dibatasi ±660px seperti
    // patokan mockup Calm Console (lihat DomainTab).
    <div className="space-y-5 max-w-[660px] bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Sliders className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                {t('pengaturan.parameterRuntime')}
              </h2>
              <Badge variant="neutral">{t('pengaturan.catatanOperator')}</Badge>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 pt-1 sm:pt-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={onRefresh}
            isLoading={isLoading}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            className="flex-1 sm:flex-initial justify-center"
          >
            {t('umum.segarkan')}
          </Button>
          {/* B-1667 (pola B-1665): CTA kepala hanya tampil saat daftar
              terisi atau gagal muat — keadaan kosong membawa CTA-nya
              sendiri di blok kosong, dan muat awal tidak menampilkan
              tombol sementara yang terlepas (kedip). */}
          {(keadaanCustom === 'ada' || keadaanCustom === 'gagal') && (
            <Button
              variant="primary"
              size="sm"
              onClick={onOpenCreateModal}
              icon={<Plus className="w-3.5 h-3.5" />}
              className="flex-1 sm:flex-initial justify-center"
            >
              {t('pengaturan.tambahParameter')}
            </Button>
          )}
        </div>
      </div>

      {/* B-668: penanda "data terakhir" persisten standar B-650 DI
          DALAM tab — QueryError induk Settings hidup di atas
          navigasi tab dan tidak mengaitkan baris/nilai di tab ini
          sebagai data terakhir saat muat ulang gagal.
          Sisa W4-B04 (Tahap Redesain): penanda kini bercap waktu
          muat-sukses terakhir (prop dimuatPada dari induk, pola
          Dashboard W2-11) — kondisi tampil tidak berubah:
          gagalMuat (loadError induk != null) dan baris lama ada. */}
      {gagalMuat && settings.length > 0 && (
        <PenandaDataTerakhir
          pesan={
            dimuatPada != null
              ? t('pengaturan.penandaTerakhirPada', {
                  waktu: new Date(dimuatPada).toLocaleString(localeAktif(), {
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                  }),
                })
              : undefined
          }
        />
      )}

      {/* Putaran #60 (K-1): kejujuran permukaan — parameter kustom di
          bawah ini adalah catatan bebas operator. Enumerasi konsumen
          kode membuktikan hanya tiga keluarga kunci settings yang
          dibaca sistem (system:response_cache, system:domain:*,
          cli:config:*) dan ketiganya justru terlarang di endpoint
          generik serta tampil sebagai Setelan Terkelola di bawah.
          Teks lama menjanjikan "flag fitur, batas jeda timeout, atau
          konfigurasi eksperimental" — terbukti live tidak dibaca
          logika mana pun (Putaran #60, probe goresan). */}
      {/* B-1673: rujukan "di bagian Setelan Terkelola di bawah"
          kini kondisional — seksi itu hanya dirender bila ada
          setelan terkelola (managedSettings.length > 0); pada
          keadaan kosong kalimat lama merujuk seksi yang tidak
          tampil. */}
      <p className="text-xs text-text-muted leading-relaxed">
        {t('pengaturan.parameterKustomAwal')}
        <span className="text-text-secondary font-medium">{t('pengaturan.tidakDiterapkanSistem')}</span>
        {t('pengaturan.parameterKustomTengah')}
        {managedSettings.length > 0
          ? t('pengaturan.parameterKustomAkhirTerkelola')
          : '.'}
      </p>

      {/* Custom Operasional Parameters */}
      {keadaanCustom !== 'ada' ? (
        keadaanCustom === 'memuat' ? (
          <div className="py-8 text-center">
            <p className="text-xs text-text-muted">{t('pengaturan.memuatParameterRuntime')}</p>
          </div>
        ) : keadaanCustom === 'gagal' ? (
          // B-411: muatan gagal — kosong berarti belum terukur.
          <div className="py-8 text-center">
            <p className="text-xs text-text-muted">{t('pengaturan.parameterBelumDimuat')}</p>
          </div>
        ) : (
          <div className="py-8 text-center">
            <div className="max-w-md mx-auto space-y-3">
              <Sliders className="w-5 h-5 text-text-muted mx-auto" aria-hidden="true" />
              <div>
                {/* B-865: judul blok keadaan di bawah judul tab (h2) = h3. */}
                <h3 className="text-sm font-semibold text-text-primary">{t('pengaturan.belumAdaParameterKustom')}</h3>
                <p className="text-xs text-text-muted mt-1 leading-relaxed">
                  {t('pengaturan.parameterKosongDeskripsi')}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenCreateModal}
                icon={<Plus className="w-4 h-4" />}
                className="text-xs mx-auto"
              >
                {t('pengaturan.tambahParameter')}
              </Button>
            </div>
          </div>
        )
      ) : (
        <ul className="divide-y divide-border/60 border-t border-border/60">
          {customSettings.map((s) => (
            <li key={s.key} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  {/* B-865: nama parameter langsung di bawah judul tab (h2) = h3. */}
                  {/* B-964: kunci penuh pada title ELEMEN KUNCI (pola B-890);
                      kunci dan nilai penuh juga tampil di drawer. */}
                  <h3 className="text-xs font-semibold text-text-primary font-mono truncate min-w-0" title={s.key}>{s.key}</h3>
                  {belumDisimpan(s) && (
                    <Badge variant="warn" className="shrink-0">{t('pengaturan.belumDisimpan')}</Badge>
                  )}
                </div>
                {/* B-889: deskripsi kustom membungkus penuh (tanpa
                    truncate), disamakan dengan daftar terkelola di bawah. */}
                <span className="mt-0.5 text-label text-text-muted block">
                  {s.description || t('pengaturan.parameterRuntimeKustom')}
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setKunciTerbuka(s.key)}
                aria-label={t('pengaturan.ubahParameterAria', { kunci: s.key })}
                className="shrink-0"
              >
                {t('pengaturan.ubahParameter')}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {/* Managed Subsystem Settings (CLI & System) */}
      {managedSettings.length > 0 && (
        <div className="pt-5 border-t border-border/60 space-y-3">
          <div className="flex items-center justify-between gap-3">
            {/* B-865: judul seksi di bawah judul tab (h2) = h3. */}
            <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <Lock className="w-4 h-4 text-text-muted shrink-0" aria-hidden="true" />
              {t('pengaturan.setelanTerkelolaJudul')}
            </h3>
            <Badge variant="neutral" className="shrink-0">
              {t('pengaturan.terkelolaJumlah', { jumlah: managedSettings.length })}
            </Badge>
          </div>

          <ul className="divide-y divide-border/60 border-t border-border/60">
            {managedSettings.map((s) => {
              const label = labelSettingDikenal(s.key);
              return (
                <li key={s.key} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {label && <span className="text-xs font-semibold text-text-primary block">{label}</span>}
                    {/* B-865: nama item di bawah seksi h3 = h4. */}
                    {/* B-964: kunci penuh pada title elemen kunci (pola B-890). */}
                    <h4
                      className={`font-mono truncate ${label ? 'text-label text-text-muted' : 'text-xs font-semibold text-text-primary'}`}
                      title={s.key}
                    >
                      {s.key}
                    </h4>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setKunciTerbuka(s.key)}
                      aria-label={t('pengaturan.lihatNilaiAria', { kunci: s.key })}
                    >
                      {t('pengaturan.lihatNilai')}
                    </Button>
                    {s.key.startsWith('cli:config:') ? (
                      // B-903: SATU elemen interaktif — tautan bergaya
                      // tombol (kelas varian secondary + ukuran sm
                      // primitif Button), bukan <a> membungkus <Button>.
                      <a
                        href="#/access/cli"
                        className="relative inline-flex items-center justify-center gap-2 font-medium select-none rounded-button transition-all duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent cursor-pointer bg-bg-surface-1 hover:bg-bg-surface-2 text-text-primary border border-border hover:border-border-hover shadow-sm text-xs px-3 py-1.5 min-h-[44px] sm:pointer-fine:min-h-[30px]"
                      >
                        <span className="inline-flex shrink-0 items-center justify-center" aria-hidden="true">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </span>
                        {t('pengaturan.bukaIntegrasiCli')}
                      </a>
                    ) : tabTujuanSetting(s.key) && onNavigateTab ? (
                      // B-1893: tombol kelola menavigasi ke tab
                      // pemilik setelan ini — versi lama hanya
                      // menggulir ke atas tab Lanjutan (no-op,
                      // pengelolaannya di tab lain).
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onNavigateTab(tabTujuanSetting(s.key)!)}
                      >
                        {tabTujuanSetting(s.key) === 'cache'
                          ? t('pengaturan.bukaTabCache')
                          : t('pengaturan.bukaTabDomain')}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <Drawer
        isOpen={terbuka !== null}
        onClose={() => setKunciTerbuka(null)}
        title={
          terbuka
            ? terbukaTerkelola
              ? labelSettingDikenal(terbuka.key) ?? t('pengaturan.setelanTerkelolaJudul')
              : t('pengaturan.ubahParameterJudul')
            : ''
        }
        lebar="lebar"
        footer={
          terbuka && !terbukaTerkelola ? (
            <>
              <Button
                variant="danger"
                disabled={basi}
                onClick={() => onDeleteSetting(terbuka.key)}
                isLoading={deletingKey === terbuka.key}
                icon={<Trash2 className="w-3.5 h-3.5" />}
              >
                {t('pengaturan.hapus')}
              </Button>
              <Button
                variant="primary"
                disabled={basi}
                onClick={() => onSaveSetting(terbuka.key)}
                isLoading={savingKey === terbuka.key}
                icon={<Save className="w-3.5 h-3.5" />}
                className="ml-auto"
              >
                {t('pengaturan.simpanPerubahan')}
              </Button>
            </>
          ) : undefined
        }
      >
        {terbuka && (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-xs">
              <dt className="text-text-muted">{t('pengaturan.kunciLabel')}</dt>
              <dd className="text-text-primary font-mono break-all">{terbuka.key}</dd>
              <dt className="text-text-muted">{t('pengaturan.deskripsiLabel')}</dt>
              <dd className="text-text-secondary">
                {terbuka.description ||
                  (terbukaTerkelola
                    ? t('pengaturan.konfigurasiSubsistemInternal')
                    : t('pengaturan.parameterRuntimeKustom'))}
              </dd>
            </dl>
            {terbukaTerkelola ? (
              <pre className="p-3 rounded-lg bg-bg-surface-2/50 border border-border/60 text-label font-mono text-text-secondary leading-relaxed whitespace-pre-wrap break-all">
                {editValues[terbuka.key] || t('pengaturan.kosongNilai')}
              </pre>
            ) : (
              <div>
                <textarea
                  rows={10}
                  aria-label={t('pengaturan.nilaiParameterAria', { kunci: terbuka.key })}
                  value={editValues[terbuka.key] ?? ''}
                  onChange={(e) => onEditChange(terbuka.key, e.target.value)}
                  aria-invalid={galatNilaiSetting?.key === terbuka.key ? true : undefined}
                  aria-describedby={galatNilaiSetting?.key === terbuka.key ? idGalat(terbuka.key) : undefined}
                  className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary font-mono focus:outline-none focus:border-accent"
                  placeholder={t('pengaturan.nilaiParameterPlaceholder')}
                />
                {galatNilaiSetting?.key === terbuka.key && (
                  <GalatField id={idGalat(terbuka.key)} className="text-label text-status-error mt-1">
                    {galatNilaiSetting.pesan}
                  </GalatField>
                )}
              </div>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
};
