// Kontrol segmen Calm Console (audit UI/UX Des 2026): SATU resep untuk
// semua pemilih rentang/metrik berbentuk pil (Dasbor, Observabilitas,
// Log Audit). Warna hanya untuk status & aksi — keadaan terpilih memakai
// permukaan netral (surface-3) + teks primer, bukan aksen penuh atau
// garis aksen. Fon sans seperti kontrol lain.
//
// Tinggi TIDAK dibakukan di sini: tiap pemanggil menyerahkan kelas
// lantai sentuhnya sebagai literal (mis. 'min-h-[44px] sm:min-h-[30px]')
// agar lantai yang sudah dikunci per halaman (B-1768, B-1859) tetap
// utuh dan pemindai Tailwind membacanya dari sumber pemanggil.
export const kelasTrekSegmen =
  'flex items-center gap-1 max-w-full bg-bg-surface-2/50 p-0.5 rounded-md border border-border/60 text-xs';

export function kelasSegmen(aktif: boolean, kelasTinggi: string): string {
  return `${kelasTinggi} px-2.5 py-1 inline-flex items-center justify-center rounded whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-accent cursor-pointer ${
    aktif ? 'bg-bg-surface-3 text-text-primary font-medium' : 'text-text-secondary hover:text-text-primary'
  }`;
}
