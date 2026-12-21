import { formatDurasi, formatRelatif } from '../../lib/formatWaktu';

// Polesan Q-04 (Putaran Polesan UI/UX #2): formatter ini MENDELEGASI
// ke formatter terpusat id-ID di lib/ — satuan Inggris lama ("17m
// 11s", "16m lalu") hilang dari seluruh permukaan Dasbor sekaligus.
// Satuan hari pada waktu relatif dipertahankan dari audit3 B-053 (umur
// beberapa hari tidak boleh tampil sebagai jam raksasa) — kini dalam
// kata Indonesia penuh via formatRelatif.
// Refaktor UI/UX Des 2026: formatBytes dibuang bersama
// SystemTelemetrySection (runtime pindah ke Kesehatan Sistem, yang
// memakai formatByte lib/ langsung).

export const formatUptime = (sec?: number): string => formatDurasi(sec);

export const formatTimeAgo = (dateStr: string): string =>
  formatRelatif(dateStr);
