import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check, AlertTriangle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Tooltip } from '../common/Tooltip';
import { useToast } from '../../context/ToastContext';
import { copyTextToClipboard } from '../../utils/clipboard';
import { getErrorMessage } from '../../utils/error';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

export interface APIKeyRevealModalProps {
  rawKey: string | null;
  onClose: () => void;
}

export const APIKeyRevealModal: React.FC<APIKeyRevealModalProps> = ({
  rawKey,
  onClose,
}) => {
  const { t } = useBahasa();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // B-927: bersihkan timer salin saat modal terlepas.
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (!rawKey) return null;

  const handleCopy = async () => {
    try {
      await copyTextToClipboard(rawKey);
      setCopied(true);
      toast.success(t('kunciApi.kunciDisalinSingkat'), t('kunciApi.disalin'));
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (err: unknown) {
      toast.error(t('kunciApi.gagalSalinKunci', { pesan: getErrorMessage(err) }));
    }
  };

  return (
    <Modal
      isOpen={Boolean(rawKey)}
      onClose={onClose}
      title={t('kunciApi.judulDibuat')}
      footer={
        <Button
          variant="primary"
          size="md"
          onClick={onClose}
          className="w-full sm:w-auto min-h-[44px] px-6 font-semibold"
        >
          {t('kunciApi.sudahMenyimpan')}
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="p-4 bg-bg-surface-2 rounded-inner border border-accent/40 flex items-center justify-between gap-3">
          <span className="font-mono text-xs text-accent-text break-all select-all font-semibold tracking-wide">
            {rawKey}
          </span>
          <Tooltip content={copied ? t('kunciApi.tersalin') : t('kunciApi.salinKunciApi')} position="left">
            <button
              type="button"
              onClick={handleCopy}
              aria-label={t('kunciApi.salinKunciApiAria')}
              className="min-h-[44px] min-w-[44px] p-2 text-text-muted hover:text-accent-text rounded-nav flex-shrink-0 cursor-pointer flex items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              {copied ? (
                <Check className="w-5 h-5 text-accent-text" aria-hidden="true" />
              ) : (
                <Copy className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </Tooltip>
        </div>

        <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">
            {t('kunciApi.peringatanSimpan')}
          </p>
        </div>
      </div>
    </Modal>
  );
};
