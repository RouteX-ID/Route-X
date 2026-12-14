import React from 'react';
import { Button } from '../common/Button';
import {
  Database,
  Download,
  Upload,
  FileText,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { BackupTabProps } from './types';
import { teksUmpanBalik } from './utils';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { formatByte } from '../../lib/formatToken';
import { localeAktif } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export const BackupTab: React.FC<BackupTabProps> = ({
  backupStatus,
  isBackupLoading,
  backupError = null,
  exportFormat,
  selectedBackupFile,
  isRestoring,
  backupFeedback,
  fileInputRef,
  setExportFormat,
  onRefresh,
  onFileChange,
  onOpenRestoreModal,
  onExport,
  isExporting,
  onOpenResetModal,
}) => {
  const { t, tJamak } = useBahasa();
  // B-447: keadaan status cadangan lewat modul keadaanMuat bersama
  // (menyatukan pola manual permukaan ini) — sel Basis Data tidak
  // lagi mengklaim 'Memuat…' selamanya saat muatan gagal.
  const keadaanStatus = keadaanMuat({
    memuat: isBackupLoading,
    gagal: backupError != null,
    jumlah: backupStatus ? 1 : 0,
  });
  return (
    // Sisa W4-B03 (Tahap Redesain): ringkasan status tab ini
    // berbentuk set-row dan tidak ada daftar/tabel lebar di
    // dalamnya, jadi ikut dibatasi ±660px seperti tab formulir
    // lain — lihat catatan yang sama di DomainTab.
    <section className="max-w-[660px] bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Database className="w-5 h-5 text-accent-text shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                {t('pengaturan.cadanganJudul')}
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-text bg-accent/10 px-2 py-0.5 rounded-full border border-accent/20 whitespace-nowrap">
                {t('pengaturan.postgresqlBawaan')}
              </span>
            </div>
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          isLoading={isBackupLoading}
          icon={<RefreshCw className="w-4 h-4" />}
          title={t('pengaturan.segarkanStatusPencadangan')}
          aria-label={t('pengaturan.segarkanStatusPencadangan')}
          className="self-start md:self-auto shrink-0 whitespace-nowrap"
        >
          {t('pengaturan.segarkanStatus')}
        </Button>
      </div>

      {/* Feedback Alert */}
      {backupFeedback && (
        <div
          role={backupFeedback.type === 'success' ? 'status' : 'alert'}
          aria-live="polite"
          className={`mt-4 p-4 rounded-lg text-xs flex items-start gap-2.5 border ${
            backupFeedback.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              : backupFeedback.type === 'warning'
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                : 'bg-red-500/10 text-red-300 border-red-500/30'
          }`}
        >
          {backupFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
          ) : backupFeedback.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
          )}
          <div className="flex-1">{teksUmpanBalik(backupFeedback)}</div>
        </div>
      )}

      {/* B-412: galat muat status tampil, tidak ditelan. */}
      {backupError && (
        <p role="alert" className="mt-4 text-xs text-red-400">
          {t('pengaturan.gagalMuatStatusCadangan', { pesan: backupError })}{' '}
          <button type="button" onClick={onRefresh} className="underline cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1">
            {t('umum.cobaLagi')}
          </button>
        </p>
      )}

      {/* B-638: penanda "data terakhir" PERSISTEN ala B-546
          (DomainTab) — sel hitungan di bawah menampilkan angka dari
          backupStatus LAMA saat segarkan gagal; tanpa penanda ini
          "42 Tabel" / "3 Model · 2 Provider" / ukuran DB dibaca
          sebagai keadaan terukur saat ini. Hanya tampil bila memang
          ada data lama yang ditampilkan (backupStatus != null). */}
      {backupStatus != null && backupError != null && (
        <p
          role="status"
          className="mt-4 text-xs text-amber-300 border border-amber-500/30 bg-amber-500/10 rounded-lg p-3"
        >
          {t('pengaturan.angkaDataTerakhir')}
        </p>
      )}

      {/* Ringkasan Status Database */}
      <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="py-1">
          <span className="text-text-muted block text-[11px] font-medium">{t('pengaturan.basisDataLabel')}</span>
          <span className="font-mono text-text-primary text-sm font-semibold truncate block">
            {keadaanStatus === 'ada'
              ? backupStatus?.database_name
              : keadaanStatus === 'memuat'
                ? t('pengaturan.memuat')
                : '—'}
          </span>
          {/* Polesan Q-03+Q-04: sub-baris ukuran dulu biru aksen dan
              menampilkan string pg_size_pretty bawaan server; kini
              netral redup (sejajar sub-baris tetangga) dan diformat
              id-ID dari byte mentah DTO (database_bytes). */}
          <span className="text-[11px] text-text-muted font-mono mt-0.5 block">
            {t('pengaturan.ukuranLabel', {
              ukuran:
                backupStatus?.database_bytes != null
                  ? formatByte(backupStatus.database_bytes)
                  : backupStatus?.database_size || '-',
            })}
          </span>
        </div>
        <div className="py-1">
          <span className="text-text-muted block text-[11px] font-medium">{t('pengaturan.totalTabelSistem')}</span>
          <span className="font-mono text-text-primary text-sm font-semibold block">
            {backupStatus ? tJamak('pengaturan.tabelSatu', 'pengaturan.tabelLain', backupStatus.total_tables) : '-'}
          </span>
          <span className="text-[11px] text-text-muted font-mono mt-0.5 block">
            {t('pengaturan.ddlDmlTerindeks')}
          </span>
        </div>
        <div className="py-1">
          <span className="text-text-muted block text-[11px] font-medium">{t('pengaturan.entitasTerkonfigurasi')}</span>
          <span className="font-mono text-text-primary text-xs font-semibold block mt-0.5">
            {backupStatus ? t('pengaturan.entitasJumlah', { model: tJamak('pengaturan.modelJumlahSatu', 'pengaturan.modelJumlahLain', backupStatus.models_count), penyedia: tJamak('pengaturan.penyediaJumlahSatu', 'pengaturan.penyediaJumlahLain', backupStatus.providers_count) }) : '-'}
          </span>
          <span className="text-[11px] text-text-muted font-mono mt-0.5 block">
            {backupStatus ? t('pengaturan.entitasJumlah', { model: tJamak('pengaturan.aturanJumlahSatu', 'pengaturan.aturanJumlahLain', backupStatus.routing_rules_count), penyedia: tJamak('pengaturan.kunciJumlahSatu', 'pengaturan.kunciJumlahLain', backupStatus.api_keys_count) }) : '-'}
          </span>
        </div>
        <div className="py-1">
          <span className="text-text-muted block text-[11px] font-medium">{t('pengaturan.cadanganServerTerakhir')}</span>
          {/* B-412: sel ini dulu mengklaim 'Belum ada' hijau +
              'Sistem siap dicadangkan' bahkan saat status GAGAL
              dimuat — status tak-terukur kini netral, dan hijau
              hanya untuk cadangan yang benar-benar ada. */}
          <span
            className={`font-mono text-xs font-semibold truncate block ${
              backupStatus?.last_server_backup ? 'text-emerald-400' : 'text-text-primary'
            }`}
          >
            {isBackupLoading
              ? t('pengaturan.memuat')
              : backupStatus == null
                ? '—'
                : backupStatus.last_server_backup
                  ? // B-1605: ukuran dari byte mentah DTO lewat
                    // formatByte id-ID; string ukuran terformat
                    // server berdesimal titik sudah dicabut dari DTO.
                    formatByte(backupStatus.last_server_backup.file_size_bytes)
                  : t('pengaturan.belumAda')}
          </span>
          {/* B-1673: tanpa truncate — "Sistem siap dicadangkan"
              terpotong menjadi "Sistem siap dicadan..." di kolom
              desktop yang sempit; teks status kini membungkus. */}
          <span className="text-[11px] text-text-muted font-mono mt-0.5 block">
            {backupStatus?.last_server_backup
              ? new Date(backupStatus.last_server_backup.created_at).toLocaleString(localeAktif())
              : backupStatus
                ? t('pengaturan.sistemSiapDicadangkan')
                : isBackupLoading
                  ? t('pengaturan.memuat')
                  : t('pengaturan.statusCadanganBelumTerukur')}
          </span>
        </div>
      </div>

      {/* Dua Kolom Aksi Ekspor vs Pemulihan */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 pt-5 border-t border-border">
        {/* Kolom Kiri: Ekspor Cadangan SQL */}
        <div className="flex flex-col justify-between py-1">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-text-primary font-semibold text-sm">
              <Download className="w-4 h-4 text-accent-text" />
              <span>{t('pengaturan.eksporJudul')}</span>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">
              {t('pengaturan.eksporDeskripsiAwal')}<code className="text-text-muted font-mono">pg_dump</code>{t('pengaturan.eksporDeskripsiTengah')}<code className="text-text-muted font-mono">--clean --if-exists</code>{t('pengaturan.eksporDeskripsiAkhir')}
            </p>

            <div className="pt-2">
              {/* B-939: judul grup format, BUKAN <label> — grup tombol
                  aria-pressed bukan satu kontrol labelable, jadi <span>
                  berkelas identik (pola B-831). */}
              <span className="block text-[11px] font-medium text-text-muted mb-2">{t('pengaturan.pilihFormatBerkas')}</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={exportFormat === 'sql.gz'}
                  onClick={() => setExportFormat('sql.gz')}
                  className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    exportFormat === 'sql.gz'
                      ? 'border-accent bg-accent/10 text-text-primary'
                      : 'border-border bg-bg-surface-2 text-text-muted hover:border-border/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-accent-text">.sql.gz</span>
                    <span className="text-[11px] bg-accent/20 text-accent-text font-semibold px-1.5 py-0.5 rounded">{t('pengaturan.rekomendasi')}</span>
                  </div>
                  <span className="text-[11px] text-text-secondary block mt-1">{t('pengaturan.kompresiGzip')}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={exportFormat === 'sql'}
                  onClick={() => setExportFormat('sql')}
                  className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                    exportFormat === 'sql'
                      ? 'border-accent bg-accent/10 text-text-primary'
                      : 'border-border bg-bg-surface-2 text-text-muted hover:border-border/80'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-text-primary">.sql</span>
                    <span className="text-[11px] bg-bg-surface-2 text-text-muted font-medium px-1.5 py-0.5 rounded">{t('pengaturan.polos')}</span>
                  </div>
                  <span className="text-[11px] text-text-secondary block mt-1">{t('pengaturan.teksSqlMentah')}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="pt-5 mt-4 border-t border-border/60">
            <Button
              type="button"
              variant="primary"
              onClick={onExport}
              isLoading={isExporting}
              icon={<Download className="w-4 h-4" />}
              className="w-full justify-center"
            >
              {isExporting ? t('pengaturan.menyiapkanCadangan') : t('pengaturan.unduhCadanganSql', { format: exportFormat === 'sql.gz' ? '.sql.gz' : '.sql' })}
            </Button>
          </div>
        </div>

        {/* Kolom Kanan: Pemulihan Basis Data (Restore) */}
        <div className="flex flex-col justify-between py-1">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-text-primary font-semibold text-sm">
              <Upload className="w-4 h-4 text-amber-400" />
              <span>{t('pengaturan.pemulihanJudul')}</span>
            </div>
            <p className="text-xs text-text-secondary leading-relaxed">
              {t('pengaturan.pemulihanDeskripsiAwal')}<code className="text-text-muted font-mono">.sql</code>{t('pengaturan.pemulihanDeskripsiTengah')}<code className="text-text-muted font-mono">.sql.gz</code>{t('pengaturan.pemulihanDeskripsiAkhir')}
            </p>

            {/* Area File Picker */}
            <div className="pt-2">
              <input
                ref={fileInputRef}
                type="file"
                id="restore-file-input"
                accept=".sql,.sql.gz,application/x-gzip,application/gzip,application/sql,text/sql"
                onChange={onFileChange}
                className="hidden"
              />
              <label
                htmlFor="restore-file-input"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  // B-901: pola B-878/B-879 — label htmlFor sendiri tak
                  // terfokuskan dan tak teraktivasi keyboard, sehingga
                  // langkah pertama Pulihkan Database tak terjangkau
                  // keyboard sama sekali. Enter/Spasi memicu klik
                  // programatis pada input berkas yang sama dengan
                  // yang diaktifkan klik tetikus lewat htmlFor;
                  // perilaku tetikus/sentuh tidak berubah.
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex flex-col items-center justify-center p-4 border-2 border-dashed rounded-xl cursor-pointer transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  selectedBackupFile
                    ? 'border-accent/60 bg-accent/5'
                    : 'border-border hover:border-border/80'
                }`}
              >
                {selectedBackupFile ? (
                  <div className="flex items-center gap-2.5 text-xs text-text-primary">
                    <FileText className="w-5 h-5 text-accent-text shrink-0" />
                    <div className="text-left overflow-hidden">
                      <span className="font-mono font-semibold block truncate max-w-[220px]" title={selectedBackupFile.name}>
                        {selectedBackupFile.name}
                      </span>
                      <span className="text-[11px] text-text-muted font-mono">
                        {formatByte(selectedBackupFile.size)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-center">
                    <Upload className="w-6 h-6 text-text-muted mx-auto mb-1.5" />
                    <span className="text-xs text-text-primary font-medium block">{t('pengaturan.pilihBerkasCadangan')}</span>
                    <span className="text-[11px] text-text-muted block mt-0.5">
                      {t('pengaturan.klikPilihBerkas')}
                    </span>
                  </div>
                )}
              </label>
            </div>

            {/* Peringatan Bahaya */}
            <div className="text-[11px] text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong>{t('pengaturan.perhatianLabel')}</strong>{t('pengaturan.perhatianPemulihan')}
              </span>
            </div>
          </div>

          <div className="pt-5 mt-4 border-t border-border/60">
            <Button
              type="button"
              variant={selectedBackupFile ? 'danger' : 'secondary'}
              size="sm"
              disabled={!selectedBackupFile || isRestoring}
              onClick={onOpenRestoreModal}
              icon={<Upload className="w-4 h-4" />}
              className="w-full justify-center"
            >
              {selectedBackupFile ? t('pengaturan.mulaiPemulihan') : t('pengaturan.pilihBerkasDahulu')}
            </Button>
          </div>
        </div>
      </div>

      {/* Zona Bahaya: Reset Data (B-1676). Dua lingkup, keduanya hanya
          membuka modal konfirmasi ketik-ulang di halaman induk —
          eksekusi tidak pernah terjadi dari tombol di sini. Server
          menulis cadangan otomatis sebelum menghapus apa pun. */}
      <div className="mt-6 pt-6 border-t border-border">
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 sm:p-5">
          <div className="flex items-center gap-2 text-red-300 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{t('pengaturan.zonaBahayaJudul')}</span>
          </div>
          <p className="text-xs text-text-secondary leading-relaxed mt-2">
            {t('pengaturan.zonaBahayaDeskripsi')}
          </p>
          <div className="mt-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-text-primary block">{t('pengaturan.resetOperasionalJudul')}</span>
                <span className="text-[11px] text-text-muted block mt-0.5 leading-relaxed">
                  {t('pengaturan.resetOperasionalDeskripsi')}
                </span>
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => onOpenResetModal('operasional')}
                className="shrink-0 self-start sm:self-auto whitespace-nowrap"
              >
                {t('pengaturan.resetOperasionalTombol')}
              </Button>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-4 pt-4 border-t border-red-500/20">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-text-primary block">{t('pengaturan.resetPabrikJudul')}</span>
                <span className="text-[11px] text-text-muted block mt-0.5 leading-relaxed">
                  {t('pengaturan.resetPabrikDeskripsi')}
                </span>
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => onOpenResetModal('pabrik')}
                className="shrink-0 self-start sm:self-auto whitespace-nowrap"
              >
                {t('pengaturan.resetPabrikTombol')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
