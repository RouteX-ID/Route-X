import React, { useState, useRef, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import FocusTrap from 'focus-trap-react';
import { ChevronDown, Check, Search, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { kamusId } from '../../lib/bahasa/kamus-id';

declare global {
  interface Window {
    __routexBodyLockCount?: number;
    __routexBodyLockPrevOverflow?: string;
  }
}

// Kunci body bersama lintas Modal/Drawer/Sidebar (B-929/B-934) agar
// lapisan bertumpuk tidak saling melepas kunci — sheet Select ikut
// penghitung yang sama, bukan simpan/pulihkan overflow privat.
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

// B-1517 O-1: indeks opsi AKTIF (bukan disabled) adalah satu-satunya
// indeks yang sah menjadi sorotan — pola ARIA listbox mewajibkan
// navigasi keyboard MELEWATI opsi disabled, dan aria-activedescendant
// tidak boleh menunjuk opsi yang tidak bisa dipilih maupun yang
// tidak ada. Tiga pembantu di bawah adalah satu-satunya jalur
// penentuan sorotan (buka, panah, saring, hapus kata kunci, hover).
function indeksAktif(daftar: SelectOption[]): number[] {
  const hasil: number[] = [];
  daftar.forEach((opt, i) => {
    if (!opt.disabled) hasil.push(i);
  });
  return hasil;
}

function sorotanPertamaAktif(daftar: SelectOption[]): number {
  const aktif = indeksAktif(daftar);
  return aktif.length > 0 ? aktif[0] : -1;
}

// Sorotan awal saat daftar dibuka: opsi terpilih bila aktif, selain
// itu opsi aktif pertama; -1 (tanpa sorotan) bila tak ada yang aktif.
function sorotanAwal(daftar: SelectOption[], nilaiTerpilih: string): number {
  const idx = daftar.findIndex((opt) => opt.value === nilaiTerpilih);
  if (idx >= 0 && !daftar[idx].disabled) return idx;
  return sorotanPertamaAktif(daftar);
}

// Langkah panah berikutnya dari posisi `dari`, melompati disabled
// dan memutar di ujung daftar AKTIF; -1 bila tak ada opsi aktif.
function sorotanBerikutnya(daftar: SelectOption[], dari: number, arah: 1 | -1): number {
  const aktif = indeksAktif(daftar);
  if (aktif.length === 0) return -1;
  if (arah === 1) {
    const berikut = aktif.find((i) => i > dari);
    return berikut !== undefined ? berikut : aktif[0];
  }
  const sebelum = [...aktif].reverse().find((i) => i < dari);
  return sebelum !== undefined ? sebelum : aktif[aktif.length - 1];
}

// B-1714 (ronde 1 Neon): nilai bawaan placeholder — judul terlihat
// sheet TIDAK boleh menampilkan string mentah ini bila pemanggil
// hanya memberi aria-label; ariaLabel dipakai sebagai cadangan judul.
const PLACEHOLDER_BAWAAN = kamusId['umum.pilihOpsiPlaceholder'];

interface SelectOption {
  value: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  searchable?: boolean;
  className?: string;
  id?: string;
  variant?: 'form' | 'compact';
  // B-1772: kelas tambahan untuk pemicu (mis. menaikkan lantai
  // tinggi hanya pada pemakaian tertentu) — digabung sesudah kelas
  // varian sehingga twMerge memenangkan kelas ini bila bertabrakan.
  triggerClassName?: string;
  'aria-label'?: string;
  // B-840: rujukan eksternal (mis. blok galat bersama ComboBuilder) —
  // digabung dengan rujukan galat prop `error` milik Select sendiri.
  'aria-describedby'?: string;
}

export const Select: React.FC<SelectProps> = ({
  options,
  value,
  onChange,
  placeholder,
  label,
  disabled = false,
  error,
  required = false,
  searchable,
  className = '',
  id,
  variant = 'form',
  triggerClassName = '',
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedByEksternal,
}) => {
  const { t } = useBahasa();
  // Placeholder bawaan mengikuti bahasa aktif; placeholder eksplisit
  // pemanggil (termasuk literal lama PLACEHOLDER_BAWAAN) dihormati,
  // tetapi tidak dipakai sebagai judul sheet (B-1714).
  const placeholderTampil = placeholder ?? t('umum.pilihOpsiPlaceholder');
  const placeholderEksplisit =
    placeholder !== undefined && placeholder !== PLACEHOLDER_BAWAAN
      ? placeholder
      : undefined;
  const generatedId = useId();
  const selectId = id || generatedId;
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < 640;
    }
    return false;
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, []);

  const isSearchable = searchable ?? options.length > 5;
  const selectedOption = options.find((opt) => opt.value === value);
  // Nilai yatim (audit3 V-FF-16): value tersimpan yang tidak ada di options
  // (mis. strategi/model yang sudah dihapus dari katalog). Dulu trigger
  // menampilkan placeholder seolah kolom kosong, padahal nilai itu tetap
  // ikut terkirim saat form disimpan — operator bisa menimpa data tanpa
  // sadar. Kini nilai mentahnya ditampilkan dengan gaya peringatan.
  const nilaiYatim = value !== '' && !selectedOption;

  // B-999: peringatan nilai yatim ikut dirujuk aria-describedby pemicu
  // (hanya saat tampil — tanpa galat dan nilai memang yatim), mengikuti
  // pola id galat; pengguna AT mendengar peringatan saat fokus ke
  // pemicu, bukan hanya saat membacanya sebagai teks halaman.
  const ariaDescribedBy = [
    error ? `${selectId}-error` : undefined,
    !error && nilaiYatim ? `${selectId}-peringatan-yatim` : undefined,
    ariaDescribedByEksternal,
  ]
    .filter(Boolean)
    .join(' ') || undefined;

  // B-1517 O-1: penyaring diekstrak agar handler perubahan kata
  // kunci dapat menghitung daftar hasil BARU (dan sorotan sahnya)
  // sebelum state searchQuery berubah.
  const saringOpsi = (query: string): SelectOption[] =>
    options.filter((opt) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        opt.label.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q)) ||
        opt.value.toLowerCase().includes(q)
      );
    });

  const filteredOptions = saringOpsi(searchQuery);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 640);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // B-934: kunci gulir sheet mobile lewat penghitung bersama
  // (acquire saat terbuka, release pada cleanup tutup/unmount) —
  // komposisi non-LIFO dengan Drawer/Modal tidak lagi saling
  // melepas kunci, dan tidak ada restore privat yang dapat
  // meninggalkan kunci permanen.
  useEffect(() => {
    if (isOpen && isMobile) {
      __acquireBodyLock();
      return () => {
        __releaseBodyLock();
      };
    }
  }, [isOpen, isMobile]);

  useEffect(() => {
    if (!isOpen || isMobile) return;

    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isOpen, isMobile]);

  useEffect(() => {
    if (isOpen && isSearchable && searchInputRef.current) {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        searchInputRef.current?.focus();
      }, 50);
    } else if (!isOpen && focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (isOpen) {
      // B-1517 O-1: sorotan awal tidak boleh mendarat di opsi
      // disabled maupun indeks 0 hantu saat daftar kosong.
      setHighlightedIndex(sorotanAwal(filteredOptions, value));
    }
  }, [isOpen, isSearchable]);

  // B-1225: pergantian REZIM selagi terbuka, arah ponsel -> desktop.
  // Sheet mobile yang terbuka memegang fokus di dalam subpohon
  // portalnya (input pencarian / tombol tutup lewat FocusTrap); saat
  // lebar melintasi gerbang 640px ke desktop, subpohon itu ter-unmount
  // dan fokus jatuh ke document.body, padahal Select masih terbuka —
  // efek fokus masuk di atas tidak berjalan lagi (deps-nya tidak
  // memuat rezim) dan pengembalian fokus B-864 di bawah hanya berjalan
  // pada transisi tutup. Di sini transisi rezim dideteksi lewat
  // penanda rezim sebelumnya: hanya arah ponsel -> desktop SELAGI
  // TERBUKA yang ditangani, dengan memindahkan fokus ke permukaan
  // pengganti — input pencarian dropdown bila searchable (meniru
  // timer efek fokus masuk yang ada), selain itu tombol pemicu.
  // Penjagaan yang sama seperti B-864: fokus hanya dipindahkan bila
  // memang hilang (body) atau masih berada di dalam kontainer ini,
  // agar fokus yang sengaja dipindah pengguna tidak dicuri. Arah
  // desktop -> ponsel TIDAK disentuh: FocusTrap sheet yang baru
  // terpasang sudah menarik fokus masuk dengan sendirinya.
  const rezimMobileSebelumnyaRef = useRef(isMobile);
  useEffect(() => {
    const sebelumnyaMobile = rezimMobileSebelumnyaRef.current;
    rezimMobileSebelumnyaRef.current = isMobile;
    if (!isOpen || !sebelumnyaMobile || isMobile) return;
    const aktif = document.activeElement;
    if (aktif !== document.body && aktif && !containerRef.current?.contains(aktif)) return;
    if (isSearchable) {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        if (searchInputRef.current) {
          searchInputRef.current.focus();
        } else {
          triggerRef.current?.focus();
        }
      }, 50);
    } else {
      triggerRef.current?.focus();
    }
  }, [isOpen, isMobile, isSearchable]);

  // B-864: pengembalian fokus pada dropdown DESKTOP. Dropdown desktop
  // tidak memakai FocusTrap, dan pada varian searchable fokus sengaja
  // dipindahkan masuk ke input pencarian (effect di atas) — tetapi
  // tidak pernah dikembalikan: saat dropdown ditutup subpohon berisi
  // input ter-unmount dan fokus jatuh ke document.body, sehingga
  // pengguna keyboard kehilangan posisinya dan Tab berikutnya mulai
  // dari awal dokumen. Di sini fokus dikembalikan ke tombol pemicu
  // setiap kali dropdown desktop ditutup, HANYA bila fokus memang
  // hilang (body) atau masih berada di dalam kontainer ini — fokus
  // yang sudah sengaja dipindahkan pengguna ke elemen lain tidak
  // boleh dicuri. Bottom sheet mobile TIDAK disentuh: ia memakai
  // FocusTrap yang mengembalikan fokus lewat returnFocusOnDeactivate
  // bawaan pustaka.
  const pernahTerbukaRef = useRef(false);
  useEffect(() => {
    if (isOpen) {
      pernahTerbukaRef.current = true;
      return;
    }
    if (!pernahTerbukaRef.current) return;
    pernahTerbukaRef.current = false;
    if (isMobile) return;
    const aktif = document.activeElement;
    if (aktif === document.body || (aktif && containerRef.current?.contains(aktif))) {
      triggerRef.current?.focus();
    }
  }, [isOpen, isMobile]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    // B-1522 (keputusan Arpay 18 Nov 2026) menghilangkan fitur Escape
    // dari seluruh aplikasi. B-1775 (keputusan Arpay 10 Des 2026,
    // rekomendasi Sonnet issue #87 titik 3) memberi SATU pengecualian
    // sempit: Escape menutup dropdown/sheet Select yang sedang
    // terbuka saja (cabang Escape di bawah) — tanpa mengubah nilai
    // terpilih, dan panel/drawer/modal di sekelilingnya tetap tidak
    // menutup lewat Escape. Escape saat dropdown tertutup tidak
    // melakukan apa pun (cabang !isOpen di atas tidak mengenalnya).
    switch (e.key) {
      case 'Escape':
        // Komposisi IME (mis. CJK): Escape membatalkan komposisi,
        // bukan menutup Select — jangan rebut tombolnya.
        if (e.nativeEvent.isComposing) return;
        // stopPropagation: event tidak boleh naik ke penangan induk
        // mana pun — yang menutup hanya Select ini. Fokus kembali ke
        // pemicu lewat mekanisme tutup yang sudah ada (efek B-864 di
        // desktop; returnFocusOnDeactivate FocusTrap di sheet).
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        setSearchQuery('');
        break;
      case 'ArrowDown':
        e.preventDefault();
        // B-1517 O-1: panah melompati opsi disabled (pola ARIA listbox).
        setHighlightedIndex((prev) => sorotanBerikutnya(filteredOptions, prev, 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex((prev) => sorotanBerikutnya(filteredOptions, prev, -1));
        break;
      case 'Enter':
        e.preventDefault();
        if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
          const target = filteredOptions[highlightedIndex];
          if (!target.disabled) {
            onChange(target.value);
            setIsOpen(false);
            setSearchQuery('');
          }
        }
        break;
      default:
        break;
    }
  };

  const handleSelect = (val: string, isOptDisabled?: boolean) => {
    if (isOptDisabled) return;
    onChange(val);
    setIsOpen(false);
    setSearchQuery('');
  };

  const widthClass = className.includes('w-') ? '' : 'w-full';

  return (
    <div className={cn('relative text-left', widthClass, className)} ref={containerRef} onKeyDown={handleKeyDown}>
      {label && (
        <label htmlFor={selectId} className={cn('block font-medium uppercase tracking-wider text-text-muted mb-1', 'text-[11px]')}>
          {label} {required && <span className="text-status-error">*</span>}
        </label>
      )}

      {/* Trigger Button - In-App Styled */}
      <button
        ref={triggerRef}
        id={selectId}
        type="button"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setIsOpen((prev) => !prev);
            setSearchQuery('');
          }
        }}
        aria-haspopup="listbox"
        aria-controls={isOpen ? (isMobile ? `${selectId}-mobile-listbox` : `${selectId}-listbox`) : undefined}
        aria-expanded={isOpen}
        aria-invalid={!!error}
        aria-describedby={ariaDescribedBy}
        aria-required={required}
        className={cn(
          'w-full flex items-center justify-between gap-2 bg-bg-surface-1/90 border transition-all duration-150 text-left focus:outline-none focus:ring-2 focus:ring-accent',
          variant === 'compact'
            ? 'px-2.5 py-1 text-[11px] rounded-nav min-h-[32px]'
            : 'px-3 py-2 text-xs rounded-nav min-h-[44px] sm:min-h-[38px]',
          triggerClassName,
          error
            ? 'border-status-error text-status-error focus:ring-status-error'
            : isOpen
            ? 'border-accent ring-2 ring-accent/30 text-text-primary shadow-sm'
            : 'border-border text-text-primary hover:border-border-hover',
          disabled ? 'opacity-50 cursor-not-allowed bg-bg-surface' : 'cursor-pointer'
        )}
      >
        <div className="flex items-center gap-2 truncate min-w-0 flex-1">
          {selectedOption?.icon && <span className="flex-shrink-0">{selectedOption.icon}</span>}
          {/* B-997: nilai yatim terpotong di pemicu tanpa jalur baca
              penuh — nilai penuhnya tidak tampil di mana pun, jadi span
              ini membawa title dengan nilai penuhnya. B-1206: label opsi
              terpilih yang panjang juga membawa title == label penuh. */}
          <span className={cn('truncate', selectedOption ? 'text-text-primary font-medium' : nilaiYatim ? 'text-amber-300 font-medium' : 'text-text-muted font-normal')} title={selectedOption ? selectedOption.label : nilaiYatim ? value : undefined}>
            {selectedOption ? selectedOption.label : nilaiYatim ? value : placeholderTampil}
          </span>
        </div>

        <ChevronDown
          aria-hidden="true"
          className={cn(
            variant === 'compact' ? 'w-3.5 h-3.5' : 'w-4 h-4',
            'text-text-muted transition-transform duration-200 flex-shrink-0',
            isOpen ? 'rotate-180 text-accent-text' : ''
          )}
        />
      </button>

      {error && <span id={`${selectId}-error`} role="alert" className="text-[11px] text-status-error mt-1 block">{error}</span>}
      {!error && nilaiYatim && (
        <span id={`${selectId}-peringatan-yatim`} className="text-[11px] text-amber-300/90 mt-1 block">
          {t('umum.nilaiYatimPeringatan')}
        </span>
      )}

      {/* Floating Custom Dropdown List untuk Desktop (>= 640px) */}
      {isOpen && !isMobile && (
        <div
          className="absolute z-50 left-0 right-0 mt-1.5 bg-bg-surface border border-border rounded-xl shadow-surface-elevated overflow-hidden animate-zoom-in flex flex-col max-h-64"
          style={{ minWidth: '100%' }}
        >
          {/* Kolom Pencarian Cepat Inline — latar PADAT bg-bg-surface-2
              (B-823): modifier /40 lama adalah permukaan tembus di atas
              daftar opsi yang tergulir, pola yang sama dengan header
              Modal /50 yang diperbaiki pada ronde yang sama. */}
          {isSearchable && (
            <div className="p-2 border-b border-border-subtle bg-bg-surface-2 sticky top-0 z-10 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-text-muted flex-shrink-0" aria-hidden="true" />
              <input
                // B-1016: peran combobox LENGKAP pada input yang
                // memegang fokus & ketikan — role + expanded +
                // controls + autocomplete + activedescendant pada
                // SATU elemen, mengikuti kanon CommandPalette
                // (B-973). Sebelumnya activedescendant (B-1000)
                // menggantung pada input teks polos dan semantik
                // combobox terbelah ke tombol pemicu, sehingga AT
                // mengumumkan kotak teks biasa. Pemicu tetap tombol
                // disclosure ber-haspopup="listbox" (bukan combobox
                // kedua): ia satu-satunya kontrol pada varian
                // non-searchable dan saat dropdown tertutup.
                role="combobox"
                aria-expanded={isOpen}
                aria-controls={`${selectId}-listbox`}
                aria-autocomplete="list"
                aria-activedescendant={isOpen && highlightedIndex >= 0 && highlightedIndex < filteredOptions.length ? `${selectId}-opt-${highlightedIndex}` : undefined}
                ref={searchInputRef}
                type="text"
                aria-label={t('umum.cariOpsi')}
                value={searchQuery}
                onChange={(e) => {
                  const queryBaru = e.target.value;
                  setSearchQuery(queryBaru);
                  // B-1517 O-1: sorotan hasil saring = opsi aktif
                  // pertama dari daftar BARU; -1 (activedescendant
                  // absen) saat hasil kosong/semua disabled.
                  setHighlightedIndex(sorotanPertamaAktif(saringOpsi(queryBaru)));
                }}
                placeholder={t('umum.ketikUntukMemfilter')}
                className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted focus:outline-none font-sans"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setHighlightedIndex(sorotanPertamaAktif(saringOpsi('')));
                  }}
                  aria-label={t('umum.hapusKataKunciPencarian')}
                  className="p-1 min-w-[44px] min-h-[44px] sm:min-w-[28px] sm:min-h-[28px] inline-flex items-center justify-center text-text-muted hover:text-white rounded cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Opsi Listbox Desktop */}
          <div
            id={`${selectId}-listbox`}
            ref={listRef}
            role="listbox"
            tabIndex={-1}
            className="overflow-y-auto p-1 divide-y divide-border-subtle space-y-0.5 scrollbar-thin"
          >
            {nilaiYatim && !searchQuery.trim() && (
              <div
                role="option"
                aria-selected={true}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs bg-amber-500/10 text-amber-300 border border-amber-500/25"
              >
                <span className="truncate font-mono" title={value}>{value}</span>
                <span className="text-[11px] shrink-0">{t('umum.nilaiYatimDesktop')}</span>
              </div>
            )}
            {filteredOptions.length === 0 ? (
              // B-1008: keadaan nol-hasil pencarian opsi adalah
              // live region sopan (role="status" +
              // aria-live="polite") — semantik listbox di sekitarnya
              // sudah benar, yang diumumkan hanya keadaan kosongnya.
              <div role="status" aria-live="polite" className="py-4 px-3 text-center text-xs text-text-muted">
                {t('umum.opsiTidakCocok', { kueri: searchQuery })}
              </div>
            ) : (
              filteredOptions.map((opt, index) => {
                const isSelected = opt.value === value;
                const isHighlighted = index === highlightedIndex;

                return (
                  <div
                    key={opt.value || `empty-${index}`}
                    id={`${selectId}-opt-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(opt.value, opt.disabled)}
                    onMouseEnter={() => {
                      // B-1517 O-1: hover pun tidak menyorot opsi disabled.
                      if (!opt.disabled) setHighlightedIndex(index);
                    }}
                    className={cn(
                      'flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs cursor-pointer transition-colors duration-100',
                      opt.disabled
                        ? 'opacity-40 cursor-not-allowed text-text-muted'
                        : isSelected
                        ? 'bg-accent/15 text-accent-text font-semibold border-l-2 border-accent'
                        : isHighlighted
                        ? 'bg-bg-surface-2 text-text-primary'
                        : 'text-text-secondary hover:text-white hover:bg-bg-surface-2/60'
                    )}
                  >
                    <div className="flex items-center gap-2 truncate min-w-0 flex-1">
                      {opt.icon && <span className="flex-shrink-0">{opt.icon}</span>}
                      <div className="truncate">
                        {/* B-1206: label opsi membawa title == label penuh
                          (pola B-890) agar label panjang terbaca penuh. */}
                      <div className="truncate font-sans" title={opt.label}>{opt.label}</div>
                        {opt.description && (
                          // B-890: visual tetap truncate, tetapi teks
                          // penuh dapat dibaca lewat title.
                          <div className="text-[11px] text-text-muted font-mono truncate mt-0.5" title={opt.description}>
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </div>

                    {isSelected && <Check className="w-3.5 h-3.5 text-accent-text flex-shrink-0" aria-hidden="true" />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Custom Bottom Sheet untuk Mobile (< 640px) via React Portal */}
      {isOpen && isMobile && typeof document !== 'undefined' && createPortal(
        // escapeDeactivates: false (B-1522, dipertahankan B-1775):
        // penutupan sheet lewat Escape dimiliki handler kontainer
        // (cabang Escape B-1775, event naik lewat pohon React dari
        // portal ini) — FocusTrap tidak boleh menonaktifkan dirinya
        // sendiri pada Escape, agar kurungan fokus dan pengembalian
        // fokus ke pemicu berjalan lewat satu jalur tutup yang sama
        // dengan tombol X/backdrop.
        <FocusTrap active={isOpen && isMobile} focusTrapOptions={{ clickOutsideDeactivates: true, escapeDeactivates: false }}>
          <div className="fixed inset-0 z-50 flex items-end justify-center select-none" role="dialog" aria-modal="true" aria-label={ariaLabel || label || placeholderEksplisit || t('umum.pilihOpsi')}>
            {/* Dark blur backdrop */}
            <div
              className="fixed inset-0 bg-black/60 transition-opacity"
              onClick={() => {
                setIsOpen(false);
                setSearchQuery('');
              }}
              aria-hidden="true"
            />

            {/* Bottom Sheet Container */}
            <div className="relative w-full max-h-[85dvh] bg-bg-surface border-t border-border rounded-t-[20px] z-50 flex flex-col animate-sheet-up pb-[max(1rem,env(safe-area-inset-bottom,0px))] shadow-surface-elevated">
              {/* Drag Handle */}
              <div className="w-8 h-1 bg-white/[0.2] rounded-full mx-auto my-3 shrink-0" aria-hidden="true" />

              {/* Header dengan judul & tombol tutup */}
              <div className="flex items-center justify-between px-4 pb-3 border-b border-border-subtle">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-text-primary truncate">
                    {label || placeholderEksplisit || ariaLabel || t('umum.pilihOpsiJudul')}
                  </span>
                  {required && <span className="text-status-error text-xs">*</span>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setSearchQuery('');
                  }}
                  className="p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer"
                  aria-label={t('umum.tutup')}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Kolom Pencarian Cepat Mobile jika isSearchable —
                  latar padat bg-bg-surface-2 (B-823, sama seperti
                  bilah pencarian desktop di atas). */}
              {isSearchable && (
                <div className="p-3 border-b border-border-subtle bg-bg-surface-2 flex items-center gap-2">
                  <Search className="w-4 h-4 text-text-muted flex-shrink-0" aria-hidden="true" />
                  <input
                    // B-1000: lacak turunan aktif seperti input desktop
                    // (:340) — opsi mobile sudah ber-id
                    // `${selectId}-mobile-opt-${index}` dan navigasi
                    // keyboardnya identik.
                    // B-1016: peran combobox lengkap yang sama seperti
                    // desktop, mengarah ke listbox mobile.
                    role="combobox"
                    aria-expanded={isOpen}
                    aria-controls={`${selectId}-mobile-listbox`}
                    aria-autocomplete="list"
                    aria-activedescendant={isOpen && highlightedIndex >= 0 && highlightedIndex < filteredOptions.length ? `${selectId}-mobile-opt-${highlightedIndex}` : undefined}
                    ref={searchInputRef}
                    type="text"
                    aria-label={t('umum.cariOpsi')}
                    value={searchQuery}
                    onChange={(e) => {
                      const queryBaru = e.target.value;
                      setSearchQuery(queryBaru);
                      // B-1517 O-1: sama seperti input desktop.
                      setHighlightedIndex(sorotanPertamaAktif(saringOpsi(queryBaru)));
                    }}
                    placeholder={t('umum.ketikUntukMemfilter')}
                    className="input-ringkas min-h-[44px] sm:min-h-[34px] w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted focus:outline-none font-sans"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setHighlightedIndex(sorotanPertamaAktif(saringOpsi('')));
                      }}
                      aria-label={t('umum.hapusKataKunciPencarian')}
                      className="p-2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-text-muted hover:text-white rounded cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {/* Daftar Opsi Mobile */}
              <div
                id={`${selectId}-mobile-listbox`}
                ref={listRef}
                role="listbox"
                tabIndex={-1}
                className="overflow-y-auto px-2 py-2 space-y-1 divide-y divide-border-subtle max-h-[60dvh] scrollbar-thin"
              >
                {nilaiYatim && !searchQuery.trim() && (
                  <div
                    role="option"
                    aria-selected={true}
                    className="flex items-center justify-between gap-3 px-3 py-3 rounded-xl text-xs bg-amber-500/10 text-amber-300 border border-amber-500/25 min-h-[44px]"
                  >
                    <span className="truncate font-mono" title={value}>{value}</span>
                    <span className="text-[11px] shrink-0">{t('umum.nilaiYatimMobile')}</span>
                  </div>
                )}
                {filteredOptions.length === 0 ? (
                  // B-1008: varian mobile — keadaan nol-hasil yang
                  // sama, live region sopan yang sama.
                  <div role="status" aria-live="polite" className="py-8 px-4 text-center text-xs text-text-muted">
                    {t('umum.opsiTidakCocok', { kueri: searchQuery })}
                  </div>
                ) : (
                  filteredOptions.map((opt, index) => {
                    const isSelected = opt.value === value;

                    return (
                      <div
                        key={opt.value || `mobile-empty-${index}`}
                        id={`${selectId}-mobile-opt-${index}`}
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelect(opt.value, opt.disabled)}
                        className={cn(
                          'flex items-center justify-between gap-3 px-3 py-3 rounded-xl text-xs cursor-pointer transition-colors duration-100 min-h-[44px]',
                          opt.disabled
                            ? 'opacity-40 cursor-not-allowed text-text-muted'
                            : isSelected
                            ? 'bg-accent/15 text-text-primary font-medium'
                            : 'text-text-secondary hover:text-white hover:bg-bg-surface-2'
                        )}
                      >
                        <div className="flex items-center gap-3 truncate min-w-0 flex-1">
                          {opt.icon && <span className="flex-shrink-0">{opt.icon}</span>}
                          {/* B-875: kolom teks sheet TIDAK truncate —
                              deskripsi opsi membungkus (whitespace-normal)
                              agar terbaca penuh di ponsel; label tetap
                              satu baris truncate. Dropdown desktop tidak
                              berubah (deskripsinya tetap truncate). */}
                          <div className="min-w-0">
                            {/* B-1206: label opsi membawa title == label
                                penuh (pola B-890) agar label panjang
                                terbaca penuh. */}
                            <div className={cn('truncate font-sans', isSelected ? 'text-text-primary font-semibold' : 'text-text-primary')} title={opt.label}>
                              {opt.label}
                            </div>
                            {opt.description && (
                              <div className="text-[11px] text-text-muted font-mono whitespace-normal break-words mt-0.5">
                                {opt.description}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Route-X Radio Indicator */}
                        <div
                          className={cn(
                            'w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors',
                            isSelected
                              ? 'border-accent bg-accent/20'
                              : 'border-border-hover bg-bg-surface'
                          )}
                          aria-hidden="true"
                        >
                          {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-accent" />}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </FocusTrap>,
        document.body
      )}
    </div>
  );
};
