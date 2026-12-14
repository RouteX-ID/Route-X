import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import FocusTrap from 'focus-trap-react';
import { X } from 'lucide-react';
import { buatPenandaOverlay } from '../../lib/tumpukanOverlay';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';

declare global {
  interface Window {
    __routexBodyLockCount?: number;
    __routexBodyLockPrevOverflow?: string;
  }
}

// Kunci body bersama lintas Modal/Drawer agar lapisan bertumpuk tidak saling melepas kunci.
function __acquireBodyLock(): void {
  window.__routexBodyLockCount = (window.__routexBodyLockCount || 0) + 1;
  if (window.__routexBodyLockCount === 1) {
    window.__routexBodyLockPrevOverflow = document.body.style.overflow;
  }
  document.body.style.overflow = 'hidden';
}

function __releaseBodyLock(): void {
  window.__routexBodyLockCount = Math.max(0, (window.__routexBodyLockCount || 1) - 1);
  if (window.__routexBodyLockCount === 0) {
    document.body.style.overflow = window.__routexBodyLockPrevOverflow ?? '';
  }
}

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';
  ariaDescribedBy?: string;
  // Bila true, di layar kecil modal tampil sebagai lembar bawah (bottom sheet)
  // mengikuti sampel Calm Console 10; di sm+ tetap dialog tengah seperti biasa.
  sheetOnMobile?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'md',
  ariaDescribedBy,
  sheetOnMobile = false,
}) => {
  const { t } = useBahasa();
  const generatedTitleId = useId();
  const titleId = `modal-title-${generatedTitleId.replace(/:/g, '')}`;
  const subtitleId = `modal-subtitle-${generatedTitleId.replace(/:/g, '')}`;

  // Penanda tumpukan overlay (V-FF-20): lapisan mendaftar selama
  // terbuka agar penjaga palet perintah di App (adaLapisanTerbuka)
  // tahu ada lapisan yang sedang terbuka.
  const penandaRef = useRef(buatPenandaOverlay());

  // Kunci body bersama lintas Modal/Drawer; restore nilai overflow asli.
  // B-1036: efek pendaftar HANYA bergantung pada [isOpen] — pola yang
  // sama dengan CommandPalette. Deps [isOpen, onClose] lama membuat
  // render ulang lapisan bawah dengan onClose baru menjalankan
  // keluar→masuk. Pendaftaran lapisan kini dikunci saat lapisan
  // dibuka dan stabil terhadap render ulang.
  // B-1522 (keputusan Arpay 18 Nov 2026): fitur Escape DIHILANGKAN
  // dari seluruh aplikasi (satu-satunya pengecualian: Select menutup dropdown/sheet-nya sendiri,
  // B-1775) — modal
  // tidak lagi memasang penangkap
  // keydown apa pun; penutupan hanya lewat tombol X dan klik latar.
  useEffect(() => {
    if (!isOpen) return;
    const penanda = penandaRef.current;
    penanda.masuk();
    __acquireBodyLock();
    return () => {
      __releaseBodyLock();
      penanda.keluar();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const maxW = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
  }[maxWidth];

  // W-01 (Polesan #9, = B-1618 H-01): render lewat portal ke
  // document.body (preseden Select.tsx), sama seperti Drawer — modal
  // yang dibuka dari dalam panel ber-overflow-hidden/transform tidak
  // lagi mewarisi containing block leluhur; root `fixed inset-0`
  // selalu merujuk viewport.
  return createPortal(
    // escapeDeactivates: false — sejak B-1522 Escape tidak menutup
    // apa pun di aplikasi ini; tanpa opsi ini FocusTrap menonaktifkan
    // dirinya sendiri pada tekanan Escape pertama dan mengendurkan
    // kurungan fokus selagi modal masih terbuka.
    <FocusTrap active={isOpen} focusTrapOptions={{ escapeDeactivates: false }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : ariaDescribedBy}
        onClick={onClose}
        className={`fixed inset-0 z-50 flex justify-center bg-black/60 animate-opacity-in cursor-pointer ${sheetOnMobile ? 'items-end p-3 sm:items-center sm:p-4' : 'items-center p-4'}`}
      >
        <div
          className={`w-full ${maxW} bg-bg-surface border border-border shadow-surface-elevated flex flex-col overflow-hidden cursor-default ${sheetOnMobile ? 'rounded-[20px] max-h-[85dvh] sm:max-h-[90dvh] animate-sheet-up sm:animate-fade-in' : 'rounded-[20px] max-h-[90dvh] animate-zoom-in'}`}
          onClick={(e) => e.stopPropagation()}
        >
          {sheetOnMobile && (
            <div className="sm:hidden flex justify-center pt-2.5 shrink-0" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-bg-surface-3" />
            </div>
          )}
          {/* Header — latar PADAT bg-bg-surface-1 (B-823): modifier /50
              lama adalah satu-satunya latar header tembus di kedua
              primitif overlay (header Drawer padat), melanggar disiplin
              permukaan padat B-806 — header harus menutup penuh sebagai
              penutup area gulir di bawahnya. Judul membawa truncate
              (sama seperti Drawer) agar judul panjang tidak mendesak
              tombol tutup di lebar kecil. Padding kepala/isi/kaki
              mengikuti Standar Tata Letak baris 7 (B-1636, putusan
              pemilik 22 Nov 2026): 16px di ponsel, 24px di desktop —
              angka yang persis sama dengan Drawer, mengikuti rentang
              referensi Material 3 (dialog 24dp) dan Carbon (16px).
              Riwayat: B-1634 sempat menyetel 12/20 mengikuti standar
              panel saat itu; standar tata letak membedakannya —
              panel halaman tetap 12px di ponsel (baris 3), dialog
              16/24 (baris 7). */}
          <div className="flex items-center justify-between px-4 py-4 sm:px-6 sm:py-4 border-b border-border bg-bg-surface-1 shrink-0">
            <div className="min-w-0 pr-3">
              <h2 id={titleId} className="text-sm font-semibold text-text-primary tracking-tight truncate">
                {title}
              </h2>
              {subtitle && (
                <p id={subtitleId} className="text-xs text-text-muted mt-0.5 leading-relaxed">
                  {subtitle}
                </p>
              )}
            </div>
            {/* B-1522 (keputusan Arpay 18 Nov 2026): tooltip tombol
                tutup DIBUANG (dulu "Tutup (Esc)", dapat diganti lewat
                prop closeTooltip B-818 — prop itu ikut dibuang karena
                satu-satunya pemakainya adalah tooltip ini) — janji
                "(Esc)" sudah tidak berlaku karena fitur Escape
                dihilangkan dari seluruh aplikasi (satu-satunya pengecualian: Select menutup
                dropdown/sheet-nya sendiri, B-1775). Tombol X berdiri
                sendiri; aria-label dipertahankan. */}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('umum.tutupModal')}
              className="text-text-muted hover:text-white p-2 min-h-[44px] min-w-[44px] rounded-inner hover:bg-bg-surface-2/80 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 scrollbar-thin">{children}</div>

          {/* Sticky Footer — wadah flex berjarak (V-FF-40): footer yang
              berupa fragment telanjang (beberapa tombol bersaudara) dulu
              menempel tanpa jarak karena wadah ini div blok polos.
              Padding bawah layar kecil menghormati safe-area-inset-bottom
              (B-816, pola B-808 pada Drawer): sebagai lembar bawah di
              ponsel, footer menempel ke zona gestur tanpa inset ini.
              Bentuk max() menyelaraskan dengan perbaikan B-824 pada
              Drawer: penjumlahan calc() menumpuk padding baku di atas
              inset menjadi ruang mati ganda; inset kini hanya menang
              bila lebih besar dari padding baku. */}
          {footer && (
            <div className="px-4 py-4 sm:px-6 sm:py-4 max-sm:[padding-bottom:max(1rem,env(safe-area-inset-bottom,0px))] border-t border-border bg-bg-surface-1 flex-shrink-0 sticky bottom-0 z-10 flex items-center gap-3 flex-wrap">
              {footer}
            </div>
          )}
        </div>
      </div>
    </FocusTrap>,
    document.body,
  );
};
