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

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  lebar?: 'standar' | 'lebar';
  ariaDescribedBy?: string;
  // S-06: bila true, fokus awal saat drawer dibuka diletakkan pada
  // tombol X — elemen interaktif visual teratas — agar siklus Tab
  // berjalan persis mengikuti urutan visual (X → isi body dari atas
  // → footer). Bawaan false: perilaku fokus awal bawaan focus-trap
  // seperti sebelumnya.
  fokusAwalPadaTutup?: boolean;
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  headerExtra,
  children,
  footer,
  lebar = 'standar',
  ariaDescribedBy,
  fokusAwalPadaTutup = false,
}) => {
  const { t } = useBahasa();
  // ID unik untuk heading agar aria-labelledby selalu menunjuk target yang benar.
  const generatedTitleId = useId();
  const titleId = `drawer-title-${generatedTitleId.replace(/:/g, '')}`;
  const subtitleId = `drawer-subtitle-${generatedTitleId.replace(/:/g, '')}`;

  // Penanda tumpukan overlay (V-FF-20): lapisan mendaftar selama
  // terbuka agar penjaga palet perintah di App (adaLapisanTerbuka)
  // tahu ada lapisan yang sedang terbuka.
  const penandaRef = useRef(buatPenandaOverlay());
  const tombolTutupRef = useRef<HTMLButtonElement>(null);

  // Kunci body bersama lintas Modal/Drawer; restore nilai overflow asli.
  // B-1036: efek pendaftar HANYA bergantung pada [isOpen] — pola yang
  // sama dengan CommandPalette. Deps [isOpen, onClose] lama membuat
  // setiap render ulang dengan onClose beridentitas baru menjalankan
  // keluar→masuk (plus kunci body lepas-pasang sesaat). Pendaftaran
  // lapisan kini dikunci pada saat lapisan dibuka dan stabil
  // terhadap render ulang.
  // B-1522 (keputusan Arpay 18 Nov 2026): fitur Escape DIHILANGKAN
  // dari seluruh aplikasi (satu-satunya pengecualian: Select menutup dropdown/sheet-nya sendiri,
  // B-1775) — drawer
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

  const lebarKelas = lebar === 'lebar' ? 'w-[560px] max-w-[94vw]' : 'w-[372px] max-w-[92vw]';

  // W-01 (Polesan #9, = B-1618 H-01): render lewat portal ke
  // document.body (preseden Select.tsx). Drawer yang dirender DI DALAM
  // panel drawer lain (mis. PricingDrawer di dalam drawer provider)
  // diwarisi leluhur ber-overflow-hidden + transform tertahan animasi
  // masuk (fill forwards) yang menjadi containing block bagi root
  // `fixed inset-0` — root merujuk kotak panel, bukan viewport,
  // sehingga header kartu tingkat-2 terpotong pada panel pendek.
  // Portal memutus rantai leluhur itu untuk seluruh kelas overlay
  // bersarang; urutan terbit di body menjaga tingkat-2 di atas
  // tingkat-1 pada z-50 yang sama.
  return createPortal(
    // escapeDeactivates: false — sejak B-1522 Escape tidak menutup
    // apa pun di aplikasi ini; tanpa opsi ini FocusTrap menonaktifkan
    // dirinya sendiri pada tekanan Escape pertama dan mengendurkan
    // kurungan fokus selagi drawer masih terbuka.
    <FocusTrap
      active={isOpen}
      focusTrapOptions={{
        clickOutsideDeactivates: true,
        escapeDeactivates: false,
        ...(fokusAwalPadaTutup
          ? { initialFocus: () => tombolTutupRef.current ?? undefined }
          : {}),
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : ariaDescribedBy}
        className="fixed inset-0 z-50 overflow-hidden max-sm:flex max-sm:items-center max-sm:justify-center max-sm:p-4"
      >
        {/* Backdrop — di layar kecil mengikuti pola Modal bg-black/60
            (B-835): sejak drawer tampil sebagai kartu tengah di bawah
            sm, tidak ada lagi strip sisa di sisi panel, dan penggelapan
            70% + blur dari B-826 (yang dirancang untuk menutup strip
            panel samping) digantikan pola permukaan tengah yang menjadi
            acuan Arpay. Di sm+ perlakuan lama (55%, tanpa blur) tidak
            berubah. */}
        <div
          className="fixed inset-0 bg-black/60 sm:bg-black/55 transition-opacity animate-opacity-in"
          onClick={onClose}
        />

        {/* Drawer dua rezim (B-835, keputusan Arpay 11 Nov 2026):
            di sm+ panel samping sejati Calm Console — menempel kanan
            setinggi penuh, animasi slide-in dari kanan; di bawah sm
            panel tampil sebagai KARTU TENGAH mengikuti disiplin Modal
            (wadah dialog menjadi flex penengah ber-padding, panel
            relatif selebar wadah, sudut membulat 20px (B-1636:
            radius dialog seragam), bingkai
            penuh, tinggi leluasa dibatasi max-h-[85dvh] dengan gulir
            internal di area body, animasi zoom-in) — formulir provider
            yang berbentuk Modal dinilai Arpay "sangat bagus, presisi",
            sedangkan panel samping di ponsel adalah sumber cacat
            B-808/B-823/B-824/B-826. Drawer tingkat-2 (mis. PricingDrawer
            di dalam drawer provider) dirender belakangan di pohon DOM
            sehingga dengan z-50 yang sama ia menutupi drawer tingkat-1;
            lapisan bertumpuk terdaftar di tumpukan overlay bersama
            (buatPenandaOverlay). Latar panel WAJIB
            bg-bg-drawer (token 'bg-drawer' #1B1B1B mengikuti konvensi
            penamaan warna config: kunci 'bg-surface-1' → kelas
            bg-bg-surface-1); kelas bg-drawer polos adalah kelas mati
            yang tidak dibangkitkan Tailwind sehingga panel tampil
            transparan (B-806). Tinggi panel sm+ memakai 100dvh, BUKAN
            h-full (B-808): h-full mengacu pada containing block awal
            (viewport besar) sehingga di ponsel dengan chrome peramban
            dinamis geometri panel tidak mengikuti area yang benar-benar
            terlihat — lipatan gulir jatuh di tengah field dan footer
            menempel ke tepi bawah layar. 100dvh mengikuti viewport
            dinamis yang terlihat, pola yang sama dengan Modal
            (max-h-[90dvh]); di desktop nilainya identik dengan h-full. */}
        <div
          className={`fixed right-0 top-0 h-[100dvh] ${lebarKelas} bg-bg-drawer border-l border-border shadow-drawer flex flex-col min-h-0 animate-slide-in-right overflow-hidden max-sm:relative max-sm:w-full max-sm:h-auto max-sm:max-h-[85dvh] max-sm:rounded-[20px] max-sm:border max-sm:animate-zoom-in`}
          onClick={(e) => e.stopPropagation()}
        >
            {/* Drawer Header */}
            <div className="flex items-start justify-between px-4 py-4 sm:px-6 sm:py-4 border-b border-border bg-bg-surface-1 flex-shrink-0">
              <div className="space-y-1 flex-1 min-w-0 pr-3 sm:pr-4">
                <div className="flex items-center gap-3">
                  {/* B-1673: judul TIDAK lagi truncate — judul
                      panjang (mis. "Cakupan Model & Penyedia yang
                      Diizinkan") terpotong senyap tanpa elipsis di
                      ponsel; kini membungkus rapi dua baris. */}
                  <h2 id={titleId} className="text-sm sm:text-base font-semibold text-text-primary tracking-tight leading-snug">
                    {title}
                  </h2>
                </div>
                {subtitle && (
                  <p id={subtitleId} className="text-xs text-text-muted mt-0.5 leading-relaxed">
                    {subtitle}
                  </p>
                )}
                {headerExtra && <div className="pt-0.5">{headerExtra}</div>}
              </div>

              {/* B-1522 (keputusan Arpay 18 Nov 2026): tooltip tombol
                  tutup DIBUANG — gelembung "Tutup Panel (Esc)" menimpa
                  judul drawer dan janji "(Esc)" sudah tidak berlaku
                  karena fitur Escape dihilangkan dari seluruh
                  aplikasi (satu-satunya pengecualian: Select menutup dropdown/sheet-nya sendiri,
                  B-1775). Tombol X berdiri sendiri; aria-label
                  dipertahankan untuk teknologi bantu. */}
              <button
                ref={tombolTutupRef}
                type="button"
                onClick={onClose}
                aria-label={t('umum.tutupPanel')}
                className="text-text-muted hover:text-white p-2 rounded-xl hover:bg-bg-surface-2/80 border border-transparent hover:border-border transition-all flex-shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Drawer Body */}
            {/* B-1673: padding body diseragamkan p-4 (16px) di
                ponsel — pb-5 lama memberi 20px bawah, menyimpang
                dari Standar Tata Letak baris 7 (16px ponsel /
                24px desktop). */}
            <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain min-h-0 flex-1 space-y-4 sm:space-y-5 scrollbar-thin">
              {children}
            </div>

            {/* Drawer Footer (Sticky) — wadah flex berjarak (V-FF-40),
                sama seperti footer Modal. Di layar kecil padding bawah
                menghormati safe-area-inset-bottom (B-808): index.html
                memakai viewport-fit=cover sehingga panel menjulur sampai
                ke zona gestur ponsel, dan tanpa inset ini bar aksi
                menempel persis ke tepi bawah layar. Bentuknya max(),
                BUKAN penjumlahan calc() (B-824): calc lama menumpuk
                padding baku 1rem DI ATAS inset perangkat (±16-18px
                di POCO M7) menjadi ±32px ruang kosong di bawah tombol —
                terukur persis sebesar pita mati pada tangkapan layar
                peramban perangkat. Dengan max(), inset hanya menang
                bila lebih besar dari padding baku: perlindungan zona
                gestur utuh di perangkat yang membutuhkannya, tanpa
                ruang mati ganda. Di sm+ dan desktop kelas max-sm tidak
                berlaku sehingga padding tetap py-4 seperti semula.
                (B-1674: basis max() mengikuti padding baku header/
                footer 16px pada skala grid 4px — sebelumnya 0.875rem,
                pasangan padding lama 14px yang berada di luar grid.) */}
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
