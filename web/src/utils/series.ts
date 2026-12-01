// Lebar bucket deret waktu (detik) diturunkan dari granularitas
// rentang yang diminta (FE-10, issue #49): 86400 detik untuk jendela
// 7d/30d, 3600 detik untuk sisanya — backend memakai bucket per jam
// untuk rentang <= 48 jam dan per hari di atasnya
// (autoGranularityLimit di traffic/stats.go).
//
// Jarak timestamp dua titik pertama TIDAK dipakai: seri backend
// bersifat sparse (bucket tanpa trafik tidak muncul), jadi jarak itu
// bisa berupa kelipatan acak dari lebar bucket asli. Konstanta
// per-jendela lama (60 detik untuk jendela 1h) membuat throughput
// tampil sampai 60x lebih besar dari sebenarnya (audit3 V-FJ-12).
// Argumen points dipertahankan untuk kompatibilitas pemanggil dan
// sengaja diabaikan.
export function bucketSecondsFromSeries(
  points: readonly { timestamp: string }[],
  windowTime?: string,
): number {
  // FE-10 (issue #49): seri backend bersifat sparse — bucket tanpa
  // trafik tidak muncul — jadi jarak dua titik pertama bisa berupa
  // kelipatan acak dari lebar bucket asli (jeda 12 jam pada seri
  // per-jam mengecilkan throughput 12x; seri per-hari dengan satu
  // titik jatuh ke fallback 3600 dan membesarkannya 24x). Lebar
  // bucket diturunkan dari granularitas rentang yang diminta:
  // backend memakai bucket per jam untuk rentang <= 48 jam dan
  // per hari di atasnya (autoGranularityLimit di traffic/stats.go).
  void points;
  return windowTime === '7d' || windowTime === '30d' ? 86400 : 3600;
}
