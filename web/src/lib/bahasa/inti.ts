// Inti i18n Route-X (PR-I1): singleton bahasa aktif di luar React
// agar formatter dan modul non-React (api/client kelak) membaca
// bahasa yang sama dengan provider. Tepat dua bahasa, bawaan selalu
// Indonesia tanpa deteksi navigator (keputusan Arpay 14 Des 2026).
import { kamusId, type KunciBahasa } from './kamus-id';
import { kamusEn } from './kamus-en';

export type Bahasa = 'id' | 'en';

const KUNCI_SIMPAN_BAHASA = 'routex_bahasa';

const kamus: Record<Bahasa, Record<KunciBahasa, string>> = {
  id: kamusId,
  en: kamusEn,
};

function bacaTersimpan(): Bahasa {
  try {
    return localStorage.getItem(KUNCI_SIMPAN_BAHASA) === 'en' ? 'en' : 'id';
  } catch {
    return 'id';
  }
}

let aktif: Bahasa = bacaTersimpan();
const pendengar = new Set<() => void>();

function terapkanLang(): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = aktif;
  }
}
terapkanLang();

// Sinkron antar-tab terbuka: saklar di satu tab mengubah tab lain
// seketika lewat peristiwa storage (tab penulis tidak menerimanya).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KUNCI_SIMPAN_BAHASA) return;
    const baru: Bahasa = e.newValue === 'en' ? 'en' : 'id';
    if (baru === aktif) return;
    aktif = baru;
    terapkanLang();
    pendengar.forEach((fn) => fn());
  });
}

export function bahasaAktif(): Bahasa {
  return aktif;
}

/** Locale Intl bahasa aktif: id-ID, atau en-GB 24 jam (keputusan Arpay). */
export function localeAktif(): string {
  return aktif === 'en' ? 'en-GB' : 'id-ID';
}

export function aturBahasaAktif(bahasa: Bahasa): void {
  if (bahasa === aktif) return;
  aktif = bahasa;
  try {
    localStorage.setItem(KUNCI_SIMPAN_BAHASA, bahasa);
  } catch {
    // Penyimpanan tak tersedia (mode privat dsb.) — bahasa tetap
    // berlaku untuk sesi ini, jujur tanpa mengarang persistensi.
  }
  terapkanLang();
  pendengar.forEach((fn) => fn());
}

export function langgananBahasa(fn: () => void): () => void {
  pendengar.add(fn);
  return () => pendengar.delete(fn);
}

export type NilaiInterpolasi = Record<string, string | number>;

/** Terjemahan kunci kamus dengan interpolasi {nama}. */
export function t(kunci: KunciBahasa, nilai?: NilaiInterpolasi): string {
  const teks = kamus[aktif][kunci];
  if (!nilai) return teks;
  // Satu lintasan atas templat asli: nilai yang kebetulan memuat
  // pola {nama} (mis. nama model 'my-{penyedia}') tetap harfiah,
  // tidak ikut tersubstitusi putaran berikutnya.
  return teks.replace(/\{(\w+)\}/g, (asal, nama: string) =>
    Object.prototype.hasOwnProperty.call(nilai, nama)
      ? String(nilai[nama])
      : asal,
  );
}

/**
 * Jamak sederhana dua bahasa: kunci pasangan *.satu/*.lain dengan
 * placeholder {jumlah}. Inggris: satu hanya untuk n===1; Indonesia
 * tanpa bentuk jamak sehingga selalu *.lain.
 */
export function tJamak(
  kunciSatu: KunciBahasa,
  kunciLain: KunciBahasa,
  jumlah: number,
  nilai?: NilaiInterpolasi,
): string {
  const kunci = aktif === 'en' && jumlah === 1 ? kunciSatu : kunciLain;
  return t(kunci, { jumlah, ...nilai });
}
