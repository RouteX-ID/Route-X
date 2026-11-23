import React from 'react';
import { cn } from '../../utils/cn';

type BadgeVariant =
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'neutral'
  | 'lime'
  | 'success'
  | 'error'
  | 'warn'
  | 'info';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  variant?: BadgeVariant;
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
}

const VARIANT_STYLES: Record<string, { pill: string; dot: string }> = {
  blue: {
    pill: 'bg-bg-surface-1 text-text-secondary border-border',
    dot: 'bg-text-secondary',
  },
  emerald: {
    pill: 'bg-bg-surface-1 text-emerald-400 border-border',
    dot: 'bg-emerald-400',
  },
  amber: {
    pill: 'bg-bg-surface-1 text-amber-400 border-border',
    dot: 'bg-amber-400',
  },
  rose: {
    pill: 'bg-bg-surface-1 text-rose-400 border-border',
    dot: 'bg-rose-400',
  },
  lime: {
    pill: 'bg-bg-surface-1 text-text-primary border-border',
    dot: 'bg-emerald-400',
  },
  neutral: {
    pill: 'bg-bg-surface-1 text-text-secondary border-border',
    dot: 'bg-text-muted',
  },
};

const VARIANT_ALIASES: Record<string, string> = {
  info: 'blue',
  success: 'emerald',
  warn: 'amber',
  error: 'rose',
};

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  size = 'sm',
  dot = false,
  className = '',
  ...props
}) => {
  const resolvedVariantKey = VARIANT_ALIASES[variant] || variant;
  const config = VARIANT_STYLES[resolvedVariantKey] || VARIANT_STYLES.neutral;

  const sizes = {
    sm: 'text-[11px] px-2 py-0.5 min-h-[20px]',
    md: 'text-xs px-2.5 py-0.5 min-h-[24px]',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-medium rounded-md tracking-wide border select-none transition-colors duration-150',
        config.pill,
        sizes[size],
        className
      )}
      {...props}
    >
      {dot && (
        <span
          className={cn('w-1.5 h-1.5 rounded-full shrink-0', config.dot)}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
};
