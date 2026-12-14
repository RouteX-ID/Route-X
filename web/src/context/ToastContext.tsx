import React, { createContext, useContext, useState, useCallback, useId, useRef, useEffect, useMemo } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X, Trash2, HelpCircle } from 'lucide-react';
import { Modal } from '../components/common/Modal';
import { useBahasa } from '../lib/bahasa/BahasaProvider';

type ToastType = 'success' | 'error' | 'warn' | 'info';

interface ToastOptions {
  title?: string;
  duration?: number;
  dedupeKey?: string;
  operationId?: string;
}

interface ToastItem {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  duration?: number;
  dedupeKey?: string;
  createdAt?: number;
}

interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

type ToastMethod = (
  message: string,
  titleOrOptions?: string | ToastOptions,
  options?: ToastOptions
) => void;

interface ToastContextType {
  showToast: (
    type: ToastType,
    message: string,
    titleOrOptions?: string | ToastOptions,
    durationOrOptions?: number | ToastOptions
  ) => void;
  toast: {
    success: ToastMethod;
    error: ToastMethod;
    warn: ToastMethod;
    info: ToastMethod;
  };
  confirmModal: (options: ConfirmOptions) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextType | null>(null);

const typeConfigs: Record<
  ToastType,
  {
    border: string;
    bg: string;
    icon: React.ReactNode;
    titleColor: string;
    progressBar: string;
  }
> = {
  success: {
    border: 'border-emerald-500/30',
    bg: 'bg-bg-surface-1',
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />,
    titleColor: 'text-emerald-400',
    progressBar: 'bg-emerald-400',
  },
  error: {
    border: 'border-rose-500/30',
    bg: 'bg-bg-surface-1',
    icon: <AlertCircle className="w-5 h-5 text-rose-400 flex-shrink-0" />,
    titleColor: 'text-rose-400',
    progressBar: 'bg-rose-500',
  },
  warn: {
    border: 'border-amber-500/30',
    bg: 'bg-bg-surface-1',
    icon: <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0" />,
    titleColor: 'text-amber-400',
    progressBar: 'bg-amber-400',
  },
  info: {
    border: 'border-status-info/30',
    bg: 'bg-bg-surface-1',
    icon: <Info className="w-5 h-5 text-status-info flex-shrink-0" />,
    titleColor: 'text-status-info',
    progressBar: 'bg-status-info',
  },
};

interface ToastNotificationCardProps {
  toast: ToastItem;
  onClose: (id: string) => void;
}

const ToastNotificationCard: React.FC<ToastNotificationCardProps> = ({ toast, onClose }) => {
  const { t } = useBahasa();
  const { id, type, title, message, duration = 4000 } = toast;
  const config = typeConfigs[type] || typeConfigs.info;

  const [isPaused, setIsPaused] = useState(false);
  const remainingTimeRef = useRef<number>(duration);
  const startTimeRef = useRef<number>(Date.now());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // B-920: sumber jeda dihitung sebagai HIMPUAN (hover/fokus) —
  // remaining hanya dipotong pada transisi jalan→jeda (bukan pada
  // setiap panggilan jeda), timer hanya lanjut setelah himpunan
  // kosong, dan startTimer selalu membersihkan timer lama dulu
  // (tidak ada timer yatim yang kebal jeda berikutnya).
  // B-1032: 'visibility' menjadi sumber ketiga himpunan yang sama —
  // tab tersembunyi menjeda dengan akuntansi sisa-waktu yang persis
  // sama, konsisten dengan gerbang visibilitas poller (B-922).
  const sumberJedaRef = useRef<Set<'hover' | 'focus' | 'visibility'>>(new Set());
  // Progress bar mengikuti remaining: setiap lanjut, animasi dimulai
  // ulang dengan durasi sisa agar bar dan penutupan tidak desinkron.
  const [barKey, setBarKey] = useState(0);
  const [barDuration, setBarDuration] = useState(duration);

  const startTimer = useCallback(() => {
    if (duration <= 0 || remainingTimeRef.current <= 0) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    startTimeRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      onClose(id);
    }, remainingTimeRef.current);
  }, [id, duration, onClose]);

  const pauseTimer = useCallback((sumber: 'hover' | 'focus' | 'visibility') => {
    if (duration <= 0) return;
    const wasEmpty = sumberJedaRef.current.size === 0;
    sumberJedaRef.current.add(sumber);
    if (!wasEmpty) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const elapsed = Date.now() - startTimeRef.current;
    remainingTimeRef.current = Math.max(0, remainingTimeRef.current - elapsed);
    setIsPaused(true);
  }, [duration]);

  const resumeTimer = useCallback((sumber: 'hover' | 'focus' | 'visibility') => {
    if (duration <= 0) return;
    sumberJedaRef.current.delete(sumber);
    if (sumberJedaRef.current.size > 0) return;
    setIsPaused(false);
    if (remainingTimeRef.current <= 0) return;
    setBarDuration(remainingTimeRef.current);
    setBarKey((k) => k + 1);
    startTimer();
  }, [duration, startTimer]);

  useEffect(() => {
    startTimer();
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [startTimer]);

  // B-1032: jeda saat dokumen tersembunyi — tanpa ini toast
  // (termasuk yang ber-role="alert") dapat lenyap selagi tab di
  // latar sebelum sempat dibaca. Toast yang lahir saat tab sudah
  // tersembunyi langsung dijeda sampai tab terlihat kembali.
  useEffect(() => {
    const tanganiPerubahanVisibilitas = () => {
      if (document.visibilityState === 'hidden') {
        pauseTimer('visibility');
      } else {
        resumeTimer('visibility');
      }
    };
    document.addEventListener('visibilitychange', tanganiPerubahanVisibilitas);
    if (document.visibilityState === 'hidden') {
      pauseTimer('visibility');
    }
    return () => {
      document.removeEventListener('visibilitychange', tanganiPerubahanVisibilitas);
    };
  }, [pauseTimer, resumeTimer]);

  return (
    <div
      role={type === 'error' || type === 'warn' ? 'alert' : 'status'}
      aria-atomic="true"
      onMouseEnter={() => pauseTimer('hover')}
      onMouseLeave={() => resumeTimer('hover')}
      onFocus={() => pauseTimer('focus')}
      onBlur={() => resumeTimer('focus')}
      className={`pointer-events-auto rounded-xl border ${config.border} ${config.bg} p-4 shadow-2xl backdrop-blur-md flex flex-col relative overflow-hidden transition-all transform translate-y-0 opacity-100`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5">{config.icon}</div>
        <div className="flex-1 min-w-0 pr-2">
          {title && (
            // B-1040: judul toast BUKAN heading dokumen — toast hidup
            // di luar <main> dan bersifat transien (role="alert"/
            // "status" pada kartu), jadi <h4> lama adalah heading
            // yatim yang melompat h1→h4 pada halaman bertangga pendek.
            <p className={`text-xs font-semibold tracking-wide ${config.titleColor} mb-0.5`}>
              {title}
            </p>
          )}
          <p className="text-xs text-text-secondary leading-relaxed break-words">{message}</p>
        </div>
        <button
          type="button"
          aria-label={t('umum.tutupNotifikasi')}
          onClick={() => onClose(id)}
          className="p-1 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-md text-text-muted hover:text-text-primary hover:bg-border transition-colors -mr-1 -mt-1"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Indikator progress bar countdown dengan animasi menyusut dan pause on hover */}
      {duration > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-border">
          <div
            key={barKey}
            className={`h-full ${config.progressBar}`}
            style={{
              width: '100%',
              animation: `toast-progress ${barDuration}ms linear forwards`,
              animationPlayState: isPaused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </div>
  );
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useBahasa();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    options: ConfirmOptions;
    resolve: (val: boolean) => void;
  } | null>(null);
  const confirmDescriptionId = useId();

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const recentToastsRef = useRef<Map<string, number>>(new Map());

  const showToast = useCallback(
    (
      type: ToastType,
      message: string,
      titleOrOptions?: string | ToastOptions,
      durationOrOptions?: number | ToastOptions
    ) => {
      let title: string | undefined;
      let duration = 4000;
      let dedupeKey: string | undefined;

      if (typeof titleOrOptions === 'string') {
        title = titleOrOptions;
        if (typeof durationOrOptions === 'number') {
          duration = durationOrOptions;
        } else if (durationOrOptions && typeof durationOrOptions === 'object') {
          duration = durationOrOptions.duration ?? 4000;
          dedupeKey = durationOrOptions.dedupeKey || durationOrOptions.operationId;
        }
      } else if (titleOrOptions && typeof titleOrOptions === 'object') {
        title = titleOrOptions.title;
        duration = titleOrOptions.duration ?? 4000;
        dedupeKey = titleOrOptions.dedupeKey || titleOrOptions.operationId;
      } else if (typeof durationOrOptions === 'number') {
        duration = durationOrOptions;
      } else if (durationOrOptions && typeof durationOrOptions === 'object') {
        title = durationOrOptions.title;
        duration = durationOrOptions.duration ?? 4000;
        dedupeKey = durationOrOptions.dedupeKey || durationOrOptions.operationId;
      }

      // Bangun key unik stabil untuk operasi ini
      const normalizedKey = dedupeKey
        ? `op:${dedupeKey}`
        : `${type}:${(title || '').trim().toLowerCase()}:${message.trim().toLowerCase()}`;

      const now = Date.now();
      const lastSeen = recentToastsRef.current.get(normalizedKey);
      const DEDUPE_BURST_WINDOW_MS = 1000;

      // Skenario 1: Ledakan panggilan duplikat dalam 1 detik (interceptor global + komponen lokal)
      if (lastSeen !== undefined && now - lastSeen < DEDUPE_BURST_WINDOW_MS) {
        return;
      }

      recentToastsRef.current.set(normalizedKey, now);

      // Pembersihan cache berkala
      if (recentToastsRef.current.size > 60) {
        for (const [k, timestamp] of recentToastsRef.current.entries()) {
          if (now - timestamp > 30000) {
            recentToastsRef.current.delete(k);
          }
        }
      }

      setToasts((prev) => {
        const id = Math.random().toString(36).substring(2, 9);
        const newToast: ToastItem = {
          id,
          type,
          title,
          message,
          duration,
          dedupeKey: normalizedKey,
          createdAt: now,
        };

        // Skenario 2: Retry user sesudah jendela burst (now - lastSeen >= 1000ms)
        // Refresh timer notifikasi jika masih aktif di layar
        const existingIdx = prev.findIndex((t) => t.dedupeKey === normalizedKey);
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = newToast;
          return updated;
        }

        // Batasi maksimal 3 notifikasi aktif secara bersamaan agar UI tetap ramping
        return [...prev.slice(-2), newToast];
      });
    },
    []
  );

  const toast = useMemo(
    () => ({
      success: (msg: string, titleOrOpt?: string | ToastOptions, opt?: ToastOptions) => {
        showToast('success', msg, titleOrOpt, opt);
      },
      error: (msg: string, titleOrOpt?: string | ToastOptions, opt?: ToastOptions) => {
        const defaultTitle = typeof titleOrOpt === 'string' ? titleOrOpt : titleOrOpt?.title || t('umum.terjadiKesalahan');
        showToast('error', msg, typeof titleOrOpt === 'string' ? defaultTitle : { ...titleOrOpt, title: defaultTitle }, opt);
      },
      warn: (msg: string, titleOrOpt?: string | ToastOptions, opt?: ToastOptions) => {
        const defaultTitle = typeof titleOrOpt === 'string' ? titleOrOpt : titleOrOpt?.title || t('umum.peringatan');
        showToast('warn', msg, typeof titleOrOpt === 'string' ? defaultTitle : { ...titleOrOpt, title: defaultTitle }, opt);
      },
      info: (msg: string, titleOrOpt?: string | ToastOptions, opt?: ToastOptions) => {
        showToast('info', msg, titleOrOpt, opt);
      },
    }),
    [showToast, t]
  );

  // Penanda janji konfirmasi yang masih menggantung (audit3 V-FF-24):
  // pemanggilan confirmModal kedua dulu menimpa state beserta resolve
  // pertama, sehingga promise pertama tidak pernah selesai dan alur
  // pemanggilnya (mis. simpan yang menunggu konfirmasi) macet selamanya.
  // Sekarang janji tertunda sebelumnya diselesaikan sebagai "batal" (false)
  // sebelum dialog baru ditampilkan.
  const confirmTertundaRef = useRef<((val: boolean) => void) | null>(null);

  const confirmModal = useCallback((options: ConfirmOptions): Promise<boolean> => {
    if (confirmTertundaRef.current) {
      confirmTertundaRef.current(false);
      confirmTertundaRef.current = null;
    }
    return new Promise((resolve) => {
      const selesaikan = (val: boolean) => {
        if (confirmTertundaRef.current === selesaikan) {
          confirmTertundaRef.current = null;
        }
        setConfirmState(null);
        resolve(val);
      };
      confirmTertundaRef.current = selesaikan;
      setConfirmState({
        isOpen: true,
        options,
        resolve: selesaikan,
      });
    });
  }, []);

  const handleConfirmClose = (result: boolean) => {
    if (confirmState) {
      confirmState.resolve(result);
    }
  };

  const contextValue = useMemo<ToastContextType>(
    () => ({ showToast, toast, confirmModal }),
    [showToast, toast, confirmModal]
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}

      {/* Kontainer Notifikasi Toast dengan Safe Area Berponi & Z-Index Tinggi */}
      <div
        data-testid="toast-container"
        aria-live="polite"
        aria-relevant="additions"
        aria-atomic="false"
        className="fixed top-[max(1rem,env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-4 z-[9999] flex flex-col gap-2.5 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
      >
        {toasts.map((t) => (
          <ToastNotificationCard key={t.id} toast={t} onClose={removeToast} />
        ))}
      </div>

      {confirmState && (
        <Modal
          isOpen={confirmState.isOpen}
          onClose={() => handleConfirmClose(false)}
          title={confirmState.options.title}
          maxWidth="md"
          ariaDescribedBy={confirmDescriptionId}
        >
          <div>
            <div className="flex items-start gap-4 mb-4">
              <div
                className={`p-3 rounded-xl flex-shrink-0 ${
                  confirmState.options.danger
                    ? 'bg-rose-500/10 border border-rose-500/20 text-rose-400'
                    : 'bg-accent/10 border border-accent/20 text-accent-text'
                }`}
              >
                {confirmState.options.danger ? (
                  <Trash2 className="w-6 h-6" />
                ) : (
                  <HelpCircle className="w-6 h-6" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p id={confirmDescriptionId} className="text-xs text-text-secondary mt-1.5 leading-relaxed">
                  {confirmState.options.message}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 mt-4 pt-4 border-t border-border-subtle">
              <button
                type="button"
                onClick={() => handleConfirmClose(false)}
                className="px-4 py-2 min-h-[44px] rounded-lg bg-bg-surface-2 hover:bg-bg-surface-3 text-xs font-semibold text-text-primary border border-border transition-all"
              >
                {confirmState.options.cancelText || t('umum.batal')}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmClose(true)}
                className={`px-4 py-2 min-h-[44px] rounded-lg text-xs font-semibold transition-all ${
                  confirmState.options.danger
                    ? // B-854: resep varian danger Button bersama (teks
                      // rose-300 di atas latar rose redup = 9,37:1);
                      // resep lama bg-rose-600/hover rose-500 berteks
                      // putih hanya 4,38:1 / 3,62:1.
                      'bg-rose-950/40 text-rose-300 hover:bg-rose-900/60 border border-rose-800/60 hover:border-rose-700 shadow-sm'
                    : 'bg-accent hover:bg-accent-hover text-white shadow-md shadow-accent/20'
                }`}
              >
                {confirmState.options.confirmText || t('umum.yaLanjutkan')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextType => {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
};
