import React from 'react';
import {
  FileCode,
  ExternalLink,
  Copy,
  Check,
  Info,
} from 'lucide-react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface CLIEnvBannerProps {
  installedCount: number;
  totalCount: number;
  publicBaseURL: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
  onOpenExportModal: () => void;
}

// B-1639: banner ini kini MURNI konteks Server Host. Sakelar konteks
// lingkungan dan cabang klien luar dibuang dari halaman Integrasi
// CLI — alur laptop/PC luar server pindah ke halaman Client (menu
// tersendiri di grup Penyedia AI & Perutean), lengkap dengan kunci
// khusus perangkatnya. Yang tampil di sini hanya keadaan perkakas di
// server ini dan konfigurasi langsung di server ini.
export const CLIEnvBanner: React.FC<CLIEnvBannerProps> = ({
  installedCount,
  totalCount,
  publicBaseURL,
  copiedKey,
  onCopy,
  onOpenExportModal,
}) => {
  const { t } = useBahasa();
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Kolom 1: Status Terdeteksi di Server Ini */}
      <Card bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between">
        <div>
          {/* P-04: kepala kartu VERTIKAL — label satu baris penuh. */}
          <div className="flex flex-col gap-2 mb-3">
            <span className="text-xs font-semibold text-text-muted uppercase tracking-wider whitespace-nowrap">
              {t('cli.konektivitasCli')}
            </span>
          </div>

          <div className="flex items-baseline gap-2 mb-1">
            {/* B-865: angka hitungan adalah NILAI metrik, bukan heading
                (konvensi: nilai didahului/didampingi labelnya). */}
            <span className="text-xl font-bold text-text-primary">{installedCount}</span>
            <span className="text-sm text-text-muted">{t('cli.dariPerkakasTerpasang', { total: totalCount })}</span>
          </div>

          <p className="text-xs text-text-secondary mt-2">
            <span>
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle" aria-hidden="true" />{' '}
              <strong>{t('cli.modeHostServerLabel')}</strong>
              {t('cli.modeHostServerTeks')}
              <em>{t('cli.terapkanKeCliKutip')}</em>
              {t('cli.modeHostServerTeks2')}
              <code>~/.config/opencode</code>, <code>~/.claude</code>
              {t('cli.modeHostServerTeks3')}
            </span>
          </p>
        </div>

        <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs font-mono">
          <span className="text-text-muted">{t('cli.urlGateway')}</span>
          <code className="text-accent-text bg-accent/10 px-2 py-0.5 rounded text-label">
            {publicBaseURL}/v1
          </code>
        </div>
      </Card>

      {/* Kolom 2: Skrip Lingkungan Terpadu & Panduan Cepat */}
      <Card bodyClassName="p-3 sm:p-5 h-full flex flex-col justify-between" className="lg:col-span-2">
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-text-muted flex items-center gap-1.5 uppercase tracking-wider">
              <FileCode className="w-3.5 h-3.5 shrink-0 text-accent-text" />
              {t('cli.pemuatanOtomatisShellHost')}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={onOpenExportModal}
              className="text-xs gap-1 text-text-muted hover:text-white"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              {t('cli.lihatSkripPenuh')}
            </Button>
          </div>

          <div className="space-y-2">
            {/* CL05 (B-1952): status hook belum diperiksa DTO
                pindai dan tingkat sistem best-effort — bahasa
                bersyarat + aktivasi manual, bukan klaim terpasang. */}
            <p className="text-xs text-text-secondary">
              {t('cli.pemuatanBersyarat')}
              <strong>{t('cli.pemuatanOtomatis')}</strong>
              {t('cli.pemuatanBersyarat2')}
              <code>~/.bashrc</code>
              {t('cli.pemuatanBersyarat3')}
              <code>/etc/profile.d/routex.sh</code>
              {t('cli.pemuatanBersyarat4')}
            </p>
            <div className="flex items-center gap-2 bg-bg-surface-2/50 border border-border/60 p-3 rounded-lg">
              {/* P-05: path utuh SATU baris — tidak lagi patah di
                  tengah token pada ponsel; kotak dapat digeser
                  horizontal bila kartu sempit. */}
              <code className="text-xs font-mono text-accent-text flex-1 min-w-0 whitespace-nowrap overflow-x-auto select-all">
                source ~/.routex/cli-env.sh
              </code>
              <Button
                variant="ghost"
                size="sm"
                className="px-2 text-xs gap-1 text-text-muted hover:text-white"
                onClick={() => onCopy('source ~/.routex/cli-env.sh', 'global-source')}
              >
                {copiedKey === 'global-source' ? (
                  <Check className="w-3.5 h-3.5 text-accent-text" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'global-source' ? t('cli.tersalin') : t('cli.salin')}
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-border flex items-center text-label text-text-muted">
          <span>
            <Info className="w-3.5 h-3.5 inline-block align-[-2px] text-accent-text" aria-hidden="true" />{' '}
            <em>{t('cli.stabilitasLabel')}</em>
            {t('cli.stabilitasTeks')}
          </span>
          {/* B-1661: tombol "Pindai Ulang" di sini dibuang — halaman
              sudah punya satu tombol Pindai Ulang di kepala halaman;
              dua tombol bernama sama untuk aksi yang sama membingungkan. */}
        </div>
      </Card>
    </div>
  );
};
