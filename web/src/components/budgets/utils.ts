import type { APIKey, Model } from '../../types';
import type { ScopeDisplayInfo } from './types';
import { t } from '../../lib/bahasa/inti';

/**
 * Memformat dan menentukan representasi visual dari cakupan (scope) budget atau rate limit.
 */
export function getScopeDisplay(
  scope: string,
  scopeId?: string,
  apiKeys: APIKey[] = [],
  models: Model[] = []
): ScopeDisplayInfo {
  if (!scopeId || scope === 'global' || scopeId === 'global') {
    return { label: t('anggaran.gatewayGlobal'), isRaw: false };
  }
  if (scope === 'api_key') {
    const key = apiKeys.find((k) => k.id === scopeId);
    return { label: key ? key.name : `${scopeId.slice(0, 8)}...`, isRaw: !key };
  }
  if (scope === 'model') {
    // scope_id kini UUID model (mod.id); nama (mod.model_id) tetap dicocokkan demi
    // baris warisan yang belum tersembuhkan migrasi 0017.
    const m = models.find((mod) => mod.id === scopeId || mod.model_id === scopeId);
    return { label: m ? (m.display_name || m.model_id) : scopeId, isRaw: false };
  }
  if (scope === 'ip') {
    return { label: t('anggaran.labelIp', { alamat: scopeId }), isRaw: false };
  }
  return { label: scopeId, isRaw: true };
}

/**
 * Label terjemahan jenis cakupan untuk judul kartu batas laju
 * (B-1192): nilai mentah limit.scope ('api_key' | 'ip' | 'global')
 * tidak boleh tampil mentah sebagai judul kartu — sejajar opsi
 * cakupan drawer (CreateRateLimitDrawer.tsx:177-181). Label di sini
 * adalah JENIS cakupannya; target spesifiknya (nama kunci / alamat
 * IP) tetap tampil lewat scopeDisplay.label di bawah judul.
 * Nilai scope sebagai kunci data TIDAK diubah.
 */
export function getScopeTypeLabel(scope: string): string {
  switch (scope.toLowerCase()) {
    case 'api_key':
      return t('anggaran.perKunciApi');
    case 'ip':
      return t('anggaran.perAlamatIp');
    case 'model':
      return t('anggaran.perModel');
    case 'global':
      return t('anggaran.gatewayGlobal');
    default:
      return scope;
  }
}

/**
 * Type guard dan helper aman untuk mengekstrak pesan kesalahan dari unknown error.
 */
export function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as Record<string, unknown>).message;
    if (typeof msg === 'string') {
      return msg;
    }
  }
  if (typeof err === 'string') {
    return err;
  }
  return String(err);
}
