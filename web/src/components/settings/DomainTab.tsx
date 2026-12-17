import React from 'react';
import { Button } from '../common/Button';
import { Select } from '../common/Select';
import {
  Globe,
  Lock,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Info,
  ExternalLink,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import type { DomainTabProps, SSLProviderMode } from './types';
import { teksUmpanBalik } from './utils';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export const DomainTab: React.FC<DomainTabProps> = ({
  domainConfig,
  inputDomain,
  inputMode,
  isDomainLoading,
  isDomainSaving,
  isDomainDeleting,
  domainFeedback,
  domainError = null,
  serverIP,
  setInputDomain,
  setInputMode,
  onRefresh,
  onSaveDomain,
  onDeleteDomain,
}) => {
  const { t } = useBahasa();
  const handleModeChange = (val: string) => {
    if (val === 'letsencrypt' || val === 'cloudflare') {
      setInputMode(val as SSLProviderMode);
    }
  };

  return (
    // Sisa W4-B03 (Tahap Redesain): konten formulir/set-row
    // Pengaturan dibatasi ±660px mengikuti patokan mockup Calm
    // Console (.set-content{max-width:660px}) — pembatas DALAM
    // tab, bukan main global App.tsx. max-w hanya membatasi
    // lebar atas; layar kecil tidak terpengaruh.
    <section className="max-w-[660px] bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Globe className="w-5 h-5 text-accent-text shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                {t('pengaturan.domainJudul')}
              </h2>
              {domainConfig?.status === 'active' && (
                <span className="inline-flex items-center gap-1 text-label font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 whitespace-nowrap">
                  <ShieldCheck className="w-3 h-3" /> {t('pengaturan.aktifTerlindungi')}
                </span>
              )}
            </div>
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          // PR-8 ronde 5: Segarkan terkunci selama Lepas Domain
          // tertunda — GET pra-hapus tidak boleh mulai di tengah
          // DELETE lalu diterapkan sesudahnya.
          // UI14: Segarkan terkunci selama mutasi domain mana pun
          // (simpan/lepas) berjalan — GET pra-mutasi tidak boleh
          // mulai di tengahnya lalu menimpa keadaan sesudahnya.
          disabled={isDomainDeleting || isDomainSaving}
          isLoading={isDomainLoading}
          icon={<RefreshCw className="w-4 h-4" />}
          title={t('pengaturan.segarkanKonfigurasiDomain')}
          className="self-start md:self-auto"
        >
          <span>{t('umum.segarkan')}</span>
        </Button>
      </div>

      {/* B-451: penanda galat PERSISTEN lewat keadaanMuat bersama —
          gagal muat dibedakan dari benar-benar belum ada domain. */}
      {keadaanMuat({
        memuat: isDomainLoading,
        gagal: domainError != null,
        jumlah: domainConfig ? 1 : 0,
      }) === 'gagal' && (
        <div
          role="alert"
          className="mt-4 p-4 rounded-lg text-xs flex items-start gap-2.5 border bg-red-500/10 text-red-300 border-red-500/30"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
          <div className="flex-1">
            {t('pengaturan.domainBelumDimuat', { pesan: domainError ?? '' })}{' '}
            <button type="button" onClick={onRefresh} disabled={isDomainDeleting || isDomainSaving} className="underline cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1 disabled:opacity-50 disabled:cursor-not-allowed">
              {t('umum.cobaLagi')}
            </button>
          </div>
        </div>
      )}

      {/* B-546: cabang BASI berpenanda PERSISTEN — konfigurasi
          masih ada dari muatan berhasil sebelumnya (keadaanMuat
          'ada': data menang untuk ditampilkan) TETAPI penyegaran
          terakhir GAGAL. Tanpa penanda ini lencana definitif
          "Aktif & Terlindungi"/"DNS Terverifikasi" di bawah dibaca
          sebagai keadaan terukur saat ini, padahal kegagalan
          segarkan hanya tampil sebagai toast sesaat di halaman
          induk. Penanda ini menetap sampai segarkan berhasil. */}
      {domainConfig != null && domainError != null && (
        <div
          role="status"
          className="mt-4 p-4 rounded-lg text-xs flex items-start gap-2.5 border bg-amber-500/10 text-amber-300 border-amber-500/30"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <div className="flex-1">
            {t('pengaturan.segarkanTerakhirGagal', { pesan: domainError ?? '' })}{' '}
            <button type="button" onClick={onRefresh} disabled={isDomainDeleting || isDomainSaving} className="underline cursor-pointer inline-flex items-center min-h-[44px] sm:min-h-[28px] px-1 disabled:opacity-50 disabled:cursor-not-allowed">
              {t('umum.cobaLagi')}
            </button>
          </div>
        </div>
      )}

      {/* Feedback Alert */}
      {domainFeedback && (
        <div
          id="domain-feedback"
          role={domainFeedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`mt-4 p-4 rounded-lg text-xs flex items-start gap-2.5 border ${
            domainFeedback.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
              : domainFeedback.type === 'error'
              ? 'bg-red-500/10 text-red-300 border-red-500/30'
              : 'bg-accent/10 text-status-info border-status-info/30'
          }`}
        >
          {domainFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
          ) : domainFeedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 shrink-0 text-accent-text mt-0.5" />
          )}
          <div className="flex-1">{teksUmpanBalik(domainFeedback)}</div>
        </div>
      )}

      {/* Panduan DNS A-Record */}
      <div className="mt-6">
        <div className="flex items-center gap-2 text-xs font-semibold text-text-primary mb-2">
          <Info className="w-4 h-4 text-accent-text" />
          {t('pengaturan.petunjukDns')}
        </div>
        <div className="divide-y divide-border/60 text-xs">
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-text-muted text-xs font-medium">{t('pengaturan.jenisRecord')}</span>
            <span className="font-mono text-text-primary font-semibold">{t('pengaturan.aRecord')}</span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-text-muted text-xs font-medium">{t('pengaturan.namaHost')}</span>
            <span className="font-mono text-text-primary font-semibold">{t('pengaturan.namaHostContoh')}</span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-text-muted text-xs font-medium">{t('pengaturan.nilaiTarget')}</span>
            <span className="font-mono text-text-primary font-semibold">{serverIP || t('pengaturan.belumTersedia')}</span>
          </div>
        </div>
      </div>

      {/* Form Domain */}
      <form noValidate onSubmit={onSaveDomain} className="mt-6 space-y-4">
        <div className="divide-y divide-border/60">
          <div className="py-4 space-y-1.5">
            <label htmlFor="custom-domain" className="block text-label font-medium uppercase tracking-wider text-text-muted">
              {t('pengaturan.namaDomainFqdn')}
            </label>
            <div className="relative">
              <input
                id="custom-domain"
                name="domain"
                type="text"
                required
                placeholder={t('pengaturan.contohDomain')}
                value={inputDomain}
                onChange={(e) => setInputDomain(e.target.value)}
                aria-invalid={domainFeedback?.type === 'error' ? true : undefined}
                aria-describedby={domainFeedback ? 'domain-feedback' : undefined}
                className="w-full px-3.5 py-2.5 min-h-[44px] bg-bg-surface-2 border border-border rounded-nav text-xs text-text-primary font-mono placeholder:text-text-muted focus:outline-none focus:border-accent"
              />
            </div>
            <span className="text-label text-text-muted block">
              {t('pengaturan.domainTanpaSkemaAwal')}<code>http://</code>{t('pengaturan.domainTanpaSkemaTengah')}<code>https://</code>.
            </span>
          </div>

          <div className="py-4 space-y-1.5">
            <Select
              label={t('pengaturan.metodePenyediaSsl')}
              value={inputMode}
              onChange={handleModeChange}
              options={[
                {
                  value: 'letsencrypt',
                  label: t('pengaturan.letsEncryptLabel'),
                  description: t('pengaturan.letsEncryptDeskripsi'),
                },
                {
                  value: 'cloudflare',
                  label: t('pengaturan.cloudflareLabel'),
                  description: t('pengaturan.cloudflareDeskripsi'),
                },
              ]}
            />
          </div>
        </div>

        {/* Active Domain Live Info */}
        {domainConfig?.domain && (
          <div className="pt-4 border-t border-border space-y-2">
            <div className="text-xs font-semibold text-text-primary flex items-center justify-between">
              <span>{t('pengaturan.alamatAktif')}</span>
              <span className="text-label font-mono text-text-muted">
                {t('pengaturan.kecocokanDns')}{' '}
                <strong className={domainConfig.dns_matched ? 'text-emerald-400' : 'text-amber-400'}>
                  {domainConfig.dns_matched ? t('pengaturan.dnsTerverifikasi') : t('pengaturan.dnsBelumCocok')}
                </strong>
              </span>
            </div>
            <div className="divide-y divide-border/60 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 min-w-0 py-2">
                <span className="text-text-secondary shrink-0 text-label sm:text-xs">{t('pengaturan.panelWeb')}</span>
                <a
                  href={domainConfig.public_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent-text hover:underline font-mono inline-flex items-center gap-1 min-h-[44px] sm:min-h-[28px] font-semibold truncate max-w-full"
                  title={domainConfig.public_url}
                >
                  <span className="truncate">{domainConfig.public_url}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 min-w-0 py-2">
                <span className="text-text-secondary shrink-0 text-label sm:text-xs">{t('pengaturan.urlDasarEndpoint')}</span>
                <span className="text-emerald-400 font-mono font-semibold truncate max-w-full">
                  {domainConfig.base_url}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* B-862: urutan DOM = urutan visual = urutan tab di semua
            lebar. flex-col-reverse dibuang: submit kini pertama dalam
            DOM; di ponsel tampil di atas dan Lepas Domain di bawah
            (sama seperti sebelumnya), di desktop submit kini di kiri
            dan Lepas Domain di kanan (bertukar dari sebelumnya) —
            tombol destruktif tidak lagi pertama dalam urutan tab. */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            // UI14: simpan terkunci selama lepas berjalan (handler
            // Settings menolaknya juga, termasuk submit Enter).
            // UI14 zip kedua: cerminkan penjaga lepas — simpan
            // juga terkunci selama konfigurasi memuat / data basi
            // (segarkan terakhir gagal atas konfigurasi lama).
            disabled={isDomainDeleting || isDomainLoading || (domainError != null && domainConfig != null)}
            isLoading={isDomainSaving}
            icon={<Lock className="w-3.5 h-3.5" />}
            className="w-full sm:w-auto justify-center"
          >
            {domainConfig?.domain ? t('pengaturan.perbaruiVerifikasiDomain') : t('pengaturan.verifikasiAktifkanHttps')}
          </Button>

          <div>
            {domainConfig?.domain && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                // UI14: lepas terkunci selama simpan berjalan.
                disabled={isDomainLoading || isDomainSaving || (domainError != null && domainConfig != null)}
                onClick={onDeleteDomain}
                isLoading={isDomainDeleting}
                icon={<Trash2 className="w-3.5 h-3.5 text-red-400" />}
                className="w-full sm:w-auto text-red-400 hover:text-red-300 justify-center"
              >
                {t('pengaturan.lepasDomain')}
              </Button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
};
