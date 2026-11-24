import React from 'react';
import { cn } from '../../utils/cn';

export interface CardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  children: React.ReactNode;
  className?: string;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  headerClassName?: string;
  bodyClassName?: string;
}

export const Card: React.FC<CardProps> = ({
  children,
  className = '',
  title,
  subtitle,
  action,
  headerClassName,
  bodyClassName,
  ...props
}) => {
  return (
    <div
      className={cn(
        // B-1648 (keputusan Arpay, opsi C): permukaan Card bersama kini
        // samar global — bg-surface-1/40 + border/60, perlakuan panel
        // yang sama dengan panel samar Dasbor (B-1615/B-1623). Semua
        // pemakai Card ikut berubah; penimpa kelas lewat className
        // (tailwind-merge) tetap menang per titik bila disengaja.
        'bg-bg-surface-1/40 border border-border/60 rounded-card overflow-hidden transition-colors',
        className
      )}
      {...props}
    >
      {(title || action || subtitle) && (
        <div
          className={cn(
            'px-3 sm:px-5 py-3 border-b border-border bg-bg-surface-1/60 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4',
            headerClassName
          )}
        >
          <div className="min-w-0">
            {title && (
              <h3 className="text-sm font-medium text-text-primary tracking-tight">{title}</h3>
            )}
            {subtitle && (
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0 max-w-full overflow-x-auto">{action}</div>}
        </div>
      )}
      <div className={cn('p-3 sm:p-5', bodyClassName)}>{children}</div>
    </div>
  );
};
