import React from 'react';
import { Activity, ExternalLink, Eye } from 'lucide-react';
import { Button } from '../common/Button';
import { Skeleton } from '../common/Skeleton';
import type { RequestLog } from '../../types';
import { formatTimeAgo } from './utils';
import { formatAngka } from '../../lib/formatToken';
import { keadaanMuat } from '../../lib/keadaanMuat';
import { labelModel } from '../../lib/labelStatus';
import { useBahasa } from '../../lib/bahasa/BahasaProvider';
import { RUTE } from '../../lib/navigasi';

export interface LiveRequestsFeedProps {
  recentRequests: RequestLog[];
  onNavigate: (path: string) => void;
  // B-376: selama muatan pertama berjalan, daftar kosong belum
  // berarti "belum ada permintaan" — tampilkan keadaan memuat,
  // bukan klaim definitif.
  memuat?: boolean;
  // Butir 10: refetch latar berpenanda sibuk ringan.
  menyegarkan?: boolean;
  // B-395: muatan sumber log ini GAGAL — daftar kosong berarti
  // "belum terukur", bukan "belum ada permintaan". Digerbang
  // bersama lewat keadaanMuat (patokan bersama Fase 18).
  gagal?: boolean;
}

export const LiveRequestsFeed: React.FC<LiveRequestsFeedProps> = ({
  recentRequests,
  onNavigate,
  memuat = false,
  menyegarkan = false,
  gagal = false,
}) => {
  const { t } = useBahasa();
  const keadaan = keadaanMuat({ memuat, gagal, jumlah: recentRequests.length });
  return (
    // Tinjauan CodeRabbit PR #281: redaman opacity-60 saat menyegarkan
    // DIHAPUS — kompositnya menjatuhkan kontras text-text-muted dari
    // ±5,84:1 ke ±2,93:1 (di bawah AA). Keadaan sibuk cukup aria-busy
    // di sini + spinner tombol Segarkan hero; isi panel tetap token
    // penuh (pola B-1064).
    <div aria-busy={menyegarkan && recentRequests.length > 0} className="flex flex-col justify-between h-full bg-bg-surface-1/40 border border-border/60 rounded-xl p-3 sm:p-5">
      <div>
        {/* Header — clean minimal dot + title */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
          <div className="flex items-center gap-2">
            {/* Butir 14: titik "live" mengikuti keadaan nyata —
                gagal rose, memuat awal muted, live emerald. */}
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${gagal ? 'bg-rose-500' : keadaan === 'memuat' ? 'bg-text-muted animate-pulse' : 'bg-emerald-500'}`} aria-hidden="true" />
            <h3 className="text-sm font-medium text-text-primary tracking-tight">
              {t('dasbor.judulUmpan')}
            </h3>
          </div>
          <span className="text-label font-mono text-text-muted">
            {t('dasbor.segarkanOtomatis')}
          </span>
        </div>

        {/* Tabular List of recent requests */}
        {keadaan !== 'ada' ? (
          keadaan === 'memuat' ? (
            // R-06 (Polesan #3): kerangka pulse meniru baris final
            // (pola W3-13) + teks pendamping — bahasa memuat yang
            // sama dengan Observabilitas/Permintaan.
            <div>
              <div className="divide-y divide-border/70 animate-pulse" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-3 py-2.5">
                    <Skeleton className="h-3 w-24 shrink-0" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-3 w-10 shrink-0" />
                  </div>
                ))}
              </div>
              <p className="pt-4 pb-2 text-center text-xs text-text-muted">{t('dasbor.memuatPermintaan')}</p>
            </div>
          ) : keadaan === 'gagal' ? (
            <div className="py-10 text-center text-xs text-text-muted space-y-2">
              <Activity className="w-4 h-4 mx-auto text-text-muted" aria-hidden="true" />
              <p>{t('dasbor.permintaanBelumDimuat')}</p>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-text-muted space-y-2">
              <Activity className="w-4 h-4 mx-auto text-text-muted" aria-hidden="true" />
              <p>{t('dasbor.belumAdaPermintaan')}</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate(RUTE.cli)}
                className="mt-2 text-xs"
              >
                {t('dasbor.bukaPanduanIntegrasi')}
              </Button>
            </div>
          )
        ) : (
          <div className="divide-y divide-border/70">
            {recentRequests.map((req) => {
              const is2xx = req.status_code >= 200 && req.status_code < 300;
              const is4xx = req.status_code >= 400 && req.status_code < 500;
              const is5xx = req.status_code >= 500;
              const statusBadgeClass = is2xx
                ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                : is4xx
                ? 'text-amber-400 bg-amber-500/10 border-amber-500/20'
                : is5xx
                ? 'text-rose-400 bg-rose-500/10 border-rose-500/20'
                : 'text-text-secondary bg-bg-surface-2 border-border';

              // Satu baris = SATU kontrol: seluruh baris adalah <button>
              // asli (audit3 B-006). Pola lama div role="button" yang di
              // dalamnya ada tombol mata melanggar axe nested-interactive —
              // pembaca layar/keyboard bingung ada dua kontrol bertumpuk.
              // Ikon mata kini dekoratif di dalam tombol yang sama.
              return (
                <button
                  key={req.id || req.request_id}
                  type="button"
                  onClick={() => onNavigate(RUTE.permintaan)}
                  aria-label={t('dasbor.bukaPermintaanRingkasanAria', {
                    model: labelModel(req.requested_model || req.model_id),
                    status: req.status_code,
                    durasi: `${req.duration_ms} ms`,
                    token: req.total_tokens != null ? formatAngka(req.total_tokens) : '—',
                    waktu: formatTimeAgo(req.created_at),
                  })}
                  title={t('dasbor.bukaHalamanPermintaan')}
                  className="w-full min-h-[44px] py-2 px-1 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 text-left text-xs hover:bg-bg-surface-2/30 transition-colors cursor-pointer group focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  {/* B-1894/PR-7: baris dua tingkat — panel umpan
                      hanya 1/3 grid di desktop sehingga satu baris
                      menekan nama model hingga 0–6 karakter.
                      Grid dua kolom: lencana status di kolom 1,
                      nama model + SSE + mata di kolom 2 baris 1,
                      meta durasi/token/waktu di kolom 2 baris 2 —
                      meta sejajar awal nama model oleh struktur
                      grid, tanpa offset piksel hard-coded. */}
                  <span className={`font-mono font-medium text-label tabular-nums shrink-0 px-1.5 py-0.5 rounded border ${statusBadgeClass}`}>
                    {req.status_code}
                  </span>
                  <span className="flex items-center gap-2 min-w-0">
                    {/* B-1063: title nilai penuh pada model terpotong
                        (pola B-890/B-963); nilai PENUH tampil di
                        inspektor Requests sebagai baris detail Model. */}
                    {/* Polesan P-13: nama selebar tetap + slot badge
                        SSE yang selalu dirender — titik potong nama
                        dan posisi meta sejajar antarbaris.
                        V-02 (Polesan #7): nama kini min-w-0 tanpa
                        shrink-0 — w-24 tetap berlaku saat ruang
                        cukup (kesejajaran P-13 utuh), tetapi nama
                        menyusut lebih dulu saat panel terdesak
                        agar slot SSE tidak menimpa latensi. */}
                    {/* B-1673: nama model kini flex-1 (bukan w-24
                        tetap) dan slot SSE hanya dirender saat
                        streaming — sebelumnya panel sempit menekan
                        nama model hingga 19px ("d...") karena slot
                        kosong 34px + meta kanan memakan ruang. */}
                    <span
                      className="font-mono text-xs text-text-primary truncate group-hover:text-white transition-colors flex-1 min-w-0"
                      title={labelModel(req.requested_model || req.model_id)}
                    >
                      {labelModel(req.requested_model || req.model_id)}
                    </span>
                    {req.is_stream && (
                      <span className="inline-flex shrink-0">
                        {/* Refaktor UI/UX Des 2026: chip SSE informasional
                            netral (aksen hanya untuk aksi). */}
                        <span className="text-label font-mono px-1.5 py-0.5 rounded text-text-secondary bg-bg-surface-3 border border-border/50 shrink-0">
                          SSE
                        </span>
                      </span>
                    )}
                    <span className="p-1 text-text-muted group-hover:text-white transition-colors shrink-0" aria-hidden="true">
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </span>

                  {/* Baris 2 kolom 2: Latency, Tokens, Time.
                      Neon PR-3: flex-wrap + min-w-0 — di 1024px
                      panel hanya ±232px dan meta nowrap meluber
                      +25px keluar tombol; segmen membungkus ke
                      baris berikutnya, bukan menembus batas. */}
                  <span className="col-start-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 font-mono text-label text-text-secondary">
                    <span className="tabular-nums whitespace-nowrap">{req.duration_ms} ms</span>
                    <span className="text-text-muted select-none" aria-hidden="true">·</span>
                    {/* W2-12: format sama dengan tabel Requests
                        (formatAngka id-ID — Polesan Q-04 memusatkan
                        locale yang dulu toLocaleString polos); nilai
                        absen tampil '—', bukan 0 karangan dari `|| 0`.
                        W2-01: penanda lantai redup yang sama seperti
                        tabel/kartu. */}
                    {/* PR-7: segmen token kini selalu tampil —
                        meta pindah ke baris kedua sehingga tidak
                        lagi berebut ruang dengan nama model
                        (menggantikan pembatasan >= lg B-1673). */}
                    <span className="text-text-muted tabular-nums whitespace-nowrap">
                      {req.total_tokens != null ? t('dasbor.tokenSingkat', { jumlah: formatAngka(req.total_tokens) }) : '—'}
                      {req.usage_source === 'lantai' && (
                        <span
                          className="ml-1.5 font-mono text-label text-text-muted"
                          title={t('dasbor.lantaiTitle')}
                        >
                          {t('dasbor.lantai')}
                        </span>
                      )}
                    </span>
                    <span className="text-text-muted select-none" aria-hidden="true">·</span>
                    <span className="text-text-muted text-label whitespace-nowrap">
                      {formatTimeAgo(req.created_at)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer — inspeksi button */}
      <div className="mt-3 pt-2">
        <button
          type="button"
          onClick={() => onNavigate(RUTE.permintaan)}
          className="w-full py-1.5 min-h-[44px] sm:pointer-fine:min-h-[32px] text-center text-xs text-text-secondary hover:text-text-primary hover:underline font-medium rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          <span>{t('dasbor.inspeksiJejak')}</span>
          <ExternalLink className="w-3 h-3 text-text-muted" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
