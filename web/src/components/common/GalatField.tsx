import React from 'react';

// Pola field-error bersama (B-812) — SATU bentuk asosiasi galat-ke-field
// untuk seluruh konsol, mencontoh dua preseden sehat yang sudah ada:
// Select (prop error → aria-invalid + aria-describedby ke elemen pesan
// ber-id `${id}-error`) dan halaman Login (galat per field ber-id yang
// dirujuk aria-describedby input-nya).
//
// Kontrak pola:
// - Field yang galat membawa aria-invalid={true} dan
//   aria-describedby={<id pesan ini>} selama galatnya tampil.
// - Pesan galat dirender komponen ini: elemen <p> ber-id stabil dengan
//   role="alert", dirujuk persis oleh aria-describedby field-nya —
//   pembaca layar mengumumkan pesan ini saat field difokuskan, menutup
//   celah lama "galat terdengar (toast/alert) tetapi tak terhubung ke
//   field mana pun" yang membuat separuh definisi B-812 tak terkerjakan.
//
// className dapat ditimpa pemanggil agar rupa pesan tiap formulir tidak
// berubah; bawaan mengikuti ukuran teks galat inline yang lazim.
export interface GalatFieldProps {
  id: string;
  children: React.ReactNode;
  className?: string;
}

export const GalatField: React.FC<GalatFieldProps> = ({
  id,
  children,
  className = 'text-[11px] text-status-error',
}) => (
  <p id={id} role="alert" className={className}>
    {children}
  </p>
);
