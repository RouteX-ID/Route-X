import { formatToken } from './formatToken';
import type { APIKey } from '../types';
import { localeAktif, t, tJamak } from './bahasa/inti';

// Status tampil kunci: status tersimpan backend adalah
// active|disabled|revoked; "Kedaluwarsa" adalah turunan dari
// expires_at yang sudah lampau, bukan status tersimpan.
// Dipindah dari pages/Client.tsx saat Konsolidasi Client
// (6 Des 2026) agar halaman gabungan dan APIKeyCard memakai
// SATU sumber kebenaran status yang sama.
export type StatusKlien = 'Aktif' | 'Nonaktif' | 'Dicabut' | 'Kedaluwarsa';

export const statusKlien = (k: APIKey): StatusKlien => {
  if (k.status === 'revoked' || k.revoked_at) return 'Dicabut';
  if (k.expires_at && new Date(k.expires_at).getTime() <= Date.now()) return 'Kedaluwarsa';
  if (!k.enabled || k.status === 'disabled') return 'Nonaktif';
  return 'Aktif';
};

// Ringkasan batas: HANYA field yang terpasang (tidak nil). Batas nol
// dari DTO berarti "tidak disebut" pada kontrak backend, jadi <= 0
// diperlakukan sebagai tidak terpasang.
export const ringkasanBatas = (k: APIKey): string[] => {
  const positif = (v?: number) => (typeof v === 'number' && v > 0 ? v : undefined);
  const bagian: string[] = [];
  const rps = positif(k.rate_limit_rps);
  if (rps) bagian.push(`RPS ${rps}`);
  const rpm = positif(k.rate_limit_rpm ?? k.rpm_limit);
  if (rpm) bagian.push(`RPM ${rpm}`);
  const tpm = positif(k.rate_limit_tpm ?? k.tpm_limit);
  if (tpm) bagian.push(`TPM ${formatToken(tpm)}`);
  const harian = positif(k.daily_request_limit);
  if (harian) bagian.push(t('kunciApi.permintaanHarian', { jumlah: harian.toLocaleString(localeAktif()) }));
  const bulanan = positif(k.monthly_request_limit);
  if (bulanan) bagian.push(t('kunciApi.permintaanBulanan', { jumlah: bulanan.toLocaleString(localeAktif()) }));
  const tokenHarian = positif(k.daily_token_limit);
  if (tokenHarian) bagian.push(t('kunciApi.tokenHarian', { jumlah: formatToken(tokenHarian) }));
  const tokenBulanan = positif(k.monthly_token_limit);
  if (tokenBulanan) bagian.push(t('kunciApi.tokenBulanan', { jumlah: formatToken(tokenBulanan) }));
  return bagian;
};

// Penanda dorman (B-1644): kunci yang tidak dipakai > 30 hari —
// belum pernah dipakai sejak dibuat, atau terakhir dipakai sudah
// lama — diberi catatan agar operator meninjau keperluannya.
// Diturunkan murni dari created_at/last_used_at; ambang 30 hari.
export const catatanDorman = (k: APIKey): string | null => {
  const HARI = 86_400_000;
  const kini = Date.now();
  if (!k.last_used_at) {
    const sejakBuat = Math.floor((kini - new Date(k.created_at).getTime()) / HARI);
    return sejakBuat > 30 ? tJamak('kunciApi.dormanBelumDipakaiSatu', 'kunciApi.dormanBelumDipakaiLain', sejakBuat) : null;
  }
  const sejakPakai = Math.floor((kini - new Date(k.last_used_at).getTime()) / HARI);
  return sejakPakai > 30 ? tJamak('kunciApi.dormanTidakAktifSatu', 'kunciApi.dormanTidakAktifLain', sejakPakai) : null;
};

// Catatan: peringatan kedaluwarsa dini B-1644 kini hidup sebagai
// lencana "Sisa N hari" (≤ 7 hari) di APIKeyCard — bentuk prosa
// sisaKedaluwarsa kartu Client lama tidak lagi dirender sesudah
// Konsolidasi Client, jadi helper-nya dihapus (knip).
