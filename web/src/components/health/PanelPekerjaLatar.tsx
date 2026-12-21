import React, { useId, useState } from 'react';
import { Play } from 'lucide-react';
import type { BackgroundJob } from '../../types';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { Skeleton } from '../common/Skeleton';
import { PenandaDataTerakhir } from '../common/PenandaDataTerakhir';
import { formatIntervalPekerjaan, formatTanggalWaktu, formatWaktu } from '../../lib/formatWaktu';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { labelNamaPekerjaan, labelStatusPekerjaan } from '../../lib/labelStatus';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { kelasPanelKesehatan } from './kelas';

// Panel "Pekerja Latar" (Refaktor UI/UX Des 2026). Dulu: sebelas kartu
// per pekerja di grid tiga kolom, masing-masing dengan tombol
// "Jalankan Sekarang" selebar kartu — 1.000px gulir untuk informasi
// yang muat di satu tabel. Kini SATU panel berbaris padat (nama ·
// jadwal · eksekusi terakhir + durasi · status · Jalankan ringkas);
// rincian eksekusi dan pesan galat terakhir pindah ke Drawer yang
// dibuka dari baris, karena hanya dibaca saat ada masalah.

// B-594: status kosong (belum pernah berjalan) adalah keadaan NETRAL,
// bukan gagal — hanya 'failed' yang merah.
function varianStatus(status: BackgroundJob['last_status']): 'success' | 'warn' | 'error' | 'neutral' {
  if (status === 'ok') return 'success';
  if (status === 'running') return 'warn';
  if (status === 'failed') return 'error';
  return 'neutral';
}

// Kolom desktop: nama | jadwal | eksekusi terakhir. Templat yang sama
// dipakai kepala kolom dan baris agar sejajar tanpa <table> (baris
// harus tetap satu daftar di ponsel, bukan tabel bergulir samping).
const kolomDesktop =
  'sm:grid sm:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:gap-4';

export interface PanelPekerjaLatarProps {
  jobs: BackgroundJob[];
  memuat: boolean;
  // B-413: sumber JOBS gagal pada muatan terakhir.
  gagal: boolean;
  sedangDipicu: ReadonlySet<string>;
  onJalankan: (nama: string) => void;
}

export const PanelPekerjaLatar: React.FC<PanelPekerjaLatarProps> = ({
  jobs,
  memuat,
  gagal,
  sedangDipicu,
  onJalankan,
}) => {
  const { t } = useBahasa();
  const idJudul = useId();
  const [terpilih, setTerpilih] = useState<string | null>(null);
  // B-719 (Fase 36): baris basi (muat ulang gagal, daftar lama masih
  // tampil) tidak boleh memicu pekerja — status yang dilihat operator
  // bukan keadaan terukur.
  const basi = gagal && jobs.length > 0;
  const keadaan = keadaanMuat({ memuat, gagal, jumlah: jobs.length });
  const jobTerpilih = terpilih ? jobs.find((j) => j.name === terpilih) ?? null : null;

  const labelStatus = (j: BackgroundJob) =>
    (labelStatusPekerjaan(j.last_status) || t('umum.pekerjaanSiaga')).toUpperCase();

  const tombolJalankan = (j: BackgroundJob, penuh = false) => (
    <Button
      variant="secondary"
      size="sm"
      disabled={basi}
      isLoading={sedangDipicu.has(j.name)}
      onClick={() => onJalankan(j.name)}
      aria-label={t('kesehatan.jalankanPekerjaAria', { nama: labelNamaPekerjaan(j.name) })}
      title={basi ? t('kesehatan.pekerjaBasiJudul') : undefined}
      className={penuh ? '' : 'shrink-0 min-w-[44px] px-2.5 sm:w-[6.5rem]'}
      icon={<Play className="w-3.5 h-3.5" aria-hidden="true" />}
    >
      {penuh ? t('observabilitas.jalankanSekarang') : <span className="hidden sm:inline">{t('kesehatan.jalankan')}</span>}
    </Button>
  );

  return (
    <section aria-labelledby={idJudul} className={kelasPanelKesehatan}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={idJudul} className="text-sm font-medium text-text-primary tracking-tight">
          {t('kesehatan.pekerjaJudul')}
        </h2>
        {jobs.length > 0 && (
          <span className="text-label text-text-muted font-mono tabular-nums">
            {t('kesehatan.pekerjaTerdaftar', { jumlah: jobs.length })}
          </span>
        )}
      </div>

      {/* B-668: penanda "data terakhir" persisten standar B-650 —
          baris lama di bawah galat muat ulang wajib terkait sebagai
          data terakhir. */}
      {basi && <PenandaDataTerakhir />}

      {memuat && jobs.length === 0 ? (
        <ul className="mt-3 divide-y divide-border/60 border-t border-border/60" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-3 py-2.5 animate-pulse">
              <Skeleton className="h-3 flex-1" />
              <Skeleton className="h-3 w-20 shrink-0" />
              <Skeleton className="h-5 w-16 shrink-0" />
            </li>
          ))}
        </ul>
      ) : keadaan === 'gagal' ? (
        // B-413: sumber jobs gagal — daftar kosong berarti belum
        // terukur, bukan "tidak ada worker".
        <p className="mt-3 py-6 text-center text-xs text-text-muted">
          {t('observabilitas.daftarWorkerBelumDimuat')}
        </p>
      ) : jobs.length === 0 ? (
        <p className="mt-3 py-6 text-center text-xs text-text-muted">
          {t('observabilitas.tidakAdaWorkerTerdaftar')}
        </p>
      ) : (
        <>
          {/* Kepala kolom visual (desktop); tiap baris tetap terbaca
              utuh oleh pembaca layar lewat teks barisnya sendiri. Dua
              kolom ujung (status, aksi) berlebar tetap agar kepala dan
              baris sejajar tanpa <table>. */}
          <div
            aria-hidden="true"
            className="hidden sm:flex items-center gap-3 mt-3 pb-1.5 text-label font-semibold uppercase tracking-wide text-text-muted"
          >
            <div className={`flex-1 min-w-0 px-1.5 ${kolomDesktop}`}>
              <span>{t('kesehatan.kolomPekerja')}</span>
              <span>{t('kesehatan.kolomJadwal')}</span>
              <span>{t('observabilitas.eksekusiTerakhir')}</span>
            </div>
            <span className="w-[6.5rem] shrink-0">{t('kesehatan.kolomStatus')}</span>
            <span className="w-[6.5rem] shrink-0" />
          </div>
          <ul className="mt-3 sm:mt-0 divide-y divide-border/60 border-t border-border/60">
            {jobs.map((j) => {
              const label = labelNamaPekerjaan(j.name);
              return (
                <li
                  key={j.name}
                  data-testid={`pekerja-${j.name}`}
                  className="flex items-center gap-2 sm:gap-3"
                >
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setTerpilih(j.name)}
                    className={`min-w-0 flex-1 text-left px-1.5 py-2 sm:py-1 min-h-[44px] sm:pointer-fine:min-h-[34px] rounded cursor-pointer hover:bg-bg-surface-2/40 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent ${kolomDesktop}`}
                  >
                    <span className="flex items-baseline gap-2 min-w-0">
                      {/* Ponsel: nama membungkus (dulu terpotong di 320px). */}
                      <span className="text-xs font-medium text-text-primary break-words sm:truncate">{label}</span>
                      {/* Q-07: nama internal (nama API) sebagai subteks
                          mono — dipakai operator untuk mencocokkan log. */}
                      {label !== j.name && (
                        <span className="hidden md:inline text-label text-text-muted font-mono truncate" title={j.name}>
                          {j.name}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 sm:mt-0 flex flex-wrap items-baseline gap-x-2 text-label text-text-muted sm:contents">
                      <span className="sm:text-xs sm:text-text-secondary truncate">
                        {formatIntervalPekerjaan(j.interval)}
                      </span>
                      <span className="flex items-baseline gap-1.5 font-mono tabular-nums sm:text-xs sm:text-text-secondary min-w-0">
                        <span className="truncate">
                          {j.last_run_at ? formatWaktu(j.last_run_at) : t('observabilitas.belumPernah')}
                        </span>
                        <span aria-hidden="true">·</span>
                        {/* B-594: belum pernah berjalan → durasi belum
                            terukur ("—"), bukan "0 ms" dari nilai nol
                            backend. */}
                        <span>{j.last_run_at ? `${j.last_duration_ms ?? 0} ms` : '—'}</span>
                      </span>
                    </span>
                  </button>
                  <span className="shrink-0 sm:w-[6.5rem]">
                    <Badge variant={varianStatus(j.last_status)}>{labelStatus(j)}</Badge>
                  </span>
                  {tombolJalankan(j)}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <Drawer
        isOpen={jobTerpilih !== null}
        onClose={() => setTerpilih(null)}
        title={jobTerpilih ? labelNamaPekerjaan(jobTerpilih.name) : ''}
        subtitle={jobTerpilih && labelNamaPekerjaan(jobTerpilih.name) !== jobTerpilih.name ? jobTerpilih.name : undefined}
        footer={jobTerpilih ? tombolJalankan(jobTerpilih, true) : undefined}
      >
        {jobTerpilih && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-xs">
            <dt className="text-text-muted">{t('kesehatan.kolomStatus')}</dt>
            <dd>
              <Badge variant={varianStatus(jobTerpilih.last_status)}>{labelStatus(jobTerpilih)}</Badge>
            </dd>
            <dt className="text-text-muted">{t('kesehatan.kolomJadwal')}</dt>
            <dd className="text-text-primary">{formatIntervalPekerjaan(jobTerpilih.interval)}</dd>
            <dt className="text-text-muted">{t('observabilitas.eksekusiTerakhir')}</dt>
            <dd className="text-text-primary font-mono tabular-nums">
              {jobTerpilih.last_run_at ? formatTanggalWaktu(jobTerpilih.last_run_at) : t('observabilitas.belumPernah')}
            </dd>
            <dt className="text-text-muted">{t('observabilitas.durasiTerakhir')}</dt>
            <dd className="text-text-primary font-mono tabular-nums">
              {jobTerpilih.last_run_at ? `${jobTerpilih.last_duration_ms ?? 0} ms` : '—'}
            </dd>
            <dt className="text-text-muted">{t('kesehatan.galatTerakhir')}</dt>
            <dd className={jobTerpilih.last_error ? 'text-rose-300 font-mono whitespace-pre-wrap break-words' : 'text-text-muted'}>
              {jobTerpilih.last_error || t('kesehatan.tanpaGalat')}
            </dd>
          </dl>
        )}
      </Drawer>
    </section>
  );
};
