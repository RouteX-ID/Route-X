import React from 'react';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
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
import { isReservedSetting, labelSettingDikenal, tabTujuanSetting } from './utils';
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

  return (
    // Sisa W4-B03 (Tahap Redesain): daftar parameter adalah
    // permukaan formulir/set-row — dibatasi ±660px seperti
    // patokan mockup Calm Console (lihat DomainTab).
    <div className="space-y-5 max-w-[660px] bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Sliders className="w-4 h-4 text-accent-text shrink-0 mt-1" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-text-primary tracking-tight">
                {t('pengaturan.parameterRuntime')}
              </h2>
              <span className="inline-flex items-center text-[11px] font-semibold text-accent-text bg-accent/10 px-2 py-0.5 rounded-full border border-accent/20 whitespace-nowrap">
                {t('pengaturan.catatanOperator')}
              </span>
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
            title={t('pengaturan.segarkanParameterRuntime')}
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
              <Sliders className="w-5 h-5 text-accent-text mx-auto" />
              <div>
                {/* B-865: judul blok keadaan di bawah judul tab (h2) = h3. */}
                <h3 className="text-sm font-bold text-text-primary">{t('pengaturan.belumAdaParameterKustom')}</h3>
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
        <div className="divide-y divide-border/60 border-t border-border/60">
          {customSettings.map((s) => (
            <div key={s.key} className="py-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Sliders className="w-3.5 h-3.5 text-accent-text flex-shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      {/* B-865: nama parameter langsung di bawah judul tab (h2) = h3. */}
                      {/* B-964: kunci penuh pada title ELEMEN KUNCI (pola
                          B-890) — nilai tampil penuh di textarea, tetapi
                          kunci yang terpotong ini sebelumnya tak terbaca. */}
                      <h3 className="text-sm font-bold text-text-primary font-mono truncate" title={s.key}>{s.key}</h3>
                      {/* B-889: deskripsi kustom membungkus penuh (tanpa
                          truncate), disamakan dengan deskripsi daftar
                          terkelola di bawah. */}
                      <span className="text-[11px] text-text-muted block">
                        {s.description || t('pengaturan.parameterRuntimeKustom')}
                      </span>
                    </div>
                  </div>
                  <Badge variant="neutral">{t('pengaturan.kustom')}</Badge>
                </div>

                <div className="mt-3">
                  <textarea
                    rows={3}
                    aria-label={t('pengaturan.nilaiParameterAria', { kunci: s.key })}
                    value={editValues[s.key] ?? ''}
                    onChange={(e) => onEditChange(s.key, e.target.value)}
                    aria-invalid={galatNilaiSetting?.key === s.key ? true : undefined}
                    aria-describedby={
                      galatNilaiSetting?.key === s.key
                        ? `setting-nilai-${s.key.replace(/[^a-zA-Z0-9_-]/g, '-')}-galat`
                        : undefined
                    }
                    className="w-full px-3 py-2 bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary font-mono focus:outline-none focus:border-accent"
                    placeholder={t('pengaturan.nilaiParameterPlaceholder')}
                  />
                  {galatNilaiSetting?.key === s.key && (
                    <GalatField
                      id={`setting-nilai-${s.key.replace(/[^a-zA-Z0-9_-]/g, '-')}-galat`}
                      className="text-[11px] text-status-error mt-1"
                    >
                      {galatNilaiSetting.pesan}
                    </GalatField>
                  )}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={basi}
                  onClick={() => onDeleteSetting(s.key)}
                  isLoading={deletingKey === s.key}
                  icon={<Trash2 className="w-3.5 h-3.5 text-red-400" />}
                  className="text-red-400 hover:text-red-300"
                >
                  {t('pengaturan.hapus')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={basi}
                  onClick={() => onSaveSetting(s.key)}
                  isLoading={savingKey === s.key}
                  icon={<Save className="w-3.5 h-3.5" />}
                >
                  {t('pengaturan.simpanPerubahan')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Managed Subsystem Settings (CLI & System) */}
      {managedSettings.length > 0 && (
        <div className="pt-6 border-t border-border/60 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              {/* B-865: judul seksi di bawah judul tab (h2) = h3. */}
              <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
                <Lock className="w-4 h-4 text-sky-400" />
                {t('pengaturan.setelanTerkelolaJudul')}
              </h3>
            </div>
            <Badge variant="info">
              {t('pengaturan.terkelolaJumlah', { jumlah: managedSettings.length })}
            </Badge>
          </div>

          <div className="divide-y divide-border/60">
            {managedSettings.map((s) => {
              const isCLI = s.key.startsWith('cli:config:');
              return (
                <div key={s.key} className="py-4 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      {/* B-865: nama item di bawah seksi h3 = h4. */}
                      {/* B-964: kunci penuh pada title elemen kunci (pola B-890). */}
                      <div className="min-w-0">
                        {labelSettingDikenal(s.key) && (
                          <span className="text-xs font-semibold text-text-primary block truncate">
                            {labelSettingDikenal(s.key)}
                          </span>
                        )}
                        <h4 className="text-xs font-bold text-text-primary font-mono truncate" title={s.key}>{s.key}</h4>
                      </div>
                      <Badge variant={isCLI ? 'neutral' : 'info'}>
                        {isCLI ? t('pengaturan.integrasiCli') : t('pengaturan.sistem')}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-text-muted mb-2">
                      {s.description || t('pengaturan.konfigurasiSubsistemInternal')}
                    </p>

                    <pre className="p-2.5 rounded-lg bg-bg-base/80 text-[11px] font-mono text-emerald-400/90 overflow-x-auto max-h-32 leading-relaxed whitespace-pre-wrap break-all">
                      {editValues[s.key] || t('pengaturan.kosongNilai')}
                    </pre>
                  </div>

                  <div className="pt-2 flex items-center justify-end">
                    {isCLI ? (
                      // B-903: SATU elemen interaktif — tautan bergaya
                      // tombol (kelas varian secondary + ukuran sm
                      // primitif Button), bukan <a> membungkus <Button>.
                      <a
                        href="#/cli-integrations"
                        className="relative inline-flex items-center justify-center gap-2 font-medium select-none rounded-button transition-all duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent cursor-pointer bg-bg-surface-1 hover:bg-bg-surface-2 text-text-primary border border-border hover:border-border-hover shadow-sm text-xs px-3 py-1.5 min-h-[44px] sm:min-h-[30px]"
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
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
