import React from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Upload, AlertCircle } from 'lucide-react';
import type { RestoreConfirmModalProps } from './types';
import { localeAktif } from '../../lib/bahasa/inti';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export const RestoreConfirmModal: React.FC<RestoreConfirmModalProps> = ({
  isOpen,
  isRestoring,
  selectedBackupFile,
  databaseName,
  onClose,
  onConfirmRestore,
}) => {
  const { t } = useBahasa();
  return (
    <Modal
      isOpen={isOpen}
      // B-1522: prop closeTooltip (B-818) dibuang bersama tooltip
      // tombol X Modal — pemblokiran tutup selama pemulihan berjalan
      // tetap hidup di pembungkus onClose di bawah, bukan di label.
      onClose={() => {
        if (!isRestoring) onClose();
      }}
      title={t('pengaturan.konfirmasiPemulihanJudul')}
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            variant="secondary"
            size="sm"
            disabled={isRestoring}
            onClick={onClose}
          >
            {t('umum.batal')}
          </Button>
          <Button
            variant="danger"
            size="sm"
            isLoading={isRestoring}
            onClick={onConfirmRestore}
            icon={<Upload className="w-4 h-4" />}
          >
            {isRestoring ? t('pengaturan.memulihkanBasisData') : t('pengaturan.yaPulihkanSekarang')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-bold block text-text-primary text-sm">{t('pengaturan.tindakanBerdampakBesar')}</span>
            <p className="text-xs text-red-300/90 leading-relaxed">
              {t('pengaturan.pemulihanDampak')}
            </p>
          </div>
        </div>

        <div className="p-3 bg-bg-surface-2 rounded-lg border border-border space-y-1.5 font-mono">
          <div className="flex justify-between text-text-secondary">
            <span>{t('pengaturan.berkasCadanganLabel')}</span>
            <span className="text-text-primary font-bold truncate max-w-[200px]" title={selectedBackupFile?.name}>
              {selectedBackupFile?.name}
            </span>
          </div>
          <div className="flex justify-between text-text-secondary">
            <span>{t('pengaturan.ukuranBerkasLabel')}</span>
            <span className="text-accent-text">
              {selectedBackupFile ? t('pengaturan.ukuranKb', { ukuran: (selectedBackupFile.size / 1024).toLocaleString(localeAktif(), { maximumFractionDigits: 1 }) }) : '-'}
            </span>
          </div>
          <div className="flex justify-between text-text-secondary">
            <span>{t('pengaturan.targetBasisDataLabel')}</span>
            <span className="text-text-primary">{databaseName || t('pengaturan.basisDataBelumTerukur')}</span>
          </div>
        </div>

        <p className="text-text-muted text-[11px]">
          {t('pengaturan.setelahPemulihan')}
        </p>
      </div>
    </Modal>
  );
};
