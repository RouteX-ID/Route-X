import React from 'react';
import { cn } from '../../utils/cn';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

export type StatusDotVariant =
  | 'healthy'
  | 'degraded'
  | 'unhealthy'
  | 'neutral'
  | 'active'
  | 'disabled';

export interface StatusDotProps {
  status: StatusDotVariant;
  label?: string;
  latencyMs?: number;
  className?: string;
  ping?: boolean;
}

const STATUS_CONFIG: Record<
  StatusDotVariant,
  { dot: string; ping?: string; labelKunci: KunciBahasa }
> = {
  healthy: {
    dot: 'bg-emerald-400',
    ping: 'bg-emerald-400',
    labelKunci: 'umum.statusSehat',
  },
  active: {
    dot: 'bg-emerald-400',
    ping: 'bg-emerald-400',
    labelKunci: 'umum.statusAktif',
  },
  degraded: {
    dot: 'bg-amber-400',
    ping: 'bg-amber-400',
    labelKunci: 'umum.statusTerdegradasi',
  },
  unhealthy: {
    dot: 'bg-rose-400',
    ping: 'bg-rose-400',
    labelKunci: 'umum.statusTerganggu',
  },
  disabled: {
    dot: 'bg-text-muted',
    labelKunci: 'umum.statusNonaktif',
  },
  neutral: {
    dot: 'bg-text-muted',
    labelKunci: 'umum.statusNetral',
  },
};

/**
 * Komponen StatusDot bergaya Linear/Vercel-grade untuk menggantikan badge tebal.
 * Menampilkan titik datar tanpa glow, label semantik, dan latensi monospaced.
 */
export const StatusDot: React.FC<StatusDotProps> = ({
  status,
  label,
  latencyMs,
  className = '',
  ping,
}) => {
  const { t } = useBahasa();
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.neutral;
  const displayLabel = label ?? t(config.labelKunci);
  const shouldPing = ping ?? (status === 'healthy' || status === 'active');

  return (
    <div
      className={cn(
        'inline-flex items-center gap-2 text-xs text-text-secondary select-none',
        className
      )}
    >
      <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
        {shouldPing && config.ping && (
          <span
            className={cn(
              'absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping-subtle',
              config.ping
            )}
            aria-hidden="true"
          />
        )}
        <span
          className={cn('relative inline-flex h-1.5 w-1.5 rounded-full shrink-0', config.dot)}
          aria-hidden="true"
        />
      </span>
      {displayLabel && (
        <span className="text-xs text-text-secondary font-medium tracking-tight font-sans">
          {displayLabel}
        </span>
      )}
      {typeof latencyMs === 'number' && latencyMs >= 0 && (
        <span className="text-label text-text-muted font-mono tabular-nums">{latencyMs} ms</span>
      )}
    </div>
  );
};
