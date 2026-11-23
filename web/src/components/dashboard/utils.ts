import { formatByte } from '../../lib/formatToken';
import { formatDurasi, formatRelatif } from '../../lib/formatWaktu';

// Polesan Q-04 (Putaran Polesan UI/UX #2): tiga formatter ini kini
// MENDELEGASI ke formatter terpusat id-ID di lib/ — satuan Inggris
// lama ("17m 11s", "16m lalu", "273.5 KB") hilang dari seluruh
// permukaan Dasbor sekaligus. Nama ekspor dipertahankan agar
// pemanggil (DashboardHero, SystemTelemetrySection, LiveRequestsFeed)
// tidak berubah. Satuan hari pada waktu relatif dipertahankan dari
// audit3 B-053 (umur beberapa hari tidak boleh tampil sebagai jam
// raksasa) — kini dalam kata Indonesia penuh via formatRelatif.

export const formatBytes = (bytes?: number): string => formatByte(bytes);

export const formatUptime = (sec?: number): string => formatDurasi(sec);

export const formatTimeAgo = (dateStr: string): string =>
  formatRelatif(dateStr);
