import React from 'react';
import {
  FileCode,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Info,
} from 'lucide-react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';

export interface CLIEnvBannerProps {
  installedCount: number;
  totalCount: number;
  publicBaseURL: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
  onOpenExportModal: () => void;
  onRefresh: () => void;
  refreshing: boolean;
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
  onRefresh,
  refreshing,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Kolom 1: Status Terdeteksi di Server Ini */}
      <Card className="p-5 flex flex-col justify-between">
        <div>
          {/* P-04: kepala kartu VERTIKAL — label satu baris penuh. */}
          <div className="flex flex-col gap-2 mb-3">
            <span className="text-xs font-semibold text-text-muted uppercase tracking-wider whitespace-nowrap">
              Konektivitas CLI
            </span>
          </div>

          <div className="flex items-baseline gap-2 mb-1">
            {/* B-865: angka hitungan adalah NILAI metrik, bukan heading
                (konvensi: nilai didahului/didampingi labelnya). */}
            <span className="text-xl font-bold text-text-primary">{installedCount}</span>
            <span className="text-sm text-text-muted">dari {totalCount} Perkakas Terpasang</span>
          </div>

          <p className="text-xs text-text-secondary mt-2">
            <span>
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 align-middle" aria-hidden="true" />{' '}
              <strong>Mode Host Server:</strong> Tombol <em>"Terapkan ke CLI"</em> langsung
              memperbarui file konfigurasi di server ini (<code>~/.config/opencode</code>,{' '}
              <code>~/.claude</code>, dll.).
            </span>
          </p>
        </div>

        <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs font-mono">
          <span className="text-text-muted">Gateway URL:</span>
          <code className="text-accent-text bg-accent/10 px-2 py-0.5 rounded text-[11px]">
            {publicBaseURL}/v1
          </code>
        </div>
      </Card>

      {/* Kolom 2: Skrip Lingkungan Terpadu & Panduan Cepat */}
      <Card className="p-5 flex flex-col justify-between lg:col-span-2">
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-text-muted flex items-center gap-1.5 uppercase tracking-wider">
              <FileCode className="w-3.5 h-3.5 text-accent-text" />
              Pemuatan-Otomatis Shell Host
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={onOpenExportModal}
              className="text-xs h-7 gap-1 text-text-muted hover:text-white"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Lihat Skrip Penuh
            </Button>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-text-secondary">
              Host server ini sudah dilengkapi <strong>Pemuatan-Otomatis</strong> di{' '}
              <code>~/.bashrc</code> dan <code>/etc/profile.d/routex.sh</code>. Setiap kali Anda
              membuka terminal baru, seluruh konfigurasi CLI otomatis aktif:
            </p>
            <div className="flex items-center gap-2 bg-bg-surface-2 border border-border p-2.5 rounded-lg">
              {/* P-05: path utuh SATU baris — tidak lagi patah di
                  tengah token pada ponsel; kotak dapat digeser
                  horizontal bila kartu sempit. */}
              <code className="text-xs font-mono text-accent-text flex-1 min-w-0 whitespace-nowrap overflow-x-auto select-all">
                source ~/.routex/cli-env.sh
              </code>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs gap-1 text-text-muted hover:text-white"
                onClick={() => onCopy('source ~/.routex/cli-env.sh', 'global-source')}
              >
                {copiedKey === 'global-source' ? (
                  <Check className="w-3.5 h-3.5 text-accent-text" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'global-source' ? 'Tersalin' : 'Salin'}
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-border flex items-center justify-between text-[11px] text-text-muted">
          <span>
            <Info className="w-3.5 h-3.5 inline-block align-[-2px] text-accent-text" aria-hidden="true" />{' '}
            <em>Stabilitas:</em> Route-X otomatis melakukan verifikasi protokol dan menjaga file
            konfigurasi klien.
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={onRefresh}
            disabled={refreshing}
            className="gap-1.5 h-7 text-xs"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
            Pindai Ulang
          </Button>
        </div>
      </Card>
    </div>
  );
};
