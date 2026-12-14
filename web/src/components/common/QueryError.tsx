import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from './Button';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

interface QueryErrorProps {
  message: string;
  onRetry?: () => void;
}

export const QueryError: React.FC<QueryErrorProps> = ({ message, onRetry }) => {
  const { t } = useBahasa();
  return (
  <div role="alert" aria-live="assertive" className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 flex items-start justify-between gap-4">
    <div className="flex items-start gap-3 min-w-0">
      <AlertCircle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold text-text-primary">{t('umum.dataGagalDimuat')}</p>
        <p className="text-xs mt-1 break-words">{message}</p>
      </div>
    </div>
    {onRetry && (
      <Button variant="secondary" size="sm" onClick={onRetry} icon={<RefreshCw className="w-3.5 h-3.5" />}>
        {t('umum.cobaLagi')}
      </Button>
    )}
  </div>
  );
};
