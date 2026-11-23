// Registri pemeriksa-kotor penjaga navigasi global (B-1208,
// Putaran Bersih UI/UX #25): satu-satunya jalur `App.navigate`
// mengetahui ada draf belum tersimpan di halaman aktif.
//
// Halaman yang memegang draf (Settings: draf TTL CacheTab +
// edit parameter runtime) mendaftarkan pemeriksa selama halamannya
// terpasang dan melepaskannya saat ter-unmount; `navigate` di App
// memanggil `adaPerubahanBelumTersimpan()` sebelum pindah dan
// BERTANYA lewat confirmModal bila ada pemeriksa yang kotor —
// mengikuti keputusan desain (a) #23: konfirmasi, bukan mengangkat
// state draf ke induk secara diam-diam.
//
// Registri sengaja di tingkat modul, bukan state React di App:
// kekotoran hidup di state halaman anak (Settings) dan berubah tanpa
// me-render ulang Shell — pemeriksa dievaluasi LAZIM saat navigate
// dipanggil, jadi nilainya selalu segar. Set dipakai agar dua
// halaman (bila kelak ada) dapat mendaftarkan pemeriksanya
// masing-masing tanpa saling menimpa.
export type PemeriksaKotor = () => boolean;

const pemeriksaKotor = new Set<PemeriksaKotor>();

export function daftarkanPemeriksaKotor(pemeriksa: PemeriksaKotor): () => void {
  pemeriksaKotor.add(pemeriksa);
  return () => {
    pemeriksaKotor.delete(pemeriksa);
  };
}

export function adaPerubahanBelumTersimpan(): boolean {
  for (const pemeriksa of pemeriksaKotor) {
    if (pemeriksa()) return true;
  }
  return false;
}
