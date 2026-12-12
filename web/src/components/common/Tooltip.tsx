import React, { useState, useRef, useEffect } from 'react';
import { cn } from '../../utils/cn';

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  position?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  delay?: number;
  // B-825: sembunyikan gelembung di layar kecil (< sm). Tooltip adalah
  // affordance hover; di lebar sentuh kecil gelembung posisi "left"
  // pada tombol tutup Modal membentang melintasi judul dan menumpuk
  // ujungnya (terbukti di peramban perangkat).
  hideOnMobile?: boolean;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = 'top',
  className = '',
  delay = 150,
  hideOnMobile = false,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setIsVisible(true), delay);
  };

  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setIsVisible(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // B-1522 (keputusan Arpay 18 Nov 2026): pendengar Escape B-829
  // DIBUANG — fitur Escape dihilangkan dari seluruh aplikasi (satu-satunya pengecualian: Select
  // menutup dropdown/sheet-nya sendiri, B-1775), jadi
  // gelembung tidak lagi disingkirkan lewat keyboard; ia hilang
  // lewat mouse-leave/blur seperti jalur tampilnya. Komponen Tooltip
  // sendiri tidak berubah selain ini.

  const positionClasses = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
    left: 'right-full top-1/2 -translate-y-1/2 mr-2',
    right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  };

  return (
    <div
      className={cn('relative inline-flex', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {isVisible && content && (
        <div
          role="tooltip"
          className={cn(
            'absolute z-50 px-2.5 py-1 text-[11px] font-medium text-text-primary bg-bg-surface-1 border border-border rounded-inner shadow-surface-elevated whitespace-nowrap pointer-events-none animate-zoom-in flex items-center gap-1.5 select-none',
            positionClasses[position],
            hideOnMobile && 'max-sm:hidden'
          )}
        >
          {content}
        </div>
      )}
    </div>
  );
};
