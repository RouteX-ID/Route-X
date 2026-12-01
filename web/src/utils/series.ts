// Lebar bucket deret waktu (detik) diturunkan dari jarak timestamp dua
// titik pertama series itu sendiri.
//
// Backend yang menentukan granularitas bucket (1 jam untuk rentang <= 48
// jam, 1 hari di atasnya), jadi klien TIDAK boleh menebaknya dari label
// jendela: konstanta per-jendela lama (60 detik untuk jendela 1h) membuat
// throughput tampil sampai 60x lebih besar dari sebenarnya
// (audit3 V-FJ-12). Bila jarak tidak bisa diturunkan (kurang dari dua
// titik atau timestamp cacat), dipakai 3600 — bucket tersempit backend.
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
