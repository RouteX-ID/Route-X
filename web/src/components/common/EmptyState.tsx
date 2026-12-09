import React from 'react';
import { Card } from './Card';

// EmptyState — pola keadaan kosong baku (Fase 3 P5).
//
// Menggantikan kartu kosong raksasa yang ditulis tangan per halaman
// (kasus pertama: Routing dengan padding p-10 dan warna ikon di luar
// token). Ukuran kini satu skala: padding badan mengikuti standar
// panel (p-3 sm:p-5: 12px ponsel / 20px desktop di semua sisi),
// ikon dalam kotak aksen token tema, judul text-sm, deskripsi text-xs,
// dan slot aksi opsional di bawahnya.
// B-1838 (triase VL PR #70-72, keputusan Agen A mengikat):
// penimpaan py-6 sm:py-6 dicabut — padding badan mengikuti bawaan
// Card p-3 sm:p-5 sepenuhnya (12px ponsel / 20px desktop di semua
// sisi), menggantikan klaim vertikal 24px ronde 2 PR #56 /
// Penyimpangan Sadar #4 (ditutup B-1774). Disposisi Neon ronde 1
// PR #84: bodyClassName hanya "text-center" agar tidak ada kelas
// horizontal redundan (px-3 sm:px-5) di samping bawaan Card.
export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  // B-820: halaman yang bermigrasi dari kartu kosong kustom membawa
  // data-testid lamanya (mis. budgets-empty-state) agar uji yang
  // menandainya tetap berlaku; diteruskan ke Card akar.
  'data-testid'?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
  'data-testid': dataTestId,
}) => (
  <Card
    data-testid={dataTestId}
    // Susulan review PR #15: padding TIDAK di akar Card (badan Card
    // sudah ber-padding → ganda 40/52px); cukup di bodyClassName.
    // Kelas permukaan akar dibuang — sudah bawaan Card (B-1648).
    bodyClassName="text-center"
    className={className}
  >
    <div className="w-11 h-11 rounded-xl bg-accent/10 border border-accent/20 text-accent-text flex items-center justify-center mx-auto mb-3">
      {icon}
    </div>
    <h3 className="text-sm font-semibold text-text-primary mb-1">{title}</h3>
    {description && (
      <p className="text-xs text-text-secondary max-w-md mx-auto leading-relaxed">
        {description}
      </p>
    )}
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </Card>
);
