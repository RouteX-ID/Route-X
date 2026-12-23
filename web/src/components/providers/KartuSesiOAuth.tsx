import React from 'react';
import type { Credential, EgressPool, OAuthSession } from '../../types';
import type { KeadaanKuotaSesi } from './types';
import { KuotaSesiPanel } from './KuotaSesiPanel';
import { Badge } from '../common/Badge';
import { Select } from '../common/Select';
import {
  Power,
  RefreshCw,
  Trash2,
  Globe,
  Users,
  Clock,
  Gauge,
} from 'lucide-react';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { useIdsPoolSedangDihapus } from '../../lib/pendingOperasiModul';

// B-1904 R7 CredentialsTab tahap 2: pool sesi OAuth (termasuk panel
// kuota per sesi) diekstrak dari CredentialsTab.tsx — isi JSX pindah
// utuh, handler, state, dan formatExpiry tetap milik induk,
// diteruskan sebagai props eksplisit dengan nama yang sama seperti
// closure asalnya.
export interface KartuSesiOAuthProps {
  oauthSessions: OAuthSession[];
  credentials: Credential[];
  currentStrategy: 'round_robin' | 'priority';
  peringkatCadangan: Map<string, number>;
  formatExpiry: (expiresAtStr?: string) => { text: string; color: string } | null;
  refreshingOAuthIds: ReadonlySet<string>;
  kuotaPerSesi: Record<string, KeadaanKuotaSesi>;
  togglingSessionIds: ReadonlySet<string>;
  deletingSessionIds: ReadonlySet<string>;
  poolsTerkunci: boolean;
  egressPendingIds: ReadonlySet<string>;
  egressPools: EgressPool[];
  handleToggleOAuthSession: (session: OAuthSession) => Promise<void>;
  handleRefreshOAuthSession: (sessionId: string) => Promise<void>;
  handleMuatKuota: (sessionId: string, refresh: boolean) => Promise<void>;
  handleDeleteOAuthSession: (session: OAuthSession) => Promise<void>;
  // Review 6464864035: argumen ketiga adalah assignment yang
  // selector ini sendiri tampilkan (session.egress_pool_id)
  // — pembanding konflik antrean wajib dari sumber yang
  // operator lihat, bukan daftar kredensial yang dimuat
  // terpisah dan bisa lebih lama assignment-nya.
  handleUpdateAccountEgress: (
    credId: string,
    poolId: string | null,
    terlihat: string | null | undefined,
    sesiPemilikId: string | null,
  ) => Promise<void>;
}

export const KartuSesiOAuth: React.FC<KartuSesiOAuthProps> = ({
  oauthSessions,
  credentials,
  currentStrategy,
  peringkatCadangan,
  formatExpiry,
  refreshingOAuthIds,
  kuotaPerSesi,
  togglingSessionIds,
  deletingSessionIds,
  poolsTerkunci,
  egressPendingIds,
  egressPools,
  handleToggleOAuthSession,
  handleRefreshOAuthSession,
  handleMuatKuota,
  handleDeleteOAuthSession,
  handleUpdateAccountEgress,
}) => {
  const { t } = useBahasa();
  const idsPoolSedangDihapus = useIdsPoolSedangDihapus();
  return (
    <>
      {/* POOL 1: OAuth Sessions (Google Antigravity & Multi-Account OAuth) */}
      {oauthSessions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs px-0.5">
            <span className="font-semibold text-text-primary flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-accent-text" />
              {t('penyedia.poolAkunGoogle', { total: oauthSessions.length, aktif: oauthSessions.filter((s) => s.enabled).length })}
            </span>
            <span className="text-label text-emerald-400 flex items-center gap-1 font-mono">
              <Clock className="w-3 h-3" /> {t('penyedia.workerSegarkanOtomatis')}
            </span>
          </div>

          <div className="space-y-2">
            {oauthSessions.map((session, index: number) => {
              const expiry = formatExpiry(session.expires_at);
              const isRefreshing = refreshingOAuthIds.has(session.id);
              const kuota = kuotaPerSesi[session.id];

              return (
                // B-1064: baris nonaktif TIDAK lagi diredam opacity-70
                // utuh (teks redup efektif gugur ke ±3,5:1 di atas latar
                // drawer). Keadaan nonaktif dikodekan lencana/teks
                // status; teks token PENUH lulus AA di atas latar
                // efektif baris: redup ≥5,64:1, sekunder ≥8,50:1
                // (dikunci kontras-token.spec.ts B-1064). Berlaku juga
                // untuk baris kredensial langsung nonaktif di bawah.
                // Disposisi Neon ronde 1 PR #81 (temuan 6): padding
                // kartu sesi OAuth diselaraskan ke p-3 sm:p-5 seperti
                // kartu kredensial langsung (B-1850) — keduanya kartu
                // panel yang sama.
                <div
                  key={session.id}
                  className={`p-3 sm:p-5 rounded-xl border transition-all ${
                    session.enabled
                      ? 'border-border bg-bg-surface-2/70 shadow-sm'
                      : 'border-border/60 bg-bg-surface-2/20'
                  }`}
                >
                  {/* Review 6459848875: kepala kartu tersusun vertikal
                      sebelum breakpoint sm — kelompok aksi lima tombol
                      berlantai 44px butuh ≥252px, melebihi isi kartu
                      ±228px pada viewport 320px, sehingga baris
                      mendatar membuatnya melampaui kartu. */}
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {/* B-1437: backend tidak pernah menerbitkan avatar_url —
                          avatar selalu inisial huruf dari email akun. */}
                      <div className="w-8 h-8 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center font-bold text-accent-text text-xs shrink-0">
                        {(session.account_email || 'G')[0].toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {/* B-998: email sesi terpotong tanpa jalur baca
                              penuh — nilai penuhnya tidak tampil di mana
                              pun, jadi span ini membawa title. */}
                          <span className="font-bold text-text-primary text-xs truncate" title={session.account_email || undefined}>
                            {session.account_email || t('penyedia.akunGoogle')}
                          </span>
                          {session.account_name && (
                            <span className="text-label text-text-muted truncate hidden sm:inline" title={session.account_name}>
                              ({session.account_name})
                            </span>
                          )}
                          {currentStrategy === 'priority' && (
                            <span className={`px-1.5 py-0.5 rounded text-label font-bold uppercase ${
                              credentials.some((c) => c.id === session.credential_id && c.is_primary) ? 'bg-accent/20 text-accent-text border border-accent/40' : 'bg-bg-surface text-text-muted border border-border'
                            }`}>
                              {/* B-1255: "Utama" dari penanda seleksi server
                                  (is_primary pada kredensial sesi ini),
                                  bukan indeks daftar yang terbaru-dulu.
                                  B-1293: nomor cadangan dari peringkat
                                  failover kredensial sesi ini; cadangan
                                  terakhir adalah hitungan posisional lama,
                                  hanya untuk sesi yang kredensialnya
                                  tidak ada pada daftar termuat. */}
                              {credentials.some((c) => c.id === session.credential_id && c.is_primary)
                                ? t('penyedia.utama')
                                : t('penyedia.cadanganNomor', { nomor: peringkatCadangan.get(session.credential_id) ?? oauthSessions.slice(0, index + 1).filter((s) => !credentials.some((c) => c.id === s.credential_id && c.is_primary)).length })}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-1">
                          {/* Polesan P-14: lencana status memakai Badge
                              bersama (dulu buatan tangan di berkas ini). */}
                          <Badge variant={session.enabled ? 'success' : 'neutral'} dot>
                            {session.enabled ? t('penyedia.aktif') : t('penyedia.siaga')}
                          </Badge>

                          {expiry && (
                            <span className={`px-1.5 py-0.5 rounded text-label font-mono border ${expiry.color}`}>
                              {expiry.text}
                            </span>
                          )}

                          {session.last_refresh_error ? (
                            <span className="px-1.5 py-0.5 rounded text-label bg-red-500/10 text-red-400 border border-red-500/30 truncate max-w-[200px]" title={session.last_refresh_error}>
                              {t('penyedia.gagalRefresh', { pesan: session.last_refresh_error })}
                            </span>
                          ) : (
                            <span className="text-label text-text-muted hidden md:inline">
                              {t('penyedia.segarkanOtomatisAktif')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Actions: Siaga Toggle, Refresh Now, Delete.
                        Review 6458630649: seluruh tombol aksi baris
                        ini berlantai sentuh 44px (min-h/min-w) di
                        layar kecil dan pointer kasar; penyusutan
                        desktop hanya pointer halus
                        (sm:pointer-fine:min-h-0/min-w-0, pola audit
                        tahap 3 tombol mata CredentialsTab).
                        Review 6459848875: kelompok ini boleh
                        membungkus (flex-wrap, tanpa shrink-0) bila
                        ruang masih kurang sesudah susunan vertikal
                        pra-sm di atas — lantai 44px kelima tombol
                        dipertahankan, yang mengalah susunannya. */}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleToggleOAuthSession(session)}
                        disabled={togglingSessionIds.has(session.id) || deletingSessionIds.has(session.id)}
                        title={session.enabled ? t('penyedia.alihkanSiagaTitle') : t('penyedia.aktifkanAkun')}
                        aria-label={session.enabled ? t('penyedia.nonaktifkanOauthSiagaAria') : t('penyedia.aktifkanOauthAria')}
                        className={`p-1.5 rounded-lg border text-xs transition-colors cursor-pointer flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                          session.enabled
                            ? 'bg-bg-surface border-border text-amber-400 hover:bg-amber-500/10 hover:border-amber-500/30'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" aria-hidden="true" />
                        <span className="text-label font-medium hidden sm:inline">
                          {session.enabled ? t('penyedia.siaga') : t('penyedia.aktifkan')}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRefreshOAuthSession(session.id)}
                        disabled={isRefreshing || deletingSessionIds.has(session.id)}
                        title={t('penyedia.segarkanTokenTitle')}
                        aria-label={t('penyedia.segarkanTokenTitle')}
                        className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-accent-text' : ''}`} aria-hidden="true" />
                      </button>

                      {/* Kuota (review 6457592944): dua aksi TERPISAH.
                          Tombol Kuota selalu lookup cache-eligible
                          (refresh=false) — termasuk sesudah hasil awet
                          tampil, hasil lama tidak menghilangkan jalur
                          cache itu. Sesudah data tampil, tombol
                          Segarkan terpisah menawarkan refresh upstream
                          eksplisit (refresh=true). Label/title/aria
                          kedua aksi menyebut jalurnya masing-masing. */}
                      <button
                        type="button"
                        onClick={() => void handleMuatKuota(session.id, false)}
                        disabled={kuota?.memuat || deletingSessionIds.has(session.id)}
                        title={t('penyedia.muatKuotaCache')}
                        aria-label={t('penyedia.muatKuotaCacheAria', { email: session.account_email })}
                        className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0"
                      >
                        {kuota?.memuat ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-text" aria-hidden="true" />
                        ) : (
                          <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span className="text-label font-medium hidden sm:inline">
                          {t('penyedia.kuota')}
                        </span>
                      </button>

                      {kuota?.data && (
                        <button
                          type="button"
                          onClick={() => void handleMuatKuota(session.id, true)}
                          disabled={kuota?.memuat || deletingSessionIds.has(session.id)}
                          title={t('penyedia.segarkanKuotaUpstream')}
                          aria-label={t('penyedia.segarkanKuotaAkunAria', { email: session.account_email })}
                          className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-white hover:bg-bg-surface-2 transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${kuota?.memuat ? 'animate-spin text-accent-text' : ''}`} aria-hidden="true" />
                          <span className="text-label font-medium hidden sm:inline">
                            {t('penyedia.segarkan')}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteOAuthSession(session)}
                        disabled={deletingSessionIds.has(session.id)}
                        title={t('penyedia.hapusAkunPoolTitle')}
                        aria-label={t('penyedia.hapusOauthPoolAria')}
                        className="p-1.5 rounded-lg border border-border bg-bg-surface text-text-muted hover:text-red-400 hover:bg-red-500/10 hover:border-red-500/30 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center min-h-[44px] min-w-[44px] sm:pointer-fine:min-h-0 sm:pointer-fine:min-w-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Selector Jalur Keluar (Egress Proxy) */}
                  <div className="mt-2.5 pt-2 border-t border-border/40 flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1.5 sm:gap-2">
                    <span className="text-text-muted text-label flex items-center gap-1 shrink-0">
                      <Globe className="w-3 h-3 text-accent-text" aria-hidden="true" />
                      {t('penyedia.jalurKeluarProksiLabel')}
                    </span>
                    <div className="w-full sm:w-56 shrink-0" aria-busy={egressPendingIds.has(session.credential_id)}>
                      <Select
                        disabled={poolsTerkunci || deletingSessionIds.has(session.id)}
                        variant="compact"
                        className="[&>button]:min-h-[44px] [&>button]:sm:min-h-[32px]"
                        aria-label={t('penyedia.jalurKeluarUntukAkunAria', { email: session.account_email || t('penyedia.akunGoogle') })}
                        value={session.egress_pool_id || ''}
                        onChange={(val) => handleUpdateAccountEgress(session.credential_id, val || null, session.egress_pool_id ?? null, session.id)}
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

                  {/* Panel Kuota: seksi di dalam kartu sesi yang sama
                      (tanpa kartu bertumpuk baru), hanya tampil sesudah
                      tombol Kuota diklik untuk sesi ini. */}
                  {kuota && (
                    <div className="mt-2.5 pt-2.5 border-t border-border/40">
                      {/* Review 6457592944: hasil tampil dipertahankan
                          selama lookup berikutnya berjalan dan bila
                          lookup itu gagal — galat tampil sebagai
                          pemberitahuan di atas panel lama (berlabel
                          waktu ambilnya), bukan menggantikannya. */}
                      {kuota.galat && (
                        <div className={`p-2 rounded-lg border text-label leading-relaxed bg-red-500/10 text-red-400 border-red-500/30 ${kuota.data ? 'mb-2.5' : ''}`} role="alert">
                          {t('penyedia.gagalMuatKuotaCoba')}
                        </div>
                      )}
                      {/* Review 6458630649: percobaan terakhir gagal
                          di dalam DTO (HTTP 200 berstatus galat
                          upstream) — snapshot usable terakhir tetap
                          tampil di bawah berstempel diambil_pada-nya,
                          kegagalannya berlabel jujur di sini, bukan
                          menggantikan snapshot itu. Gaya kotak
                          mengikuti PesanStatusKuota: gangguan jalur
                          egress amber, galat akun/upstream merah. */}
                      {kuota.percobaanGagal && kuota.data && (
                        <div
                          className={`p-2 rounded-lg border text-label leading-relaxed mb-2.5 ${
                            kuota.percobaanGagal.status === 'egress_tidak_tersedia'
                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                              : 'bg-red-500/10 text-red-400 border-red-500/30'
                          }`}
                          role="alert"
                        >
                          {t('penyedia.kuotaPercobaanTerakhirGagal')}
                          {kuota.percobaanGagal.pesan
                            ? ` ${kuota.percobaanGagal.pesan}`
                            : ''}
                        </div>
                      )}
                      {kuota.data ? (
                        // B-1007: hasil kuota sukses tiba asinkron
                        // sesudah klik — bungkus panel dalam live
                        // region sopan (role="status" +
                        // aria-live="polite", pola B-968) agar
                        // terumumkan. Cabang galat di atas SUDAH
                        // role="alert" dan tidak disentuh.
                        <div role="status" aria-live="polite">
                          <KuotaSesiPanel data={kuota.data} />
                        </div>
                      ) : !kuota.galat ? (
                        <p role="status" aria-live="polite" className="text-label text-text-muted">{t('penyedia.memuatKuota')}</p>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};
