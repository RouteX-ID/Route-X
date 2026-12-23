import React from 'react';
import type { Credential, EgressPool, OAuthSession } from '../../types';
import { Badge } from '../common/Badge';
import { Select } from '../common/Select';
import {
  Power,
  Trash2,
  Globe,
  Copy,
  Check,
  KeyRound,
} from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useIdsPoolSedangDihapus } from '../../lib/pendingOperasiModul';

// B-1904 R7 CredentialsTab tahap 3: pool kredensial standar
// (non-OAuth/kunci API reguler) diekstrak dari CredentialsTab.tsx —
// isi JSX pindah utuh, handler dan state tetap milik induk,
// diteruskan sebagai props eksplisit dengan nama yang sama seperti
// closure asalnya.
export interface PoolKredensialStandarProps {
  directCredentials: Credential[];
  oauthSessions: OAuthSession[];
  currentStrategy: 'round_robin' | 'priority';
  peringkatCadangan: Map<string, number>;
  copiedTokenId: string | null;
  tandaiTersalinToken: (id: string | null) => void;
  copyWithFeedback: (text: string, message: string, onCopied?: () => void) => Promise<void> | void;
  togglingKeyIds: ReadonlySet<string>;
  deletingKeyIds: ReadonlySet<string>;
  handleToggleKey: (cred: Credential) => void | Promise<void>;
  handleDeleteKey: (cred: Credential) => void | Promise<void>;
  poolsTerkunci: boolean;
  egressPendingIds: ReadonlySet<string>;
  egressPools: EgressPool[];
  // Review 6464864035: argumen ketiga adalah assignment yang
  // selector baris ini sendiri tampilkan
  // (cred.egress_pool_id) — pembanding konflik antrean wajib
  // dari sumber yang operator lihat.
  handleUpdateAccountEgress: (
    credId: string,
    poolId: string | null,
    terlihat: string | null | undefined,
  ) => Promise<void>;
}

export const PoolKredensialStandar: React.FC<PoolKredensialStandarProps> = ({
  directCredentials,
  oauthSessions,
  currentStrategy,
  peringkatCadangan,
  copiedTokenId,
  tandaiTersalinToken,
  copyWithFeedback,
  togglingKeyIds,
  deletingKeyIds,
  handleToggleKey,
  handleDeleteKey,
  poolsTerkunci,
  egressPendingIds,
  egressPools,
  handleUpdateAccountEgress,
}) => {
  const { t, tJamak } = useBahasa();
  const idsPoolSedangDihapus = useIdsPoolSedangDihapus();
  return (
    <>
      {/* POOL 2: Kredensial Standar (Non-OAuth atau Kunci API Reguler) */}
      {directCredentials.length > 0 && (
        <div className="space-y-2">
          {oauthSessions.length > 0 && (
            <div className="flex items-center justify-between text-xs px-0.5 pt-2">
              <span className="font-semibold text-text-primary flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-accent-text" aria-hidden="true" />
                {tJamak('penyedia.kunciApiRegulerSatu', 'penyedia.kunciApiRegulerLain', directCredentials.length, { total: directCredentials.length, aktif: directCredentials.filter((c) => c.enabled).length })}
              </span>
            </div>
          )}
          {directCredentials.map((cred) => (
            <div
              key={cred.id}
              className={`p-3 sm:p-5 rounded-xl border flex flex-col gap-1.5 transition-all ${
                cred.enabled
                  ? 'border-border bg-bg-surface-2/40'
                  : 'border-border/60 bg-bg-surface-2/15'
              }`}
            >
              {/* Sapuan review 6459848875: kepala kartu tersusun
                  vertikal sebelum sm seperti KartuSesiOAuth — pada
                  mode priority lencana status + lencana utama +
                  tombol salin 44px + kelompok aksi 2×44px melampaui
                  isi kartu ±228px pada viewport 320px. */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {/* B-902: kata status titik+teks mengikuti pola lencana
                      sesi di KartuSesiOAuth — status tidak lagi warna semata. */}
                  <Badge variant={cred.enabled ? 'success' : 'neutral'} dot className="shrink-0">
                    {cred.enabled ? t('penyedia.aktif') : t('penyedia.siaga')}
                  </Badge>
                  {/* B-998: label kredensial terpotong tanpa jalur baca
                      penuh — tidak ada UI ubah label, jadi span ini
                      membawa title dengan label penuhnya. */}
                  <span className="font-bold text-text-primary text-xs truncate" title={cred.label}>{cred.label}</span>
                  {currentStrategy === 'priority' && (
                    <span className={`px-1.5 py-0.5 rounded text-label font-bold uppercase shrink-0 ${
                      cred.is_primary ? 'bg-accent/20 text-accent-text border border-accent/40' : 'bg-bg-surface text-text-muted border border-border'
                    }`}>
                      {/* B-1255: "Utama" dari penanda seleksi server
                          (is_primary), bukan indeks daftar terbaru-dulu.
                          B-1293: nomor cadangan dari peringkat failover
                          (peringkatCadangan), bukan posisi daftar. */}
                      {cred.is_primary
                        ? t('penyedia.utama')
                        : t('penyedia.cadanganNomor', { nomor: peringkatCadangan.get(cred.id) ?? '' })}
                    </span>
                  )}
                  <span className="text-label text-text-muted font-mono truncate hidden sm:inline">{cred.masked_hint || 'sk-****'}</span>
                  <button
                    type="button"
                    onClick={() => void copyWithFeedback(cred.masked_hint || '', t('penyedia.kunciBertopengDisalin'), () => tandaiTersalinToken(cred.id))}
                    aria-label={t('penyedia.salinPetunjukToken')}
                    className="text-text-muted hover:text-white flex-shrink-0 min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center cursor-pointer"
                  >
                    {copiedTokenId === cred.id ? <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
                  </button>
                </div>
                {/* Sapuan review 6459848875: kelompok aksi boleh
                    membungkus bila ruang kurang, lantai 44px
                    tombolnya dipertahankan. */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleKey(cred)}
                    disabled={togglingKeyIds.has(cred.id) || deletingKeyIds.has(cred.id)}
                    title={cred.enabled ? t('penyedia.alihkanSiaga') : t('penyedia.aktifkan')}
                    aria-label={cred.enabled ? t('penyedia.nonaktifkanKunciSiagaAria') : t('penyedia.aktifkanKunciApiAria')}
                    className={`p-1.5 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-label min-h-[44px] sm:min-h-[36px] min-w-[44px] sm:min-w-0 justify-center disabled:opacity-50 disabled:cursor-not-allowed ${
                      cred.enabled
                        ? 'text-amber-400 hover:bg-amber-500/10'
                        : 'text-emerald-400 hover:bg-emerald-500/10'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="text-label hidden sm:inline">{cred.enabled ? t('penyedia.siaga') : t('penyedia.aktif')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteKey(cred)}
                    disabled={deletingKeyIds.has(cred.id)}
                    aria-label={t('penyedia.hapusKunciApiAria')}
                    className="p-1.5 rounded-md text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="pt-1.5 border-t border-border/40 flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1.5 sm:gap-2">
                <span className="text-text-muted text-label flex items-center gap-1 shrink-0">
                  <Globe className="w-3 h-3 text-accent-text" aria-hidden="true" />
                  {t('penyedia.jalurKeluarProksiLabel')}
                </span>
                <div className="w-full sm:w-56 shrink-0" aria-busy={egressPendingIds.has(cred.id)}>
                  <Select
                    disabled={poolsTerkunci || deletingKeyIds.has(cred.id)}
                    variant="compact"
                    className="[&>button]:min-h-[44px] [&>button]:sm:min-h-[32px]"
                    aria-label={t('penyedia.jalurKeluarUntukKredensialAria', { label: cred.label })}
                    value={cred.egress_pool_id || ''}
                    onChange={(val) => handleUpdateAccountEgress(cred.id, val || null, cred.egress_pool_id ?? null)}
                    placeholder={t('penyedia.ikutiPenyediaLangsung')}
                    options={[
                      { value: '', label: t('penyedia.ikutiPenyediaLangsung') },
                      ...egressPools.map((ep) => ({
                        value: ep.id,
                        disabled: idsPoolSedangDihapus.has(ep.id),
                        label: `${ep.name} (${ep.kind.toUpperCase()})`,
                        description: t('penyedia.protokolRegion', { protokol: ep.kind, region: ep.region || t('penyedia.regionBawaan') }),
                      })),
                    ]}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
