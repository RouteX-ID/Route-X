/**
 * Utilitas pembantu untuk format runtime setting dan validasi
 */
import { t } from '../../lib/bahasa/inti';
import type { KunciBahasa } from '../../lib/bahasa/kamus-id';

/**
 * Format runtime setting value (unknown) ke string representasi tampilan
 */
export function formatSettingValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val, null, 2);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

/**
 * Label manusiawi untuk kunci setelan yang dikelola subsistem Route-X
 * sendiri (Fase 2 R3). Tab Lanjutan selama ini hanya menampilkan kunci
 * mentah seperti "system:response_cache"; label ini menjelaskan milik
 * siapa kunci tersebut. Kunci asing tetap null (ditampilkan apa adanya).
 */
const LABEL_KUNCI_DIKENAL: Record<string, KunciBahasa> = {
  'system:response_cache': 'pengaturan.labelCacheRespons',
  'system:domain:config': 'pengaturan.labelKonfigurasiDomain',
  'system:public_url': 'pengaturan.labelUrlPublik',
};

export function labelSettingDikenal(key: string): string | null {
  const kunci = LABEL_KUNCI_DIKENAL[key];
  return kunci ? t(kunci) : null;
}

/**
 * B-1893: tab Pengaturan pemilik pengelolaan kunci terkelola —
 * tombol "Kelola" di tab Lanjutan menavigasi ke tab ini, bukan
 * sekadar menggulir ke atas tab yang sama (no-op lama). Kunci
 * terkelola tanpa tab pemilik dikenal mengembalikan null dan
 * tidak menawarkan tombol kelola.
 */
const TAB_KUNCI_DIKENAL: Record<string, 'domain' | 'cache'> = {
  'system:response_cache': 'cache',
  'system:domain:config': 'domain',
  'system:public_url': 'domain',
};

export function tabTujuanSetting(key: string): 'domain' | 'cache' | null {
  return TAB_KUNCI_DIKENAL[key] ?? null;
}

/**
 * Cek apakah sebuah kunci parameter dicadangkan untuk subsistem internal Route-X
 */
export function isReservedSetting(key: string): boolean {
  return key.startsWith('cli:config:') || key.startsWith('system:');
}

/**
 * Type guard aman untuk mengekstrak pesan error dari objek unknown
 */
export function getErrorMessage(err: unknown, fallback = t('umum.kesalahanSistem')): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === 'string') {
    return err;
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as Record<string, unknown>).message;
    if (typeof msg === 'string') {
      return msg;
    }
  }
  return fallback;
}
