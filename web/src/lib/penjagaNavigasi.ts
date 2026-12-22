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

// UI03 (audit e175746): penjaga navigasi internal di atas tidak
// melindungi draf saat KELUAR DOKUMEN — muat ulang/tutup tab
// membuang draf senyap. Listener beforeunload tunggal dipasang
// HANYA selama sekurang-kurangnya satu permukaan aktif melaporkan
// kotor (penghitung rujukan di bawah, digerakkan hook
// useDaftarkanPemeriksaKotor mengikuti nilai kotornya), dan
// dilepas begitu permukaan terakhir bersih/tutup/unmount —
// keadaan bersih tidak pernah memicu dialog keluar peramban dan
// tidak menghalangi bfcache. Handler memeriksa ulang registri
// saat peristiwa tiba, jadi laporan kotor yang sudah basi tidak
// dapat menahan keluar. TIDAK ada draf/materi sensitif yang
// disimpan ke penyimpanan persisten demi perlindungan ini.
// Keterbatasan: peramban seluler dapat tidak menembakkan
// beforeunload (mis. tab dibuang sistem/bfcache) — perlindungan
// ini sebaik yang peramban sediakan, bukan jaminan mutlak.
let jumlahPermukaanKotor = 0;

// Review 6460980223: pemeriksa khusus keluar-dokumen, terpisah
// dari registri kotor navigasi internal di atas. Ada keadaan
// yang TIDAK hilang oleh navigasi internal SPA (rantai tulis
// egress per kredensial hidup di registry modul dan tetap
// berjalan sesudah tab-nya unmount) tetapi hilang senyap oleh
// muat ulang/tutup tab sebelum terkonfirmasi server. Keadaan
// seperti itu mendaftarkan pemeriksanya di sini: beforeunload
// ditahan, navigasi internal tidak ikut ditahan.
const pemeriksaKeluarDokumen = new Set<PemeriksaKotor>();

const tanganiBeforeUnload = (peristiwa: BeforeUnloadEvent): void => {
  let adaKeluarDokumenTertahan = false;
  for (const pemeriksa of pemeriksaKeluarDokumen) {
    if (pemeriksa()) {
      adaKeluarDokumenTertahan = true;
      break;
    }
  }
  if (!adaPerubahanBelumTersimpan() && !adaKeluarDokumenTertahan) return;
  peristiwa.preventDefault();
  // Chrome lama mensyaratkan returnValue terisi untuk dialog.
  peristiwa.returnValue = '';
};

export function pasangPenjagaKeluarDokumen(): () => void {
  jumlahPermukaanKotor += 1;
  if (jumlahPermukaanKotor === 1) {
    window.addEventListener('beforeunload', tanganiBeforeUnload);
  }
  let dilepas = false;
  return () => {
    if (dilepas) return;
    dilepas = true;
    jumlahPermukaanKotor -= 1;
    if (jumlahPermukaanKotor === 0) {
      window.removeEventListener('beforeunload', tanganiBeforeUnload);
    }
  };
}

// Review 6460980223: daftarkan pemeriksa keluar-dokumen saja
// (lihat pemeriksaKeluarDokumen di atas) — listener tunggal
// yang sama dipasang lewat penghitung rujukan yang sama, dan
// pemeriksa dievaluasi lazim saat peristiwa tiba sehingga
// pendaftaran yang sudah basi tidak menahan keluar.
export function daftarkanPenjagaKeluarDokumen(
  pemeriksa: PemeriksaKotor,
): () => void {
  pemeriksaKeluarDokumen.add(pemeriksa);
  const lepasListener = pasangPenjagaKeluarDokumen();
  let dilepas = false;
  return () => {
    if (dilepas) return;
    dilepas = true;
    pemeriksaKeluarDokumen.delete(pemeriksa);
    lepasListener();
  };
}
