import React from 'react';
import { cn } from '../../utils/cn';

// Toggle — saklar common (W3-17). Diekstrak dari dua saklar rakitan
// yang nyaris identik di ProviderCard dan RuleCard. Bentuk mengikuti
// `.toggle` sampel Calm Console, diperbesar oleh Standar Tata Letak
// baris 12 kelas permukaan padat (B-1636, putusan pemilik opsi A):
// rel 46×28, knob 20 — lantai target sentuh kelas padat adalah 28px
// (ukuran sampel asli 38×22 berada di bawah lantai itu). Aktif =
// aksen (#0070E0) dengan knob putih — hijau pastel hanya untuk
// status sehat, bukan status nyala. Semantik memakai <button> asli
// (role="switch" + aria-checked) sehingga Enter/Spasi bekerja
// lewat perilaku tombol bawaan peramban.
export interface ToggleProps {
  checked: boolean;
  onToggle: () => void | Promise<void>;
  disabled?: boolean;
  ariaLabel: string;
  title?: string;
  className?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onToggle,
  disabled = false,
  ariaLabel,
  title,
  className = '',
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    title={title}
    disabled={disabled}
    onClick={() => void onToggle()}
    className={cn(
      'relative inline-flex h-[28px] w-[46px] shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-1 disabled:opacity-50',
      // Audit UI/UX Des 2026: area sentuh 44px di ponsel untuk SEMUA
      // sakelar (dulu hanya kartu Penyedia yang memasangnya sendiri) —
      // pseudo-elemen memanjang 8px atas-bawah, visual tetap 28px.
      "before:content-[''] before:absolute before:-inset-y-2 before:inset-x-0 sm:pointer-fine:before:hidden",
      // B-914: keadaan tak-tercentang beralas surface-3 — cincinnya
      // accent-text (5,18:1), bukan aksen-penuh (2,68:1).
      checked ? 'focus-visible:ring-accent' : 'focus-visible:ring-accent-text',
      disabled ? 'cursor-not-allowed' : 'cursor-pointer',
      checked ? 'bg-accent' : 'bg-bg-surface-3',
      className
    )}
  >
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute top-[4px] h-5 w-5 rounded-full shadow transition-all duration-200',
        checked ? 'left-[22px] bg-white' : 'left-[4px] bg-text-secondary'
      )}
    />
  </button>
);
