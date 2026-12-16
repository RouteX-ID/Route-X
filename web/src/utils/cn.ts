import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// B-1904 R3: token label adalah ukuran fon (fontSize.label 11px),
// bukan warna — tanpa pendaftaran ini tailwind-merge mengira
// text-label segrup warna teks dan menelan kelas warna seperti
// text-rose-400 yang berdampingan dengannya di cn().
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['label'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
