import React from 'react';
import { Check, Copy, FileCode } from 'lucide-react';
import { Button } from '../common/Button';
import { Drawer } from '../common/Drawer';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface PanduanShellCliProps {
  isOpen: boolean;
  onClose: () => void;
  publicBaseURL: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
  onBukaSkrip: () => void;
}

const PERINTAH_MUAT = 'source ~/.routex/cli-env.sh';

// B-1639: panduan ini MURNI konteks Server Host. Alur laptop/PC di luar
// server tinggal di halaman Kunci API, lengkap dengan kunci khusus
// perangkatnya. Tahap 4 refaktor UI/UX: dua kartu banner di kepala
// halaman menjadi strip KPI (RingkasanCli) + drawer ini.
export const PanduanShellCli: React.FC<PanduanShellCliProps> = ({
  isOpen,
  onClose,
  publicBaseURL,
  copiedKey,
  onCopy,
  onBukaSkrip,
}) => {
  const { t } = useBahasa();
  const tersalin = copiedKey === 'global-source';
  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      lebar="lebar"
      title={t('cli.pemuatanOtomatisShellHost')}
      footer={
        <>
          <Button variant="secondary" onClick={onBukaSkrip} icon={<FileCode className="w-3.5 h-3.5" aria-hidden="true" />}>
            {t('cli.lihatSkripPenuh')}
          </Button>
          <Button variant="ghost" onClick={onClose} className="ml-auto">
            {t('umum.tutup')}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-xs text-text-secondary leading-relaxed">
        <p>
          <strong>{t('cli.modeHostServerLabel')}</strong>
          {t('cli.modeHostServerTeks')}
          <em>{t('cli.terapkanKeCliKutip')}</em>
          {t('cli.modeHostServerTeks2')}
          <code>~/.config/opencode</code>, <code>~/.claude</code>
          {t('cli.modeHostServerTeks3')}
        </p>
        {/* CL05 (B-1952): status hook belum diperiksa DTO pindai dan
            tingkat sistem best-effort — bahasa bersyarat + aktivasi
            manual, bukan klaim terpasang. */}
        <p>
          {t('cli.pemuatanBersyarat')}
          <strong>{t('cli.pemuatanOtomatis')}</strong>
          {t('cli.pemuatanBersyarat2')}
          <code>~/.bashrc</code>
          {t('cli.pemuatanBersyarat3')}
          <code>/etc/profile.d/routex.sh</code>
          {t('cli.pemuatanBersyarat4')}
        </p>
        <div className="flex items-center gap-2 bg-bg-surface-2/50 border border-border/60 p-3 rounded-lg">
          {/* P-05: path utuh SATU baris; kotaknya dapat digeser. */}
          <code className="text-xs font-mono text-text-primary flex-1 min-w-0 whitespace-nowrap overflow-x-auto select-all">
            {PERINTAH_MUAT}
          </code>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={() => onCopy(PERINTAH_MUAT, 'global-source')}
            icon={
              tersalin ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )
            }
          >
            {tersalin ? t('cli.tersalin') : t('cli.salin')}
          </Button>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5">
          <dt className="text-text-muted">{t('cli.urlGateway')}</dt>
          <dd className="text-text-primary font-mono break-all select-all">{publicBaseURL}/v1</dd>
        </dl>
        <p className="text-text-muted">
          <em>{t('cli.stabilitasLabel')}</em>
          {t('cli.stabilitasTeks')}
        </p>
      </div>
    </Drawer>
  );
};
